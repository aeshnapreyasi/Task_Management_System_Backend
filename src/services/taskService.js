const { PrismaClient } = require("@prisma/client");

const prisma = new PrismaClient();

//creating a task for an existing project
async function createTask(
  projectId,
  employeeId,
  title,
  description,
  priority,
  dueDate,
) {
  // 1. Find the project and check its employee assignments
  const project = await prisma.project.findUnique({
    where: { id: projectId },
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
  // 2. Ensure the selected employee belongs to this project
  const isAssigned = project.assignments.some(
    (assignment) => assignment.userId === employeeId,
  );

  console.log("Task projectId:", projectId);
  console.log("Task employeeId:", employeeId);
  console.log("Project assignments:", project.assignments);

  if (!isAssigned) {
    throw new Error("Employee is not assigned to this project");
  }

  // 3. Save the task against the selected employee
  return prisma.task.create({
    data: {
      userId: employeeId,
      projectId: project.id,
      title,
      description: description || null,
      priority: priority || "MEDIUM",
      dueDate: dueDate ? new Date(dueDate) : null,
    },
  });
}

//fetching tasks based on the user's role
async function getTasks(userId, userRole, projectId) {
  const whereCondition = {
    ...(userRole === "MANAGER"
      ? { project: { is: { createdById: userId } } }
      : { userId }),
    ...(projectId ? { projectId } : {}),
  };

  return prisma.task.findMany({
    where: whereCondition,

    //Include the project name with each task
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
        },
      },
    },

    //show newest tasks first
    orderBy: {
      createdAt: "desc",
    },
  });
}

//getting one specefic task using its ID
async function getTaskById(taskId, userId, userRole) {
  // finding the task by ID
  const task = await prisma.task.findUnique({
    where: {
      id: taskId,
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
          createdById: true,
        },
      },
    },
  });

  //return null if the task does not exist
  if (!task) {
    return null;
  }

  const { project, ...taskDetails } = task;

  // Managers can only access tasks from projects they created.
  if (userRole === "MANAGER" && project.createdById !== userId) {
    return null;
  }

  // Employees can only view tasks assigned to them.
  if (userRole !== "MANAGER" && task.userId !== userId) {
    return null;
  }

  //Managers can view any task, employees can view their own task
  return taskDetails;
}

// updating task
async function updateTaskById(taskId, data) {
  const { userId, ...taskFields } = data;

  if (userId !== undefined) {
    const task = await prisma.task.findUnique({
      where: { id: taskId },
      select: { projectId: true },
    });

    if (!task) {
      return null;
    }

    const assignment = await prisma.projectAssignment.findUnique({
      where: {
        projectId_userId: {
          projectId: task.projectId,
          userId,
        },
      },
      select: {
        user: {
          select: { role: true },
        },
      },
    });

    if (!assignment || assignment.user.role !== "EMPLOYEE") {
      throw new Error("Employee is not assigned to this project");
    }
  }

  return prisma.task.update({
    where: { id: taskId },
    data: {
      ...taskFields,
      ...(userId !== undefined ? { userId } : {}),
    },
  });
}

//giving the functionality to employee to update their status as todo, inprogress or completed
async function updateTaskStatus(taskId, userId, status) {
  // Finding the task and verifying it belongs to this employee
  const task = await prisma.task.findFirst({
    where: {
      id: taskId,
      userId: userId,
    },
    include: {
      project: {
        select: {
          createdById: true,
        },
      },
    },
  });

  // Stop if the task doesn't exist or isn't assigned to this employee
  if (!task) {
    return null;
  }

  // Updating status and completion timestamp
  return prisma.task.update({
    where: { id: taskId },
    data: {
      status: status,
      completedAt: status === "COMPLETED" ? new Date() : null,
    },
    include: {
      project: {
        select: {
          createdById: true,
        },
      },
    },
  });
}

async function deleteTaskById(taskId) {
  // deleting the task whose ID matches the given ID
  return prisma.task.delete({
    where: { id: taskId },
  });
}

async function getTaskCountByProject(userId, userRole) {
  const projectCondition =
    userRole === "MANAGER"
      ? { createdById: userId }
      : { assignments: { some: { userId } } };

  const taskCounts = await prisma.task.groupBy({
    by: ["projectId", "status"],
    where: {
      project: projectCondition,
    },
    _count: {
      _all: true,
    },
  });

  const counts = {};

  for (task of taskCounts) {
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
};
