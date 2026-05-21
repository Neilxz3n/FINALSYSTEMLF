const mysql = require('mysql2/promise');
require('dotenv').config();

/**
 * MySQL connection pool.
 * Using a pool (not a single connection) is the production-safe approach
 * because it handles reconnects, concurrent queries and idle timeouts.
 */
const pool = mysql.createPool({
  host:               process.env.DB_HOST     || 'localhost',
  port:               parseInt(process.env.DB_PORT || '3306'),
  user:               process.env.DB_USER     || 'root',
  password:           process.env.DB_PASSWORD || '',
  database:           process.env.DB_NAME     || 'lost_found_db',
  waitForConnections: true,
  connectionLimit:    10,
  queueLimit:         0,
  // Return dates as JS Date objects, not strings
  dateStrings:        false,
});

module.exports = pool;
