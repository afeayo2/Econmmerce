// utils/orderEmail.js
// Branded, mobile-friendly email templates. Built with tables + inline styles
// (the only layout that renders reliably in Gmail, Outlook, Yahoo and phone mail apps).
const { escapeHtml } = require("./security");

const BRAND = "#051095";
const BRAND_DARK = "#030b6b";
const INK = "#1d1d26";
const MUTED = "#6b6b7b";
const LINE = "#ececf3";
const SOFT = "#f6f6fb";
const SITE = (process.env.FRONTEND_URL || "https://twinkleweetphyn.com.ng").replace(/\/$/, "");
const LOGO_URL =
  "https://res.cloudinary.com/dtuvdlurv/image/upload/w_240,q_auto,f_png/v1758367499/ecommerce-products/tiyvojgkqhcujnjiazlf.png";
const WHATSAPP = "https://wa.me/2348127833514";
const FONT = "font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif;";

const naira = (n) => `₦${Number(n || 0).toLocaleString("en-NG", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
const thumb = (url) =>
  typeof url === "string" && url.includes("res.cloudinary.com") && url.includes("/upload/")
    ? url.replace("/upload/", "/upload/w_160,h_160,c_fill,q_auto,f_jpg/")
    : url || "";
const fmtDate = (d) => {
  try { return new Date(d).toLocaleDateString("en-NG", { day: "numeric", month: "short", year: "numeric" }); } catch { return ""; }
};

/** Bulletproof button (works in Outlook too) */
function button(href, label) {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="margin:28px auto 8px;">
    <tr><td align="center" bgcolor="${BRAND}" style="border-radius:999px;">
      <a href="${href}" target="_blank" style="display:inline-block;padding:14px 32px;${FONT}font-size:15px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:999px;">${label}</a>
    </td></tr></table>`;
}

