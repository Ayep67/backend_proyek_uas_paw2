const Pesanan = require('../models/pesananModel');
const Produk = require('../models/produkModel');
const mongoose = require('mongoose');
const { errorHttp } = require('../middlewares/errorHandler');
const { validasiObjectId, escapeRegex, angkaAman } = require('../utils/validasi');

const LIMIT_DEFAULT = 10;
const LIMIT_MAKS = 50;
const POLA_ID_PESANAN = /^PES-\d{8}-[A-F0-9]{6}$/i;
const FIELD_SORT = ['idPesanan', 'idUser', 'namaUser', 'createdAt'];
const FIELD_BOLEH_DIPILIH = [
  'idPesanan',
  'idUser',
  'namaUser',
  'items',
  'subtotal',
  'biayaPengiriman',
  'total',
  'metodeAntar',
  'alamat',
  'metodePembayaran',
  'eWallet',
  'status',
  'createdAt',
];

function validasiIdAtauKodePesanan(nilai) {
  if (mongoose.Types.ObjectId.isValid(nilai)) {
    return { tipe: 'objectId', nilai };
  }
  if (typeof nilai === 'string' && POLA_ID_PESANAN.test(nilai.trim())) {
    return { tipe: 'idPesanan', nilai: nilai.trim().toUpperCase() };
  }
  throw errorHttp(400, 'idPesanan tidak valid');
}

function nilaiUang(nilai, field) {
  const angka = typeof nilai === 'string' && nilai.trim() !== '' ? Number(nilai) : nilai;
  if (typeof angka !== 'number' || !Number.isFinite(angka) || angka < 0) {
    throw errorHttp(400, `${field} harus berupa angka tidak negatif`);
  }
  return angka;
}

function hitungRincianPesanan(subtotal, biayaPengiriman) {
  const subtotalAngka = nilaiUang(subtotal, 'subtotal');
  const biayaPengirimanAngka = nilaiUang(biayaPengiriman, 'biayaPengiriman');
  const total = subtotalAngka + biayaPengirimanAngka;
  if (!Number.isFinite(total)) {
    throw errorHttp(400, 'total pesanan tidak valid');
  }
  return {
    subtotal: subtotalAngka,
    biayaPengiriman: biayaPengirimanAngka,
    total,
  };
}

function tampilkanDenganTotal(pesanan) {
  const data = pesanan.toObject();
  if (typeof data.subtotal === 'number' && typeof data.biayaPengiriman === 'number') {
    const total = data.subtotal + data.biayaPengiriman;
    if (Number.isFinite(total)) data.total = total;
  }
  return data;
}

function biayaDariBody(body) {
  return body.biayaPengiriman === undefined
    ? body.biayapengiriman
    : body.biayaPengiriman;
}

function hitungKebutuhanStok(items) {
  const kebutuhan = new Map();
  for (const item of items) {
    const id = String(item.idProduk);
    kebutuhan.set(id, (kebutuhan.get(id) || 0) + item.jumlah);
  }
  return kebutuhan;
}

function validasiPengirimanDanPembayaran({ metodeAntar, alamat, metodePembayaran, eWallet }) {
  const alamatTrim = typeof alamat === 'string' ? alamat.trim() : '';
  if (metodeAntar === 'delivery' && !alamatTrim) {
    throw errorHttp(400, 'alamat wajib diisi untuk metode antar delivery');
  }
  if (metodePembayaran === 'ewallet' && !eWallet) {
    throw errorHttp(400, 'eWallet wajib dipilih untuk metode pembayaran ewallet');
  }
  return {
    alamat: alamatTrim,
    eWallet: metodePembayaran === 'ewallet' ? eWallet : undefined,
  };
}

async function kembalikanStok(kebutuhanStok) {
  for (const [idProduk, jumlah] of kebutuhanStok.entries()) {
    if (jumlah > 0) {
      await Produk.findByIdAndUpdate(idProduk, { $inc: { stok: jumlah } });
    }
  }
}

