const { PrismaClient } = require("@prisma/client");

const prisma = new PrismaClient();

const {
  getCachedData,
  setCachedData,
  deleteCachedData,
  deleteDashboardAnalyticsCache,
} = require("../../utils/cache");

async function invalidateProjectCaches(project) {
  const { managerId, assignments, tasks } = project;

  if (managerId) {
    await deleteCachedData(`project-summary:MANAGER:${managerId}`);
    await deleteCachedData(`task-summary:MANAGER:${managerId}`);
    await deleteDashboardAnalyticsCache("MANAGER", managerId);
  }

  await deleteCachedData("task-summary:ADMIN:global");
  await deleteDashboardAnalyticsCache("ADMIN", "global");

  const employeeIds = new Set([
    ...assignments.map((assignment) => assignment.userId),
    ...tasks.map((task) => task.userId).filter(Boolean),
  ]);

  for (const employeeId of employeeIds) {
    await deleteCachedData(`project-summary:EMPLOYEE:${employeeId}`);
    await deleteCachedData(`task-summary:EMPLOYEE:${employeeId}`);
    await deleteDashboardAnalyticsCache("EMPLOYEE", employeeId);
  }
}

// Fetch projects according to role
async function getUserProjects(userId, userRole, search, sortBy, page, limit) {
  const where = {
    deletedAt: null,
    ...(userRole === "ADMIN"
      ? {}
      : userRole === "MANAGER"
        ? { managerId: userId }
        : {
            assignments: {
              some: { userId },
            },
          }),
  };
  if (search) {
    where.name = {
      contains: search, // find the project names containing the search text
      mode: "insensitive", //make the searching case in-sensitive
    };
  }

  let orderBy = { createdAt: "desc" };

  if (sortBy === "oldest") {
    orderBy = { createdAt: "asc" };
  } else if (sortBy === "name") {
    orderBy = { name: "asc" };
  }

  const skip = (page - 1) * limit;
  const [projects, totalProjects] = await Promise.all([
    prisma.project.findMany({
      where,
      include: {
        manager: {
          select: {
            id: true,
            name: true,
            email: true,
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
        _count: {
          select: { tasks: true },
        },
      },
      orderBy,
      skip,
      take: limit,
    }),

    prisma.project.count({ where }),
  ]);

  return {
    projects,
    totalProjects,
  };
}

//applying the project analytics for the manager
async function getProjectAnalytics(userId, userRole) {
  //applying role based filtering for the manager and employee
  const where = {
    deletedAt: null,
    ...(userRole === "MANAGER"
      ? { createdById: userId }
      : {
          assignments: {
            some: { userId },
          },
        }),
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

// adding isManagerfunction
async function isManager(userId) {
  //verify that the selected user has Manager role
  const manager = await prisma.user.findFirst({
    where: {
      id: userId,
      role: "MANAGER",
    },
    select: { id: true },
  });

  return manager !== null;
}

// Get employees for the manager's dropdown
async function getAllEmployees(managerId) {
  return prisma.user.findMany({
    where: {
      role: "EMPLOYEE",
      managerAssignments: {
        some: {
          managerId: managerId,
        },
      },
    },
    select: {
      id: true,
      name: true,
      email: true,
    },
    orderBy: { name: "asc" },
  });
}

// Create a project assigned to multiple employees
async function createProject(
  userId,
  name,
  description,
  employeeIds = [],
  managerId,
  parsedStartDate,
) {
  const uniqueEmployeeIds = [...new Set(employeeIds)];
  const normalizedName = name.trim();

  // for unique project name
  const existingProject = await prisma.project.findFirst({
    where: {
      name: {
        equals: name.trim(),
        mode: "insensitive", // this will treat the capital and small letters same
      },
    },
    select: {
      id: true,
    },
  });

  if(existingProject) {
    throw new Error("A project with this name already exists!");
  }

  //validate active employees
  const employees = await prisma.user.findMany({
    where: {
      id: { in: uniqueEmployeeIds },
      role: "EMPLOYEE",
      deletedAt: null,
    },
    select: { id: true },
  });

  if (employees.length !== uniqueEmployeeIds.length) {
    throw new Error("One or more selected employees are invalid or inactive");
  }
  //validate assigned manager
  const manager = await prisma.user.findFirst({
    where: {
      id: managerId,
      role: "MANAGER",
      deletedAt: null,
    },
  });

  if (!manager) {
    throw new Error("Selected Manager is invalid or inactive");
  }

  //create the project, connect its creator and assigned manager,
  // and create employee assignments
  const project = await prisma.project.create({
    data: {
      name: normalizedName,
      description,
      startDate: parsedStartDate,

      creator: {
        connect: { id: userId },
      },

      manager: {
        connect: { id: managerId },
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

      manager: {
        select: {
          id: true,
          name: true,
          email: true,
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

  // Invalidate assigned manager's project analytics cache
  await deleteCachedData(`project-summary:MANAGER:${managerId}`);
  await deleteDashboardAnalyticsCache("MANAGER", managerId);

  // Invalidate creator's dashboard analytics cache
  await deleteDashboardAnalyticsCache("ADMIN", "global");
  await deleteDashboardAnalyticsCache("MANAGER", userId);

  // Invalidate analytics cache for assigned employees
  for (const employeeId of uniqueEmployeeIds) {
    await deleteCachedData(`project-summary:EMPLOYEE:${employeeId}`);
    await deleteDashboardAnalyticsCache("EMPLOYEE", employeeId);
  }

  return project;
}

// View a project by ID
async function viewProjectById(projectID, userId, userRole) {
  return prisma.project.findFirst({
    where: {
      id: projectID,
      deletedAt: null,
      ...(userRole === "MANAGER"
        ? {}
        : {
            assignments: {
              some: { userId },
            },
          }),
    },
    include: {
      manager: {
        select: {
          id: true,
          name: true,
          email: true,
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

  if (projectData.managerId !== undefined) {
    updateData.managerId = projectData.managerId;
  }

  //store ids of employees whose analytics need refreshing
  let affectedEmployeeIds = [];
  let affectedManagerIds = [];

  // Perform project update inside a transaction
  const result = await prisma.$transaction(async (tx) => {
    //Validate new Manager if provided
    if (projectData.managerId !== undefined && projectData.managerId !== null) {
      const manager = await tx.user.findFirst({
        where: {
          id: projectData.managerId,
          role: "MANAGER",
          deletedAt: null,
        },
      });

      if (!manager) {
        throw new Error("Selected Manager is invalid or inactive");
      }
    }
    const project = await tx.project.findFirst({
      where: { id: projectID, deletedAt: null },
    });

    if (!project) {
      return { count: 0 };
    }
    //checking duplicate project name during update
    if(projectData.name !== undefined) {
      const normalizedName = projectData.name.trim();

      const existingProject = await tx.project.findFirst({
        where: {
          id: { not: projectID },
          name: {
            equals: normalizedName,
            mode: "insensitive",
          },
        },
        select:{
          id: true,
        },
      });

      if(existingProject) {
        throw new Error("A project with this name already exists.");
      }

      updateData.name = normalizedName;
    }

    affectedManagerIds = [
      ...new Set(
        [project.managerId, projectData.managerId].filter(Boolean),
      ),
    ];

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
          deletedAt: null,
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
    await deleteDashboardAnalyticsCache("ADMIN", "global");

    for (const managerId of affectedManagerIds) {
      await deleteCachedData(`project-summary:MANAGER:${managerId}`);
      await deleteDashboardAnalyticsCache("MANAGER", managerId);
    }

    // Analytics of all affected employees
    for (const employeeId of affectedEmployeeIds) {
      await deleteCachedData(`project-summary:EMPLOYEE:${employeeId}`);
      await deleteDashboardAnalyticsCache("EMPLOYEE", employeeId);
    }
  }

  return result;
}

async function getProjectForLifecycle(projectID) {
  return prisma.project.findUnique({
    where: { id: projectID },
    select: {
      managerId: true,
      deletedAt: true,
      assignments: {
        select: {
          userId: true,
        },
      },
      tasks: {
        select: {
          userId: true,
        },
      },
    },
  });
}

async function softDeleteProjectById(projectID) {
  const project = await getProjectForLifecycle(projectID);

  if (!project || project.deletedAt) {
    return { count: 0 };
  }

  const result = await prisma.project.updateMany({
    where: { id: projectID, deletedAt: null },
    data: { deletedAt: new Date() },
  });

  if (result.count === 1) {
    await invalidateProjectCaches(project);
  }

  return result;
}

async function getDeletedProjects() {
  return prisma.project.findMany({
    where: { deletedAt: { not: null } },
    select: {
      id: true,
      name: true,
      description: true,
      createdAt: true,
      deletedAt: true,
      manager: {
        select: {
          id: true,
          name: true,
        },
      },
      _count: {
        select: {
          tasks: true,
          assignments: true,
        },
      },
    },
    orderBy: { deletedAt: "desc" },
  });
}

async function restoreProjectById(projectID) {
  const project = await getProjectForLifecycle(projectID);

  if (!project || !project.deletedAt) {
    return { count: 0 };
  }

  const result = await prisma.project.updateMany({
    where: { id: projectID, deletedAt: { not: null } },
    data: { deletedAt: null },
  });

  if (result.count === 1) {
    await invalidateProjectCaches(project);
  }

  return result;
}

async function hardDeleteProjectById(projectID) {
  const project = await getProjectForLifecycle(projectID);

  if (!project) {
    return { count: 0 };
  }

  if (!project.deletedAt) {
    throw new Error("Project must be soft-deleted first.");
  }

  const result = await prisma.project.deleteMany({
    where: { id: projectID, deletedAt: { not: null } },
  });

  if (result.count === 1) {
    await invalidateProjectCaches(project);
  }

  return result;
}

module.exports = {
  getUserProjects,
  createProject,
  viewProjectById,
  updateProjectById,
  softDeleteProjectById,
  getDeletedProjects,
  restoreProjectById,
  hardDeleteProjectById,
  isEmployee,
  isManager,
  getAllEmployees,
  getProjectAnalytics,
};
