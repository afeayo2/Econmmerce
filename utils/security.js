const mongoose = require("mongoose");

// Escape user-controlled text before putting it into HTML (emails).
function escapeHtml(value) {
  if (value === null || value === undefined) return "";
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function isValidObjectId(id) {
  return typeof id === "string" && mongoose.Types.ObjectId.isValid(id);
}

function isNonEmptyString(value, maxLength = 500) {
  return typeof value === "string" && value.trim().length > 0 && value.length <= maxLength;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
function isValidEmail(value) {
  return typeof value === "string" && value.length <= 254 && EMAIL_RE.test(value.trim());
}

function normalizeEmail(email) {
  return email.trim().toLowerCase();
}

// Case-insensitive lookup so existing accounts registered with mixed-case
// emails can still log in.
const CASE_INSENSITIVE = { locale: "en", strength: 2 };

// Strip sensitive fields before sending a user object to the client.
function publicUser(user) {
  return { _id: user._id, name: user.name, email: user.email, role: user.role };
}

// Prevent CSV/formula injection when admins open exports in Excel/Sheets.
function csvSafe(value) {
  if (value === null || value === undefined) return "";
  const str = value instanceof Date ? value.toISOString() : String(value);
  return /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
}

module.exports = {
  escapeHtml,
  isValidObjectId,
  isNonEmptyString,
  isValidEmail,
  normalizeEmail,
  CASE_INSENSITIVE,
  publicUser,
  csvSafe,
};
