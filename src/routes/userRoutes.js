const express = require("express");
const router = express.Router();
const userController = require("../controllers/userController");
const passwordResetController = require("../controllers/passwordResetController");
const authenticateToken = require("../middleware/authenticateToken");
const { loginIpLimiter } = require("../middleware/rateLimiter");
const {
  requestOtpLimiter,
  verifyOtpLimiter,
  resetPasswordLimiter,
} = require("../middleware/passwordResetRateLimiter");
const { Role } = require("@prisma/client");
const authorizeRole = require("../middleware/authorizeRole");

router.post("/auth/login", loginIpLimiter, userController.login);
router.post("/auth/logout", userController.logout);
router.get("/auth/me", authenticateToken, userController.currentUser);
router.post(
  "/auth/forgot-password",
  requestOtpLimiter,
  passwordResetController.requestPasswordResetOtp,
);
router.post(
  "/auth/forgot-password/resend",
  requestOtpLimiter,
  passwordResetController.requestPasswordResetOtp,
);
router.post(
  "/auth/forgot-password/verify",
  verifyOtpLimiter,
  passwordResetController.verifyPasswordResetOtpController,
);
router.post(
  "/auth/forgot-password/reset",
  resetPasswordLimiter,
  passwordResetController.resetPasswordController,
);
router.post(
  "/users",
  authenticateToken,
  authorizeRole([Role.ADMIN]),
  userController.createUserController,
);
//admin only route to get all users
router.get(
  "/users",
  authenticateToken,
  authorizeRole([Role.ADMIN]),
  userController.getAllUsersController
);

router.get(
  "/deleted",
  authenticateToken,
  authorizeRole([Role.ADMIN]),
  userController.getDeletedUsersController
)

router.patch(
  "/restore/:userId",
  authenticateToken,
  authorizeRole([Role.ADMIN]),
  userController.restoreUserByAdminController
)

router.delete(
  "/users/hard-delete/:userId",
  authenticateToken,
  authorizeRole([Role.ADMIN]),
  userController.hardDeleteUserByAdminController
);

//  // this will fetch the particular detail of the selected user by admin
// router.get( 
//   "/:id",
//   authenticateToken,
//   authorizeRole([Role.ADMIN]),
//   userController.getUserByIdController
// );

//admin only route to get a specefic user's details
router.get(
  "/users/:id",
  authenticateToken,
  authorizeRole([Role.ADMIN]),
  userController.getUserDetailsController
);

//admin only route to update the user's details by id
router.put(
  "/users/:id",
  authenticateToken,
  authorizeRole([Role.ADMIN]),
  userController.updateUserDetailbyAdminController
);

// allowing the admin to delete the user's account 
router.delete(
  "/users/:id",
  authenticateToken,
  authorizeRole([Role.ADMIN]),
  userController.deleteUserController
);

router.patch(
  "/users/:userId/unlock",
  authenticateToken,
  authorizeRole([Role.ADMIN]),
  userController.unlockEmployeeAccount
);

module.exports = router;
