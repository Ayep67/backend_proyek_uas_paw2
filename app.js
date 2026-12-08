require('dotenv').config();
const mongoose = require('mongoose'); 
const express = require('express');
const cors = require('cors');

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
let koneksiMongoPromise;

async function hubungkanMongo() {
  if (mongoose.connection.readyState === 1) return;
  if (!process.env.DB_URI) {
    throw new Error('DB_URI belum diisi di environment');
  }

  if (mongoose.connection.readyState !== 2) {
    koneksiMongoPromise = mongoose.connect(process.env.DB_URI, { authSource: 'admin' })
      .catch((err) => {
        koneksiMongoPromise = undefined;
        throw err;
      });
  }

  await koneksiMongoPromise;
}

// ---------- Middleware global ----------
app.use(logger);
app.use(cors({
  origin: process.env.CORS_ORIGIN,
  methods: ['GET', 'POST', 'PUT', 'DELETE'],
}));
app.use(express.json());

if (process.env.VERCEL) {
  app.use(async (req, res, next) => {
    await hubungkanMongo();
    next();
  });
}

// ---------- Route dasar ----------
app.get('/', (req, res) => {
  res.send('Server Express.js berjalan!');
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
  hubungkanMongo()
    .then(() => {
      console.log('Terhubung ke MongoDB');
      app.listen(PORT, () => console.log(`Server berjalan di http://localhost:${PORT}`));
    })
    .catch((err) => {
      console.error('Gagal terhubung:', err.message);
      process.exit(1);
    });
}