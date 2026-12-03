const express = require('express');
const jwt = require('jsonwebtoken');
const multer = require("multer");
const { Parser } = require("json2csv"); // for CSV export
const User = require('../models/User');
const Order = require("../models/Order");
const Product = require("../models/Product");
const { protectAdmin } = require("../middlewares/authMiddleware");
const { sendMailSafe } = require("../config/mailer");
const { storage, cloudinary } = require("../config/cloudinary");
const { buildOrderEmail } = require("../utils/orderEmail");
const { applyStockForPaidOrder } = require("../utils/stock");
const {
  escapeHtml,
  isValidObjectId,
  isNonEmptyString,
  isValidEmail,
  normalizeEmail,
  CASE_INSENSITIVE,
  csvSafe,
} = require("../utils/security");

const router = express.Router();

// ✅ Images only, max 5MB each
const ALLOWED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
const fileFilter = (req, file, cb) => {
  if (ALLOWED_IMAGE_TYPES.includes(file.mimetype)) return cb(null, true);
  const err = new Error("Only image uploads are allowed (jpg, jpeg, png, webp)");
  err.status = 400;
  err.expose = true;
  cb(err, false);
};

const upload = multer({ storage, fileFilter, limits: { fileSize: 5 * 1024 * 1024, files: 5 } });

const ORDER_STATUSES = ["Pending", "Confirmed", "Shipped", "Delivered", "Cancelled"];
const PAYMENT_STATUSES = ["pending", "paid"];
const PRODUCT_CATEGORIES = Product.schema.path("category").enumValues;
const PRODUCT_SUBCATEGORIES = Product.schema.path("subCategory").enumValues;

function rejectBadId(req, res, next) {
  if (!isValidObjectId(req.params.id)) return res.status(400).json({ error: "Invalid ID" });
  next();
}

// Cloudinary URLs look like .../image/upload/<transformations>/v123/folder/name.jpg
// The public_id is "folder/name" (folder included), without the extension.
function cloudinaryPublicId(url) {
  if (typeof url !== "string") return null;
  const match = url.match(/\/upload\/(?:.*?\/)?v\d+\/(.+)\.[a-z0-9]+$/i)
    || url.match(/\/upload\/(.+)\.[a-z0-9]+$/i);
  return match ? match[1] : null;
}

async function deleteImages(urls) {
  await Promise.all((urls || []).map(async (url) => {
    const publicId = cloudinaryPublicId(url);
    if (!publicId) return;
    try {
      await cloudinary.uploader.destroy(publicId);
    } catch (err) {
      console.error("⚠️ Cloudinary delete failed:", publicId, err.message);
    }
  }));
}

// Validates product fields; returns { error } or { data } with only allowed keys.
function parseProductFields(body, { partial }) {
  const data = {};
  const { name, description, price, stock, category, subCategory } = body || {};

  if (name !== undefined && name !== "") {
    if (!isNonEmptyString(name, 200)) return { error: "Invalid name" };
    data.name = name.trim();
  }
  if (description !== undefined) {
    if (typeof description !== "string" || description.length > 5000) return { error: "Invalid description" };
    data.description = description;
  }
  if (price !== undefined && price !== "") {
    const p = Number(price);
    if (!Number.isFinite(p) || p < 0) return { error: "Price must be a positive number" };
    data.price = p;
  }
  if (stock !== undefined && stock !== "") {
    const s = Number(stock);
    if (!Number.isInteger(s) || s < 0) return { error: "Stock must be a whole number (0 or more)" };
    data.stock = s;
  }
  if (category !== undefined && category !== "") {
    if (!PRODUCT_CATEGORIES.includes(category)) return { error: "Invalid category" };
    data.category = category;
  }
  // A blank sub-category clears it (the admin form pre-selects the current value).
  if (subCategory !== undefined) {
    if (subCategory === "" || subCategory === null || subCategory === "null") {
      data.subCategory = null;
    } else if (PRODUCT_SUBCATEGORIES.includes(subCategory)) {
      data.subCategory = subCategory;
    } else {
      return { error: "Invalid sub-category" };
    }
  }

  if (!partial && (data.name === undefined || data.price === undefined || data.category === undefined)) {
    return { error: "Name, price, and category are required" };
  }
  return { data };
}

// ===== AUTH =====

