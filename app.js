require('dotenv').config();
const express = require('express');
const cors = require('cors');
const connectDB = require('./config/db');

const logger = require('./middlewares/logger');
const { notFoundHandler, errorHandler } = require('./middlewares/errorHandler');

const pesananRoutes = require('./routes/pesananRoutes');
const produkRoutes = require('./routes/produkRoutes');
const authRoutes = require('./routes/authRoutes');

if (!process.env.JWT_SECRET) {
  throw new Error('JWT_SECRET belum diisi di environment');
}

const app = express();
const PORT = process.env.PORT || 3000;

// ---------- Middleware global ----------
app.use(logger);
app.use(cors({
  origin: process.env.CORS_ORIGIN,
  methods: ['GET', 'POST', 'PUT', 'DELETE'],
}));
app.use(express.json());

if (process.env.VERCEL) {
  app.use(async (req, res, next) => {
    await connectDB();
    next();
  });
}

// ---------- Route dasar ----------
app.get('/', (req, res) => {
  res.json({
    message: 'Backend KopiKita berjalan',
    database: 'connected',
  });
});

// ---------- Route per modul ----------
app.use('/pesanan', pesananRoutes);
app.use('/produk', produkRoutes);
app.use('/auth', authRoutes);

// ---------- Handler 404 dan error handler (paling bawah) ----------
app.use(notFoundHandler);
app.use(errorHandler);

module.exports = app;

if (require.main === module) {
  connectDB()
    .then(() => {
      console.log('Terhubung ke MongoDB');
      app.listen(PORT, () => console.log(`Server berjalan di http://localhost:${PORT}`));
    })
    .catch((err) => {
      console.error('Gagal terhubung:', err.message);
      process.exit(1);
    });
}