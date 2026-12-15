const Produk = require('../models/produkModel');
const { errorHttp } = require('../middlewares/errorHandler');
const { validasiObjectId, escapeRegex } = require('../utils/validasi');

const FIELD_PRODUK = ['nama', 'kategori', 'deskripsi', 'harga', 'stok', 'gambar'];

/** Mengambil hanya field produk yang diizinkan dari request body. */
function ambilFieldProduk(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw errorHttp(400, 'Body produk harus berupa object JSON');
  }
  const data = {};
  for (const field of FIELD_PRODUK) {
    if (body[field] !== undefined) data[field] = body[field];
  }
  return data;
}

exports.create = async (req, res) => {
  const produk = await Produk.create(ambilFieldProduk(req.body));
  res.status(201).json(produk);
};

exports.getAll = async (req, res) => {
  const filter = {};
  if (req.query.kategori) {
    filter.kategori = String(req.query.kategori).trim().toLowerCase();
  }
  if (req.query.search) {
    filter.nama = { $regex: escapeRegex(req.query.search), $options: 'i' };
  }
  res.json(await Produk.find(filter).sort({ nama: 1 }));
};

exports.getById = async (req, res) => {
  validasiObjectId(req.params.id, 'idProduk');
  const produk = await Produk.findById(req.params.id);
  if (!produk) throw errorHttp(404, 'Produk tidak ditemukan');
  res.json(produk);
};

exports.update = async (req, res) => {
  validasiObjectId(req.params.id, 'idProduk');
  const perubahan = ambilFieldProduk(req.body);
  if (Object.keys(perubahan).length === 0) {
    throw errorHttp(400, 'Tidak ada data produk yang diperbarui');
  }
  const produk = await Produk.findByIdAndUpdate(
    req.params.id,
    perubahan,
    { returnDocument: 'after', runValidators: true }
  );
  if (!produk) throw errorHttp(404, 'Produk tidak ditemukan');
  res.json(produk);
};

exports.remove = async (req, res) => {
  validasiObjectId(req.params.id, 'idProduk');
  const produk = await Produk.findByIdAndDelete(req.params.id);
  if (!produk) throw errorHttp(404, 'Produk tidak ditemukan');
  res.status(204).send();
};
