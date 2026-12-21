const {
  issuePasswordResetOtp,
  verifyPasswordResetOtp,
  resetPassword,
} = require("../services/passwordResetService");

const OTP_SENT_MESSAGE = "A password reset code has been sent.";

async function requestPasswordResetOtp(req, res) {
  try {
    await issuePasswordResetOtp(req.body?.email);

    return res.status(200).json({
      success: true,
      message: OTP_SENT_MESSAGE,
    });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({
        success: false,
        message: error.message,
      });
    }

    console.error("Password reset OTP request failed:", error);
    return res.status(500).json({
      success: false,
      message: "Unable to process your request right now.",
    });
  }
}

async function verifyPasswordResetOtpController(req, res) {
  try {
    const result = await verifyPasswordResetOtp(
      req.body?.email,
      req.body?.otp,
    );

    return res.status(200).json({
      success: true,
      message: "OTP verified successfully.",
      ...result,
    });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({
        success: false,
        message: error.message,
      });
    }

    console.error(
      "Password reset OTP verification failed:",
      error.code || error.name,
    );
    return res.status(500).json({
      success: false,
      message: "Unable to verify the code right now.",
    });
  }
}

async function resetPasswordController(req, res) {
  try {
    await resetPassword(req.body?.resetToken, req.body?.newPassword);

    return res.status(200).json({
      success: true,
      message: "Your password has been reset successfully.",
    });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({
        success: false,
        message: error.message,
      });
    }

    console.error("Password reset failed:", error.code || error.name);
    return res.status(500).json({
      success: false,
      message: "Unable to reset your password right now.",
    });
  }
}

module.exports = {
  requestPasswordResetOtp,
  verifyPasswordResetOtpController,
  resetPasswordController,
};
