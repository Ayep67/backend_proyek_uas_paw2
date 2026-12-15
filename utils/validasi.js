const mongoose = require('mongoose');
const { errorHttp } = require('../middlewares/errorHandler');

/** Memastikan nilai adalah ObjectId MongoDB yang valid. */
function validasiObjectId(id, namaField = 'ID') {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw errorHttp(400, `${namaField} tidak valid`);
  }
}

/** Mengamankan string pengguna sebelum dipakai pada operator $regex. */
function escapeRegex(teks) {
  return String(teks).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Mengubah bilangan dari query string menjadi bilangan bulat dalam rentang aman. */
function angkaAman(nilai, bawaan, min, maks) {
  const n = parseInt(nilai, 10);
  if (Number.isNaN(n)) return bawaan;
  return Math.min(Math.max(n, min), maks);
}

module.exports = { validasiObjectId, escapeRegex, angkaAman };
