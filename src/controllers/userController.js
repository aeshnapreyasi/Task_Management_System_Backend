const jwt = require("jsonwebtoken");
const prisma = require("../config/database");
const {
  registerUser,
  loginUser,
  getUserById,
  getAllUsers,
  getUserDetails,
  updateUserbyAdmin,
  deleteUserByAdmin,
  getDeletedUsers,
  restoreUserByAdmin,
  hardDeleteUserByAdmin,
} = require("../services/userService");
const {
  checkLoginLock,
  recordFailedLogin,
  resetLoginAttempts,
} = require("../services/loginAttemptService");

const { response } = require("express");

//admin creates Manager and employee accounts
async function createUserController(req, res) {
  try {
    const { name, email, password, role, managerIds = [] } = req.body;

    if (!["MANAGER", "EMPLOYEE"].includes(role)) {
      return res.status(400).json({
        success: false,
        message: "Invalid user role",
      });
    }

    const user = await registerUser(name, email, password, role, managerIds);

    return res.status(201).json({
      success: true,
      message: "User created successfully",
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
      },
    });
  } catch (error) {
    return res.status(400).json({
      success: false,
      message: error.message,
    });
  }
}

//controller to show all the user's detail to the admin
async function getAllUsersController(req, res) {
  try {
    const users = await getAllUsers();
    const usersWithLoginStatus = await Promise.all(
      users.map(async (user) => {
        const role = String(user.role).trim().toUpperCase();
        if (role !== "EMPLOYEE") {
          return {
            ...user,
            loginStatus: "Active",
          };
        }

        const lockStatus = await checkLoginLock(user.email, role);
        return {
          ...user,
          loginStatus: lockStatus.isLocked ? "Locked" : "Active",
        };
      }),
    );

    return res.status(200).json({
      success: true,
      users: usersWithLoginStatus,
    });
  } catch (error) {
    console.error("Error in getting users:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to fetch users",
    });
  }
}

//getDeletedUsersController
async function getDeletedUsersController(req, res) {
  try {
    const users = await getDeletedUsers();

    return res.status(200).json({
      success: true,
      users,
    });
  } catch (error) {
    console.error("Error in getting deleted users:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to fetch deleted users",
    });
  }
}

// controller to restore the soft deleted data
async function restoreUserByAdminController(req, res) {
  try {
    const { userId } = req.params;

    console.log("Received userId:", userId);

    const user = await restoreUserByAdmin(userId);

    return res.status(200).json({
      success: true,
      message: "User restored successfully",
      user,
    });
  } catch (error) {
    console.error("Error in restoring user:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to restore user",
    });
  }
}

// adding permanent delete by the admin
async function hardDeleteUserByAdminController(req, res) {
  try {
    const { userId } = req.params;

    const user = await hardDeleteUserByAdmin(userId);

    return res.status(200).json({
      success: true,
      message: "User is now permanently deleted",
      user,
    });
  } catch (error) {
    console.error("Error in permanently deleting user:", error);

    if (error.message === "User not found.") {
      return res.status(404).json({
        success: false,
        message: error.message,
      });
    }

    if (
      error.message === "User must be soft-deleted first." ||
      error.message.includes("associated projects")
    ) {
      return res.status(409).json({
        success: false,
        message: error.message,
      });
    }

    return res.status(500).json({
      success: false,
      message: "Failed to permanently delete user",
    });
  }
}

async function getUserByIdController(req, res) {
  try {
    const user = await getUserById(req.params.id);

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "User not found",
      });
    }

    return res.status(200).json({
      success: true,
      user,
    });
  } catch (error) {
    console.error("Error fetching user:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to fetch user",
    });
  }
}

//controller to fetch the user detail by id, by the admin
async function getUserDetailsController(req, res) {
  try {
    const { id } = req.params;

    const user = await getUserDetails(id);

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "User not found",
      });
    }

    if (user.role === "EMPLOYEE") {
      const lockStatus = await checkLoginLock(user.email, user.role);
      user.loginStatus = lockStatus.isLocked ? "Locked" : "Active";
    }

    return res.status(200).json({
      success: true,
      user,
    });
  } catch (error) {
    console.error("Error in getting the user's details", error);

    return res.status(505).json({
      success: false,
      message: "Failed to fetch user details",
    });
  }
}

