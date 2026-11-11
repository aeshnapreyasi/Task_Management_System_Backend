const { Role } = require("@prisma/client");

function authorizeRole(roles) {
  return function (req, res, next) {
    const allowedRoles = Array.isArray(roles) ? roles : [roles];

    // console.log("User role from token:", req.userRole);
    // console.log("Allowed roles for this route:", allowedRoles);

    // console.log("Is user role allowed?", allowedRoles.includes(req.userRole));

    if (!allowedRoles.includes(req.userRole)) {
      return res.status(403).json({
        success: false,
        message:
          "Access denied! You do not have permission to perform this action.123",
      });
    }

    console.log("Authorization successful.");
    next();
  };
}

module.exports =  authorizeRole;
