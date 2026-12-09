export class Problem extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
export function field(value, name, max = 120) {
  if (typeof value !== "string" || !value.trim() || value.length > max) throw new Problem(400, "Check the " + name + " field.");
  return value.trim();
}
export function emailField(value) {
  const email = field(value, "email", 254).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Problem(400, "Enter a valid email.");
  return email;
}
export function integer(value, min, max, name) {
  if (!Number.isSafeInteger(value) || value < min || value > max) throw new Problem(400, "Enter a valid " + name + ".");
  return value;
}

export async function placeOrder(db, user, input, key) {
  if (!/^[a-z0-9-]{36}$/i.test(key || "")) throw new Problem(400, "Reopen checkout and try again.");
  const receipt = () => db.prepare("SELECT orderId, discount, total FROM orders WHERE owner=? AND requestKey=?").bind(user.id,key).first();
  const existing = await receipt();
  if (existing) return existing;
  if (input.paymentMethod !== "cod" || !["standard","express"].includes(input.deliveryMethod)) throw new Problem(400,"Choose cash on delivery and a delivery method.");
  const customer = {};
  for (const name of ["customerName","phone","address","city","postalCode"]) customer[name] = field(input.customer?.[name], name, name === "address" ? 500 : 100);
  customer.email = emailField(input.customer?.email);
  if (!/^[1-9]\d{5}$/.test(customer.postalCode) || !/^[+\d ()-]{7,20}$/.test(customer.phone)) throw new Problem(400,"Check your phone number and Indian PIN code.");
  if (!Array.isArray(input.items) || !input.items.length || input.items.length > 60) throw new Problem(400,"Check the items in your bag.");
  const items = input.items.map(item => ({
    id: integer(item?.id,1,Number.MAX_SAFE_INTEGER,"product"),
    quantity: integer(item?.quantity,1,99,"quantity")
  }));
  if (new Set(items.map(item => item.id)).size !== items.length) throw new Problem(400,"Each product must appear once.");
  const id = "KAGE-" + crypto.randomUUID();
  const fee = input.deliveryMethod === "express" ? 149 : 0;
  // Snapshot current prices, check all quantities and reserve stock in one SQLite statement.
  const sql = `WITH lines AS (
    SELECT p.id,p.name,p.price,json_extract(j.value,'$.quantity') AS qty
    FROM json_each(?) j JOIN products p ON p.id=json_extract(j.value,'$.id')
    WHERE p.stock >= json_extract(j.value,'$.quantity')
  ), cart AS (
    SELECT json_group_array(json_object('id',id,'name',name,'price',price,'quantity',qty)) AS items,
      sum(price*qty) AS subtotal FROM lines HAVING count(*)=?
  ), priced AS (
    SELECT *,CAST(round(subtotal * CASE WHEN NOT EXISTS (SELECT 1 FROM orders WHERE owner=?) THEN 0.03
      WHEN ?='KAGE5' THEN 0.05 ELSE 0 END) AS INTEGER) AS discount FROM cart
  )
  INSERT INTO orders(orderId,owner,requestKey,customer,items,deliveryMethod,subtotal,discount,total,createdAt)
  SELECT ?,?,?,?,items,?,subtotal,discount,subtotal-discount+?,? FROM priced WHERE 1
  ON CONFLICT(owner,requestKey) DO NOTHING`;
  await db.prepare(sql).bind(JSON.stringify(items),items.length,user.id,String(input.coupon || "").trim().toUpperCase(),
    id,user.id,key,JSON.stringify(customer),input.deliveryMethod,fee,new Date().toISOString()).run();
  const result = await receipt();
  if (!result) throw new Problem(409,"Stock changed. Refresh the collection and check your bag.");
  return result;
}
