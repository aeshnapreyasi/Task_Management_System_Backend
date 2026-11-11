const { PrismaClient } = require("@prisma/client");

const prisma = new PrismaClient();

const {
  getCachedData,
  setCachedData,
  deleteCachedData,
  deleteDashboardAnalyticsCache,
} = require("../../utils/cache");

// Fetch projects according to role
async function getUserProjects(userId, userRole) {
  const where =
    userRole === "MANAGER"
      ? { createdById: userId }
      : {
          assignments: {
            some: { userId },
          },
        };

  return prisma.project.findMany({
    where,
    include: {
      assignments: {
        include: {
          user: {
            select: {
              id: true,
              name: true,
              email: true,
            },
          },
        },
      },
      _count: {
        select: { tasks: true },
      },
    },
    orderBy: {
      createdAt: "desc",
    },
  });
}

//applying the project analytics for the manager
async function getProjectAnalytics(userId, userRole) {
  //applying role based filtering for the manager and employee
  const where =
    userRole === "MANAGER"
      ? { createdById: userId }
      : {
          assignments: {
            some: { userId },
          },
        };

  //create a unique  cache key for each user's project analytics
  const cacheKey = `project-summary:${userRole}:${userId}`;

  //check redis before querying the database
  const cachedAnalytics = await getCachedData(cacheKey);

  if (cachedAnalytics) {
    return {
      source: "cache",
      data: cachedAnalytics,
    };
  }

  //fetching the project counts grouped by their status
  const projectCounts = await prisma.project.groupBy({
    by: ["status"],
    where,
    _count: {
      _all: true,
    },
  });

  //preparing the default counts for each status
  const defaultCounts = {
    totalProjects: 0,
    plannedProjects: 0,
    activeProjects: 0,
    completedProjects: 0,
  };

  //add the count of each status to the default counts
  for (const items of projectCounts) {
    defaultCounts.totalProjects += items._count._all;

    if (items.status === "PLANNED") {
      defaultCounts.plannedProjects = items._count._all;
    } else if (items.staus === "ACTIVE") {
      defaultCounts.activeProjects === items._count._all;
    } else if (items.staus === "COMPLETED") {
      defaultCounts.completedProjects = items._count._all;
    }
  }

  //store the calculated anaylytics in Redis
  await setCachedData(cacheKey, defaultCounts);

  //return the analytics
  return {
    source: "database",
    data: defaultCounts,
  };
}

// Check whether a user is an employee
async function isEmployee(userId) {
  const employee = await prisma.user.findFirst({
    where: {
      id: userId,
      role: "EMPLOYEE",
    },
    select: { id: true },
  });

  return employee !== null;
}

// Get employees for the manager's dropdown
async function getAllEmployees() {
  return prisma.user.findMany({
    where: { role: "EMPLOYEE" },
    select: {
      id: true,
      name: true,
      email: true,
    },
    orderBy: { name: "asc" },
  });
}

// Create a project assigned to multiple employees
async function createProject(userId, name, description, employeeIds = []) {
  const uniqueEmployeeIds = [...new Set(employeeIds)];

  //create the project and its employee assignments
  const project = await prisma.project.create({
    data: {
      name,
      description,

      creator: {
        connect: { id: userId },
      },

      assignments: {
        create: uniqueEmployeeIds.map((employeeId) => ({
          user: {
            connect: { id: employeeId },
          },
        })),
      },
    },
    include: {
      creator: {
        select: {
          id: true,
          name: true,
        },
      },

      assignments: {
        include: {
          user: {
            select: {
              id: true,
              name: true,
              email: true,
            },
          },
        },
      },
    },
  });

  //Invalidate manager's project analytics cache
  await deleteCachedData(`project-summary:MANAGER:${userId}`);

  //invalidate analytics cache for assigned employees
  for (const employeeId of uniqueEmployeeIds) {
    await deleteCachedData(`project-summary:EMPLOYEE:${employeeId}`);
    await deleteDashboardAnalyticsCache("EMPLOYEE", employeeId);
  }
  await deleteDashboardAnalyticsCache("MANAGER", userId);
  return project;
}