async function kurangiStok(kebutuhanStok) {
  const sudahDikurangi = new Map();
  try {
    for (const [idProduk, jumlah] of kebutuhanStok.entries()) {
      if (jumlah <= 0) continue;
      const updated = await Produk.findOneAndUpdate(
        { _id: idProduk, stok: { $gte: jumlah } },
        { $inc: { stok: -jumlah } },
        { returnDocument: 'after' }
      );
      if (!updated) {
        throw errorHttp(400, `Stok produk tidak mencukupi: ${idProduk}`);
      }
      sudahDikurangi.set(idProduk, jumlah);
    }
  } catch (err) {
    await kembalikanStok(sudahDikurangi);
    throw err;
  }
}

async function buatItemsPesanan(items, stokLamaMap = new Map()) {
  if (!Array.isArray(items) || items.length === 0) {
    throw errorHttp(400, 'items harus berupa array dan tidak boleh kosong');
  }

  const idProdukList = [];
  for (const item of items) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw errorHttp(400, 'Setiap items harus berupa object');
    }
    if (!item.idProduk) {
      throw errorHttp(400, 'Setiap items wajib memiliki idProduk');
    }
    validasiObjectId(item.idProduk, 'idProduk');
    idProdukList.push(String(item.idProduk));
  }

  const produkUnik = await Produk.find({
    _id: { $in: [...new Set(idProdukList)] },
  });
  const produkMap = new Map(produkUnik.map((produk) => [String(produk._id), produk]));

  let subtotal = 0;
  const itemsPesanan = items.map((item) => {
    const idProduk = String(item.idProduk);
    const produk = produkMap.get(idProduk);
    if (!produk) {
      throw errorHttp(404, `Produk tidak ditemukan: ${idProduk}`);
    }

    const jumlah = item.jumlah === undefined ? 1 : Number(item.jumlah);
    if (!Number.isInteger(jumlah) || jumlah < 1) {
      throw errorHttp(400, 'jumlah harus berupa bilangan bulat minimal 1');
    }

    subtotal += produk.harga * jumlah;
    return {
      idProduk: produk._id,
      namaProduk: produk.nama,
      harga: produk.harga,
      jumlah,
      catatan: typeof item.catatan === 'string' ? item.catatan : '',
    };
  });

  const kebutuhanStok = hitungKebutuhanStok(itemsPesanan);
  for (const [idProduk, jumlahBaru] of kebutuhanStok.entries()) {
    const produk = produkMap.get(idProduk);
    const stokTersedia = produk.stok + (stokLamaMap.get(idProduk) || 0);
    if (stokTersedia < jumlahBaru) {
      throw errorHttp(400, `Stok produk ${produk.nama} tidak mencukupi (tersedia ${stokTersedia})`);
    }
  }

  return { itemsPesanan, subtotal, kebutuhanStok };
}

exports.create = async (req, res) => {
  if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
    throw errorHttp(400, 'Body pesanan harus berupa object JSON');
  }
  if (req.body.status !== undefined) {
    throw errorHttp(400, 'Status pesanan ditentukan otomatis saat pesanan dibuat');
  }

  const { itemsPesanan, subtotal, kebutuhanStok } = await buatItemsPesanan(req.body.items);
  const biayaInput = biayaDariBody(req.body);
  const rincian = hitungRincianPesanan(
    subtotal,
    biayaInput === undefined ? 0 : biayaInput
  );
  const { alamat, eWallet } = validasiPengirimanDanPembayaran({
    metodeAntar: req.body.metodeAntar,
    alamat: req.body.alamat || req.user.alamat,
    metodePembayaran: req.body.metodePembayaran,
    eWallet: req.body.eWallet,
  });

  await kurangiStok(kebutuhanStok);
  try {
    const pesanan = await Pesanan.create({
      idUser: req.user.id,
      namaUser: req.user.nama,
      items: itemsPesanan,
      ...rincian,
      metodeAntar: req.body.metodeAntar,
      alamat,
      metodePembayaran: req.body.metodePembayaran,
      eWallet,
    });
    res.status(201).json(pesanan);
  } catch (err) {
    await kembalikanStok(kebutuhanStok);
    throw err;
  }
};

