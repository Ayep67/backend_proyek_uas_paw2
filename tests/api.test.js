const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const bcrypt = require('bcrypt');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret-key';
process.env.JWT_EXPIRES_IN = '1h';
delete process.env.VERCEL;

const app = require('../app');
const User = require('../models/userModel');
const Produk = require('../models/produkModel');
const Pesanan = require('../models/pesananModel');
const { errorHandler } = require('../middlewares/errorHandler');

let server;
let baseUrl;

function buatToken(payload) {
  return jwt.sign(payload, process.env.JWT_SECRET, { expiresIn: '1h' });
}

async function requestJson(method, path, { body, token } = {}) {
  const headers = {};
  let payload;
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: payload,
  });
  const text = await res.text();
  return {
    status: res.status,
    data: text
      ? res.headers.get('content-type').includes('application/json') ? JSON.parse(text) : text
      : null,
  };
}

test.before(async () => {
  await new Promise((resolve) => {
    server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });
});

test.after(async () => {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('GET / menampilkan dokumentasi API dan contoh penggunaan token', async () => {
  const res = await requestJson('GET', '/');
  assert.equal(res.status, 200);
  assert.match(res.data, /Backend Kopi API/);
  assert.match(res.data, /Daftar endpoint/);
  assert.match(res.data, /POST<\/td><td><code>\/auth\/login/);
  assert.match(res.data, /Authorization: Bearer/);
  assert.match(res.data, /POST<\/td><td><code>\/pesanan/);
});

test('POST /auth/login mengembalikan JWT yang dapat dipakai pada endpoint terlindungi', async (t) => {
  const id = new mongoose.Types.ObjectId();
  const user = {
    _id: id,
    nama: 'Budi',
    email: 'budi@example.com',
    password: 'hashed-password',
    noTelp: '08123456789',
    alamat: 'Jl. Merdeka',
    role: 'customer',
  };
  t.mock.method(User, 'findOne', () => ({ select: async () => user }));
  t.mock.method(bcrypt, 'compare', async () => true);
  t.mock.method(User, 'findById', async () => user);

  const login = await requestJson('POST', '/auth/login', {
    body: { email: user.email, password: 'password123' },
  });
  assert.equal(login.status, 200);
  assert.equal(typeof login.data.token, 'string');
  assert.equal(jwt.verify(login.data.token, process.env.JWT_SECRET).id, id.toString());

  const me = await requestJson('GET', '/auth/me', { token: login.data.token });
  assert.equal(me.status, 200);
  assert.equal(me.data.email, user.email);
});

test('Error handler menangani duplicate key (11000), ValidationError, dan CastError', () => {
  const buatResMock = () => {
    const res = { statusCode: 200, body: null };
    res.status = (code) => {
      res.statusCode = code;
      return res;
    };
    res.json = (data) => {
      res.body = data;
      return res;
    };
    return res;
  };

  const resDup = buatResMock();
  errorHandler({ code: 11000, keyPattern: { email: 1 } }, {}, resDup, () => {});
  assert.equal(resDup.statusCode, 409);
  assert.match(resDup.body.message, /email/i);

  const resVal = buatResMock();
  errorHandler({
    name: 'ValidationError',
    errors: { nama: { message: 'nama wajib diisi' } },
  }, {}, resVal, () => {});
  assert.equal(resVal.statusCode, 400);
  assert.equal(resVal.body.message, 'nama wajib diisi');

  const resCast = buatResMock();
  errorHandler({ name: 'CastError', path: '_id' }, {}, resCast, () => {});
  assert.equal(resCast.statusCode, 400);
  assert.match(resCast.body.message, /_id/);
});

test('POST /auth/register menolak format email tidak valid', async () => {
  const res = await requestJson('POST', '/auth/register', {
    body: {
      nama: 'Budi',
      email: 'bukan-email',
      password: 'password123',
      noTelp: '08123456789',
      alamat: 'Jl. Merdeka',
    },
  });
  assert.equal(res.status, 400);
  assert.equal(res.data.message, 'Format email tidak valid');
});

test('POST /auth/register mengembalikan 409 saat email duplikat', async (t) => {
  t.mock.method(User, 'create', async () => {
    const err = new Error('E11000 duplicate key');
    err.code = 11000;
    err.keyPattern = { email: 1 };
    throw err;
  });

  const res = await requestJson('POST', '/auth/register', {
    body: {
      nama: 'Budi',
      email: 'budi@example.com',
      password: 'password123',
      noTelp: '08123456789',
      alamat: 'Jl. Merdeka',
    },
  });
  assert.equal(res.status, 409);
  assert.equal(res.data.message, 'email sudah terdaftar');
});

test('Otorisasi endpoint produk: POST/PUT/DELETE hanya admin, GET/:id validasi ObjectId', async (t) => {
  const idCustomer = new mongoose.Types.ObjectId().toString();
  const idAdmin = new mongoose.Types.ObjectId().toString();
  const idProduk = new mongoose.Types.ObjectId().toString();
  const tokenCustomer = buatToken({ id: idCustomer, nama: 'Cust', role: 'customer' });
  const tokenAdmin = buatToken({ id: idAdmin, nama: 'Admin', role: 'admin' });

  const postTanpaToken = await requestJson('POST', '/produk', {
    body: { nama: 'Espresso', kategori: 'kopi', harga: 15000, stok: 10 },
  });
  assert.equal(postTanpaToken.status, 401);

  const postCustomer = await requestJson('POST', '/produk', {
    token: tokenCustomer,
    body: { nama: 'Espresso', kategori: 'kopi', harga: 15000, stok: 10 },
  });
  assert.equal(postCustomer.status, 403);

  t.mock.method(Produk, 'create', async (doc) => ({ _id: idProduk, ...doc }));
  const postAdmin = await requestJson('POST', '/produk', {
    token: tokenAdmin,
    body: { nama: 'Espresso', kategori: 'kopi', harga: 15000, stok: 10 },
  });
  assert.equal(postAdmin.status, 201);
  assert.equal(postAdmin.data.nama, 'Espresso');

  const getBadId = await requestJson('GET', '/produk/tidak-valid');
  assert.equal(getBadId.status, 400);

  t.mock.method(Produk, 'findByIdAndUpdate', async (id, update) => ({ _id: id, ...update }));
  const putAdmin = await requestJson('PUT', `/produk/${idProduk}`, {
    token: tokenAdmin,
    body: { harga: 18000 },
  });
  assert.equal(putAdmin.status, 200);
  assert.equal(putAdmin.data.harga, 18000);

  t.mock.method(Produk, 'findByIdAndDelete', async (id) => ({ _id: id }));
  const delAdmin = await requestJson('DELETE', `/produk/${idProduk}`, {
    token: tokenAdmin,
  });
  assert.equal(delAdmin.status, 204);
});

test('Otorisasi pesanan: GET / khusus admin dan GET /user/:idUser dibatasi ke pemilik atau admin', async (t) => {
  const idCustA = new mongoose.Types.ObjectId().toString();
  const idCustB = new mongoose.Types.ObjectId().toString();
  const idAdmin = new mongoose.Types.ObjectId().toString();
  const tokenCustA = buatToken({ id: idCustA, nama: 'Cust A', role: 'customer', alamat: 'Jl. A' });
  const tokenAdmin = buatToken({ id: idAdmin, nama: 'Admin', role: 'admin', alamat: 'Jl. Admin' });

  const getAllTanpaLogin = await requestJson('GET', '/pesanan');
  assert.equal(getAllTanpaLogin.status, 401);

  const getAllCustomer = await requestJson('GET', '/pesanan', { token: tokenCustA });
  assert.equal(getAllCustomer.status, 403);

  const getUserLain = await requestJson('GET', `/pesanan/user/${idCustB}`, { token: tokenCustA });
  assert.equal(getUserLain.status, 403);

  const buatQueryMock = (hasil) => {
    const q = {
      select: () => q,
      sort: () => q,
      skip: () => q,
      limit: () => q,
      populate: () => q,
      then: (resolve) => resolve(hasil),
    };
    return q;
  };

  t.mock.method(Pesanan, 'find', () => buatQueryMock([]));
  t.mock.method(Pesanan, 'countDocuments', async () => 0);

  const getAllAdmin = await requestJson('GET', '/pesanan', { token: tokenAdmin });
  assert.equal(getAllAdmin.status, 200);
  assert.deepEqual(getAllAdmin.data.data, []);

  const getUserSendiri = await requestJson('GET', `/pesanan/user/${idCustA}`, { token: tokenCustA });
  assert.equal(getUserSendiri.status, 200);
  assert.deepEqual(getUserSendiri.data, []);
});

test('POST /pesanan memeriksa stok, validasi bersyarat, dan mengurangi stok produk', async (t) => {
  const idCust = new mongoose.Types.ObjectId().toString();
  const idProduk = new mongoose.Types.ObjectId().toString();
  const tokenCust = buatToken({ id: idCust, nama: 'Budi', role: 'customer', alamat: '' });

  t.mock.method(Produk, 'find', async () => [
    { _id: idProduk, nama: 'Kopi Susu', harga: 20000, stok: 2 },
  ]);

  const stokKurang = await requestJson('POST', '/pesanan', {
    token: tokenCust,
    body: {
      items: [{ idProduk, jumlah: 5 }],
      metodeAntar: 'pickup',
      metodePembayaran: 'bank',
    },
  });
  assert.equal(stokKurang.status, 400);
  assert.match(stokKurang.data.message, /Stok produk/);

  const deliveryTanpaAlamat = await requestJson('POST', '/pesanan', {
    token: tokenCust,
    body: {
      items: [{ idProduk, jumlah: 1 }],
      metodeAntar: 'delivery',
      metodePembayaran: 'bank',
    },
  });
  assert.equal(deliveryTanpaAlamat.status, 400);
  assert.match(deliveryTanpaAlamat.data.message, /alamat wajib diisi/);

  const ewalletKosong = await requestJson('POST', '/pesanan', {
    token: tokenCust,
    body: {
      items: [{ idProduk, jumlah: 1 }],
      metodeAntar: 'pickup',
      metodePembayaran: 'ewallet',
    },
  });
  assert.equal(ewalletKosong.status, 400);
  assert.match(ewalletKosong.data.message, /eWallet wajib dipilih/);

  let stokBerkurang = 0;
  t.mock.method(Produk, 'findOneAndUpdate', async (filter, update) => {
    stokBerkurang += Math.abs(update.$inc.stok);
    return { _id: idProduk, stok: 2 + update.$inc.stok };
  });
  t.mock.method(Pesanan, 'create', async (doc) => ({
    _id: new mongoose.Types.ObjectId().toString(),
    status: 'Diproses',
    ...doc,
  }));

  const sukses = await requestJson('POST', '/pesanan', {
    token: tokenCust,
    body: {
      items: [{ idProduk, jumlah: 2 }],
      biayaPengiriman: 5000,
      metodeAntar: 'delivery',
      alamat: 'Jl. Melati No. 10',
      metodePembayaran: 'ewallet',
      eWallet: 'GoPay',
    },
  });
  assert.equal(sukses.status, 201);
  assert.equal(stokBerkurang, 2);
  assert.equal(sukses.data.subtotal, 40000);
  assert.equal(sukses.data.total, 45000);
});

test('PUT /pesanan/:id: role customer boleh ubah pesanan Diproses miliknya tapi tidak boleh ubah status atau pesanan orang lain', async (t) => {
  const idCustA = new mongoose.Types.ObjectId().toString();
  const idCustB = new mongoose.Types.ObjectId().toString();
  const idPesanan = new mongoose.Types.ObjectId().toString();
  const tokenCustA = buatToken({ id: idCustA, nama: 'Cust A', role: 'customer', alamat: 'Jl. A' });
  const tokenCustB = buatToken({ id: idCustB, nama: 'Cust B', role: 'customer', alamat: 'Jl. B' });

  t.mock.method(Pesanan, 'findById', async () => ({
    _id: idPesanan,
    idUser: idCustA,
    items: [],
    subtotal: 20000,
    biayaPengiriman: 0,
    total: 20000,
    metodeAntar: 'pickup',
    alamat: '',
    metodePembayaran: 'bank',
    status: 'Diproses',
  }));

  const ubahMilikOrang = await requestJson('PUT', `/pesanan/${idPesanan}`, {
    token: tokenCustB,
    body: { metodeAntar: 'pickup' },
  });
  assert.equal(ubahMilikOrang.status, 403);

  const customerUbahStatus = await requestJson('PUT', `/pesanan/${idPesanan}`, {
    token: tokenCustA,
    body: { status: 'Selesai' },
  });
  assert.equal(customerUbahStatus.status, 403);

  t.mock.method(Pesanan, 'findByIdAndUpdate', async (id, updateQuery) => ({
    _id: id,
    ...updateQuery.$set,
  }));

  const customerUbahAlamat = await requestJson('PUT', `/pesanan/${idPesanan}`, {
    token: tokenCustA,
    body: { metodeAntar: 'delivery', alamat: 'Jl. Baru No. 2' },
  });
  assert.equal(customerUbahAlamat.status, 200);
  assert.equal(customerUbahAlamat.data.alamat, 'Jl. Baru No. 2');
});

test('Model Pesanan otomatis membuat idPesanan dan endpoint menerima kode idPesanan', async (t) => {
  const doc = new Pesanan({
    idUser: new mongoose.Types.ObjectId(),
    namaUser: 'Budi',
    items: [{
      idProduk: new mongoose.Types.ObjectId(),
      namaProduk: 'Kopi Susu',
      harga: 20000,
      jumlah: 1,
    }],
    subtotal: 20000,
    biayaPengiriman: 0,
    total: 20000,
    metodeAntar: 'pickup',
    metodePembayaran: 'bank',
  });
  assert.match(doc.idPesanan, /^PES-\d{8}-[A-F0-9]{6}$/);
  assert.equal(Pesanan.schema.path('idPesanan').options.unique, true);
  assert.equal(Pesanan.schema.path('idPesanan').options.immutable, true);

  const idAdmin = new mongoose.Types.ObjectId().toString();
  const tokenAdmin = buatToken({ id: idAdmin, nama: 'Admin', role: 'admin' });

  const invalid = await requestJson('GET', '/pesanan/kode-ngawur', { token: tokenAdmin });
  assert.equal(invalid.status, 400);

  let filterDipakai = null;
  t.mock.method(Pesanan, 'findOne', (filter) => {
    filterDipakai = filter;
    const q = {
      populate: () => q,
      then: (resolve) => resolve({
        toObject: () => ({
          idPesanan: doc.idPesanan,
          subtotal: 20000,
          biayaPengiriman: 0,
        }),
      }),
    };
    return q;
  });

  const byKode = await requestJson('GET', `/pesanan/${doc.idPesanan.toLowerCase()}`, {
    token: tokenAdmin,
  });
  assert.equal(byKode.status, 200);
  assert.deepEqual(filterDipakai, { idPesanan: doc.idPesanan });
});