/** Progress tracker: Placed → Confirmed → Shipped/Ready → Delivered */
function progress(order) {
  if (order.status === "Cancelled") return "";
  const pickup = order.deliveryMethod === "pickup";
  const steps = ["Placed", "Confirmed", pickup ? "Ready" : "Shipped", pickup ? "Collected" : "Delivered"];
  const level = { Pending: 0, Confirmed: 1, Shipped: 2, Delivered: 3 }[order.status] ?? 0;
  const cells = steps.map((label, i) => {
    const done = i <= level;
    return `<td align="center" width="25%" style="${FONT}padding:0 2px;">
      <div style="width:30px;height:30px;line-height:30px;border-radius:50%;margin:0 auto 6px;font-size:13px;font-weight:700;${done ? `background:${BRAND};color:#fff;` : `background:${LINE};color:${MUTED};`}">${done ? "✓" : i + 1}</div>
      <div style="font-size:12px;color:${done ? INK : MUTED};font-weight:${done ? 700 : 400};">${label}</div>
    </td>`;
  }).join("");
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 24px;"><tr>${cells}</tr></table>`;
}

function itemsTable(order) {
  const rows = (order.items || []).map((item) => {
    const img = thumb(item.productId?.images?.[0]);
    const c = item.customization;
    const custom = c && (c.customName || c.font || c.color)
      ? `<div style="margin-top:6px;display:inline-block;background:${SOFT};border:1px dashed #c9cbe3;border-radius:6px;padding:4px 8px;font-size:12px;color:${BRAND};">
           ✍️ Name: <b>${escapeHtml(c.customName || "—")}</b> · Font ${escapeHtml(c.font || "—")} · ${escapeHtml(c.color || "—")}</div>`
      : "";
    const qty = Number(item.quantity) || 1;
    return `<tr>
      <td width="72" valign="top" style="padding:14px 0;border-bottom:1px solid ${LINE};">
        ${img ? `<img src="${escapeHtml(img)}" width="64" height="64" alt="" style="display:block;border-radius:10px;object-fit:cover;background:${SOFT};">` : `<div style="width:64px;height:64px;border-radius:10px;background:${SOFT};"></div>`}
      </td>
      <td valign="top" style="${FONT}padding:14px 10px;border-bottom:1px solid ${LINE};">
        <div style="font-size:15px;font-weight:600;color:${INK};line-height:1.35;">${escapeHtml(item.name)}</div>
        <div style="font-size:13px;color:${MUTED};margin-top:3px;">Qty ${escapeHtml(qty)} × ${naira(item.price)}</div>
        ${custom}
      </td>
      <td valign="top" align="right" style="${FONT}padding:14px 0;border-bottom:1px solid ${LINE};font-size:15px;font-weight:700;color:${INK};white-space:nowrap;">${naira((Number(item.price) || 0) * qty)}</td>
    </tr>`;
  }).join("");
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${rows}</table>`;
}

function totalsTable(order, totalLabel) {
  const row = (label, value, strong) => `<tr>
    <td style="${FONT}padding:6px 0;font-size:${strong ? 17 : 14}px;color:${strong ? INK : MUTED};font-weight:${strong ? 700 : 400};">${label}</td>
    <td align="right" style="${FONT}padding:6px 0;font-size:${strong ? 18 : 14}px;color:${strong ? BRAND : INK};font-weight:${strong ? 800 : 600};white-space:nowrap;">${value}</td></tr>`;
  let rows = "";
  if (order.subtotal !== undefined && order.subtotal !== null) {
    const delivery = order.deliveryMethod === "pickup" ? "Free (pickup)" : order.deliveryFeePending ? "To be confirmed" : naira(order.deliveryFee);
    rows += row("Items", naira(order.subtotal));
    rows += row("Delivery", delivery);
    if (order.paystackFee) rows += row("Payment processing fee", naira(order.paystackFee));
  }
  rows += `<tr><td colspan="2" style="border-top:1px solid ${LINE};font-size:0;line-height:0;padding-top:6px;">&nbsp;</td></tr>`;
  rows += row(totalLabel, naira(order.totalAmount), true);
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:12px;">${rows}</table>`;
}

function deliveryCard(order) {
  const pickup = order.deliveryMethod === "pickup";
  const pending = order.deliveryFeePending
    ? `<tr><td style="${FONT}padding:12px 14px;background:#fff6dc;border-radius:10px;font-size:14px;color:#6b4a00;line-height:1.5;">
         🚚 <b>Our delivery team will contact you</b> shortly with the delivery fee for your location.
       </td></tr><tr><td style="height:12px;line-height:12px;font-size:0;">&nbsp;</td></tr>` : "";
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:24px;">
    ${pending}
    <tr><td style="${FONT}background:${SOFT};border-radius:12px;padding:16px 18px;font-size:14px;color:${INK};line-height:1.7;">
      <div style="font-size:12px;font-weight:700;letter-spacing:1px;text-transform:uppercase;color:${BRAND};margin-bottom:6px;">${pickup ? "📍 Pickup" : "📦 Delivery details"}</div>
      ${order.customerName ? `<b>${escapeHtml(order.customerName)}</b><br>` : ""}
      ${pickup ? "Pickup point: Gbagada, Lagos — we’ll call you when it’s ready." : escapeHtml(order.address || "")}
      ${order.phone ? `<br>📞 ${escapeHtml(order.phone)}` : ""}
      ${order.shipping?.courier || order.shipping?.trackingNo ? `<br>🚚 ${escapeHtml(order.shipping.courier || "Courier")}${order.shipping.trackingNo ? ` · Tracking: <b>${escapeHtml(order.shipping.trackingNo)}</b>` : ""}` : ""}
      ${order.shipping?.estimatedDelivery ? `<br>🗓️ Estimated delivery: <b>${escapeHtml(fmtDate(order.shipping.estimatedDelivery))}</b>` : ""}
      ${order.shipping?.note ? `<br>💬 ${escapeHtml(order.shipping.note)}` : ""}
    </td></tr></table>`;
}

/**
 * Shared branded layout for every email.
 * `title`, `intro` and `content` must already be safe HTML.
 */
function layout({ preheader = "", title, subtitle = "", content }) {
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>${title}</title></head>
<body style="margin:0;padding:0;background:#eef0f7;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${escapeHtml(preheader)}&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#eef0f7;">
    <tr><td align="center" style="padding:24px 12px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;background:#ffffff;border-radius:18px;overflow:hidden;box-shadow:0 8px 30px rgba(17,17,60,.08);">
        <tr><td align="center" style="padding:22px 24px 16px;background:#ffffff;">
          <a href="${SITE}" target="_blank"><img src="${LOGO_URL}" width="96" alt="Twinkleweetphyn" style="display:block;width:96px;height:auto;border:0;"></a>
        </td></tr>
        <tr><td align="center" style="${FONT}background:${BRAND};background-image:linear-gradient(135deg,#2a36c9,${BRAND} 55%,${BRAND_DARK});padding:30px 24px;">
          <div style="font-size:24px;line-height:1.3;font-weight:800;color:#ffffff;">${title}</div>
          ${subtitle ? `<div style="font-size:15px;line-height:1.5;color:#dfe2ff;margin-top:8px;">${subtitle}</div>` : ""}
        </td></tr>
        <tr><td style="${FONT}padding:28px 24px 8px;color:${INK};font-size:15px;line-height:1.65;">
          ${content}
        </td></tr>
        <tr><td style="${FONT}padding:8px 24px 28px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-top:1px solid ${LINE};">
            <tr><td align="center" style="padding-top:20px;font-size:14px;color:${MUTED};line-height:1.6;">
              Questions about your order? <a href="${WHATSAPP}" style="color:${BRAND};font-weight:700;text-decoration:none;">Chat with us on WhatsApp</a><br>or call <a href="tel:+2348127833514" style="color:${BRAND};text-decoration:none;">+234 812 783 3514</a>
            </td></tr>
          </table>
        </td></tr>
      </table>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;">
        <tr><td align="center" style="${FONT}padding:18px 12px 8px;font-size:12px;color:#8a8ca3;line-height:1.7;">
          <a href="https://www.instagram.com/twinkle_weet_phyn" style="color:#5b5e80;text-decoration:none;font-weight:600;">Instagram</a> &nbsp;·&nbsp;
          <a href="https://www.tiktok.com/@twinkleweetphyn" style="color:#5b5e80;text-decoration:none;font-weight:600;">TikTok</a> &nbsp;·&nbsp;
          <a href="https://x.com/TwinkleWeetPhyn" style="color:#5b5e80;text-decoration:none;font-weight:600;">X</a> &nbsp;·&nbsp;
          <a href="${SITE}" style="color:#5b5e80;text-decoration:none;font-weight:600;">twinkleweetphyn.com.ng</a><br>
          Twinkleweetphyn · Gbagada, Lagos, Nigeria<br>
          <i>You’re a star, you shine.</i> ✨
        </td></tr>
      </table>
    </td></tr>
  </table>
</body></html>`;
}

/**
 * Order email used for "order placed" and every status update.
 * `header` and `messageHtml` must already be safe HTML (escape user data first).
 */
function buildOrderEmail({ order, header, messageHtml, totalLabel = "Order total", footerNote = "", subtitle = "", preheader = "" }) {
  const id = String(order._id || "");
  const shortId = id.slice(-8).toUpperCase();
  const meta = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:18px 0 6px;">
      <tr>
        <td style="${FONT}font-size:12px;color:${MUTED};text-transform:uppercase;letter-spacing:1px;">Order<br><b style="font-size:15px;color:${INK};letter-spacing:0;">#${escapeHtml(shortId)}</b></td>
        <td style="${FONT}font-size:12px;color:${MUTED};text-transform:uppercase;letter-spacing:1px;">Date<br><b style="font-size:15px;color:${INK};letter-spacing:0;">${escapeHtml(fmtDate(order.createdAt || Date.now()))}</b></td>
        <td align="right" style="${FONT}font-size:12px;color:${MUTED};text-transform:uppercase;letter-spacing:1px;">Payment<br><b style="font-size:15px;color:${order.paymentStatus === "paid" ? "#1b8a4b" : "#b26a00"};letter-spacing:0;text-transform:capitalize;">${escapeHtml(order.paymentStatus || "pending")}</b></td>
      </tr></table>`;

  const content = `
    ${messageHtml}
    ${progress(order)}
    ${meta}
    <div style="font-size:12px;font-weight:700;letter-spacing:1px;text-transform:uppercase;color:${BRAND};margin:22px 0 2px;">🛍️ Your items</div>
    ${itemsTable(order)}
    ${totalsTable(order, totalLabel)}
    ${deliveryCard(order)}
    ${footerNote}
    ${button(`${SITE}/coustomerDashboard`, "View my orders")}`;

  return layout({
    title: header,
    subtitle,
    preheader: preheader || `Order #${shortId} · ${naira(order.totalAmount)}`,
    content,
  });
}

