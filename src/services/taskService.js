const { PrismaClient } = require("@prisma/client");

const prisma = new PrismaClient();

async function syncProjectStatus(tx, projectId) {
  const taskStatusCounts = await tx.task.groupBy({
    by: ["status"],
    where: { projectId },
    _count: { _all: true },
  });

  const totalTasks = taskStatusCounts.reduce(
    (total, item) => total + item._count._all,
    0,
  );
  const completedTasks =
    taskStatusCounts.find((item) => item.status === "COMPLETED")?._count
      ._all || 0;
  const inProgressTasks =
    taskStatusCounts.find((item) => item.status === "IN_PROGRESS")?._count
      ._all || 0;
  const onHoldTasks =
    taskStatusCounts.find((item) => item.status === "ON_HOLD")?._count
      ._all || 0;

  const status =
    totalTasks > 0 && completedTasks === totalTasks
      ? "COMPLETED"
      : completedTasks > 0 || inProgressTasks > 0 || onHoldTasks > 0
        ? "ACTIVE"
        : "PLANNED";

  await tx.project.update({
    where: { id: projectId },
    data: { status },
  });
}

//creating a task for an existing project
async function createTask(
  projectId,
  employeeId,
  title,
  description,
  priority,
  dueDate,
) {
  return prisma.$transaction(async (tx) => {
    // 1. Find the project and check its employee assignments
    const project = await tx.project.findFirst({
      where: { id: projectId, deletedAt: null },
      select: {
        id: true,
        assignments: {
          select: {
            userId: true,
          },
        },
      },
    });

    if (!project) {
      throw new Error("Project not found");
    }

    //2. verify whether the employee is active before assigning the task
    const employee = await tx.user.findFirst({
      where: {
        id: employeeId,
        role: "EMPLOYEE",
        deletedAt: null,
      },
    });

    if (!employee) {
      throw new Error("Employee is not active or does not exist");
    }

    // 3. Ensure the selected employee belongs to this project
    const isAssigned = project.assignments.some(
      (assignment) => assignment.userId === employeeId,
    );

    if (!isAssigned) {
      throw new Error("Employee is not assigned to this project");
    }

    const task = await tx.task.create({
      data: {
        userId: employeeId,
        projectId: project.id,
        title,
        description: description || null,
        priority: priority || "MEDIUM",
        dueDate: dueDate ? new Date(dueDate) : null,
      },
    });

    await syncProjectStatus(tx, project.id);
    return task;
  });
}

//fetching tasks based on the user's role
async function getTasks(
  userId,
  userRole,
  projectId,
  search,
  sortBy,
  page,
  limit,
  overdue,
  status,
) {
  const whereCondition = {
    ...(userRole === "ADMIN"
      ? { project: { is: { deletedAt: null } } }
      : userRole === "MANAGER"
        ? { project: { is: { managerId: userId, deletedAt: null } } }
        : { userId, project: { is: { deletedAt: null } } }),

    ...(projectId ? { projectId } : {}),
  };
  if (search) {
    whereCondition.title = {
      contains: search, // find the project names containing the search text
      mode: "insensitive", //make the searching case in-sensitive
    };
  }
  if (status) {
    whereCondition.status = status;
  }
  let orderBy = [{ createdAt: "desc" }, { id: "asc" }];

  if (sortBy === "oldest") {
    orderBy = [{ createdAt: "asc" }, { id: "asc" }];
  } else if (sortBy === "dueDate") {
    orderBy = [{ dueDate: "asc" }, { id: "asc" }];
  } else if (sortBy === "priority") {
    orderBy = [{ priority: "desc" }, { id: "asc" }];
  } else if (sortBy === "title") {
    orderBy = [{ title: "asc" }, { id: "asc" }];
  }

  if (overdue === "true") {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    whereCondition.dueDate = {
      lt: today,
    };

    whereCondition.status = {
      ...(status ? { equals: status } : {}),
      not: "COMPLETED",
    };
  }

  // console.log("User ID:", userId);
  // console.log("User Role:", userRole);
  // console.log("Project ID:", projectId);
  // console.log("Where Condition:", JSON.stringify(whereCondition, null, 2));

  const skip = (page - 1) * limit;
  const [tasks, totalTasks] = await Promise.all([
    prisma.task.findMany({
      where: whereCondition,
      include: {
        user: {
          select: {
            name: true,
            email: true,
          },
        },
        completedBy: {
          select: {
            id: true,
            name: true,
          },
        },
        project: {
          select: {
            id: true,
            name: true,
          },
        },
      },
      orderBy,
      skip,
      take: limit,
    }),

    prisma.task.count({
      where: whereCondition,
    }),
  ]);
  return {
    tasks,
    totalTasks,
  };
}

