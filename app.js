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

const corsOrigins = (process.env.CORS_ORIGIN || '')
  .split(',')
  .map((item) => item.trim())
  .filter(Boolean);

// ---------- Middleware global ----------
app.use(logger);
app.use(cors({
  origin: corsOrigins.length === 0 ? '*' : corsOrigins.length === 1 ? corsOrigins[0] : corsOrigins,
  methods: ['GET', 'POST', 'PUT', 'DELETE'],
}));
app.use(express.json());

// ---------- Dokumentasi API ----------
app.get('/', (req, res) => {
  res.type('html').send(`<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Backend Kopi API</title>
  <style>
    :root { color-scheme: light; font-family: system-ui, sans-serif; color: #24211f; background: #f7f5f2; }
    body { max-width: 1000px; margin: 0 auto; padding: 32px 20px; }
    h1, h2 { color: #4b2e20; }
    p { line-height: 1.6; }
    .card { background: white; border: 1px solid #e6e0da; border-radius: 10px; padding: 18px; margin: 16px 0; }
    table { width: 100%; border-collapse: collapse; background: white; }
    th, td { padding: 11px; border: 1px solid #e6e0da; text-align: left; vertical-align: top; }
    th { background: #eee8e2; }
    code, pre { font-family: ui-monospace, monospace; }
    code { overflow-wrap: anywhere; }
    pre { overflow-x: auto; padding: 14px; background: #282522; color: #f7f5f2; border-radius: 8px; }
    .method { font-weight: 700; }
    @media (max-width: 650px) { body { padding: 20px 12px; } th, td { padding: 8px 5px; font-size: .9rem; } }
  </style>
</head>
<body>
  <h1>Backend Kopi API</h1>
  <p>API untuk autentikasi pengguna, pengelolaan produk, dan pesanan. Endpoint publik dapat dipanggil langsung. Endpoint terlindungi memerlukan JWT pada header <code>Authorization: Bearer &lt;token&gt;</code>.</p>

  <section class="card">
    <h2>Autentikasi dan contoh penggunaan</h2>
    <p>Login menghasilkan token JWT. Gunakan token tersebut pada setiap request yang membutuhkan autentikasi.</p>
    <pre><code>POST /auth/login
Content-Type: application/json

{ "email": "arief67@gmail.com", "password": "admin123" }

Respons: { "token": "&lt;jwt-token&gt;" }

GET /auth/me
Authorization: Bearer &lt;jwt-token&gt;</code></pre>
    <p>Contoh membuat pesanan sebagai pengguna yang sudah login:</p>
    <pre><code>POST /pesanan
Authorization: Bearer &lt;jwt-token&gt;
Content-Type: application/json

{
  "items": [{ "idProduk": "&lt;id-produk&gt;", "jumlah": 1 }],
  "metodeAntar": "pickup",
  "metodePembayaran": "bank"
}</code></pre>
  </section>

  <section class="card">
    <h2>Daftar endpoint</h2>
    <table>
      <thead><tr><th>Metode</th><th>Endpoint</th><th>Akses</th><th>Keterangan</th></tr></thead>
      <tbody>
        <tr><td class="method">POST</td><td><code>/auth/register</code></td><td>Publik</td><td>Mendaftarkan pengguna.</td></tr>
        <tr><td class="method">POST</td><td><code>/auth/login</code></td><td>Publik</td><td>Login dan menerima JWT pada properti <code>token</code>.</td></tr>
        <tr><td class="method">GET</td><td><code>/auth/me</code></td><td>Bearer token</td><td>Melihat profil pengguna yang login.</td></tr>
        <tr><td class="method">GET</td><td><code>/produk</code></td><td>Publik</td><td>Daftar produk; filter opsional: <code>?kategori=kopi&amp;search=susu</code>.</td></tr>
        <tr><td class="method">GET</td><td><code>/produk/:id</code></td><td>Publik</td><td>Detail produk.</td></tr>
        <tr><td class="method">POST</td><td><code>/produk</code></td><td>Admin + Bearer token</td><td>Membuat produk. Contoh body: <code>{"nama":"Kopi Susu","kategori":"kopi","harga":20000,"stok":10}</code>.</td></tr>
        <tr><td class="method">PUT</td><td><code>/produk/:id</code></td><td>Admin + Bearer token</td><td>Memperbarui produk; kirim field yang ingin diubah.</td></tr>
        <tr><td class="method">DELETE</td><td><code>/produk/:id</code></td><td>Admin + Bearer token</td><td>Menghapus produk.</td></tr>
        <tr><td class="method">GET</td><td><code>/pesanan</code></td><td>Admin + Bearer token</td><td>Daftar seluruh pesanan.</td></tr>
        <tr><td class="method">GET</td><td><code>/pesanan/user/:idUser</code></td><td>Pemilik atau admin + Bearer token</td><td>Daftar pesanan pengguna.</td></tr>
        <tr><td class="method">GET</td><td><code>/pesanan/:idPesanan</code></td><td>Pemilik atau admin + Bearer token</td><td>Detail pesanan berdasarkan ID atau kode pesanan.</td></tr>
        <tr><td class="method">POST</td><td><code>/pesanan</code></td><td>Customer/admin + Bearer token</td><td>Membuat pesanan. Contoh body tersedia di bagian atas.</td></tr>
        <tr><td class="method">PUT</td><td><code>/pesanan/:id</code></td><td>Pemilik atau admin + Bearer token</td><td>Memperbarui pesanan; hanya admin dapat mengubah status.</td></tr>
        <tr><td class="method">DELETE</td><td><code>/pesanan/:id</code></td><td>Admin + Bearer token</td><td>Menghapus pesanan.</td></tr>
      </tbody>
    </table>
  </section>
</body>
</html>`);
});

if (process.env.VERCEL) {
  app.use(async (req, res, next) => {
    await connectDB();
    next();
  });
}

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