/** Bank-details card used in the "complete your payment" email. */
function bankCard(bank, amount, reference) {
  const row = (label, value, big) => `<tr>
    <td style="${FONT}padding:7px 0;font-size:13px;color:${MUTED};">${label}</td>
    <td align="right" style="${FONT}padding:7px 0;font-size:${big ? 20 : 15}px;font-weight:${big ? 800 : 700};color:${big ? BRAND : INK};letter-spacing:${big ? "1px" : "0"};">${value}</td></tr>`;
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:18px 0;">
    <tr><td style="${FONT}border:2px solid ${BRAND};border-radius:14px;padding:16px 18px;">
      <div style="font-size:12px;font-weight:700;letter-spacing:1px;text-transform:uppercase;color:${BRAND};margin-bottom:4px;">🏦 Pay by bank transfer</div>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
        ${row("Bank", escapeHtml(bank.bankName))}
        ${row("Account number", escapeHtml(bank.accountNumber), true)}
        ${row("Account name", escapeHtml(bank.accountName))}
        ${row("Amount", naira(amount), true)}
        ${row("Narration / reference", escapeHtml(reference))}
      </table>
    </td></tr></table>`;
}

/** Customer email right after placing a bank-transfer order. */
function buildBankTransferEmail(order, bank) {
  const shortId = String(order._id || "").slice(-8).toUpperCase();
  const content = `
    <p style="margin:0 0 10px;">Hi <strong>${escapeHtml(order.customerName || "there")}</strong>,</p>
    <p style="margin:0 0 10px;">Thank you for your order! To complete it, please transfer <b>${naira(order.totalAmount)}</b> to the account below and use <b>${escapeHtml(shortId)}</b> as the narration / reference.</p>
    ${bankCard(bank, order.totalAmount, shortId)}
    <p style="margin:0 0 10px;">After paying, send your payment receipt to us on <a href="${WHATSAPP}?text=${encodeURIComponent(`Hello, I have paid for order ${shortId} by bank transfer. Here is my receipt.`)}" style="color:${BRAND};font-weight:700;">WhatsApp</a>. We’ll confirm your payment and start preparing your order — you’ll get an email as soon as it’s confirmed.</p>
    ${itemsTable(order)}
    ${totalsTable(order, "Amount to transfer")}
    ${deliveryCard(order)}
    ${button(`${SITE}/order-success?orderId=${encodeURIComponent(String(order._id))}`, "View payment details")}`;
  return layout({
    title: "Almost done — complete your payment",
    subtitle: `Transfer ${naira(order.totalAmount)} to confirm order #${escapeHtml(shortId)}`,
    preheader: `Transfer ${naira(order.totalAmount)} to ${bank.bankName} ${bank.accountNumber} (${bank.accountName}), reference ${shortId}`,
    content,
  });
}