//controller to update the user's details by the admin
async function updateUserDetailbyAdminController(req, res) {
  try {
    const { id } = req.params;
    const { name, email, role, managerIds = [], employeeIds = [] } = req.body;

    if (!name || !email || !role) {
      return res.status(400).json({
        success: false,
        message: "Name, email and role are required",
      });
    }

    if (!["MANAGER", "EMPLOYEE"].includes(role)) {
      return res.status(400).json({
        success: false,
        message: "Invalid user role",
      });
    }

    const user = await updateUserbyAdmin(
      id,
      name.trim(),
      email.trim(),
      role,
      managerIds,
      employeeIds,
    );

    return res.status(200).json({
      success: true,
      message: "User updated successfully",
      user,
    });
  } catch (error) {
    console.error("Update user error:", error);

    if (error.message === "Email is already registered") {
      return res.status(409).json({
        success: false,
        message: error.message,
      });
    }

    if (
      error.message === "At least one manager must be assigned." ||
      error.message === "One or more invalid Manager IDs."
    ) {
      return res.status(400).json({
        success: false,
        message: error.message,
      });
    }

    if (error.code === "P2025") {
      return res.status(404).json({
        success: false,
        message: "User not found",
      });
    }

    if (error.code === "P2002") {
      return res.status(409).json({
        success: false,
        message: "Email is already registered",
      });
    }
    if (error.message === "Email is already registered") {
      return res.status(409).json({
        success: false,
        message: error.message,
      });
    }

    if (
      error.message === "At least one manager must be assigned." ||
      error.message === "One or more invalid Manager IDs."
    ) {
      return res.status(400).json({
        success: false,
        message: error.message,
      });
    }

    return res.status(500).json({
      success: false,
      message: "Failed to update user",
    });
  }
}

//controller to delete user by the admin
async function deleteUserController(req, res) {
  try {
    const { id } = req.params;

    // Prevent Admin from deleting their own account
    if (id === req.userId) {
      return res.status(400).json({
        success: false,
        message: "You cannot delete your own account.",
      });
    }

    const user = await deleteUserByAdmin(id);

    return res.status(200).json({
      success: true,
      message: "User deleted successfully",
      user,
    });
  } catch (error) {
    console.error("Delete user error:", error);

    if (error.code === "P2025") {
      return res.status(404).json({
        success: false,
        message: "User not found",
      });
    }

    if (error.message.includes("associated projects")) {
      return res.status(409).json({
        success: false,
        message: error.message,
      });
    }

    return res.status(500).json({
      success: false,
      message: "Failed to delete user",
    });
  }
}

//defining the generatorJWT function
function generateJWT(user) {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    throw new Error("JWT_SECRET is not configured.");
  }
  return jwt.sign({ userId: user.id, role: user.role }, secret, {
    expiresIn: "1h",
  });
}

// Login controller

// async function login(req, res) {
//   const { email, password } = req.body;

//   try {
//     const user = await loginUser(email, password);

//     if (!process.env.JWT_SECRET) {
//       throw new Error("JWT_SECRET is not configured.");
//     }

//     const token = generateJWT(user);

//     res.cookie("token", token, {
//       httpOnly: true,
//       secure: process.env.NODE_ENV === "production",
//       sameSite: "strict",
//       maxAge: 3600000,
//     });

//     return res.status(200).json({
//       success: true,
//       message: "Logged in successfully",
//       user: {
//         id: user.id,
//         name: user.name,
//         email: user.email,
//         role: user.role,
//       },
//     });
//   } catch (error) {
//     console.error("Login error:", error);

//     if (error.message === "Email and password are required.") {
//       return res.status(400).json({
//         message: error.message,
//       });
//     }

//     if (error.message === "Invalid credentials.") {
//       return res.status(401).json({
//         message: error.message,
//       });
//     }

//     return res.status(500).json({
//       message: "Internal server error",
//     });
//   }
// }

//Login Controller

