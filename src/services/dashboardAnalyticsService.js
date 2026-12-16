const { PrismaClient } = require("@prisma/client");
const {
  getCachedData,
  setCachedData,
} = require("../../utils/cache");

const prisma = new PrismaClient();
const ANALYTICS_WINDOW_DAYS = 30;

function getProjectScope(userId, userRole) {
  if (userRole === "ADMIN"){
    return { deletedAt: null }; //showing active projects to the admin
  }
  return userRole === "MANAGER"
    ? { managerId: userId, deletedAt: null }
    : { assignments: { some: { userId } }, deletedAt: null };
}

function getTaskScope(userId, userRole) {
  if ( userRole === "ADMIN") {
    return { project: { is: { deletedAt: null } } };
  }
  return userRole === "MANAGER"
    ? { project: { is: { managerId: userId, deletedAt: null } } }
    : { userId, project: { is: { deletedAt: null } } };
}

function createDailyBuckets() {
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);

  const startDate = new Date(today);
  startDate.setUTCDate(startDate.getUTCDate() - (ANALYTICS_WINDOW_DAYS - 1));

  const buckets = new Map();
  for (let day = 0; day < ANALYTICS_WINDOW_DAYS; day += 1) {
    const date = new Date(startDate);
    date.setUTCDate(startDate.getUTCDate() + day);
    const key = date.toISOString().slice(0, 10);
    buckets.set(key, {
      date: key,
      completed: 0,
      pending: 0,
      inProgress: 0,
    });
  }

  return { buckets, startDate };
}

async function getDashboardAnalytics(userId, userRole) {
  const cacheUserId = userRole === "ADMIN" ? "global" : userId;
  const cacheKey = `dashboard-analytics:v3:${userRole}:${cacheUserId}`;
  const cachedAnalytics = await getCachedData(cacheKey);

  if (cachedAnalytics !== null) {
    return { source: "cache", data: cachedAnalytics };
  }

  const projectWhere = getProjectScope(userId, userRole);
  const taskWhere = getTaskScope(userId, userRole);
  const { buckets, startDate } = createDailyBuckets();
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);

  const [
    totalProjects,
    projects,
    taskGroups,
    overdueTasks,
    recentTasks,
  ] = await Promise.all([
    prisma.project.count({ where: projectWhere }),
    prisma.project.findMany({
      where: projectWhere,
      select: {
        id: true,
        name: true,
        status: true,
        createdAt: true,
        creator: {
          select: {
            id: true,
            name: true,
          },
        },
      },
      orderBy: { createdAt: "desc" },
      take: 5,
    }),
    prisma.task.groupBy({
      by: ["projectId", "status"],
      where: taskWhere,
      _count: { _all: true },
    }),
    prisma.task.count({
      where: {
        ...taskWhere,
        dueDate: { lt: startOfToday },
        status: { not: "COMPLETED" },
      },
    }),
    prisma.task.findMany({
      where: {
        ...taskWhere,
        createdAt: { gte: startDate },
      },
      select: {
        createdAt: true,
        status: true,
      },
    }),
  ]);

  const counts = {
    totalTasks: 0,
    completedTasks: 0,
    inProgressTasks: 0,
    pendingTasks: 0,
    overdueTasks,
  };
  const projectCounts = new Map();

  for (const group of taskGroups) {
    const count = group._count._all;
    counts.totalTasks += count;

    if (group.status === "COMPLETED") {
      counts.completedTasks += count;
    } else if (group.status === "IN_PROGRESS") {
      counts.inProgressTasks += count;
    } else {
      counts.pendingTasks += count;
    }

    const projectCount = projectCounts.get(group.projectId) || {
      totalTasks: 0,
      completedTasks: 0,
    };
    projectCount.totalTasks += count;
    if (group.status === "COMPLETED") {
      projectCount.completedTasks += count;
    }
    projectCounts.set(group.projectId, projectCount);
  }

  for (const task of recentTasks) {
    const date = task.createdAt.toISOString().slice(0, 10);
    const bucket = buckets.get(date);
    if (!bucket) continue;

    if (task.status === "COMPLETED") {
      bucket.completed += 1;
    } else if (task.status === "IN_PROGRESS") {
      bucket.inProgress += 1;
    } else {
      bucket.pending += 1;
    }
  }

  const data = {
    summary: {
      totalProjects,
      ...counts,
    },
    projects: projects.map((project) => {
      const projectCount = projectCounts.get(project.id) || {
        totalTasks: 0,
        completedTasks: 0,
      };

      return {
        ...project,
        ...projectCount,
      };
    }),
    trend: [...buckets.values()],
  };

  await setCachedData(cacheKey, data);
  return { source: "database", data };
}

module.exports = { getDashboardAnalytics };