/** Short notification for the shop owner about a new order (paid, or awaiting a bank transfer). */
function buildAdminOrderEmail(order, { awaitingTransfer = false } = {}) {
  const shortId = String(order._id || "").slice(-8).toUpperCase();
  const content = `
    ${awaitingTransfer
      ? `<p style="margin:0 0 6px;">A new order was placed with <b>bank transfer</b>. It is <b style="color:#b26a00;">awaiting payment</b> — look for <b>${naira(order.totalAmount)}</b> with reference <b>${escapeHtml(shortId)}</b>.</p>
         <p style="margin:0 0 6px;">When the money arrives, open the order in the dashboard and click <b>Mark as paid</b> (the customer is emailed and stock is updated).</p>`
      : `<p style="margin:0 0 6px;">A new order has been <b>paid</b> on the website.</p>`}
    ${order.deliveryFeePending ? `<p style="margin:0 0 6px;color:#b26a00;"><b>⚠ Delivery fee not paid yet</b> — contact the customer with a quote.</p>` : ""}
    <p style="margin:0;">Customer: <b>${escapeHtml(order.customerName || "")}</b> · ${escapeHtml(order.email || "")}${order.phone ? ` · ${escapeHtml(order.phone)}` : ""}</p>
    ${itemsTable(order)}
    ${totalsTable(order, "Total paid")}
    ${deliveryCard(order)}
    ${button(`${SITE}/adminDashboard.html`, "Open admin dashboard")}`;
  return layout({
    title: awaitingTransfer ? `New order #${shortId} 🏦` : `New order #${shortId}`,
    subtitle: awaitingTransfer ? `${naira(order.totalAmount)} · awaiting bank transfer` : naira(order.totalAmount),
    preheader: awaitingTransfer ? `Bank-transfer order from ${order.customerName || "a customer"}: expect ${naira(order.totalAmount)}, ref ${shortId}` : `New paid order from ${order.customerName || "a customer"}`,
    content,
  });
}

