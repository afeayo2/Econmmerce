// utils/stock.js
// Stock is reduced when an order is PAID (Paystack verified, or marked paid by an admin).
//  - Custom (pre-order) pieces are made to order: they never run out and aren't counted.
//  - Stock at or below LOW_STOCK_THRESHOLD (default 2) after a sale -> "low stock" email.
//  - Stock reaching 0 -> "sold out" email; the product disappears from the shop
//    automatically (it stays in the admin dashboard; set stock > 0 to bring it back).
const Order = require("../models/Order");
const Product = require("../models/Product");
const { sendMailSafe } = require("../config/mailer");
const { buildStockAlertEmail } = require("./orderEmail");

const LOW_STOCK_THRESHOLD = Math.max(0, Number(process.env.LOW_STOCK_THRESHOLD ?? 2));

function isMadeToOrder(product) {
  return /custom/i.test(String(product?.category || ""));
}

// Mongo filter for products customers may see/buy: in stock, or made to order
const AVAILABLE_FILTER = { $or: [{ stock: { $gt: 0 } }, { category: { $regex: /custom/i } }] };

/**
 * Deduct stock for a paid order exactly once (safe to call from several places,
 * e.g. a page refresh on the Paystack return URL). Sends one alert email to the
 * admin listing every product that is now low or sold out.
 */
async function applyStockForPaidOrder(orderId) {
  // Claim the order atomically so stock can never be deducted twice
  const order = await Order.findOneAndUpdate(
    { _id: orderId, paymentStatus: "paid", stockDeducted: { $ne: true } },
    { $set: { stockDeducted: true } },
    { new: true }
  ).lean();
  if (!order) return [];

  // Add up quantities per product (the same product can appear on several lines)
  const qtyByProduct = new Map();
  for (const item of order.items || []) {
    const id = String(item.productId?._id || item.productId || "");
    if (!id) continue;
    qtyByProduct.set(id, (qtyByProduct.get(id) || 0) + (Number(item.quantity) || 0));
  }

  const alerts = [];
  for (const [id, qty] of qtyByProduct) {
    if (qty <= 0) continue;
    const product = await Product.findById(id).lean();
    if (!product || isMadeToOrder(product)) continue;

    const updated = await Product.findOneAndUpdate({ _id: id }, { $inc: { stock: -qty } }, { new: true });
    if (!updated) continue;
    if (updated.stock < 0) { // never show negative stock
      updated.stock = 0;
      await updated.save();
    }
    if (updated.stock <= LOW_STOCK_THRESHOLD) {
      alerts.push({
        _id: String(updated._id),
        name: updated.name,
        image: updated.images?.[0],
        stock: updated.stock,
        sold: qty,
        soldOut: updated.stock === 0,
      });
    }
  }

  if (alerts.length && process.env.ADMIN_NOTIFY_EMAIL) {
    const soldOut = alerts.filter((a) => a.soldOut).length;
    const subject = soldOut
      ? `⛔ ${soldOut} product${soldOut > 1 ? "s" : ""} sold out${alerts.length > soldOut ? ` + ${alerts.length - soldOut} running low` : ""}`
      : `⚠️ Low stock: ${alerts.map((a) => a.name).slice(0, 2).join(", ")}${alerts.length > 2 ? "…" : ""}`;
    sendMailSafe({ to: process.env.ADMIN_NOTIFY_EMAIL, subject, html: buildStockAlertEmail(alerts, order) });
  }
  return alerts;
}

module.exports = { applyStockForPaidOrder, isMadeToOrder, AVAILABLE_FILTER, LOW_STOCK_THRESHOLD };