//getting one specefic task using its ID
async function getTaskById(taskId, userId, userRole) {
  // finding the task by ID
  const task = await prisma.task.findFirst({
    where: {
      id: taskId,
      project: { is: { deletedAt: null } },
    },

    // Include project details with the task
    include: {
      user: {
        select: {
          name: true,
          email: true,
        },
      },
      project: {
        select: {
          id: true,
          name: true,
          managerId: true,
        },
      },
    },
  });

  //return null if the task does not exist
  if (!task) {
    return null;
  }

  const { project, ...taskDetails } = task;

  // Managers can only access tasks from projects assigned to them.
  if (userRole === "MANAGER" && project.managerId !== userId) {
    return null;
  }

  // Employees can only view tasks assigned to them.
  if (userRole === "EMPLOYEE" && task.userId !== userId) {
    return null;
  }

  // Admins can view any task; managers are project-scoped and employees see assigned tasks.
  return taskDetails;
}

// updating task
async function updateTaskById(taskId, data) {
  const { userId, ...taskFields } = data;

  return prisma.$transaction(async (tx) => {
    const task = await tx.task.findFirst({
      where: {
        id: taskId,
        project: { is: { deletedAt: null } },
      },
      select: { projectId: true },
    });

    if (!task) {
      return null;
    }

    const targetProjectId = taskFields.projectId || task.projectId;

    if (userId !== undefined) {
      const assignment = await tx.projectAssignment.findFirst({
        where: {
          projectId: targetProjectId,
          userId,
          user: {
            is: {
              role: "EMPLOYEE",
              deletedAt: null,
            },
          },
        },
      });

      if (!assignment) {
        throw new Error(
          "Employee is not active or not assigned to this project",
        );
      }
    }

    const updatedTask = await tx.task.update({
      where: { id: taskId },
      data: {
        ...taskFields,
        ...(userId !== undefined ? { userId } : {}),
      },
    });

    const affectedProjectIds = new Set([task.projectId, updatedTask.projectId]);
    for (const projectId of affectedProjectIds) {
      await syncProjectStatus(tx, projectId);
    }

    return updatedTask;
  });
}

//giving the functionality to employee to update their status as todo, inprogress or completed

async function updateTaskStatus(taskId, userId, userRole, status) {
  return prisma.$transaction(async (tx) => {
    // Set task access conditions according to the logged-in user's role
    const where =
      userRole === "ADMIN"
        ? { id: taskId, project: { is: { deletedAt: null } } }
        : userRole === "MANAGER"
          ? {
              id: taskId,
              project: { is: { managerId: userId, deletedAt: null } },
            }
          : { id: taskId, userId, project: { is: { deletedAt: null } } };

    // Find the task only if the user has permission
    const task = await tx.task.findFirst({
      where,
      include: {
        project: {
          select: {
            createdById: true,
            managerId: true,
          },
        },
      },
    });

    if (!task) {
      return null;
    }

    // Fetch Employee details only when an Employee completes the task
    let employee = null;

    if (userRole === "EMPLOYEE" && status === "COMPLETED") {
      employee = await tx.user.findFirst({
        where: {
          id: userId,
          role: "EMPLOYEE",
          deletedAt: null,
        },
        select: {
          id: true,
          name: true,
        },
      });

      if (!employee) {
        throw new Error("Active Employee not found");
      }
    }

    // Update task status and completion history
    const updatedTask = await tx.task.update({
      where: { id: taskId },
      data: {
        status,

        completedAt: status === "COMPLETED" ? new Date() : null,

        completedById: employee ? employee.id : null,
        completedByName: employee ? employee.name : null,
      },
      include: {
        project: {
          select: {
            createdById: true,
            managerId: true,
          },
        },
      },
    });

    await syncProjectStatus(tx, task.projectId);
    return updatedTask;
  });
}