exports.getAll = async (req, res) => {
  const filter = {};
  if (req.query.namaUser) {
    filter.namaUser = { $regex: escapeRegex(req.query.namaUser), $options: 'i' };
  }
  if (req.query.produk) {
    const produk = String(req.query.produk);
    if (mongoose.Types.ObjectId.isValid(produk)) {
      filter['items.idProduk'] = produk;
    } else {
      filter['items.namaProduk'] = { $regex: escapeRegex(produk), $options: 'i' };
    }
  }

  const page = angkaAman(req.query.page, 1, 1, Number.MAX_SAFE_INTEGER);
  const limit = angkaAman(req.query.limit, LIMIT_DEFAULT, 1, LIMIT_MAKS);

  const sortParam = String(req.query.sort || '-createdAt');
  const arah = sortParam.startsWith('-') ? -1 : 1;
  const sortField = sortParam.replace(/^-/, '');
  if (!FIELD_SORT.includes(sortField)) {
    throw errorHttp(400, `sort hanya boleh: ${FIELD_SORT.join(', ')}`);
  }

  let select = '';
  if (req.query.fields) {
    const fields = String(req.query.fields).split(',').map((f) => f.trim());
    if (!fields.every((f) => FIELD_BOLEH_DIPILIH.includes(f))) {
      throw errorHttp(400, `fields hanya boleh: ${FIELD_BOLEH_DIPILIH.join(', ')}`);
    }
    select = fields.join(' ');
  }

  const query = Pesanan.find(filter)
    .select(select)
    .sort({ [sortField]: arah, _id: 1 })
    .skip((page - 1) * limit)
    .limit(limit);

  query.populate('idUser', 'nama email noTelp alamat');
  query.populate('items.idProduk', 'nama kategori harga');

  const [data, total] = await Promise.all([query, Pesanan.countDocuments(filter)]);

  res.json({
    data: data.map(tampilkanDenganTotal),
    page,
    limit,
    total,
    totalPages: Math.ceil(total / limit),
  });
};

exports.getById = async (req, res) => {
  const target = validasiIdAtauKodePesanan(req.params.idPesanan);

  const filter = target.tipe === 'objectId'
    ? { _id: target.nilai }
    : { idPesanan: target.nilai };
  if (req.user.role !== 'admin') filter.idUser = req.user.id;

  const data = await Pesanan.findOne(filter)
    .populate('idUser', 'nama email noTelp alamat')
    .populate('items.idProduk', 'nama kategori harga');
  if (!data) throw errorHttp(404, 'Data tidak ditemukan');
  res.json(tampilkanDenganTotal(data));
};

exports.getByUser = async (req, res) => {
  const { idUser } = req.params;
  validasiObjectId(idUser, 'idUser');

  if (req.user.role !== 'admin' && String(req.user.id) !== String(idUser)) {
    throw errorHttp(403, 'Akses ditolak: Anda hanya dapat melihat pesanan milik sendiri');
  }

  const data = await Pesanan.find({ idUser })
    .populate('idUser', 'nama email noTelp alamat')
    .populate('items.idProduk', 'nama kategori harga');
  res.json(data.map(tampilkanDenganTotal));
};

