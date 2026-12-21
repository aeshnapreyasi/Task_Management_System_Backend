const {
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
} = require("../services/taskService");
const {
  getCachedData,
  setCachedData,
  deleteCachedData,
  deleteDashboardAnalyticsCache,
} = require("../../utils/cache");

// controller for creating a task

async function createTaskController(req, res) {
  try {
    // Managers and admins can create tasks
    if (!["MANAGER", "ADMIN"].includes(req.userRole)) {
      return res.status(403).json({
        success: false,
        message: "Only managers and admins can create tasks",
      });
    }

    // Get task details from request body
    const { projectId, employeeId, title, description, priority, dueDate } =
      req.body;

    // Validate project ID
    if (typeof projectId !== "string" || !projectId.trim()) {
      return res.status(400).json({
        success: false,
        message: "Project ID is required",
      });
    }

    // Every task must be assigned to an employee
    if (typeof employeeId !== "string" || !employeeId.trim()) {
      return res.status(400).json({
        success: false,
        message: "Please select an employee for this task",
      });
    }

    // Validate task title
    if (typeof title !== "string" || !title.trim()) {
      return res.status(400).json({
        success: false,
        message: "Task title is required",
      });
    }

    // Validate description
    if (
      description !== undefined &&
      description !== null &&
      typeof description !== "string"
    ) {
      return res.status(400).json({
        success: false,
        message: "Description must be a string or null",
      });
    }

    // Validate priority
    const allowedPriorities = ["LOW", "MEDIUM", "HIGH"];

    if (priority !== undefined && !allowedPriorities.includes(priority)) {
      return res.status(400).json({
        success: false,
        message: "Priority must be LOW, MEDIUM or HIGH",
      });
    }

    // Validate due date
    if (dueDate !== undefined && dueDate !== null) {
      if (
        typeof dueDate !== "string" ||
        !dueDate.trim() ||
        Number.isNaN(Date.parse(dueDate))
      ) {
        return res.status(400).json({
          success: false,
          message: "Due date must be a valid date",
        });
      }
    }

    // console.log("Incoming task data:", req.body);

    // IMPORTANT: Arguments must match the order in taskService.js
    const task = await createTask(
      projectId.trim(),
      employeeId.trim(),
      title.trim(),
      description?.trim() || null,
      priority,
      dueDate,
    );

    //invalidating the cached task summary for this user and role since a new task has been created, or any task updated
    await deleteCachedData(`task-summary:MANAGER:${req.userId}`);
    await deleteCachedData(`task-summary:EMPLOYEE:${employeeId.trim()}`);
    await deleteCachedData("task-summary:ADMIN:global");
    await deleteDashboardAnalyticsCache("MANAGER", req.userId);
    await deleteDashboardAnalyticsCache("EMPLOYEE", employeeId.trim());
    await deleteDashboardAnalyticsCache("ADMIN", "global");

    console.log("Task created:", task);

    return res.status(201).json({
      success: true,
      message: "Task created successfully",
      task,
    });
  } catch (error) {
    // Employee must be assigned to the selected project
    if (error.message === "Employee is not assigned to this project") {
      return res.status(400).json({
        success: false,
        message: error.message,
      });
    }

    if (error.message === "Project not found") {
      return res.status(404).json({
        success: false,
        message: error.message,
      });
    }

    console.error("Create task error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to create task",
    });
  }
}

//controller for getting the tasks according to the user's role
async function getTasksController(req, res) {
  const { search, sortBy, overdue, status } = req.query;
  const page = Math.max(1, Math.floor(Number(req.query.page) || 1));
  const limit = 10;

  try {
    // getting the logged in user's ID and role from authentication
    const userId = req.userId;
    const userRole = req.userRole;

    // fetching tasks according to the user's role
    const projectId = req.query.projectId;
    const { tasks, totalTasks } = await getTasks(
      userId,
      userRole,
      projectId,
      search,
      sortBy,
      page,
      limit,
      overdue,
      status,
    );

    const totalPages = Math.ceil(totalTasks / limit);
    // console.log({ userId, userRole, projectId });

    //sending the fetched tasks to the client
    return res.status(200).json({
      success: true,
      count: tasks.length, // number of tasks returned
      tasks,
      pagination: {
        currentPage: page,
        limit,
        totalTasks,
        totalPages,
      },
    });
  } catch (error) {
    console.log("Get tasks error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to fetch tasks,",
    });
  }
}

async function getTaskByIdController(req, res) {
  try {
    // read the task id from the url
    const { id } = req.params;

    //get the logged-in user's ID and role
    const userId = req.userId;
    const userRole = req.userRole;

    //fetch the task and check access permissions
    const task = await getTaskById(id, userId, userRole);

    // task not found or employee is not allowed to view it
    if (!task) {
      return res.status(400).json({
        success: false,
        message: "Task not found",
      });
    }

    //now returning the task details
    return res.status(200).json({
      success: true,
      task,
    });
  } catch (error) {
    console.error("Get task by ID error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to fetch task",
    });
  }
}

