const express = require('express');
const router = express.Router();
const pesananController = require('../controllers/pesananController');
const verifyToken = require('../middlewares/verifyToken');
const hanyaRole = require('../middlewares/hanyaRole');

router.get('/', verifyToken, hanyaRole('admin'), pesananController.getAll);
router.get('/user/:idUser', verifyToken, pesananController.getByUser);
router.get('/:idPesanan', verifyToken, pesananController.getById);
router.post('/', verifyToken, hanyaRole('customer', 'admin'), pesananController.create);
router.put('/:id', verifyToken, hanyaRole('customer', 'admin'), pesananController.update);
router.delete('/:id', verifyToken, hanyaRole('admin'), pesananController.remove);

module.exports = router;
