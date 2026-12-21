const express = require("express");
const router = express.Router();
const { Role } = require("@prisma/client");

//Authentifcation: checks whether the user is logged in
const authenticationToken = require("../middleware/authenticateToken");

//Authorization: allows onlye managers to create tasks
// const authorizeManager = require("../middleware/authorizeMiddleware");
const authorizeRole = require("../middleware/authorizeRole");
const {
  getDashboardAnalyticsController,
} = require("../controllers/dashboardAnalyticsController");

// controller function that handles task creation
const {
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
} = require("../controllers/taskController");

//route to get tasks from the logged in user
router.get(
  "/",
  authenticationToken,
  authorizeRole([Role.ADMIN, Role.EMPLOYEE, Role.MANAGER]),
  getTasksController
);

// api to remove the seperate calling of each task and making an summary api call
router.get(
  "/summary",
  authenticationToken,
  authorizeRole([Role.ADMIN, Role.MANAGER, Role.EMPLOYEE]),
  getTaskSummaryController
);

router.get(
  "/dashboard-analytics",
  authenticationToken,
  authorizeRole([Role.ADMIN, Role.MANAGER, Role.EMPLOYEE]),
  getDashboardAnalyticsController
);

//getting the one task by ID
router.get(
  "/:id",
  authenticationToken,
  authorizeRole([Role.ADMIN, Role.EMPLOYEE, Role.MANAGER]),
  getTaskByIdController
);

// POST /api/tasks
// User must be logged in, and must be a manager or admin to create a task
router.post("/", authenticationToken, authorizeRole([Role.ADMIN, Role.MANAGER]), createTaskController);

// api to update task by id, only manager can update the task
router.put("/:id", authenticationToken, authorizeRole([Role.ADMIN, Role.MANAGER]), updateTaskByIdController);

// API to delete a task; managers and admins are allowed
router.delete("/:id", authenticationToken, authorizeRole([Role.ADMIN, Role.MANAGER]), deleteTaskByIdController);

//api to allow the logged-in employees to update their assigned task status
router.patch("/:id/status", authenticationToken, authorizeRole([Role.ADMIN, Role.MANAGER, Role.EMPLOYEE]), updateTaskStatusController);

router.post(
  "/:id/remarks",
  authenticationToken,
  authorizeRole([Role.ADMIN, Role.MANAGER, Role.EMPLOYEE]),
  addGeneralRemarkController
);

router.post(
  "/:id/hold",
  authenticationToken,
  authorizeRole([Role.ADMIN, Role.MANAGER, Role.EMPLOYEE]),
  putTaskOnHoldController
);

router.get(
  "/:id/updates",
  authenticationToken,
  authorizeRole([Role.ADMIN, Role.MANAGER, Role.EMPLOYEE]),
  getTaskUpdatesController
);


module.exports = router;
