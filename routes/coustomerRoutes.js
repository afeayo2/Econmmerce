// routes/coustomerRoutes.js
const express = require('express');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const Order = require('../models/Order');
const Product = require("../models/Product");
const { protect } = require("../middlewares/authMiddleware");
const { initializePayment, verifyPayment } = require('../config/paystack');
const { sendMailSafe } = require("../config/mailer");
const { DELIVERY_ZONES, ROAD_NAMES, PICKUP_LABEL, findZone, detectZone, paystackFeeFor } = require("../config/delivery");
const { buildOrderEmail, buildAdminOrderEmail, buildWelcomeEmail, buildBankTransferEmail } = require("../utils/orderEmail");
const { BANK_DETAILS } = require("../config/bank");
const { applyStockForPaidOrder, isMadeToOrder } = require("../utils/stock");
const {
  escapeHtml,
  isValidObjectId,
  isNonEmptyString,
  isValidEmail,
  normalizeEmail,
  CASE_INSENSITIVE,
  publicUser,
} = require("../utils/security");

const router = express.Router();

// Where Paystack returns customers, and where the storefront lives.
// Override with env vars on the server if the domains ever change.
const API_URL = (process.env.API_URL || "https://api.twinkleweetphyn.com.ng").replace(/\/$/, "");
const FRONTEND_URL = (process.env.FRONTEND_URL || "https://twinkleweetphyn.com.ng").replace(/\/$/, "");

const MAX_CART_ITEMS = 50;
const MAX_QTY_PER_ITEM = 100;

function signToken(user) {
  return jwt.sign({ id: user._id }, process.env.JWT_SECRET, { algorithm: 'HS256', expiresIn: '7d' });
}

// Delivery price list for the checkout page
router.get('/delivery-zones', (req, res) => {
  // keywords + roadNames let the checkout page detect the area live, using the same rules as below
  res.json({ pickup: { label: PICKUP_LABEL, fee: 0 }, zones: DELIVERY_ZONES, roadNames: ROAD_NAMES });
});

// Register
router.post('/register', async (req, res) => {
  const { name, email, password } = req.body || {};

  if (!isNonEmptyString(name, 100)) return res.status(400).json({ error: 'Name is required' });
  if (!isValidEmail(email)) return res.status(400).json({ error: 'A valid email is required' });
  if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
    return res.status(400).json({ error: 'Password must be 8-128 characters' });
  }

  const cleanEmail = normalizeEmail(email);
  const existing = await User.findOne({ email: cleanEmail }).collation(CASE_INSENSITIVE);
  if (existing) return res.status(400).json({ error: 'Email already exists' });

  // role is never taken from the request: always "customer"
  const user = new User({ name: name.trim(), email: cleanEmail, password });
  await user.save();

  // Welcome email (background; never blocks sign-up)
  sendMailSafe({ to: user.email, subject: "Welcome to Twinkleweetphyn ✨", html: buildWelcomeEmail(user.name) });

  res.json({ token: signToken(user), user: publicUser(user) });
});

// Login
router.post('/login', async (req, res) => {
  const { email, password } = req.body || {};
  if (typeof email !== 'string' || typeof password !== 'string') {
    return res.status(400).json({ error: 'Invalid credentials' });
  }

  const user = await User.findOne({ email: email.trim() }).collation(CASE_INSENSITIVE);
  if (!user || !(await user.comparePassword(password))) {
    return res.status(400).json({ error: 'Invalid credentials' });
  }

  res.json({ token: signToken(user), user: publicUser(user) });
});

