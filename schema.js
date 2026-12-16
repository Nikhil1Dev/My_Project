const schema = `
CREATE TABLE IF NOT EXISTS local_customers (
  id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT NOT NULL,
  password TEXT NOT NULL, created TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  digest TEXT PRIMARY KEY, account TEXT NOT NULL, profile TEXT NOT NULL,
  expires BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS session_account ON sessions(account);
CREATE TABLE IF NOT EXISTS seller_codes (
  identity TEXT PRIMARY KEY, last_step BIGINT NOT NULL
);
CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY, customer TEXT NOT NULL, created TEXT NOT NULL, payload TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS order_customer ON orders(customer,created);
CREATE TABLE IF NOT EXISTS subscribers (email TEXT PRIMARY KEY);
CREATE TABLE IF NOT EXISTS messages (id TEXT PRIMARY KEY, payload TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS limits (
  bucket TEXT PRIMARY KEY, attempts INTEGER NOT NULL, expires BIGINT NOT NULL
);
`;

module.exports = schema;
