const express = require('express');
const mongoose = require('mongoose');
const dotenv = require('dotenv');
const cors = require('cors');
const compression = require('compression');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const multer = require('multer');

dotenv.config();

// ✅ Fail fast if critical secrets are missing (otherwise JWTs can't be signed
// or verified safely).
const REQUIRED_ENV = ['MONGO_URI', 'JWT_SECRET'];
const missing = REQUIRED_ENV.filter((k) => !process.env[k]);
if (missing.length) {
  console.error(`Missing required environment variables: ${missing.join(', ')}`);
  process.exit(1);
}
if (process.env.JWT_SECRET.length < 32) {
  console.warn('⚠️ JWT_SECRET is short. Use a long random value (32+ characters).');
}
['PAYSTACK_SECRET_KEY', 'EMAIL_USER', 'EMAIL_PASS', 'CLOUDINARY_API_SECRET'].forEach((k) => {
  if (!process.env[k]) console.warn(`⚠️ ${k} is not set; related features will fail.`);
});

const isProduction = process.env.NODE_ENV === 'production';
const app = express();

// Behind Render / a reverse proxy: needed so rate limiting sees the real client IP.
app.set('trust proxy', Number(process.env.TRUST_PROXY || 1));
app.disable('x-powered-by');

// ✅ Security headers
app.use(helmet());

// ✅ Gzip compression for all responses (big perf win for JSON payloads)
app.use(compression());

// ✅ Allowed origins
const allowedOrigins = [
  "https://twinkleweetphyn.onrender.com",
  "https://api.twinkleweetphyn.com.ng",
  "https://twinkleweetphyn.com.ng",
  "https://www.twinkleweetphyn.com.ng",
];

// Dev-only origins (localhost, LAN, Codespaces). Disabled when NODE_ENV=production
// so random *.app.github.dev sites can't call the live API from a browser.
const devOrigins = [
  "http://localhost:5173",
  "http://127.0.0.1:5500",
  "http://192.168.0.105:5500",
];

function isDevOrigin(origin) {
  if (devOrigins.includes(origin)) return true;
  if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return true;
  try {
    return /\.app\.github\.dev$/.test(new URL(origin).hostname);
  } catch {
    return false;
  }
}

const corsOptions = {
  origin(origin, callback) {
    // Non-browser clients (curl, Paystack redirects, server-to-server) send no Origin.
    if (!origin) return callback(null, true);
    if (allowedOrigins.includes(origin) || (!isProduction && isDevOrigin(origin))) {
      return callback(null, true);
    }
    console.log("Blocked by CORS:", origin);
    callback(null, false);
  },
  credentials: true,
};

app.use(cors(corsOptions));

// ✅ Body parser with an explicit size cap
app.use(express.json({ limit: '100kb' }));

// ✅ Rate limiting: general API + strict limit on login/register (brute force)
const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 1000,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
});
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  skipSuccessfulRequests: true, // only failed attempts count
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many attempts, please try again later.' },
});

app.use(apiLimiter);
app.use(['/admin/login', '/admin/register-admin', '/admin/change-password', '/coustomer/login', '/coustomer/register'], authLimiter);

// ✅ Routes
const adminRoutes = require('./routes/adminRoutes');
const productRoutes = require('./routes/productRoutes');
const coustomerRoutes = require('./routes/coustomerRoutes');

app.use('/admin', adminRoutes);
app.use('/api/products', productRoutes);
app.use('/coustomer', coustomerRoutes);

// ✅ Test route
app.get('/', (req, res) => {
  res.send('Welcome to our store');
});

// ✅ SEO: always-up-to-date sitemap of every product page (the storefront's
// robots.txt points search engines here, so new products get found automatically).
const Product = require('./models/Product');
const { AVAILABLE_FILTER } = require('./utils/stock');
const SITE_URL = (process.env.FRONTEND_URL || 'https://twinkleweetphyn.com.ng').replace(/\/$/, '');
const xmlEsc = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
app.get('/sitemap-products.xml', async (req, res) => {
  // Only products customers can buy (sold-out ones are hidden from the shop)
  const products = await Product.find(AVAILABLE_FILTER, '_id name images updatedAt createdAt').sort({ createdAt: -1 }).lean();
  const urls = products.map((p) => {
    const date = p.updatedAt || p.createdAt;
    const img = Array.isArray(p.images) && p.images[0]
      ? `<image:image><image:loc>${xmlEsc(p.images[0])}</image:loc><image:title>${xmlEsc(p.name)}</image:title></image:image>`
      : '';
    return `<url><loc>${SITE_URL}/product-details?id=${p._id}</loc>` +
      (date ? `<lastmod>${new Date(date).toISOString().slice(0, 10)}</lastmod>` : '') +
      `<changefreq>weekly</changefreq><priority>0.8</priority>${img}</url>`;
  }).join('');
  res.set('Content-Type', 'application/xml; charset=utf-8');
  res.set('Cache-Control', 'public, max-age=3600');
  res.send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">${urls}</urlset>`);
});

// ✅ 404
app.use((req, res) => {
  res.status(404).json({ error: 'Not found' });
});

// ✅ Central error handler: never leak stack traces / internal messages
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err instanceof multer.MulterError) {
    return res.status(400).json({ error: err.message });
  }
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Invalid JSON body' });
  }
  if (err.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Request body too large' });
  }
  if (err.name === 'CastError') {
    return res.status(400).json({ error: 'Invalid ID' });
  }
  if (err.name === 'ValidationError') {
    return res.status(400).json({ error: err.message });
  }
  if (err.status && err.status < 500 && err.expose) {
    return res.status(err.status).json({ error: err.message });
  }
  console.error('❌ Unhandled error:', err);
  res.status(500).json({ error: 'Internal server error' });
});

// ✅ Connect DB and start server safely
mongoose.connect(process.env.MONGO_URI)
  .then(() => {
    console.log('MongoDB Connected');

    const PORT = process.env.PORT || 5000;

    app.listen(PORT, '0.0.0.0', () => {
      console.log(`Server running on port ${PORT}`);
    });
  })
  .catch(err => {
    console.error('MongoDB connection error:', err);
    process.exit(1);
  });
