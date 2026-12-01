// models/Order.js
const mongoose = require("mongoose");

const orderSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  customerName: { type: String, required: true }, // from User.name
  email: { type: String, required: true },
  address: { type: String, required: true },
  phone: String,
   items: [
    {
      productId: { type: mongoose.Schema.Types.ObjectId, ref: "Product", required: true },
      name: String,
      price: { type: Number, min: 0 },
      quantity: { type: Number, min: 1 },
      customization: {
        customName: String,
        font: String,
        color: String
      }
    }
  ],
  // Price breakdown (totalAmount = subtotal + deliveryFee + paystackFee = what the customer pays)
  subtotal: { type: Number, min: 0 },
  deliveryMethod: { type: String, enum: ["pickup", "delivery"], default: "delivery" },
  deliveryZone: String,        // zone id from config/delivery.js
  deliveryZoneLabel: String,   // human readable area
  deliveryFee: { type: Number, default: 0, min: 0 },
  deliveryFeePending: { type: Boolean, default: false }, // true => team will quote & collect delivery fee
  paystackFee: { type: Number, default: 0, min: 0 },
  totalAmount: { type: Number, required: true, min: 0 },
  paymentMethod: { type: String, enum: ["paystack", "bank_transfer"], required: true },
  paymentStatus: { type: String, enum: ["pending", "paid"], default: "pending" }, // 💳 Payment
  status: { // 🚚 Order lifecycle
    type: String,
    enum: ["Pending", "Confirmed", "Shipped", "Delivered", "Cancelled"],
    default: "Pending"
  },
  paystackRef: String,
  stockDeducted: { type: Boolean, default: false }, // set once stock has been reduced for this paid order
  shipping: {
    courier: String,
    trackingNo: String,
    estimatedDelivery: Date,
    note: String
  },
  createdAt: { type: Date, default: Date.now }
});

module.exports = mongoose.model("Order", orderSchema);
