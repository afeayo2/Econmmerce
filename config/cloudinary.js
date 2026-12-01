// config/cloudinary.js
// Product image uploads go straight from multer to Cloudinary.
//
// SECURITY: this replaces the unmaintained "multer-storage-cloudinary" package,
// which pinned the Cloudinary SDK to v1 (affected by GHSA-g4mf-96x5-5m2c,
// argument injection). We now use the patched Cloudinary SDK v2 with a tiny
// multer storage engine that behaves the same way: each uploaded file ends up
// with `file.path` = the Cloudinary https URL, so the routes didn't change.
const cloudinary = require("cloudinary").v2;

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
  secure: true,
});

const UPLOAD_OPTIONS = {
  folder: "ecommerce-products",
  allowed_formats: ["jpg", "png", "jpeg", "webp"],
  resource_type: "image",
  // Cap stored size + auto-compress. Admin uploads (often straight from a phone
  // camera, several MB / 3000px+) are shrunk to at most 1600px — never upscaled.
  transformation: [{ width: 1600, height: 1600, crop: "limit", quality: "auto", fetch_format: "auto" }],
};

// Minimal multer storage engine (see multer's StorageEngine docs)
const storage = {
  _handleFile(req, file, cb) {
    const upload = cloudinary.uploader.upload_stream(UPLOAD_OPTIONS, (err, result) => {
      if (err) return cb(err);
      cb(null, { path: result.secure_url, filename: result.public_id, size: result.bytes });
    });
    file.stream.on("error", cb);
    file.stream.pipe(upload);
  },
  _removeFile(req, file, cb) {
    // Called by multer if a later step fails (e.g. a file over the size limit):
    // try to delete the uploaded image, but never let a cleanup problem crash
    // the server or change the error the admin sees.
    if (!file.filename) return cb(null);
    try {
      Promise.resolve(cloudinary.uploader.destroy(file.filename))
        .catch((err) => console.error("Cloudinary cleanup failed:", err?.message || err))
        .then(() => cb(null));
    } catch (err) {
      console.error("Cloudinary cleanup failed:", err?.message || err);
      cb(null);
    }
  },
};

module.exports = { cloudinary, storage };