// Admin registration.
// The very first admin can register without a token (one-time setup).
// After that, only a logged-in admin can create more admins.
router.post('/register-admin', async (req, res, next) => {
  const adminCount = await User.countDocuments({ role: 'admin' });
  if (adminCount === 0) return next();
  return protectAdmin(req, res, next);
}, async (req, res) => {
  const { name, email, password } = req.body || {};

  if (!isNonEmptyString(name, 100)) return res.status(400).json({ error: 'Name is required' });
  if (!isValidEmail(email)) return res.status(400).json({ error: 'A valid email is required' });
  if (typeof password !== 'string' || password.length < 10 || password.length > 128) {
    return res.status(400).json({ error: 'Admin password must be 10-128 characters' });
  }

  const cleanEmail = normalizeEmail(email);
  const exists = await User.findOne({ email: cleanEmail }).collation(CASE_INSENSITIVE);
  if (exists) return res.status(400).json({ error: 'A user with this email already exists' });

  const admin = new User({ name: name.trim(), email: cleanEmail, password, role: 'admin' });
  await admin.save();
  res.json({ message: 'Admin registered successfully' });
});

// Admin login (customers can't get an admin session here)
router.post('/login', async (req, res) => {
  const { email, password } = req.body || {};
  if (typeof email !== 'string' || typeof password !== 'string') {
    return res.status(400).json({ error: 'Invalid credentials' });
  }

  const user = await User.findOne({ email: email.trim() }).collation(CASE_INSENSITIVE);
  if (!user || user.role !== 'admin' || !(await user.comparePassword(password))) {
    return res.status(400).json({ error: 'Invalid credentials' });
  }

  const token = jwt.sign(
    { id: user._id, role: user.role },
    process.env.JWT_SECRET,
    { algorithm: 'HS256', expiresIn: '1d' }
  );
  res.json({ token });
});

// Change the logged-in admin's password.
// Requires the current password; on success every other session (other devices,
// old tokens) is signed out and a fresh token is returned for this one.
router.post('/change-password', protectAdmin, async (req, res) => {
  const { currentPassword, newPassword } = req.body || {};
  if (typeof currentPassword !== 'string' || typeof newPassword !== 'string') {
    return res.status(400).json({ error: 'Please enter your current and new password' });
  }
  if (newPassword.length < 8 || newPassword.length > 128) {
    return res.status(400).json({ error: 'New password must be 8-128 characters' });
  }
  if (newPassword === currentPassword) {
    return res.status(400).json({ error: 'New password must be different from the current one' });
  }

  const user = await User.findById(req.user._id); // includes the password hash
  if (!user || !(await user.comparePassword(currentPassword))) {
    return res.status(400).json({ error: 'Current password is incorrect' });
  }

  user.password = newPassword; // hashed + passwordChangedAt set by the model
  await user.save();

  const token = jwt.sign(
    { id: user._id, role: user.role },
    process.env.JWT_SECRET,
    { algorithm: 'HS256', expiresIn: '1d' }
  );
  res.json({ message: 'Password changed successfully', token });
});

// ===== ORDERS MANAGEMENT =====

// Get all orders
router.get("/orders", protectAdmin, async (req, res) => {
  const orders = await Order.find()
    .populate("user", "name email")
    .populate("items.productId", "name images category")
    .sort({ createdAt: -1 });
  res.json(orders);
});