// View a project by ID
async function viewProjectById(projectID, userId, userRole) {
  return prisma.project.findFirst({
    where: {
      id: projectID,
      ...(userRole === "MANAGER"
        ? {}
        : {
            assignments: {
              some: { userId },
            },
          }),
    },
    include: {
      assignments: {
        include: {
          user: {
            select: {
              id: true,
              name: true,
              email: true,
            },
          },
        },
      },
      tasks: true,
    },
  });
}

// Update project details
async function updateProjectById(projectID, userId, data) {
  const { employeeIds, ...projectData } = data;

  const updateData = {};

  if (projectData.name !== undefined) {
    updateData.name = projectData.name;
  }

  if (projectData.description !== undefined) {
    updateData.description = projectData.description;
  }

  // Update project status if provided
  if (projectData.status !== undefined) {
    updateData.status = projectData.status;
  }

  //store ids of employees whose analytics need refreshing
  let affectedEmployeeIds = [];

  // Perform project update inside a transaction
  const result = await prisma.$transaction(async (tx) => {
    const project = await tx.project.findUnique({
      where: { id: projectID },
    });

    if (!project) {
      return { count: 0 };
    }

    const previousAssignments = await tx.projectAssignment.findMany({
      where: { projectId: projectID },
      select: { userId: true },
    });
    const previousEmployeeIds = previousAssignments.map(
      (assignment) => assignment.userId,
    );
    affectedEmployeeIds = previousEmployeeIds;

    await tx.project.update({
      where: { id: projectID },
      data: updateData,
    });

    // Update employee assignments if provided
    if (employeeIds !== undefined) {
      const uniqueEmployeeIds = [...new Set(employeeIds)];

      //validate selected employees
      const employees = await tx.user.findMany({
        where: {
          id: { in: uniqueEmployeeIds },
          role: "EMPLOYEE",
        },
        select: { id: true },
      });

      if (employees.length !== uniqueEmployeeIds.length) {
        throw new Error("One or more selected employees are invalid");
      }

      // Collect both old and new employee IDs
      affectedEmployeeIds = [
        ...new Set([...previousEmployeeIds, ...uniqueEmployeeIds]),
      ];

      //remove old assignxments
      await tx.projectAssignment.deleteMany({
        where: { projectId: projectID },
      });

      //create new assignments
      if (uniqueEmployeeIds.length > 0) {
        await tx.projectAssignment.createMany({
          data: uniqueEmployeeIds.map((employeeId) => ({
            projectId: projectID,
            userId: employeeId,
          })),
        });
      }
    }

    return { count: 1 };
  });

  // Invalidate manager's project analytics cache after successful update
  if (result.count === 1) {
    await deleteCachedData(`project-summary:MANAGER:${userId}`);
    await deleteDashboardAnalyticsCache("MANAGER", userId);

    // Analytics of all affected employees
    for (const employeeId of affectedEmployeeIds) {
      await deleteCachedData(`project-summary:EMPLOYEE:${employeeId}`);
      await deleteDashboardAnalyticsCache("EMPLOYEE", employeeId);
    }
  }

  return result;
}

// Delete a project by ID
async function deleteProjectById(projectID) {
  // Find the project and its assigned employees before deletion
  const project = await prisma.project.findUnique({
    where: { id: projectID },
    select: {
      createdById: true,
      assignments: {
        select: {
          userId: true,
        },
      },
    },
  });

  // Return if project doesn't exist
  if (!project) {
    return { count: 0 };
  }

  // Delete the project
  const result = await prisma.project.deleteMany({
    where: { id: projectID },
  });

  // Invalidate Manager's project analytics cache
  if (result.count === 1) {
    await deleteCachedData(
      `project-summary:MANAGER:${project.createdById}`
    );
    await deleteDashboardAnalyticsCache("MANAGER", project.createdById);

    // Invalidate analytics cache for assigned employees
    for (const assignment of project.assignments) {
      await deleteCachedData(
        `project-summary:EMPLOYEE:${assignment.userId}`
      );
      await deleteDashboardAnalyticsCache("EMPLOYEE", assignment.userId);
    }
  }

  return result;
}

module.exports = {
  getUserProjects,
  createProject,
  viewProjectById,
  updateProjectById,
  deleteProjectById,
  isEmployee,
  getAllEmployees,
  getProjectAnalytics,
};
