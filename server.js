const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const os = require("os");

const root = __dirname;
const dataDir = path.join(root, "data");
const productsPath = path.join(dataDir, "products.json");
const subscribersPath = path.join(dataDir, "subscribers.json");
const ordersPath = path.join(dataDir, "orders.json");
const usersPath = path.join(dataDir, "users.json");
const sessionsPath = path.join(dataDir, "sessions.json");
const reviewsPath = path.join(dataDir, "reviews.json");
const messagesPath = path.join(dataDir, "messages.json");
const port = process.env.PORT || 3000;
const host = process.env.HOST || "0.0.0.0";
const storefrontPreview = process.env.STOREFRONT_PREVIEW === "1";
const previewFiles = new Set(["index.html", "manifest.json", "scene.js", "script.js", "styles.css"]);
const previewApi = new Set(["/api/products", "/api/delivery-options"]);
const ensureFile = (file, fallback) => { if (!fs.existsSync(file)) fs.writeFileSync(file, JSON.stringify(fallback, null, 2)); };
if (!storefrontPreview) {
  fs.mkdirSync(dataDir, {recursive:true});
  ensureFile(subscribersPath, []);
  ensureFile(ordersPath, []);
  ensureFile(usersPath, []);
  ensureFile(sessionsPath, {});
  ensureFile(reviewsPath, []);
  ensureFile(messagesPath, []);
}
const readJson = (file) => JSON.parse(fs.readFileSync(file, "utf8"));
const writeJson = (file, value) => fs.writeFileSync(file, JSON.stringify(value, null, 2));
const send = (res, status, payload, type = "application/json") => { const origin = res.req.headers.origin; const headers = {"Content-Type":type, "Access-Control-Allow-Credentials":"true"}; if (origin) headers["Access-Control-Allow-Origin"] = origin; res.writeHead(status, headers); res.end(type === "application/json" ? JSON.stringify(payload) : payload); };
const body = (req) => new Promise((resolve, reject) => { let raw = ""; req.on("data", (chunk) => raw += chunk); req.on("end", () => { try { resolve(raw ? JSON.parse(raw) : {}); } catch { reject(new Error("Invalid JSON")); } }); });
const validEmail = (email) => typeof email === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
const deliveryOptions = [
  {id:"standard", name:"Standard delivery", description:"4–7 days", fee:0},
  {id:"express", name:"Express delivery", description:"1–2 days", fee:149}
];
const paymentMethods = new Set(["cod", "upi", "card"]);
const parseCookies = (header = "") => Object.fromEntries(header.split(";").map((part) => part.trim().split("=")).filter((part) => part.length === 2).map(([key, value]) => [key, decodeURIComponent(value)]));
const publicUser = ({passwordHash, passwordSalt, ...user}) => user;
const hashPassword = (password, salt = crypto.randomBytes(16).toString("hex")) => new Promise((resolve, reject) =>
  crypto.scrypt(password, salt, 64, (error, derivedKey) => error ? reject(error) : resolve({salt, hash:derivedKey.toString("hex")}))
);
const authenticate = (req) => {
  const token = parseCookies(req.headers.cookie).kage_session;
  if (!token) return null;
  const sessions = readJson(sessionsPath);
  const session = sessions[token];
  if (!session || session.expiresAt < Date.now()) return null;
  return readJson(usersPath).find((user) => user.id === session.userId) || null;
};
const setSessionCookie = (res, token, maxAge = 60 * 60 * 24 * 30) =>
  res.setHeader("Set-Cookie", `kage_session=${encodeURIComponent(token)}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${maxAge}`);

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  if (storefrontPreview && url.pathname.startsWith("/api/")) {
    const publicRequest = url.pathname === "/api/health" || previewApi.has(url.pathname) || /^\/api\/products\/\d+(\/reviews)?$/.test(url.pathname);
    if (req.method !== "GET" || !publicRequest) return send(res, 403, {error:"This feature is unavailable in the storefront preview."});
  }
  if (req.method === "OPTIONS") { res.writeHead(204, {"Access-Control-Allow-Origin": req.headers.origin || "*", "Access-Control-Allow-Credentials":"true", "Access-Control-Allow-Headers":"Content-Type", "Access-Control-Allow-Methods":"GET,POST,OPTIONS"}); return res.end(); }
  if (url.pathname === "/api/health") return send(res, 200, {status:"ok", service:"kage-api"});
  if (url.pathname === "/api/products" && req.method === "GET") return send(res, 200, readJson(productsPath));
  if (url.pathname.match(/^\/api\/products\/\d+\/reviews$/) && req.method === "GET") {
    const productId = Number(url.pathname.split("/")[3]);
    return send(res, 200, readJson(reviewsPath).filter((review) => review.productId === productId));
  }
  if (url.pathname.startsWith("/api/products/") && req.method === "GET") {
    const product = readJson(productsPath).find((entry) => entry.id === Number(url.pathname.split("/").pop()));
    return product ? send(res, 200, product) : send(res, 404, {error:"Product not found."});
  }
  if (url.pathname === "/api/delivery-options" && req.method === "GET") return send(res, 200, deliveryOptions);
  if (url.pathname === "/api/auth/register" && req.method === "POST") {
    try {
      const {name, email, password} = await body(req);
      const normalizedEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
      if (!name || !validEmail(normalizedEmail) || typeof password !== "string" || password.length < 8) return send(res, 400, {error:"Name, a valid email, and a password of at least 8 characters are required."});
      const users = readJson(usersPath);
      if (users.some((user) => user.email === normalizedEmail)) return send(res, 409, {error:"An account with that email already exists."});
      const {salt, hash} = await hashPassword(password);
      const user = {id:crypto.randomUUID(), name:String(name).trim(), email:normalizedEmail, passwordSalt:salt, passwordHash:hash, createdAt:new Date().toISOString()};
      users.push(user); writeJson(usersPath, users);
      const token = crypto.randomBytes(32).toString("hex"); const sessions = readJson(sessionsPath);
      sessions[token] = {userId:user.id, expiresAt:Date.now() + 30 * 24 * 60 * 60 * 1000}; writeJson(sessionsPath, sessions); setSessionCookie(res, token);
      return send(res, 201, {user:publicUser(user)});
    } catch (error) { return send(res, 400, {error:error.message}); }
  }
  if (url.pathname === "/api/auth/login" && req.method === "POST") {
    try {
      const {email, password} = await body(req); const normalizedEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
      const user = readJson(usersPath).find((entry) => entry.email === normalizedEmail);
      if (!user || typeof password !== "string") return send(res, 401, {error:"Invalid email or password."});
      const {hash} = await hashPassword(password, user.passwordSalt);
      if (!crypto.timingSafeEqual(Buffer.from(hash, "hex"), Buffer.from(user.passwordHash, "hex"))) return send(res, 401, {error:"Invalid email or password."});
      const token = crypto.randomBytes(32).toString("hex"); const sessions = readJson(sessionsPath);
      sessions[token] = {userId:user.id, expiresAt:Date.now() + 30 * 24 * 60 * 60 * 1000}; writeJson(sessionsPath, sessions); setSessionCookie(res, token);
      return send(res, 200, {user:publicUser(user)});
    } catch (error) { return send(res, 400, {error:error.message}); }
  }
  if (url.pathname === "/api/auth/me" && req.method === "GET") {
    const user = authenticate(req); return user ? send(res, 200, publicUser(user)) : send(res, 401, {error:"Authentication required."});
  }
  if (url.pathname === "/api/auth/logout" && req.method === "POST") {
    const token = parseCookies(req.headers.cookie).kage_session; const sessions = readJson(sessionsPath);
    if (token) { delete sessions[token]; writeJson(sessionsPath, sessions); } setSessionCookie(res, "", 0);
    return send(res, 200, {message:"Logged out."});
  }
  if (url.pathname === "/api/orders" && req.method === "GET") {
    const user = authenticate(req); if (!user) return send(res, 401, {error:"Authentication required."});
    const orders = readJson(ordersPath).filter((order) => order.userId === user.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return send(res, 200, orders);
  }
  if (url.pathname === "/api/newsletter" && req.method === "POST") {
    try { const {email} = await body(req); if (!validEmail(email)) return send(res, 400, {error:"Enter a valid email address."}); const subscribers = readJson(subscribersPath); if (!subscribers.includes(email.toLowerCase())) { subscribers.push(email.toLowerCase()); writeJson(subscribersPath, subscribers); } return send(res, 201, {message:"You're on the list. Welcome to the inner circle."}); } catch (error) { return send(res, 400, {error:error.message}); }
  }
  if (url.pathname === "/api/support" && req.method === "POST") {
    try {
      const message = await body(req);
      if (!message.name || !validEmail(message.email) || !message.message) return send(res, 400, {error:"Name, valid email, and a message are required."});
      const messages = readJson(messagesPath); messages.push({id:crypto.randomUUID(), name:String(message.name).trim(), email:message.email.toLowerCase(), message:String(message.message).trim(), createdAt:new Date().toISOString()}); writeJson(messagesPath, messages);
      return send(res, 201, {message:"Your message is with the KAGE support crew. We’ll reply soon."});
    } catch (error) { return send(res, 400, {error:error.message}); }
  }
  if (url.pathname === "/api/orders" && req.method === "POST") {
    try {
      const user = authenticate(req); if (!user) return send(res, 401, {error:"Please log in before placing an order."});
      const order = await body(req); const option = deliveryOptions.find((entry) => entry.id === order.deliveryMethod);
      if (!order.customer || !validEmail(order.customer.email) || !order.customer.customerName || !order.customer.address || !option || !paymentMethods.has(order.paymentMethod) || !Array.isArray(order.items) || !order.items.length) return send(res, 400, {error:"Please complete your details, delivery method, payment method, and add an item."});
      const catalog = readJson(productsPath); let subtotal = 0;
      const items = order.items.map((item) => { const product = catalog.find((entry) => entry.id === item.id); const quantity = Math.max(1, Number(item.quantity) || 1); if (product) subtotal += product.price * quantity; return {id:item.id, quantity}; }).filter((item) => catalog.some((product) => product.id === item.id));
      if (!items.length) return send(res, 400, {error:"Your cart contains no valid products."});
      const orders = readJson(ordersPath);
      const isFirstOrder = !orders.some((entry) => entry.userId === user.id);
      const coupon = typeof order.coupon === "string" ? order.coupon.trim().toUpperCase() : "";
      const couponValid = coupon === "KAGE5" && !isFirstOrder;
      const discount = isFirstOrder ? Math.round(subtotal * 0.03) : couponValid ? Math.round(subtotal * 0.05) : 0;
      const total = subtotal - discount + option.fee;
      const saved = {orderId:`KAGE-${crypto.randomBytes(3).toString("hex").toUpperCase()}`, userId:user.id, customer:order.customer, items, deliveryMethod:option.id, deliveryAddress:order.customer.address, deliveryFee:option.fee, subtotal, discount, discountLabel:isFirstOrder ? "3% first-order discount" : couponValid ? "5% KAGE5 coupon" : null, coupon:couponValid ? coupon : null, paymentMethod:order.paymentMethod, paymentStatus:order.paymentMethod === "cod" ? "pending" : "authorized_test", status:"pending", total, createdAt:new Date().toISOString()};
      orders.push(saved); writeJson(ordersPath, orders); return send(res, 201, saved);
    } catch (error) { return send(res, 400, {error:error.message}); }
  }
  const requested = url.pathname === "/" ? "index.html" : url.pathname.slice(1);
  const file = path.resolve(root, requested);
  if (!previewFiles.has(requested) && !file.startsWith(path.join(root, "assets") + path.sep)) return send(res, 404, {error:"Not found"});
  const blocked = file === path.join(root, "server.js") || file.startsWith(dataDir + path.sep) || file.startsWith(path.join(root, ".git") + path.sep);
  if (!file.startsWith(root + path.sep) || blocked || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return send(res, 404, {error:"Not found"});
  const types = {".html":"text/html; charset=utf-8", ".js":"text/javascript; charset=utf-8", ".mjs":"text/javascript; charset=utf-8", ".css":"text/css; charset=utf-8", ".json":"application/json", ".svg":"image/svg+xml", ".png":"image/png", ".jpg":"image/jpeg", ".jpeg":"image/jpeg", ".webp":"image/webp", ".avif":"image/avif", ".glb":"model/gltf-binary", ".gltf":"model/gltf+json", ".bin":"application/octet-stream", ".hdr":"application/octet-stream", ".ktx2":"image/ktx2", ".woff2":"font/woff2"};
  res.writeHead(200, {"Content-Type":types[path.extname(file).toLowerCase()] || "application/octet-stream", "Cache-Control":"no-cache"});
  if (storefrontPreview && requested === "index.html") {
    const html = fs.readFileSync(file, "utf8").replace("<body>", '<body data-storefront-preview>');
    return res.end(html);
  }
  res.end(fs.readFileSync(file));
});
server.listen(port, host, () => {
  const addresses = Object.values(os.networkInterfaces()).flat().filter((entry) => entry && entry.family === "IPv4" && !entry.internal).map((entry) => entry.address);
  console.log(`KAGE storefront running at http://localhost:${port}`);
  addresses.forEach((address) => console.log(`LAN access: http://${address}:${port}`));
});
