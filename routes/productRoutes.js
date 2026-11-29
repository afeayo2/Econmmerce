const express = require("express");
const Product = require("../models/Product");
const { isValidObjectId } = require("../utils/security");
const router = express.Router();

// Public: Get all products
// ✅ .lean() skips Mongoose document hydration and returns plain JS objects —
// noticeably faster for read-only endpoints like this one.
router.get("/", async (req, res) => {
  const products = await Product.find().sort({ createdAt: -1 }).lean();
  res.json(products);
});

// Public: Get single product
router.get("/:id", async (req, res) => {
  if (!isValidObjectId(req.params.id)) return res.status(404).json({ message: "Product not found" });
  const product = await Product.findById(req.params.id).lean();
  if (!product) return res.status(404).json({ message: "Product not found" });
  res.json(product);
});

module.exports = router;
