CREATE TABLE customer_sessions (
  digest TEXT PRIMARY KEY, subject TEXT NOT NULL, name TEXT NOT NULL,
  email TEXT NOT NULL, expires INTEGER NOT NULL
);
CREATE INDEX session_expiry ON customer_sessions(expires);