/** Welcome email after registration. */
function buildWelcomeEmail(name) {
  const content = `
    <p style="margin:0 0 12px;">Hi <b>${escapeHtml(name || "there")}</b>,</p>
    <p style="margin:0 0 12px;">Welcome to Twinkleweetphyn! 💎 Your account is ready, so checkout is faster and you can track every order from your dashboard.</p>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:16px 0;">
      <tr><td style="${FONT}background:${SOFT};border-radius:12px;padding:16px 18px;font-size:14px;line-height:1.9;color:${INK};">
        ✨ Moissanite diamond jewelry &amp; 925 sterling silver<br>
        ✍️ Custom name necklaces, bracelets, earrings &amp; anklets<br>
        🎁 Every order beautifully gift-packaged<br>
        🚚 Free pickup in Gbagada or delivery across Lagos &amp; Nigeria
      </td></tr></table>
    ${button(`${SITE}/shop`, "Start shopping")}`;
  return layout({ title: "Welcome to Twinkleweetphyn ✨", subtitle: "You’re a star, you shine.", preheader: "Your account is ready — start shopping", content });
}

/** Admin alert: products that are running low or have sold out after an order. */
function buildStockAlertEmail(alerts, order) {
  const shortId = String(order?._id || "").slice(-8).toUpperCase();
  const rows = alerts.map((a) => {
    const img = thumb(a.image);
    const badge = a.soldOut
      ? `<span style="display:inline-block;background:#fdecec;color:#b42318;border-radius:999px;padding:3px 10px;font-size:12px;font-weight:700;">SOLD OUT · hidden from shop</span>`
      : `<span style="display:inline-block;background:#fff4d6;color:#7a5300;border-radius:999px;padding:3px 10px;font-size:12px;font-weight:700;">ONLY ${escapeHtml(a.stock)} LEFT</span>`;
    return `<tr>
      <td width="72" valign="top" style="padding:14px 0;border-bottom:1px solid ${LINE};">
        ${img ? `<img src="${escapeHtml(img)}" width="64" height="64" alt="" style="display:block;border-radius:10px;object-fit:cover;background:${SOFT};">` : ""}
      </td>
      <td valign="top" style="${FONT}padding:14px 10px;border-bottom:1px solid ${LINE};">
        <div style="font-size:15px;font-weight:600;color:${INK};line-height:1.35;">${escapeHtml(a.name)}</div>
        <div style="font-size:13px;color:${MUTED};margin:4px 0 6px;">Just sold: ${escapeHtml(a.sold)} · Stock now: <b style="color:${INK};">${escapeHtml(a.stock)}</b></div>
        ${badge}
      </td>
    </tr>`;
  }).join("");
  const soldOut = alerts.some((a) => a.soldOut);
  const content = `
    <p style="margin:0 0 10px;">${shortId ? `Order <b>#${escapeHtml(shortId)}</b> was just paid, and these` : "These"} products need your attention:</p>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${rows}</table>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:20px;">
      <tr><td style="${FONT}background:${SOFT};border-radius:12px;padding:14px 16px;font-size:14px;line-height:1.6;color:${INK};">
        ${soldOut ? "<b>Sold-out products are hidden from the shop automatically.</b> They stay in your dashboard. " : ""}
        To restock, open <b>Admin → Products</b>, edit the product and set a new stock number${soldOut ? "; it will appear in the shop again straight away" : ""}.
      </td></tr></table>
    ${button(`${SITE}/adminDashboard.html`, "Open admin dashboard")}`;
  return layout({
    title: soldOut ? "Sold out ⛔" : "Running low ⚠️",
    subtitle: soldOut ? "Time to restock" : `${alerts.length} product${alerts.length > 1 ? "s" : ""} at ${Math.max(...alerts.map((a) => a.stock))} or fewer`,
    preheader: alerts.map((a) => `${a.name}: ${a.stock} left`).join(" · "),
    content,
  });
}

module.exports = { buildOrderEmail, buildAdminOrderEmail, buildWelcomeEmail, buildStockAlertEmail, buildBankTransferEmail, layout };
