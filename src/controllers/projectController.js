const {
  getUserProjects,
  createProject,
  isEmployee,
  viewProjectById,
  updateProjectById,
  deleteProjectById,
  getAllEmployees,
  getProjectAnalytics,
} = require("../services/projectService");

// Get projects according to the logged-in user's role
async function listProjects(req, res) {
  try {
    const projects = await getUserProjects(req.userId, req.userRole);

    return res.status(200).json({
      success: true,
      projects,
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
    const { name, description, employeeIds } = req.body;

    // Validate project name
    if (typeof name !== "string" || !name.trim()) {
      return res.status(400).json({
        success: false,
        message: "Project name is required",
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
    );

    return res.status(201).json({
      success: true,
      message: "Project created and assigned successfully",
      project,
    });
  } catch (error) {
    console.error("Create project error:", error);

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
    const { name, description, employeeIds, status } = req.body;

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
  } catch (error) {
    console.error("Update project error:", error);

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

    const result = await deleteProjectById(id);

    if (result.count === 0) {
      return res.status(404).json({
        success: false,
        message: "Project not found",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Project deleted successfully",
    });
  } catch (error) {
    console.error("Delete project error:", error);

    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
}

// Get all employees for the manager's employee-selection dropdown
async function getAllEmployeesController(req, res) {
  try {
    const employees = await getAllEmployees();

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
  getAllEmployeesController,
  getProjectAnalyticsController,
};