// ✅ Update order status (approve payment / update shipping)
router.put("/orders/:id", protectAdmin, rejectBadId, async (req, res) => {
  const { status, paymentStatus, shipping } = req.body || {};

  if (status !== undefined && !ORDER_STATUSES.includes(status)) {
    return res.status(400).json({ error: "Invalid order status" });
  }
  if (paymentStatus !== undefined && !PAYMENT_STATUSES.includes(paymentStatus)) {
    return res.status(400).json({ error: "Invalid payment status" });
  }
  let cleanShipping;
  if (shipping !== undefined && shipping !== null) {
    if (typeof shipping !== "object" || Array.isArray(shipping)) {
      return res.status(400).json({ error: "Invalid shipping details" });
    }
    cleanShipping = {};
    for (const key of ["courier", "trackingNo", "note"]) {
      if (shipping[key] === undefined || shipping[key] === null) continue;
      if (typeof shipping[key] !== "string" || shipping[key].length > 500) {
        return res.status(400).json({ error: `Invalid shipping ${key}` });
      }
      cleanShipping[key] = shipping[key];
    }
    if (shipping.estimatedDelivery) {
      const d = new Date(shipping.estimatedDelivery);
      if (Number.isNaN(d.getTime())) return res.status(400).json({ error: "Invalid delivery date" });
      cleanShipping.estimatedDelivery = d;
    }
  }

  const order = await Order.findById(req.params.id)
    .populate("user", "email name")
    .populate("items.productId", "name images");
  if (!order) return res.status(404).json({ message: "Order not found" });

  const wasPaid = order.paymentStatus === "paid";
  if (status) order.status = status;
  if (paymentStatus) order.paymentStatus = paymentStatus;
  if (cleanShipping) order.shipping = cleanShipping;

  await order.save();

  // Order marked as paid by the admin right now (e.g. bank transfer): reduce stock once.
  // Only on the change to "paid" — editing an older paid order (status, shipping)
  // must not suddenly deduct stock for a sale from before stock tracking existed.
  if (!wasPaid && order.paymentStatus === "paid") {
    applyStockForPaidOrder(order._id).catch((err) => console.error("❌ Stock update failed:", err.message));
  }

  // ✉️ Lifecycle email (sent in the background; a mail failure won't fail the update)
  const recipient = order.user?.email || order.email;
  if (recipient) {
    const name = escapeHtml(order.customerName || order.user?.name || "there");
    const shortId = String(order._id).slice(-8).toUpperCase();
    const pickup = order.deliveryMethod === "pickup";
    const hi = `<p style="margin:0 0 10px;">Hi <strong>${name}</strong>,</p>`;
    let subject = `Order #${shortId} update`;
    let header = "Order update";
    let subtitle = `Your order is now ${escapeHtml(order.status)}`;
    let message = `${hi}<p style="margin:0 0 10px;">Your order <b>#${shortId}</b> is now <b>${escapeHtml(order.status)}</b>.</p>`;

    switch (order.status) {
      case "Confirmed":
        subject = `✅ Order #${shortId} confirmed`;
        header = "Your order is confirmed 🎉";
        subtitle = "We’re preparing it now";
        message = `${hi}<p style="margin:0 0 10px;">Good news — your order <b>#${shortId}</b> has been confirmed and our team is preparing it${order.items?.some((i) => i.customization) ? " (custom pieces are made especially for you)" : ""}.</p>`;
        break;
      case "Shipped":
        subject = pickup ? `📍 Order #${shortId} is ready for pickup` : `🚚 Order #${shortId} is on its way`;
        header = pickup ? "Your order is ready for pickup 📍" : "Your order is on its way 🚚";
        subtitle = pickup ? "Collect it from our Gbagada pickup point" : `Shipped via ${escapeHtml(order.shipping?.courier || "our courier")}`;
        message = `${hi}<p style="margin:0 0 10px;">${pickup
          ? `Your order <b>#${shortId}</b> is ready! You can collect it from our pickup point in Gbagada, Lagos.`
          : `Your order <b>#${shortId}</b> has been shipped${order.shipping?.courier ? ` via <b>${escapeHtml(order.shipping.courier)}</b>` : ""}.${order.shipping?.trackingNo ? ` Your tracking number is <b>${escapeHtml(order.shipping.trackingNo)}</b>.` : ""}`}</p>`;
        break;
      case "Delivered":
        subject = `💖 Order #${shortId} delivered`;
        header = "Your order has arrived! ✨";
        subtitle = "Thank you for shopping with us";
        message = `${hi}<p style="margin:0 0 10px;">Your order <b>#${shortId}</b> has been ${pickup ? "collected" : "delivered"}. We hope you love it! 💖</p>
          <p style="margin:0 0 10px;">Tag us on Instagram <b>@twinkle_weet_phyn</b> — we’d love to see you shine.</p>`;
        break;
      case "Cancelled":
        subject = `Order #${shortId} cancelled`;
        header = "Your order was cancelled";
        subtitle = "Reach out if this is unexpected";
        message = `${hi}<p style="margin:0 0 10px;">Your order <b>#${shortId}</b> has been cancelled. If you didn’t expect this or have any questions, please chat with us on WhatsApp — we’re happy to help.</p>`;
        break;
    }

    // Admin just confirmed a bank transfer: tell the customer their payment arrived
    // (unless this same update also moved the order further, e.g. straight to Shipped)
    if (!wasPaid && order.paymentStatus === "paid" && (!status || status === "Pending" || status === "Confirmed")) {
      subject = `✅ Payment received — order #${shortId}`;
      header = "Payment received 💎";
      subtitle = "Your order is confirmed";
      message = `${hi}<p style="margin:0 0 10px;">We’ve received your payment of <b>₦${Number(order.totalAmount).toLocaleString("en-NG")}</b> for order <b>#${shortId}</b> — thank you! Our team is now preparing it and we’ll email you again when it’s ${pickup ? "ready for pickup" : "on its way"}.</p>`;
    }

    sendMailSafe({
      to: recipient,
      subject,
      html: buildOrderEmail({ order, header, subtitle, messageHtml: message }),
    });
  }

  res.json(order);
});

// ===== CUSTOMERS MANAGEMENT =====

router.get("/customers", protectAdmin, async (req, res) => {
  const customers = await User.find({ role: "customer" }).select("-password");
  res.json(customers);
});

router.get("/customers/:id/orders", protectAdmin, rejectBadId, async (req, res) => {
  const orders = await Order.find({ user: req.params.id }).sort({ createdAt: -1 });
  res.json(orders);
});

// ===== REPORTS =====