async function login(req, res) {
  const { email, password } = req.body;

  if (!email || !password) {
    return res.status(400).json({
      message: "Email and password are required.",
    });
  }

  try {
    const normalizedEmail = email.trim().toLowerCase();

    let existingUser = await prisma.user.findUnique({
      where: { email: normalizedEmail },
      select: {
        role: true,
        deletedAt: true,
      },
    });

    if (!existingUser && typeof prisma.user.findFirst === "function") {
      existingUser = await prisma.user.findFirst({
        where: {
          email: {
            equals: normalizedEmail,
            mode: "insensitive",
          },
        },
        select: {
          role: true,
          deletedAt: true,
        },
      });
    }

    const role =
      existingUser && !existingUser.deletedAt
        ? String(existingUser.role).trim().toUpperCase()
        : null;

    // 1. Check whether this account is locked
    const lockStatus = await checkLoginLock(normalizedEmail, role);

    // if (lockStatus.isLocked) {
    //   return res.status(429).json({
    //     message: "Too many failed login attempts. Please try again later.",
    //     remainingTime: lockStatus.remainingTime,
    //   });
    // }

    if (lockStatus.isLocked) {
      // employee lock requires manual admin unlock
      if (lockStatus.remainingTime === null) {
        return res.status(423).json({
          message:
            "Your account is locked. Please contact your administrator to unlock it.",
        });
      }

      // admin and manager locks expire automatically
      return res.status(429).json({
        message: "Too many failed login attempts. Please try again later.",
        remainingTime: lockStatus.remainingTime,
      });
    }

    let user;

    try {
      // 2. Validate credentials
      user = await loginUser(normalizedEmail, password);
    } catch (error) {
      if (error.message === "Invalid credentials.") {
        // record failed attempt based on the user's role
        const result = await recordFailedLogin(normalizedEmail, role);
        if (result.locked) {
          if (role === "EMPLOYEE") {
            return res.status(423).json({
              message:
                "Your account is locked. Please contact your administrator.",
            });
          }

          return res.status(429).json({
            message:
              "Too many failed login attempts. Account locked for 10 minutes.",
          });
        }

        return res.status(401).json({
          message: "Invalid credentials.",
          remainingAttempts: 3 - result.attempts,
        });
      }

      throw error;
    }

    // 4. Reset attempts after successful login
    await resetLoginAttempts(normalizedEmail);

    if (!process.env.JWT_SECRET) {
      throw new Error("JWT_SECRET is not configured.");
    }

    const token = generateJWT(user);

    res.cookie("token", token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "strict",
      maxAge: 3600000,
    });

    return res.status(200).json({
      success: true,
      message: "Logged in successfully",
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
      },
    });
  } catch (error) {
    console.error("Login error:", error);

    return res.status(500).json({
      message: "Login service unavailable. Please try again later.",
    });
  }
}

async function currentUser(req, res) {
  try {
    const user = await getUserById(req.userId);

    if (!user) {
      return res.status(404).json({
        message: "User not found.",
      });
    }

    return res.status(200).json({ user });
  } catch (error) {
    console.error("Current user lookup error:", error);
    return res.status(500).json({
      message: "Internal server error.",
    });
  }
}

// applying log out controller function if user have the token

function logout(req, res) {
  res.clearCookie("token", {
    httpOnly: true,
    sameSite: "strict",
  });

  return res.status(200).json({
    success: true,
    message: "Logged out successfully",
  });
}

//controller to unlock employee account by the admin
async function unlockEmployeeAccount(req, res) {
  try {
    const { userId } = req.params;

    const employee = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        role: true,
      },
    });

    if (!employee) {
      return res.status(404).json({
        message: "User not found.",
      });
    }

    if (employee.role !== "EMPLOYEE") {
      return res.status(400).json({
        message: "Only employee accounts can be unlocked.",
      });
    }

    await resetLoginAttempts(employee.email);

    return res.status(200).json({
      success: true,
      message: "Employee account unlocked successfully.",
    });
  } catch (error) {
    console.error("Unlock employee error:", error);

    return res.status(500).json({
      message: "Unable to unlock employee account.",
    });
  }
}

module.exports = {
  login,
  currentUser,
  logout,
  unlockEmployeeAccount,
  createUserController,
  getAllUsersController,
  getDeletedUsersController,
  restoreUserByAdminController,
  getUserByIdController,
  getUserDetailsController,
  updateUserDetailbyAdminController,
  deleteUserController,
  hardDeleteUserByAdminController,
};