// Checkout
router.post('/checkout', protect, async (req, res) => {
  const { address, phone, items, paymentMethod } = req.body || {};

  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: 'Cart is empty' });
  }
  if (items.length > MAX_CART_ITEMS) {
    return res.status(400).json({ error: 'Too many items in cart' });
  }
  if (!['paystack', 'bank_transfer'].includes(paymentMethod)) {
    return res.status(400).json({ error: 'Invalid payment method' });
  }
  if (phone !== undefined && phone !== null && (typeof phone !== 'string' || phone.length > 30)) {
    return res.status(400).json({ error: 'Invalid phone number' });
  }
  if (address !== undefined && address !== null && (typeof address !== 'string' || address.length > 500)) {
    return res.status(400).json({ error: 'Invalid address' });
  }

  // Delivery method / zone
  const deliveryMethod = req.body.deliveryMethod === 'pickup' ? 'pickup' : 'delivery';
  let zone = null;
  if (deliveryMethod === 'delivery') {
    // Older versions of the storefront don't send a zone: accept the order and
    // let the delivery team quote the fee, instead of blocking checkout.
    const legacyClient = req.body.deliveryMethod === undefined && req.body.deliveryZone === undefined;
    const parts = req.body.addressParts;
    if (parts && typeof parts === 'object' && !Array.isArray(parts)) {
      // Current storefront: the area is detected from the address HERE, never taken from the browser
      const str = (v) => (typeof v === 'string' ? v.slice(0, 200) : '');
      zone = detectZone({ street: str(parts.street), street2: str(parts.street2), city: str(parts.city), state: str(parts.state) });
    } else {
      zone = findZone(legacyClient ? 'lagos-other' : req.body.deliveryZone);
    }
    if (!zone) return res.status(400).json({ error: 'Please enter your delivery address' });
    if (!isNonEmptyString(address, 500)) return res.status(400).json({ error: 'Delivery address is required' });
  }

  const dbUser = req.user;
  let subtotal = 0;
  const orderItems = [];
  const qtyByProduct = new Map(); // so splitting a product across lines can't bypass stock checks

  for (const item of items) {
    if (!item || !isValidObjectId(item.productId)) {
      return res.status(400).json({ error: 'Invalid product in cart' });
    }
    const quantity = Number(item.quantity);
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QTY_PER_ITEM) {
      return res.status(400).json({ error: 'Invalid quantity in cart' });
    }

    const product = await Product.findById(item.productId);
    if (!product) {
      return res.status(404).json({ error: 'A product in your cart is no longer available' });
    }

    const requested = (qtyByProduct.get(String(product._id)) || 0) + quantity;
    qtyByProduct.set(String(product._id), requested);
    // Custom pieces are made to order, so they never run out
    if (!isMadeToOrder(product) && product.stock < requested) {
      return res.status(400).json({
        error: product.stock > 0
          ? `Only ${product.stock} left of ${product.name}. Please reduce the quantity in your cart.`
          : `Sorry, ${product.name} has just sold out. Please remove it from your cart.`,
      });
    }

    let customization;
    // ✅ any category containing "customized" requires customization
    if (/customized/i.test(product.category)) {
      const c = item.customization || {};
      if (!isNonEmptyString(c.customName, 100) || !isNonEmptyString(c.font, 100) || !isNonEmptyString(c.color, 100)) {
        return res.status(400).json({ error: `Customization details required for ${product.name}` });
      }
      customization = { customName: c.customName.trim(), font: c.font.trim(), color: c.color.trim() };
    }

    // Price always comes from the database, never from the client
    subtotal += product.price * quantity;

    orderItems.push({
      productId: product._id,
      name: product.name,
      price: product.price,
      quantity,
      customization,
    });
  }

  // ✅ Delivery + Paystack fee (always calculated here, never trusted from the browser)
  const deliveryFeePending = !!(zone && zone.fee === null);
  const deliveryFee = zone && zone.fee ? zone.fee : 0;
  const paystackFee = paymentMethod === 'paystack' ? paystackFeeFor(subtotal + deliveryFee) : 0;
  const totalAmount = subtotal + deliveryFee + paystackFee;

  // Some older accounts have no name saved, which made checkout fail with
  // "customerName: Path `customerName` is required". Use the recipient name typed at
  // checkout, then the account name, then the email, so this can't block an order.
  const recipientName = typeof req.body.recipientName === 'string' ? req.body.recipientName.trim().slice(0, 100) : '';
  const customerName = recipientName ||
    (typeof dbUser.name === 'string' && dbUser.name.trim()) ||
    (dbUser.email ? String(dbUser.email).split('@')[0] : '') || 'Customer';
  if (!dbUser.email) return res.status(400).json({ error: 'Your account has no email address. Please contact us.' });

  const order = new Order({
    user: dbUser._id,
    customerName,
    email: dbUser.email,
    address: deliveryMethod === 'pickup' ? ((address || '').trim() || PICKUP_LABEL) : address.trim(),
    phone: phone ? phone.trim() : undefined,
    items: orderItems,
    subtotal,
    deliveryMethod,
    deliveryZone: zone ? zone.id : 'pickup',
    deliveryZoneLabel: zone ? zone.label : PICKUP_LABEL,
    deliveryFee,
    deliveryFeePending,
    paystackFee,
    totalAmount,
    paymentMethod,
    paymentStatus: "pending",
    status: "Pending",
  });
  await order.save();

  if (paymentMethod === 'paystack') {
    try {
      const paystackRes = await initializePayment({
        email: dbUser.email,
        amountKobo: Math.round(totalAmount * 100),
        reference: `order_${order._id}`,
        callbackUrl: `${API_URL}/coustomer/verify/${order._id}`,
        metadata: { orderId: String(order._id), subtotal, deliveryFee, paystackFee, deliveryMethod },
      });

      order.paystackRef = paystackRes.data.reference;
      await order.save();

      return res.json({ paymentUrl: paystackRes.data.authorization_url });
    } catch (err) {
      console.error("❌ Paystack init error:", err.response?.data || err.message);
      return res.status(502).json({ error: 'Could not start payment, please try again' });
    }
  }

  // Bank transfer flow: the order waits as "pending" until the admin confirms the
  // money arrived (Admin → Orders → Mark as paid). Stock is reduced at that point.
  const shortRef = String(order._id).slice(-8).toUpperCase();
  const populated = await Order.findById(order._id).populate('items.productId', 'name images');

  sendMailSafe({
    to: dbUser.email,
    subject: `Complete your payment — order #${shortRef}`,
    html: buildBankTransferEmail(populated, BANK_DETAILS),
  });
  if (process.env.ADMIN_NOTIFY_EMAIL) {
    sendMailSafe({
      to: process.env.ADMIN_NOTIFY_EMAIL,
      subject: `🏦 New bank-transfer order #${shortRef} — ₦${Number(totalAmount).toLocaleString('en-NG')} (awaiting payment)`,
      html: buildAdminOrderEmail(populated, { awaitingTransfer: true }),
    });
  }

  return res.json({
    message: 'Please transfer the amount to the account below',
    orderId: order._id,
    reference: shortRef,
    bankDetails: { ...BANK_DETAILS, amount: totalAmount },
  });
});

