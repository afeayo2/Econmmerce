// middlewares/authMiddleware.js
const jwt = require("jsonwebtoken");
const User = require("../models/User");

function getBearerToken(req) {
  const header = req.header("Authorization") || "";
  const [scheme, token] = header.split(" ");
  return scheme === "Bearer" && token ? token : null;
}

async function authenticate(req) {
  const token = getBearerToken(req);
  if (!token) return { status: 401, error: "No token, access denied" };

  let decoded;
  try {
    decoded = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ["HS256"] });
  } catch {
    return { status: 401, error: "Invalid or expired token" };
  }

  const user = await User.findById(decoded.id).select("-password");
  if (!user) return { status: 401, error: "Invalid or expired token" };
  // Token issued before the last password change: the user must log in again
  if (user.passwordChangedAt && decoded.iat && decoded.iat * 1000 < user.passwordChangedAt.getTime()) {
    return { status: 401, error: "Your password was changed. Please log in again." };
  }
  return { user };
}

// Any logged-in user
async function protect(req, res, next) {
  const { user, status, error } = await authenticate(req);
  if (!user) return res.status(status).json({ error });
  req.user = user;
  next();
}

// Admin users only (role is always re-checked from the database)
async function protectAdmin(req, res, next) {
  const { user, status, error } = await authenticate(req);
  if (!user) return res.status(status).json({ error });
  if (user.role !== "admin") {
    return res.status(403).json({ error: "Not authorized, admin only" });
  }
  req.user = user;
  next();
}

module.exports = { protect, protectAdmin };
