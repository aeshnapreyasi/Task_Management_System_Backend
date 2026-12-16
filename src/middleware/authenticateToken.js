const jwt = require("jsonwebtoken");

function authenticateToken(req, res, next) {
  try {
    const secret = process.env.JWT_SECRET;

    if (!secret) {
      return res.status(500).json({
        message: "Invalid Secret key.",
      });
    }

    // Read token from cookie
    const token = req.cookies?.token;

    if (!token) {
      return res.status(401).json({
        message: "Invalid User.",
      });
    }
    // console.log("Received JWT token:", token);

    // const payload = jwt.verify(token, secret);

    // const decodeToken = jwt.decode(token, { complete: true });
    // console.log("Decoded JWT:", decodeToken);

    // req.userId = decodeToken.payload.userId;
    // req.userRole = decodeToken.payload.role;

    const payload = jwt.verify(token, secret);

    req.userId = payload.userId;
    req.userRole = payload.role;
    
    return next();
  } catch {
    return res.status(401).json({
      message: "Invalid or expired authentication token.",
    });
  }
}
module.exports = authenticateToken;