async function updateTaskByIdController(req, res) {
  try {
    // Managers and admins are allowed to update task details
    if (!["ADMIN", "MANAGER"].includes(req.userRole)) {
      return res.status(403).json({
        success: false,
        message: "Only managers and admins can update tasks",
      });
    }

    //read task id from url and update the fields from requested body
    const { id } = req.params;
    const { title, description, priority, status, dueDate, employeeId } =
      req.body;

    const data = {};

    //validate and prepare title if required
    if (title !== undefined) {
      if (typeof title !== "string" || !title.trim()) {
        return res.status(400).json({
          success: false,
          message: "Title must be a non-empty string",
        });
      }

      data.title = title.trim();
    }

    //Validate and prepare description if required
    if (description !== undefined) {
      if (description !== null && typeof description !== "string") {
        return res.status(400).json({
          success: false,
          message: "Description must be string or null",
        });
      }
      data.description = description?.trim() || null;
    }

    //only allow valid priority values
    if (priority !== undefined) {
      if (!["LOW", "MEDIUM", "HIGH"].includes(priority)) {
        return res.status(400).json({
          success: false,
          message: "Priority must be LOW,MEDIUM, HIGH",
        });
      }
      data.priority = priority;
    }

    //Only allow valid status values
    if (status !== undefined) {
      if (!["TODO", "IN_PROGRESS", "COMPLETED"].includes(status)) {
        return res.status(400).json({
          success: false,
          message: "Invalid task status",
        });
      }

      data.status = status;

      //Record when the task is completed, clear the data if reopened
      data.completedAt = status === "COMPLETED" ? new Date() : null;
    }

    //validate due date if provided
    if (dueDate !== undefined) {
      if (
        dueDate !== null &&
        (typeof dueDate !== "string" ||
          !dueDate.trim() ||
          Number.isNaN(Date.parse(dueDate)))
      ) {
        return res.status(400).json({
          success: false,
          message: "Due date must be a valid date or null",
        });
      }
      data.dueDate = dueDate ? new Date(dueDate) : null;
    }
    // Ensure at least one field was supplied
    if (Object.keys(data).length === 0) {
      return res.status(400).json({
        success: false,
        message: "Provide at least one field to update",
      });
    }
    if (employeeId !== undefined) {
      if (typeof employeeId !== "string" || !employeeId.trim()) {
        return res.status(400).json({
          success: false,
          message: "Please select a valid employee",
        });
      }
      data.userId = employeeId.trim();
    }

    // checking before updating that task is present inside the project

    const existingTask = await getTaskById(id, req.userId, req.userRole);

    if (!existingTask) {
      return res.status(400).json({
        success: false,
        message: "Task not found",
      });
    }

    // Save the changes to the database after updation
    const updateTask = await updateTaskById(id, data);

    if (!updateTask) {
      return res.status(404).json({
        success: false,
        message: "Task not found",
      });
    }

    // Invalidate task summary caches only after the update succeeds
    await deleteCachedData(`task-summary:MANAGER:${req.userId}`);
    await deleteCachedData(`task-summary:EMPLOYEE:${existingTask.userId}`);
    await deleteCachedData(`task-summary:EMPLOYEE:${updateTask.userId}`);
    await deleteCachedData("task-summary:ADMIN:global");
    await deleteDashboardAnalyticsCache("MANAGER", req.userId);
    await deleteDashboardAnalyticsCache("EMPLOYEE", existingTask.userId);
    await deleteDashboardAnalyticsCache("EMPLOYEE", updateTask.userId);
    await deleteDashboardAnalyticsCache("ADMIN", "global");

    return res.status(200).json({
      success: true,
      message: "Task updated successfully",
      task: updateTask,
    });
  } catch (error) {
    console.error("Update task error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to update task",
    });
  }
}

async function deleteTaskByIdController(req, res) {
  try {
    // Managers and admins can delete tasks
    if (!["MANAGER", "ADMIN"].includes(req.userRole)) {
      return res.status(403).json({
        success: false,
        message: "Only managers and admins can delete tasks.",
      });
    }
    console.log("user id:", req.userId);
    console.log("user role:", req.userRole);

    //Get the task ID from the URL
    const { id } = req.params;

    //check whether the task exists
    const existingTask = await getTaskById(id, req.userId, req.userRole);

    if (!existingTask) {
      return res.status(404).json({
        success: false,
        message: "Task not found",
      });
    }

    // Delete the task from the database
    const deletedTask = await deleteTaskById(id);
    const managerId =
      req.userRole === "ADMIN" ? deletedTask.project.managerId : req.userId;
    await deleteCachedData(`task-summary:MANAGER:${managerId}`);

    //Invalidate the assigned employee's task summary cache
    await deleteCachedData(`task-summary:EMPLOYEE:${existingTask.userId}`);
    await deleteCachedData("task-summary:ADMIN:global");
    await deleteDashboardAnalyticsCache("MANAGER", managerId);
    await deleteDashboardAnalyticsCache("EMPLOYEE", existingTask.userId);
    await deleteDashboardAnalyticsCache("ADMIN", "global");

    return res.status(200).json({
      success: true,
      message: "Task deleted successfully",
    });
  } catch (error) {
    console.error("Delete task error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to delete task",
    });
  }
}

