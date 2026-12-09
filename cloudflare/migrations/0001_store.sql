CREATE TABLE products (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, character TEXT NOT NULL,
  series TEXT NOT NULL, category TEXT NOT NULL, type TEXT NOT NULL,
  image TEXT NOT NULL, badge TEXT NOT NULL DEFAULT '', price INTEGER NOT NULL CHECK(price > 0),
  old INTEGER NOT NULL DEFAULT 0, stock INTEGER NOT NULL DEFAULT 0 CHECK(stock >= 0),
  revision INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE orders (
  orderId TEXT PRIMARY KEY, owner TEXT NOT NULL, requestKey TEXT NOT NULL,
  customer TEXT NOT NULL, items TEXT NOT NULL, deliveryMethod TEXT NOT NULL,
  subtotal INTEGER NOT NULL, discount INTEGER NOT NULL, total INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','shipped','delivered')),
  createdAt TEXT NOT NULL, UNIQUE(owner, requestKey)
);
CREATE INDEX orders_owner_date ON orders(owner, createdAt DESC);
CREATE INDEX orders_date ON orders(createdAt DESC);
CREATE TRIGGER reserve_stock AFTER INSERT ON orders BEGIN
  UPDATE products SET stock = stock - (
    SELECT json_extract(value,'$.quantity') FROM json_each(NEW.items)
    WHERE json_extract(value,'$.id') = products.id
  ), revision = revision + 1
  WHERE id IN (SELECT json_extract(value,'$.id') FROM json_each(NEW.items));
END;
CREATE TABLE subscribers (email TEXT PRIMARY KEY);
CREATE TABLE messages (id INTEGER PRIMARY KEY, email TEXT NOT NULL, name TEXT NOT NULL, message TEXT NOT NULL);