async function addGeneralRemark(taskId, userId, userRole, remark) {
  return prisma.$transaction(async (tx) => {
    if (!["ADMIN", "MANAGER", "EMPLOYEE"].includes(userRole)) {
      return null;
    }

    if (typeof remark !== "string" || remark.trim().length === 0) {
      throw new Error("Remark is required");
    }

    const where =
      userRole === "ADMIN"
        ? { id: taskId, project: { is: { deletedAt: null } } }
        : userRole === "MANAGER"
          ? {
              id: taskId,
              project: { is: { managerId: userId, deletedAt: null } },
            }
          : {
              id: taskId,
              userId,
              project: { is: { deletedAt: null } },
            };

    const task = await tx.task.findFirst({
      where,
      select: { id: true },
    });

    if (!task) {
      return null;
    }

    return tx.taskUpdate.create({
      data: {
        taskId,
        createdById: userId,
        type: "GENERAL",
        remark: remark.trim(),
      },
    });
  });
}

async function putTaskOnHold(taskId, userId, userRole, reason) {
  return prisma.$transaction(async (tx) => {
    if (!["ADMIN", "MANAGER", "EMPLOYEE"].includes(userRole)) {
      return null;
    }

    if (typeof reason !== "string" || reason.trim().length === 0) {
      throw new Error("Hold reason is required");
    }

    const where =
      userRole === "ADMIN"
        ? { id: taskId, project: { is: { deletedAt: null } } }
        : userRole === "MANAGER"
          ? {
              id: taskId,
              project: { is: { managerId: userId, deletedAt: null } },
            }
          : {
              id: taskId,
              userId,
              project: { is: { deletedAt: null } },
            };

    const task = await tx.task.findFirst({
      where,
      select: { id: true, projectId: true, status: true },
    });

    if (!task) {
      return null;
    }

    if (task.status === "COMPLETED") {
      throw new Error("Completed task cannot be put on hold");
    }
    if (task.status === "ON_HOLD") {
      throw new Error("Task is already on hold.");
    }

    const updatedTask = await tx.task.update({
      where: { id: taskId },
      data: { status: "ON_HOLD" },
    });

    await tx.taskUpdate.create({
      data: {
        taskId,
        createdById: userId,
        type: "ON_HOLD",
        remark: reason.trim(),
      },
    });

    await syncProjectStatus(tx, task.projectId);
    return updatedTask;
  });
}

async function getTaskUpdates(taskId, userId, userRole) {
  if (!["ADMIN", "MANAGER", "EMPLOYEE"].includes(userRole)) {
    return null;
  }

  const where =
    userRole === "ADMIN"
      ? { id: taskId, project: { is: { deletedAt: null } } }
      : userRole === "MANAGER"
        ? {
            id: taskId,
            project: { is: { managerId: userId, deletedAt: null } },
          }
        : {
            id: taskId,
            userId,
            project: { is: { deletedAt: null } },
          };

  const task = await prisma.task.findFirst({
    where,
    select: { id: true },
  });

  if (!task) {
    return null;
  }

  return prisma.taskUpdate.findMany({
    where: {
      taskId,
      type: { in: ["GENERAL", "ON_HOLD"] },
    },
    include: {
      createdBy: {
        select: {
          id: true,
          name: true,
          role: true,
        },
      },
    },
    orderBy: { createdAt: "desc" },
  });
}

async function deleteTaskById(taskId) {
  return prisma.$transaction(async (tx) => {
    const deletedTask = await tx.task.delete({
      where: { id: taskId },
      include: {
        project: {
          select: {
            managerId: true,
          },
        },
      },
    });

    await syncProjectStatus(tx, deletedTask.projectId);
    return deletedTask;
  });
}

async function getTaskCountByProject(userId, userRole) {
  const whereCondition =
    userRole === "ADMIN"
      ? { project: { is: { deletedAt: null } } }
      : {
          project:
            userRole === "MANAGER"
              ? { managerId: userId, deletedAt: null }
              : { assignments: { some: { userId } }, deletedAt: null },
        };

  const taskCounts = await prisma.task.groupBy({
    by: ["projectId", "status"],
    where: whereCondition,
    _count: {
      _all: true,
    },
  });

  const counts = {};

  for (const task of taskCounts) {
    if (!counts[task.projectId]) {
      counts[task.projectId] = {
        total: 0,
        completed: 0,
      };
    }

    counts[task.projectId].total += task._count._all;

    if (task.status === "COMPLETED") {
      counts[task.projectId].completed += task._count._all;
    }
  }
  return counts;
}

module.exports = {
  createTask,
  getTasks,
  getTaskById,
  updateTaskById,
  deleteTaskById,
  updateTaskStatus,
  getTaskCountByProject,
  addGeneralRemark,
  putTaskOnHold,
  getTaskUpdates,
};
