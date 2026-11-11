
const express = require("express");
const router = express.Router();
const { Role } = require("@prisma/client");

// Middleware: check login and manager permissions
const authenticateToken = require("../middleware/authenticateToken");
const authorizeRole = require("../middleware/authorizeRole");

// Controllers: handle project and employee API requests
const {
  listProjects,
  createProject,
  getProjectDetails,
  updateProjectController,
  deleteProjectController,
  getAllEmployeesController,
  getProjectAnalyticsController,
} = require("../controllers/projectController");

// GET /api/projects
// Manager sees all projects; employee sees assigned projects
router.get(
  "/",
  authenticateToken,
  authorizeRole([Role.MANAGER, Role.EMPLOYEE]),
  listProjects
);

// POST /api/projects
// Only a manager can create a project and assign employees
router.post("/", authenticateToken, authorizeRole(Role.MANAGER), createProject);

// GET /api/projects/employees
// Fetch employees for the manager's selection dropdown
router.get(
  "/employees",
  authenticateToken,
  authorizeRole(Role.MANAGER),
  getAllEmployeesController
);

// fetching the ananlytics of the project 
router.get(
  "/analytics",
  authenticateToken,
  authorizeRole(Role.MANAGER, Role.EMPLOYEE),
  getProjectAnalyticsController
);

// GET /api/projects/:id
// Fetch a specific project the user is allowed to access
router.get(
  "/:id",
  authenticateToken,
  authorizeRole([Role.EMPLOYEE, Role.MANAGER]),
  getProjectDetails
);



// PUT /api/projects/:id
// Only a manager can update project details or employee assignments
router.put(
  "/:id",
  authenticateToken,
  authorizeRole(Role.MANAGER),
  updateProjectController
);

// DELETE /api/projects/:id
// Only a manager can delete a project
router.delete(
  "/:id",
  authenticateToken,
  authorizeRole(Role.MANAGER),
  deleteProjectController
);

module.exports = router;
