const mongoose = require('mongoose');

let cached = global.mongoose;

if (!cached) {
    cached = global.mongoose = {
        conn: null,
        promise: null
    };
}

async function connectDB() {
    const dbUri = process.env.DB_URI || process.env.MONGODB_URI;
    if (!dbUri) {
        throw new Error('DB_URI belum dikonfigurasi');
    }

    if (mongoose.connection.readyState === 1) return mongoose;
    if (mongoose.connection.readyState !== 2) cached.promise = null;

    if (!cached.promise) {
        cached.promise = mongoose.connect(dbUri, { authSource: 'admin' })
            .catch((error) => {
                cached.promise = null;
                throw error;
            });
    }

    try {
        await cached.promise;
        cached.conn = mongoose;
        console.log('MongoDB Atlas connected');
        return cached.conn;
    } catch (error) {
        cached.promise = null;
        throw error;
    }
}

module.exports = connectDB;