const {
  issuePasswordResetOtp,
  verifyPasswordResetOtp,
  resetPassword,
} = require("../services/passwordResetService");

const GENERIC_OTP_MESSAGE = "A password reset OTP has been sent to your email.";

//step 1: request otp
async function requestPasswordResetOtp(req, res) {
  try {

    const email = req.body?.email;

    if(!email || typeof email !== "string" || !email.trim()) {
      return res.status(400).json({
        success: false,
        message: "Email is required",
      });
    }

    await issuePasswordResetOtp(email);

    return res.status(200).json({
      success: true,
      message: GENERIC_OTP_MESSAGE,
    });
  } catch(error) {
    if(error.statusCode) {
      return res.status(error.statusCode).json({
        success: false,
        message: error.message,
      });
    }
    console.error("Password reset OTP reques failed:", error.code || error.name);

    return res.status(500).json({
      success: false,
      message: "Unable to process your request right now.",
    });
    }
  }

  // STEP:2 Verify OTP
  async function verifyOtpController(req, res) {
    try{
      const { email, otp } = req.body;

      if(!email || !otp) {
        return res.status(400).json({
          success: false,
          message: "Email and OTP are required",
        });
      }

      const result = await verifyPasswordResetOtp(email, otp);

      return res.status(200).json({
        success: true,
        message: "OTP verified successfully.",
        ...result,
      });
    } catch(error) {
      if(error.statusCode) {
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

  //STEP:3 Reset Password
  async function resetPasswordController(req, res) {
    try{
      const { resetToken, newPassword } = req.body;

      if(!resetToken || !newPassword) {
        return res.status(400).json({
          success: false,
          message: "Reset token and new password are required",
        });
      }

      await resetPassword(resetToken, newPassword);

      return res.status(200).json({
        success: true,
        message: "Your password has been reset successfully,",
      });
    } catch(error) {
      if(error.statusCode) {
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
      verifyOtpController,
      resetPasswordController,
    };