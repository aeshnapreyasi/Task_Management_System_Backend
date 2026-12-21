const {
  getUserProjects,
  createProject,
  isEmployee,
  isManager,
  viewProjectById,
  updateProjectById,
  softDeleteProjectById,
  getDeletedProjects,
  restoreProjectById,
  hardDeleteProjectById,
  getAllEmployees,
  getProjectAnalytics,
} = require("../services/projectService");

// Get projects according to the logged-in user's role
async function listProjects(req, res) {
  const { search, sortBy } = req.query;
  const page = Number(req.query.page) || 1;
  const limit = 10;

  try {
    const { projects, totalProjects } = await getUserProjects(
      req.userId,
      req.userRole,
      search,
      sortBy,
      page,
      limit,
    );

    const totalPages = Math.ceil(totalProjects / limit);

    return res.status(200).json({
      success: true,
      projects,
      pagination: {
        currentPage: page,
        limit,
        totalProjects,
        totalPages,
      },
    });
  } catch (error) {
    console.error("List projects error:", error);

    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
}

// fetching the project analytics for the logged-in user
async function getProjectAnalyticsController(req, res) {
  try {
    const analytics = await getProjectAnalytics(req.userId, req.userRole);

    return res.status(200).json({
      success: true,
      source: analytics.source,
      analytics: analytics.data,
    });
  } catch (error) {
    console.error("Error in getting the project analytics", error);

    return res.status(500).json({
      success: false,
      message: "Internal server error!",
    });
  }
}

// Create a project and assign it to multiple employees
async function createProjectController(req, res) {
  try {
    // Get project details and selected employee IDs from the request
    const {
      name,
      description,
      employeeIds,
      managerId: selectedManagerId,
      startDate,
    } = req.body;

    // Validate project name
    if (typeof name !== "string" || !name.trim()) {
      return res.status(400).json({
        success: false,
        message: "Project name is required",
      });
    }

    if (
      typeof startDate !== "string" ||
      !/^\d{4}-\d{2}-\d{2}$/.test(startDate)
    ) {
      return res.status(400).json({
        success: false,
        message: "Start date is required",
      });
    }

    const parsedStartDate = new Date(`${startDate}T00:00:00Z`);
    if (
      Number.isNaN(parsedStartDate.getTime()) ||
      parsedStartDate.toISOString().slice(0, 10) !== startDate
    ) {
      return res.status(400).json({
        success: false,
        message: "Start date must be a valid date",
      });
    }

    // Validate description if provided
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

    if (
      typeof startDate !== "string" ||
      !startDate.trim() ||
      Number.isNaN(new Date(startDate).getTime())
    ) {
      return res.status(400).json({
        success: false,
        message: "A valid start date is required",
      });
    }

    // At least one employee must be selected
    if (
      !Array.isArray(employeeIds) ||
      employeeIds.length === 0 ||
      employeeIds.some((id) => typeof id !== "string" || !id.trim())
    ) {
      return res.status(400).json({
        success: false,
        message: "Select at least one valid employee",
      });
    }

    console.log("Selected Employee IDs:", employeeIds);
    console.log("Selected Manager ID:", selectedManagerId);
    console.log("Logged-in User:", req.userId, req.userRole);

    //admin selects a manager, manager is assigned to their own project
    const managerId = req.userRole === "ADMIN" ? selectedManagerId : req.userId;

    if (typeof managerId !== "string" || !managerId.trim()) {
      return res.status(400).json({
        success: false,
        message: "Select a valid manager",
      });
    }

    //verfiy selected manager
    const validManager = await isManager(managerId);

    if (!validManager) {
      return res.status(400).json({
        success: false,
        message: "Selected manager is invalid",
      });
    }

    // Remove duplicate employee IDs
    const uniqueEmployeeIds = [...new Set(employeeIds)];

    // Verify that every selected ID belongs to an employee
    for (const employeeId of uniqueEmployeeIds) {
      const validEmployee = await isEmployee(employeeId);

      if (!validEmployee) {
        return res.status(400).json({
          success: false,
          message: "One or more selected employees are invalid",
        });
      }
    }

    // Create the project and save all employee assignments
    const project = await createProject(
      req.userId, // Logged-in manager's ID
      name.trim(),
      description?.trim() || null,
      uniqueEmployeeIds,
      managerId,
    );
    console.log("Created Project Assignments:", project.assignments);


    return res.status(201).json({
      success: true,
      message: "Project created and assigned successfully",
      project,
    });
  } catch(error) {
    console.error("Create Project error:", error);

    // handle duplicate project name
    if(
      error.code === "P2002" ||
      error.message === "A project with this name already exists!" ||
      error.message === "A project with this name already exists."
    ) {
      return res.status(409).json({
        success: false,
        message: "A project with this name already exists!",
      });
    }
    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
}

// Get details of a project accessible to the logged-in user
async function getProjectDetails(req, res) {
  try {
    const { id } = req.params;

    const project = await viewProjectById(id, req.userId, req.userRole);

    if (!project) {
      return res.status(404).json({
        success: false,
        message: "Project not found",
      });
    }

    return res.status(200).json({
      success: true,
      project,
    });
  } catch (error) {
    console.error("Get project details error:", error);

    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
}

// Update project details and/or its employee assignments
async function updateProjectController(req, res) {
  try {
    const { id } = req.params;

    // Read project fields and employee IDs from the request
    const { name, description, employeeIds, status, managerId } = req.body;

    if (managerId !== undefined && req.userRole !== "ADMIN") {
      return res.status(403).json({
        success: false,
        message: "Only admins can reassign the project manager",
      });
    }

    if (
      managerId !== undefined &&
      (typeof managerId !== "string" || !managerId.trim())
    ) {
      return res.status(400).json({
        success: false,
        message: "Manager ID must be a valid ID",
      });
    }

    if (managerId !== undefined && !(await isManager(managerId))) {
      return res.status(400).json({
        success: false,
        message: "Selected manager is invalid",
      });
    }

    //validate project status
    const allowedStatuses = ["PLANNED", "ACTIVE", "COMPLETED"];
    if (status !== undefined && !allowedStatuses.includes(status)) {
      return res.status(400).json({
        success: false,
        message: "Invalid project status",
      });
    }

    // Validate project name if provided
    if (name !== undefined && (typeof name !== "string" || !name.trim())) {
      return res.status(400).json({
        success: false,
        message: "Project name cannot be empty",
      });
    }

    // Validate description if provided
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

    // Validate employee IDs if provided
    if (
      employeeIds !== undefined &&
      (!Array.isArray(employeeIds) ||
        employeeIds.some((id) => typeof id !== "string" || !id.trim()))
    ) {
      return res.status(400).json({
        success: false,
        message: "Employee IDs must be an array of valid IDs",
      });
    }

    // Ensure the request contains at least one field to update
    if (
      name === undefined &&
      description === undefined &&
      employeeIds === undefined &&
      managerId === undefined &&
      status === undefined
    ) {
      return res.status(400).json({
        success: false,
        message: "Provide project details or employee assignments to update",
      });
    }

    // Prepare only the fields that were provided
    const data = {};

    if (name !== undefined) {
      data.name = name.trim();
    }

    if (description !== undefined) {
      data.description = description?.trim() || null;
    }

    if (status !== undefined) {
      data.status = status;
    }

    if (managerId !== undefined) {
      data.managerId = managerId;
    }

    if (employeeIds !== undefined) {
      // Remove duplicate IDs before updating assignments
      data.employeeIds = [...new Set(employeeIds)];

      // Check that all selected users are employees
      for (const employeeId of data.employeeIds) {
        const validEmployee = await isEmployee(employeeId);

        if (!validEmployee) {
          return res.status(400).json({
            success: false,
            message: "One or more selected employees are invalid",
          });
        }
      }
    }

    // Update project details and assignments through the service
    const result = await updateProjectById(id, req.userId, data);

    if (result.count === 0) {
      return res.status(404).json({
        success: false,
        message: "Project not found",
      });
    }

    // Fetch the updated project to return the latest details
    const updatedProject = await viewProjectById(id, req.userId, req.userRole);
    console.log("User role,", req.userRole);
    console.log("User ID,", req.userId);

    return res.status(200).json({
      success: true,
      message: "Project updated successfully",
      project: updatedProject,
    });
  } catch(error) {
    console.error("Update project error:", error);

    //handle duplicate project name
    if(
      error.code === "P2002" ||
      error.message === "A project with this name already exists."
    ) {
      return res.status(409).json({
        success: false,
        message: "A project with this name already exists."
      });
    }

    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
}

// Delete a project by ID
async function deleteProjectController(req, res) {
  try {
    const { id } = req.params;

    const result = await softDeleteProjectById(id);

    if (result.count === 0) {
      return res.status(404).json({
        success: false,
        message: "Project not found",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Project moved to deleted projects",
    });
  } catch (error) {
    console.error("Delete project error:", error);

    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
}

async function getDeletedProjectsController(req, res) {
  try {
    const projects = await getDeletedProjects();

    return res.status(200).json({
      success: true,
      projects,
    });
  } catch (error) {
    console.error("Get deleted projects error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to fetch deleted projects",
    });
  }
}

async function restoreProjectController(req, res) {
  try {
    const { projectId } = req.params;
    const result = await restoreProjectById(projectId);

    if (result.count === 0) {
      return res.status(404).json({
        success: false,
        message: "Deleted project not found",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Project restored successfully",
    });
  } catch (error) {
    console.error("Restore project error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to restore project",
    });
  }
}

async function hardDeleteProjectController(req, res) {
  try {
    const { projectId } = req.params;
    const result = await hardDeleteProjectById(projectId);

    if (result.count === 0) {
      return res.status(404).json({
        success: false,
        message: "Deleted project not found",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Project permanently deleted",
    });
  } catch (error) {
    console.error("Hard delete project error:", error);

    if (error.message === "Project must be soft-deleted first.") {
      return res.status(409).json({
        success: false,
        message: error.message,
      });
    }

    return res.status(500).json({
      success: false,
      message: "Failed to permanently delete project",
    });
  }
}

// Get all employees for the manager's employee-selection dropdown
async function getAllEmployeesController(req, res) {
  try {
    const employees = await getAllEmployees(req.userId);

    return res.status(200).json({
      success: true,
      employees,
    });
  } catch (error) {
    console.error("Get employees error:", error);

    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
}

module.exports = {
  listProjects,
  createProject: createProjectController,
  getProjectDetails,
  updateProjectController,
  deleteProjectController,
  getDeletedProjectsController,
  restoreProjectController,
  hardDeleteProjectController,
  getAllEmployeesController,
  getProjectAnalyticsController,
};