// Bank details for the "complete your payment" page
router.get('/bank-details', (req, res) => {
  res.json(BANK_DETAILS);
});

// My orders
router.get('/my-orders', protect, async (req, res) => {
  const orders = await Order.find({ user: req.user._id })
    .sort({ createdAt: -1 })
    .populate('items.productId', 'name images price');
  res.json(orders);
});

// Paystack redirects the shopper here after payment.
router.get('/verify/:orderId', async (req, res) => {
  const failed = () => res.redirect(`${FRONTEND_URL}/checkout.html?payment=failed`);

  try {
    const { orderId } = req.params;
    if (!isValidObjectId(orderId)) return failed();

    const order = await Order.findById(orderId);
    if (!order || order.paymentMethod !== 'paystack') return failed();

    const success = () => res.redirect(`${FRONTEND_URL}/order-success.html?orderId=${order._id}`);
    if (order.paymentStatus === 'paid') return success(); // page refresh: already handled

    // ✅ Always verify the reference that belongs to THIS order. Never trust the
    // ?reference= query string, otherwise someone could pay for a cheap order
    // and reuse that reference to mark an expensive order as paid.
    const expectedRef = order.paystackRef || `order_${order._id}`;
    if (req.query.reference && req.query.reference !== expectedRef) return failed();

    const verification = await verifyPayment(expectedRef);
    const tx = verification?.data;
    const expectedKobo = Math.round(order.totalAmount * 100);

    // If "charge customers the transaction fees" is switched on in the Paystack
    // dashboard, Paystack adds its own fee ON TOP of our amount: `amount` is then
    // larger, and `requested_amount` is the amount we asked for. Comparing only
    // `amount` marked real, paid orders as failed. We accept the payment when the
    // amount WE requested matches, and the customer paid at least that much.
    const chargedKobo = Number(tx?.amount);
    const requestedKobo = Number(tx?.requested_amount ?? tx?.amount);
    const amountOk = requestedKobo === expectedKobo && chargedKobo >= expectedKobo;

    if (
      !verification?.status ||
      tx?.status !== 'success' ||
      tx.reference !== expectedRef ||
      !amountOk ||
      (tx.currency && tx.currency !== 'NGN')
    ) {
      console.warn("⚠️ Payment verification mismatch for order", String(order._id),
        { status: tx?.status, expectedKobo, chargedKobo, requestedKobo });
      return failed();
    }
    if (chargedKobo > expectedKobo) {
      console.warn(`⚠️ Paystack added its own fee on top for order ${order._id}: customer paid ${chargedKobo / 100}, order total ${expectedKobo / 100}. ` +
        "Turn OFF 'charge customers the transaction fees' in the Paystack dashboard (our checkout already adds the fee).");
    }

    // Atomic so a double redirect/refresh can't send two emails.
    const paidOrder = await Order.findOneAndUpdate(
      { _id: order._id, paymentStatus: 'pending' },
      { $set: { paymentStatus: 'paid', paystackRef: expectedRef } },
      { new: true }
    ).populate("items.productId", "name images");

    if (paidOrder) {
      sendMailSafe({
        to: paidOrder.email,
        subject: `✅ Order confirmed — #${String(paidOrder._id).slice(-8).toUpperCase()}`,
        html: buildOrderEmail({
          order: paidOrder,
          header: "Thank you for your order! 🎉",
          subtitle: "Your payment was successful",
          totalLabel: "Total paid",
          messageHtml: `
            <p style="margin:0 0 10px;">Hi <strong>${escapeHtml(paidOrder.customerName)}</strong>,</p>
            <p style="margin:0 0 10px;">We’ve received your order and payment. We’re getting it ready with love 💎 and will email you again when it’s ${paidOrder.deliveryMethod === 'pickup' ? 'ready for pickup' : 'on its way'}.</p>`,
        }),
      });

      // Optional: alert the shop owner about every new paid order
      if (process.env.ADMIN_NOTIFY_EMAIL) {
        sendMailSafe({
          to: process.env.ADMIN_NOTIFY_EMAIL,
          subject: `🛍️ New paid order #${String(paidOrder._id).slice(-8).toUpperCase()} — ₦${Number(paidOrder.totalAmount).toLocaleString('en-NG')}`,
          html: buildAdminOrderEmail(paidOrder),
        });
      }
    }

    // Reduce stock (runs once per order; sends low-stock / sold-out alerts to the admin).
    // In the background so the customer isn't kept waiting.
    applyStockForPaidOrder(order._id).catch((err) => console.error("❌ Stock update failed:", err.message));

    return success();
  } catch (err) {
    console.error("❌ Paystack verify error:", err.response?.data || err.message);
    return failed();
  }
});

// Get one order by ID (customer must own it)
router.get('/orders/:id', protect, async (req, res) => {
  if (!isValidObjectId(req.params.id)) return res.status(404).json({ error: "Order not found" });

  const order = await Order.findOne({ _id: req.params.id, user: req.user._id })
    .populate("items.productId", "name images price");

  if (!order) return res.status(404).json({ error: "Order not found" });
  res.json(order);
});

module.exports = router;
