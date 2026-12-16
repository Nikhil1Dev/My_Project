const fs = require('node:fs');
const path = require('node:path');

const schema = `
CREATE TABLE IF NOT EXISTS local_customers (
  id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT NOT NULL,
  password TEXT NOT NULL, created TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  digest TEXT PRIMARY KEY, account TEXT NOT NULL, profile TEXT NOT NULL,
  expires BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS session_account ON sessions(account);p[]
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

async function openDatabase(config) {
  if (!config.databaseUrl) {
    const {DatabaseSync} = require('node:sqlite');
    fs.mkdirSync(config.dir, {recursive:true, mode:0o700});
    const db = new DatabaseSync(path.join(config.dir, 'store.sqlite'));
    db.exec('PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL;'+schema);
    return {
      query:async (sql,...params) => db.prepare(sql).all(...params),
      close:() => db.close()
    };
  }
  const {Pool} = require('pg');
  const url = new URL(config.databaseUrl);
  if (url.search) throw new Error('Supply a PostgreSQL URL without query parameters. TLS is required.');
  const pool = new Pool({
    connectionString:url.href, max:4, connectionTimeoutMillis:8000,
    ssl:{rejectUnauthorized:true, ...(config.ca ? {ca:config.ca} : {})}
  });
  // Pin the schema on each checkout, including connections from a session pooler.
  async function query(sql,...params) {
    const client = await pool.connect();
    try {
      await client.query('SET search_path TO kage_private');
      let i=0;
      return (await client.query(sql.replace(/\?/g,()=>'$'+(++i)),params)).rows;
    } finally { client.release(); }
  }
  await pool.query('CREATE SCHEMA IF NOT EXISTS kage_private; REVOKE ALL ON SCHEMA kage_private FROM PUBLIC;');
  await query(schema);
  for (const table of ['local_customers','sessions','seller_codes','orders','subscribers','messages','limits']) {
    await query('ALTER TABLE '+table+' ENABLE ROW LEVEL SECURITY');
    await query('REVOKE ALL ON '+table+' FROM PUBLIC');
  }
  return {query,close:()=>pool.end()};
}
module.exports = {openDatabase};
