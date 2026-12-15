const bcrypt = require("bcrypt");
const { PrismaClient } = require("@prisma/client");

const prisma = new PrismaClient();

// Register user
async function registerUser(name, email, password, role, managerIds = []) {
  if (!name || !email || !password || !role) {
    throw new Error("Name, Email and password are required.");
  }

  // adding validation for password and name 

  const normalizedName = name.trim();

  if(normalizedName.length < 3){
    throw new Error("Name must be at least 3 characters long.");
  } 

  const passwordRegex =  /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9\s])\S{8,}$/;

  if(!passwordRegex.test(password)) {
    throw new Error(
      "Password must be at least 8 characters and include uppercase, lowercase, number and special character."
    );
  }

  // only admin can create manager and employee accounts
  if (!["MANAGER", "EMPLOYEE"].includes(role)) {
    throw new Error("Invalid user role.");
  }

  // employee must have at least one manager
  if (
    role === "EMPLOYEE" &&
    (!Array.isArray(managerIds) || managerIds.length === 0)
  ) {
    throw new Error("At least one manager must be assignd to an employee.");
  }

  //validate assigned manager ids
  if (role === "EMPLOYEE") {
    const managers = await prisma.user.findMany({
      where: {
        id: { in: managerIds },
        role: "MANAGER",
      },
      select: {
        id: true,
      },
    });

    if (managers.length !== new Set(managerIds).size) {
      throw new Error("One or more invalide Manager Id. ");
    }
  }

  //checking whether email is already registered or not
  const existingUser = await prisma.user.findUnique({
    where: { email },
  });

  if (existingUser) {
    throw new Error("Email is already registered.");
  }

  //hashing the password before saving
  const passwordHash = await bcrypt.hash(password, 10);

  //creating user and manager assignments
  const user = await prisma.user.create({
    data: {
      name: normalizedName,
      email,
      passwordHash,
      role,

      ...(role === "EMPLOYEE"
        ? {
            managerAssignments: {
              create: managerIds.map((managerId) => ({
                manager: {
                  connect: { id: managerId },
                },
              })),
            },
          }
        : {}),
    },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      createdAt: true,
    },
  });

  return user;
}

// Login user

async function loginUser(email, password) {
  if (!email || !password) {
    throw new Error("Email and password are required.");
  }

  const user = await prisma.user.findUnique({
    where: { email },
  });

  if (!user || user.deletedAt) {
    throw new Error("Invalid credentials.");
  }

  const isMatch = await bcrypt.compare(password, user.passwordHash);

  if (!isMatch) {
    throw new Error("Invalid credentials.");
  }

  return user;
}

async function getUserById(id) {
  return prisma.user.findUnique({
    where: { id },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      createdAt: true,
      updatedAt: true,
    },
  });
}

//fetching the all users name by the admin
async function getAllUsers() {
  return await prisma.user.findMany({
    where: {
      deletedAt: null,
    },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      createdAt: true,
      managerAssignments: {
        select: {
          manager: {
            select: {
              id: true,
              name: true,
              email: true,
            },
          },
        },
      },
      employeeAssignments: {
        select: {
          employee: {
            select: {
              id: true,
              name: true,
              email: true,
            },
          },
        },
      },
    },
    orderBy: {
      createdAt: "desc",
    },
  });
}

//fetching all soft-deleted users by admin
async function getDeletedUsers() {
  return await prisma.user.findMany({
    where: {
      deletedAt: {
        not: null,
      },
    },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      createdAt: true,
      deletedAt: true,
    },
    orderBy: {
      deletedAt: "desc",
    },
  });
}

// function for the hard delete of the data by admin
async function hardDeleteUserByAdmin(userId) {
  // checking whether user exits
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      deletedAt: true,
    },
  });

  if (!user) {
    throw new Error("User not found.");
  }
  // 2. Only soft-deleted users can be permanently deleted
  if (!user.deletedAt) {
    throw new Error("User must be soft-deleted first.");
  }

  //3. check user's created and managed projects
  const relatedProjects = await prisma.project.count({
    where: {
      OR: [{ createdById: userId }, { managerId: userId }],
    },
  });

  if (relatedProjects > 0) {
    throw new Error(
      "User cannot be permanently deleted. Reassign or handle associated projects first.",
    );
  }

  //4. Permanently delete user
  return await prisma.user.delete({
    where: { id: userId },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
    },
  });
}

// restore a soft-deleted user admin
async function restoreUserByAdmin(userId) {
  return await prisma.user.update({
    where: {
      id: userId,
    },
    data: {
      deletedAt: null,
    },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      deletedAt: true,
    },
  });
}

