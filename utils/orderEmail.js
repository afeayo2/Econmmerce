const { escapeHtml } = require("./security");

const LOGO_URL =
  "https://res.cloudinary.com/dtuvdlurv/image/upload/v1758367499/ecommerce-products/tiyvojgkqhcujnjiazlf.png";

function formatNaira(amount) {
  return `₦${Number(amount || 0).toLocaleString()}`;
}

function buildItemsHtml(order) {
  return order.items
    .map((item) => {
      const image = item.productId?.images?.[0] || "https://via.placeholder.com/80";
      const c = item.customization;
      const hasCustomization = c && (c.customName || c.font || c.color);
      return `
        <tr style="border-bottom:1px solid #eee;">
          <td style="padding:10px; text-align:center;">
            <img src="${escapeHtml(image)}" alt="${escapeHtml(item.name)}" width="80" style="border-radius:6px;"/>
          </td>
          <td style="padding:10px; text-align:left;">
            <strong>${escapeHtml(item.name)}</strong><br>
            Qty: ${escapeHtml(item.quantity)}<br>
            ${formatNaira(item.price)}
            ${hasCustomization ? `
              <br><small style="color:#555;">
                <b>Customization:</b> ${escapeHtml(c.customName)} |
                Font: ${escapeHtml(c.font)} |
                Color: ${escapeHtml(c.color)}
              </small>` : ""}
          </td>
        </tr>`;
    })
    .join("");
}

function buildTotalsHtml(order, totalLabel) {
  // Orders created before delivery/fees existed have no subtotal: show a single total.
  if (order.subtotal === undefined || order.subtotal === null) {
    return `<p style="font-size:16px; margin:10px 0;"><b>${totalLabel}:</b> ${formatNaira(order.totalAmount)}</p>`;
  }
  const delivery = order.deliveryMethod === "pickup"
    ? "Pickup (free)"
    : order.deliveryFeePending ? "To be confirmed" : formatNaira(order.deliveryFee);
  return `
    <table cellpadding="4" style="font-size:15px; margin:10px 0;">
      <tr><td>Items:</td><td align="right">${formatNaira(order.subtotal)}</td></tr>
      <tr><td>Delivery:</td><td align="right">${delivery}</td></tr>
      ${order.paystackFee ? `<tr><td>Payment processing fee:</td><td align="right">${formatNaira(order.paystackFee)}</td></tr>` : ""}
      <tr><td><b>${totalLabel}:</b></td><td align="right"><b>${formatNaira(order.totalAmount)}</b></td></tr>
    </table>
    ${order.deliveryFeePending ? `<p style="background:#fff7e0; padding:10px; border-radius:6px;">🚚 Our delivery team will contact you shortly with the delivery fee for <b>${escapeHtml(order.deliveryZoneLabel || "your area")}</b>.</p>` : ""}`;
}

/**
 * Build the order email HTML.
 * `header` and `messageHtml` must already be safe HTML (escape any user data
 * before passing it in). Everything taken from the order is escaped here.
 */
function buildOrderEmail({ order, header, messageHtml, totalLabel = "Order Total", footerNote = "" }) {
  return `
    <div style="font-family:Arial,sans-serif; max-width:600px; margin:auto; border:1px solid #eee; border-radius:10px; overflow:hidden;">
      <div style="background:#f9f9f9; padding:20px; text-align:center;">
        <img src="${LOGO_URL}" alt="Twinkleweetphyn" width="150" style="max-width:150px;">
      </div>

      <div style="background:#4CAF50; color:white; padding:20px; text-align:center;">
        <h2 style="margin:0;">${header}</h2>
      </div>

      <div style="padding:20px;">
        ${messageHtml}

        ${buildTotalsHtml(order, totalLabel)}

        <h3 style="margin-top:30px; border-bottom:1px solid #ddd; padding-bottom:5px;">🛍️ Order Summary</h3>
        <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse; margin-top:10px;">
          ${buildItemsHtml(order)}
        </table>

        <h3 style="margin-top:30px; border-bottom:1px solid #ddd; padding-bottom:5px;">📦 Shipping Info</h3>
        <p>
          ${order.deliveryZoneLabel ? `<b>${order.deliveryMethod === "pickup" ? "Pickup" : "Delivery area"}:</b> ${escapeHtml(order.deliveryZoneLabel)}<br>` : ""}
          <b>Address:</b> ${escapeHtml(order.address)}<br>
          <b>Phone:</b> ${escapeHtml(order.phone)}
        </p>

        ${footerNote}
        <p style="margin-top:30px; font-size:14px; color:#777;">
          Best regards,<br><b>Twinkleweetphyn Team</b>
        </p>
      </div>
    </div>`;
}

module.exports = { buildOrderEmail };