exports.update = async (req, res) => {
  const target = validasiIdAtauKodePesanan(req.params.id);
  if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
    throw errorHttp(400, 'Body pesanan harus berupa object JSON');
  }

  const pesanan = target.tipe === 'objectId'
    ? await Pesanan.findById(target.nilai)
    : await Pesanan.findOne({ idPesanan: target.nilai });
  if (!pesanan) throw errorHttp(404, 'Data tidak ditemukan');

  const isAdmin = req.user.role === 'admin';
  if (!isAdmin) {
    if (String(pesanan.idUser) !== String(req.user.id)) {
      throw errorHttp(403, 'Akses ditolak: Anda hanya dapat mengubah pesanan milik sendiri');
    }
    if (req.body.status !== undefined) {
      throw errorHttp(403, 'Hanya admin yang dapat mengubah status pesanan');
    }
    if (pesanan.status !== 'Diproses') {
      throw errorHttp(400, 'Pesanan yang sudah diproses tidak dapat diubah');
    }
  }

  const perubahan = {};
  for (const field of ['metodeAntar', 'alamat', 'metodePembayaran', 'eWallet']) {
    if (req.body[field] !== undefined) perubahan[field] = req.body[field];
  }
  if (isAdmin && req.body.status !== undefined) {
    perubahan.status = req.body.status;
  }

  const hasilValidasi = validasiPengirimanDanPembayaran({
    metodeAntar: perubahan.metodeAntar ?? pesanan.metodeAntar,
    alamat: perubahan.alamat ?? pesanan.alamat,
    metodePembayaran: perubahan.metodePembayaran ?? pesanan.metodePembayaran,
    eWallet: perubahan.eWallet ?? pesanan.eWallet,
  });
  perubahan.alamat = hasilValidasi.alamat;

  const updateQuery = { $set: perubahan };
  if (hasilValidasi.eWallet !== undefined) {
    perubahan.eWallet = hasilValidasi.eWallet;
  } else {
    delete perubahan.eWallet;
    updateQuery.$unset = { eWallet: 1 };
  }

  const stokLama = hitungKebutuhanStok(pesanan.items);
  const tambahanStok = new Map();
  const pengembalianStok = new Map();
  let subtotalInput = pesanan.subtotal;

  if (req.body.items !== undefined) {
    const hasilItems = await buatItemsPesanan(req.body.items, stokLama);
    perubahan.items = hasilItems.itemsPesanan;
    subtotalInput = hasilItems.subtotal;

    const semuaId = new Set([...stokLama.keys(), ...hasilItems.kebutuhanStok.keys()]);
    for (const idProduk of semuaId) {
      const selisih = (hasilItems.kebutuhanStok.get(idProduk) || 0) - (stokLama.get(idProduk) || 0);
      if (selisih > 0) tambahanStok.set(idProduk, selisih);
      if (selisih < 0) pengembalianStok.set(idProduk, -selisih);
    }
  }

  const biayaInput = biayaDariBody(req.body);
  const biayaPengirimanInput = biayaInput === undefined ? pesanan.biayaPengiriman : biayaInput;
  const { subtotal, biayaPengiriman, total } = hitungRincianPesanan(
    subtotalInput,
    biayaPengirimanInput
  );
  perubahan.subtotal = subtotal;
  perubahan.biayaPengiriman = biayaPengiriman;
  perubahan.total = total;

  await kurangiStok(tambahanStok);
  try {
    const data = target.tipe === 'objectId'
      ? await Pesanan.findByIdAndUpdate(
        target.nilai,
        updateQuery,
        { returnDocument: 'after', runValidators: true }
      )
      : await Pesanan.findOneAndUpdate(
        { idPesanan: target.nilai },
        updateQuery,
        { returnDocument: 'after', runValidators: true }
      );
    await kembalikanStok(pengembalianStok);
    res.json(data);
  } catch (err) {
    await kembalikanStok(tambahanStok);
    throw err;
  }
};

exports.remove = async (req, res) => {
  const target = validasiIdAtauKodePesanan(req.params.id);
  const data = target.tipe === 'objectId'
    ? await Pesanan.findByIdAndDelete(target.nilai)
    : await Pesanan.findOneAndDelete({ idPesanan: target.nilai });
  if (!data) throw errorHttp(404, 'Data tidak ditemukan');

  if (data.status !== 'Selesai') {
    await kembalikanStok(hitungKebutuhanStok(data.items));
  }
  res.status(204).send();
};