//get a specefic user's details by ID by the admin
async function getUserDetails(userId) {
  const user = await prisma.user.findUnique({
    where: {
      id: userId,
    },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      createdAt: true,

      // Managers assigned to this employee
      managerAssignments: {
        select: {
          manager: {
            select: {
              id: true,
              name: true,
              email: true,
            },
          },
        },
      },

      // Employees assigned to this manager
      employeeAssignments: {
        select: {
          employee: {
            select: {
              id: true,
              name: true,
              email: true,
            },
          },
        },
      },

      // Projects assigned to this user
      projectAssignments: {
        select: {
          project: {
            select: {
              id: true,
              name: true,
              description: true,
              status: true,
              manager: {
                select: {
                  name: true,
                },
              },
            },
          },
        },
      },

      // Projects managed by this user
      managedProjects: {
        select: {
          id: true,
          name: true,
          description: true,
          status: true,
        },
      },

      // Projects created by this user
      createdProjects: {
        select: {
          id: true,
          name: true,
          description: true,
          status: true,
        },
      },

      // Tasks assigned to this user
      tasks: {
        select: {
          id: true,
          title: true,
          status: true,
          priority: true,
          dueDate: true,
          project: {
            select: {
              name: true,
            },
          },
        },
      },
    },
  });
  console.log("user projects:", user.projectAssignments);
  console.log("user tasks", user.tasks);

  return user;
}
//update user details by admin
// Update user details by Admin
async function updateUserbyAdmin(
  userId,
  name,
  email,
  role,
  managerIds = [],
  employeeIds = [],
) {
  // Check duplicate email
  const existingUser = await prisma.user.findFirst({
    where: {
      email,
      NOT: { id: userId },
    },
  });

  if (existingUser) {
    throw new Error("Email is already registered");
  }

  const uniqueManagerIds = [...new Set(managerIds)];

  // Employee must have at least one manager
  if (role === "EMPLOYEE" && uniqueManagerIds.length === 0) {
    throw new Error("At least one manager must be assigned.");
  }

  // Validate manager IDs
  if (role === "EMPLOYEE") {
    const managers = await prisma.user.findMany({
      where: {
        id: { in: uniqueManagerIds },
        role: "MANAGER",
      },
      select: { id: true },
    });

    if (managers.length !== uniqueManagerIds.length) {
      throw new Error("One or more invalid Manager IDs.");
    }
  }

  const uniqueEmployeeIds = [...new Set(employeeIds)];
  if (role === "MANAGER") {
    const employees = await prisma.user.findMany({
      where: {
        id: { in: uniqueEmployeeIds },
        role: "EMPLOYEE",
      },
      select: {
        id: true,
      },
    });

    if (employees.length !== uniqueEmployeeIds.length) {
      throw new Error("One or more invalid Employee Ids.");
    }
  }

  return await prisma.$transaction(async (tx) => {
    return await tx.user.update({
      where: { id: userId },
      data: {
        name,
        email,
        role,
        managerAssignments: {
          deleteMany: {},
          ...(role === "EMPLOYEE"
            ? {
                create: uniqueManagerIds.map((managerId) => ({
                  manager: {
                    connect: { id: managerId },
                  },
                })),
              }
            : {}),
        },

        employeeAssignments: {
          deleteMany: {},
          ...(role === "MANAGER"
            ? {
                create: uniqueEmployeeIds.map((employeeIds) => ({
                  employee: { connect: { id: employeeIds } },
                })),
              }
            : {}),
        },
      },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        managerAssignments: {
          select: {
            manager: {
              select: {
                id: true,
                name: true,
                email: true,
              },
            },
          },
        },
        employeeAssignments: {
          select: {
            employee: {
              select: {
                id: true,
                name: true,
                email: true,
              },
            },
          },
        },
        updatedAt: true,
      },
    });
  });
}

// soft delete a user by Admin
// async function deleteUserByAdmin(userId) {
//   // Check whether the user has managed or created projects
//   const relatedProjects = await prisma.project.count({
//     where: {
//       OR: [{ managerId: userId }, { createdById: userId }],
//     },
//   });

//   if (relatedProjects > 0) {
//     throw new Error(
//       "User cannot be deleted because they have associated projects. Reassign or handle those projects first.",
//     );
//   }

//   return await prisma.user.delete({
//     where: {
//       id: userId,
//     },
//     select: {
//       id: true,
//       name: true,
//       email: true,
//       role: true,
//     },
//   });
// }

//soft delete a user by Admin
async function deleteUserByAdmin(userId) {
  return await prisma.$transaction(async (tx) => {
    const user = await tx.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        name: true,
        role: true,
        deletedAt: true,
      },
    });

    if (!user) {
      throw new Error("User not found.");
    }

    if (user.deletedAt) {
      throw new Error("User is already deleted.");
    }

    // Prevent deleting a manager with assigned projects
    if (user.role === "MANAGER") {
      const assignedProjects = await tx.project.count({
        where: {
          managerId: userId,
        },
      });

      if (assignedProjects > 0) {
        throw new Error(
          "Cannot delete this Manager because they have associated projects assigned. Reassign all projects to another Manager first.",
        );
      }
    }

    // Preserve completed task history
    if (user.role === "EMPLOYEE") {
      await tx.task.updateMany({
        where: {
          userId,
          status: "COMPLETED",
        },
        data: {
          completedById: userId,
          completedByName: user.name,
        },
      });

      //UnAssign incomplete tasks
      await tx.task.updateMany({
        where: {
          userId,
          status: {
            in: ["TODO", "IN_PROGRESS"],
          },
        },
        data: {
          userId: null,
        },
      });

      //Remove employee from project assignments
      await tx.projectAssignment.deleteMany({
        where: {
          userId,
        },
      });

      // remove employee from Manager associations
      // await tx.managerEmployee.deleteMany({
      //   where: {
      //     userId,
      //   },
      // });

      //Remove employee from manager associations
      await tx.managerEmployee.deleteMany({
        where: {
          employeeId: userId,
        },
      });
    }

    //Remove Manager's employee associtaitons
    if (user.role === "MANAGER") {
      await tx.managerEmployee.deleteMany({
        where: {
          managerId: userId,
        },
      });
    }

    // finally soft delete the user
    return await tx.user.update({
      where: {
        id: userId,
      },
      data: {
        deletedAt: new Date(),
      },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        deletedAt: true,
      },
    });
  });
}

module.exports = {
  registerUser,
  loginUser,
  getUserById,
  getAllUsers,
  getDeletedUsers,
  hardDeleteUserByAdmin,
  restoreUserByAdmin,
  getUserDetails,
  updateUserbyAdmin,
  deleteUserByAdmin,
};
