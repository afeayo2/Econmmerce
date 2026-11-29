const mongoose = require("mongoose");

const productSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 200 },
    description: { type: String, maxlength: 5000 },
    price: { type: Number, required: true, min: 0 },
    stock: { type: Number, default: 0, min: 0 },
    category: {
      type: String,
      enum: [
        "Moissanite Diamond Jewelry",
        "Customized Jewelry (Pre-Order)",
        "Wristwatch",
        "Jewelry Set"
      ],
      required: true,
    },
   subCategory: {
  type: String,
  // "Name", "Font", "Colour" kept only so older products still validate
  enum: ["Necklace", "Earring", "Bracelet", "Anklet", "Ring", "Name", "Font", "Colour"],
  default: null
},
    images: [String],
  },
  { timestamps: true }
);

// ✅ Indexes: these fields are filtered/sorted on constantly (shop page, category
// filters, admin listing) — without them Mongo does a full collection scan on
// every request, which gets slower as the catalog grows.
productSchema.index({ category: 1 });
productSchema.index({ subCategory: 1 });
productSchema.index({ createdAt: -1 });

module.exports = mongoose.model("Product", productSchema);
