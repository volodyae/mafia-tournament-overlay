const { Pool } = require('pg');
require('dotenv').config({ path: require('path').join(__dirname, '../.env') });

let poolConfig;

if (process.env.DATABASE_URL) {
  // Render / облачные хостинги передают одну строку подключения
  poolConfig = {
    connectionString: process.env.DATABASE_URL,
    ssl: { rejectUnauthorized: false },
    max: 8,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000,
  };
} else {
  // Локальная разработка
  poolConfig = {
    host: process.env.DB_HOST,
    port: process.env.DB_PORT,
    database: process.env.DB_NAME,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    max: 20,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 2000,
  };
}

const pool = new Pool(poolConfig);

pool.on('connect', () => {
  console.log('✅ Connected to PostgreSQL database');
});

pool.on('error', (err) => {
  console.warn('⚠️ Idle PostgreSQL client disconnected (will reconnect automatically):', err.message);
});

module.exports = pool;