router.get("/reports/overview", protectAdmin, async (req, res) => {
  const [totalOrders, revenueAgg, delivered, pending] = await Promise.all([
    Order.countDocuments(),
    // Revenue only counts orders that were actually paid
    Order.aggregate([
      { $match: { paymentStatus: "paid" } },
      { $group: { _id: null, total: { $sum: "$totalAmount" } } },
    ]),
    Order.countDocuments({ status: "Delivered" }),
    Order.countDocuments({ paymentStatus: "pending" }),
  ]);

  res.json({ totalOrders, totalRevenue: revenueAgg[0]?.total || 0, delivered, pending });
});

// Export sales report as CSV
router.get("/reports/export", protectAdmin, async (req, res) => {
  const orders = await Order.find().populate("user", "name email").sort({ createdAt: -1 }).lean();

  const rows = orders.map((o) => ({
    orderId: csvSafe(o._id),
    createdAt: csvSafe(o.createdAt ? new Date(o.createdAt).toISOString().replace("T", " ").slice(0, 16) : ""),
    customerName: csvSafe(o.customerName || o.user?.name),
    customerEmail: csvSafe(o.user?.email || o.email),
    phone: csvSafe(o.phone),
    status: csvSafe(o.status),
    paymentStatus: csvSafe(o.paymentStatus),
    paymentMethod: csvSafe(o.paymentMethod),
    deliveryMethod: csvSafe(o.deliveryMethod),
    deliveryArea: csvSafe(o.deliveryZoneLabel),
    deliveryFeePending: o.deliveryFeePending ? "yes" : "no",
    address: csvSafe(o.address),
    items: csvSafe((o.items || []).map((i) => `${i.quantity}x ${i.name}${i.customization?.customName ? ` [${i.customization.customName}/font ${i.customization.font}/${i.customization.color}]` : ""}`).join("; ")),
    subtotal: o.subtotal ?? "",
    deliveryFee: o.deliveryFee ?? "",
    paystackFee: o.paystackFee ?? "",
    totalAmount: o.totalAmount,
  }));

  const parser = new Parser({
    fields: ["orderId", "createdAt", "customerName", "customerEmail", "phone", "status", "paymentStatus", "paymentMethod",
      "deliveryMethod", "deliveryArea", "deliveryFeePending", "address", "items", "subtotal", "deliveryFee", "paystackFee", "totalAmount"],
  });

  res.header("Content-Type", "text/csv");
  res.attachment("sales-report.csv");
  res.send(parser.parse(rows));
});

// ===== PRODUCTS =====

// Add product with up to 5 images
router.post("/", protectAdmin, upload.array("images", 5), async (req, res) => {
  const uploaded = (req.files || []).map((f) => f.path); // Cloudinary URLs
  const { data, error } = parseProductFields(req.body, { partial: false });
  if (error) {
    await deleteImages(uploaded); // don't leave orphaned uploads behind
    return res.status(400).json({ error });
  }

  const product = new Product({ ...data, stock: data.stock ?? 0, images: uploaded });
  await product.save();
  res.status(201).json(product);
});

// Get all products (paginated): GET /admin/products?page=1&limit=10
router.get("/products", protectAdmin, async (req, res) => {
  const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 10, 1), 100);
  const skip = (page - 1) * limit;

  const [total, products] = await Promise.all([
    Product.countDocuments(),
    Product.find().sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
  ]);

  res.json({ products, total, page, pages: Math.ceil(total / limit) });
});

// Get single product (public product data)
router.get("/:id", rejectBadId, async (req, res) => {
  const product = await Product.findById(req.params.id).lean();
  if (!product) return res.status(404).json({ message: "Product not found" });
  res.json(product);
});

// Update product (new images replace the old ones)
router.put("/:id", protectAdmin, rejectBadId, upload.array("images", 5), async (req, res) => {
  const uploaded = (req.files || []).map((f) => f.path);
  const { data, error } = parseProductFields(req.body, { partial: true });
  if (error) {
    await deleteImages(uploaded);
    return res.status(400).json({ error });
  }

  const product = await Product.findById(req.params.id);
  if (!product) {
    await deleteImages(uploaded);
    return res.status(404).json({ message: "Product not found" });
  }

  // `stock: 0` and `price: 0` are now applied correctly
  Object.assign(product, data);

  let oldImages = [];
  if (uploaded.length > 0) {
    oldImages = product.images;
    product.images = uploaded;
  }

  await product.save();
  await deleteImages(oldImages); // only after the save succeeded
  res.json(product);
});

// Delete product
router.delete("/:id", protectAdmin, rejectBadId, async (req, res) => {
  const product = await Product.findById(req.params.id);
  if (!product) return res.status(404).json({ message: "Product not found" });

  await product.deleteOne();
  await deleteImages(product.images);
  res.json({ message: "Product and images removed successfully" });
});

module.exports = router;