// applying the controller for the updateStatus functionlity
async function updateTaskStatusController(req, res) {
  try {
    // read task id from the url and status from the request body
    const { id } = req.params;
    const { status } = req.body;

    // now allowing only three task statuses
    const allowedStatuses = ["TODO", "IN_PROGRESS", "COMPLETED"];

    if (!allowedStatuses.includes(status)) {
      return res.status(400).json({
        success: false,
        message: "Status must be TODO, IN_PROGRESS, COMPLETED",
      });
    }

    //update status only if this task belogns to the logged-in employee
    const updatedTask = await updateTaskStatus(id, req.userId, req.userRole, status);

    //No matching task means it doesn't exist or isn't assigned to the logged-in employee
    if (!updatedTask) {
      return res.status(404).json({
        success: false,
        message: "Task not found or not assigned to you",
      });
    }
    // task status has been updated successfully, now invalidating the cached task summary for this employee and manager since the status has changed
    // invalidate employee's task summary cache since the status has changed
    if (req.userRole === "EMPLOYEE") {
      await deleteCachedData(`task-summary:EMPLOYEE:${req.userId}`);
      await deleteDashboardAnalyticsCache("EMPLOYEE", req.userId);
    }

    if (updatedTask.project.managerId) {
      await deleteCachedData(
        `task-summary:MANAGER:${updatedTask.project.managerId}`,
      );
      await deleteDashboardAnalyticsCache(
        "MANAGER",
        updatedTask.project.managerId,
      );
    }
    await deleteCachedData("task-summary:ADMIN:global");
    await deleteDashboardAnalyticsCache("ADMIN", "global");

    return res.status(200).json({
      success: true,
      message: "Task status updated successfully",
      task: updatedTask,
    });
  } catch (error) {
    console.error("Error in updating task:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to update task status",
    });
  }
}

//implementing cache-aside in the getTaskSummaryController function to reduce the number of calls to the database and improve performance

async function getTaskSummaryController(req, res) {
  try {
    const userId = req.userId;
    const userRole = req.userRole;

    // create a unique cache key based on userId and userRole
    const cacheKey =
      userRole === "ADMIN"
        ? "task-summary:ADMIN:global"
        : `task-summary:${userRole}:${userId}`;

    // check if the summary is already in redis or not
    const cachedCounts = await getCachedData(cacheKey);

    //if data exists, return cached result
    if (cachedCounts !== null) {
      return res.status(200).json({
        success: true,
        source: "cache",
        counts: cachedCounts,
      });
    }
    // if cached data is not found, fetch the summary from the database
    const counts = await getTaskCountByProject(userId, userRole);

    // store the fetched results in redis
    await setCachedData(cacheKey, counts);
    console.log("counts======", counts);

    return res.status(200).json({
      success: true,
      source: "database",
      counts,
    });
  } catch (error) {
    console.error("Error in fetching the task summary:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to fetch task summary",
    });
  }
}

async function addGeneralRemarkController(req, res) {
  try {
    const { id } = req.params;
    const { remark } = req.body;

    if (typeof remark !== "string" || !remark.trim()) {
      return res.status(400).json({
        success: false,
        message: "Remark is required",
      });
    }

    const taskUpdate = await addGeneralRemark(
      id,
      req.userId,
      req.userRole,
      remark,
    );

    if (!taskUpdate) {
      return res.status(404).json({
        success: false,
        message: "Task not found or not accessible",
      });
    }

    return res.status(201).json({
      success: true,
      message: "General remark added successfully",
      taskUpdate,
    });
  } catch (error) {
    console.error("Add general remark error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to add general remark",
    });
  }
}

async function putTaskOnHoldController(req, res) {
  try {
    const { id } = req.params;
    const { reason } = req.body;

    if (typeof reason !== "string" || !reason.trim()) {
      return res.status(400).json({
        success: false,
        message: "Hold reason is required",
      });
    }

    const task = await putTaskOnHold(id, req.userId, req.userRole, reason);

    if (!task) {
      return res.status(404).json({
        success: false,
        message: "Task not found or not accessible",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Task put on hold successfully",
      task,
    });
  } catch (error) {
    console.error("Put task on hold error:", error);
    return res.status(500).json({
      success: false,
      message: error.message || "Failed to put task on hold",
    });
  }
}

async function getTaskUpdatesController(req, res) {
  try {
    const { id } = req.params;
    const updates = await getTaskUpdates(id, req.userId, req.userRole);

    if (!updates) {
      return res.status(404).json({
        success: false,
        message: "Task not found or not accessible",
      });
    }

    return res.status(200).json({
      success: true,
      updates,
    });
  } catch (error) {
    console.error("Get task updates error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to fetch task updates",
    });
  }
}

module.exports = {
  createTaskController,
  getTasksController,
  getTaskByIdController,
  updateTaskByIdController,
  deleteTaskByIdController,
  updateTaskStatusController,
  getTaskSummaryController,
  addGeneralRemarkController,
  putTaskOnHoldController,
  getTaskUpdatesController,
};
