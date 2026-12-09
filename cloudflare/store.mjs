import reviews from "../data/reviews.json" with { type: "json" };
import { verifiedIdentity } from "./identity.mjs";
import { googleLogin, customerIdentity, logout } from "./customers.mjs";
import { Problem, placeOrder, emailField, field, integer } from "./orders.mjs";

const json = (value, status = 200) => Response.json(value, {status, headers: {"Cache-Control":"private, no-store"}});
const productColumns = "id,name,character,series,category,type,image,badge,price,old,stock,revision";

async function readBody(request) {
  if (request.headers.get("Origin") !== new URL(request.url).origin) throw new Problem(403,"Open the store to continue.");
  if (request.headers.get("Content-Type")?.split(";")[0] !== "application/json") throw new Problem(415,"JSON required.");
  const reader = request.body?.getReader();
  if (!reader) throw new Problem(400,"Missing form data.");
  const chunks = [];
  let length = 0;
  while (true) {
    const {done,value} = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > 16384) { await reader.cancel(); throw new Problem(413,"Form is too large."); }
    chunks.push(value);
  }
  try {
    const data = JSON.parse(await new Blob(chunks).text());
    if (data && typeof data === "object" && !Array.isArray(data)) return data;
  } catch {}
  throw new Problem(400,"Invalid form data.");
}

async function saveProduct(db,input,id) {
  const fields = ["name","character","series","category","type"].map(name => field(input[name],name));
  const image = field(input.image,"image URL",1024);
  let parsed;
  try { parsed = new URL(image); } catch {}
  if (parsed?.protocol !== "https:" || parsed.username || parsed.password) throw new Problem(400,"Enter a public HTTPS image URL.");
  const price = integer(input.price,1,1000000,"price");
  const stock = integer(input.stock,0,100000,"stock quantity");
  if (!id) {
    await db.prepare("INSERT INTO products(name,character,series,category,type,image,price,stock) VALUES(?,?,?,?,?,?,?,?)").bind(...fields,image,price,stock).run();
  } else {
    const result = await db.prepare("UPDATE products SET name=?,character=?,series=?,category=?,type=?,image=?,price=?,stock=?,revision=revision+1 WHERE id=? AND revision=?")
      .bind(...fields,image,price,stock,id,integer(input.revision,1,Number.MAX_SAFE_INTEGER,"revision")).run();
    if (!result.meta.changes) throw new Problem(409,"Stock or product details changed. Reload the product before editing.");
  }
  return json({message:"Product saved."});
}

async function dispatch(request,env,identity) {
  const url = new URL(request.url);
  const path = url.pathname;
  const get = request.method === "GET";
  const post = request.method === "POST";
  const db = env.DB;
  if (get && path === "/api/health") return json({service:"kage-api",status:"ok"});
  if (get && ["/account/login","/account/callback"].includes(path)) return googleLogin(request,env);
  const privatePath = path.startsWith("/account/");
  const seller = path === "/account/seller" || path.startsWith("/account/api/seller/");
  const resolveUser = identity || (seller ? verifiedIdentity : customerIdentity);
  const user = privatePath ? await resolveUser(request,env) : null;
  if (get && path === "/account/shop" && !user) {
    const login = new URL("/account/login",url);
    login.searchParams.set("view",url.searchParams.get("view") === "checkout" ? "checkout" : "account");
    return new Response(null,{status:303,headers:{Location:login.href,"Cache-Control":"no-store"}});
  }
  if (privatePath && !user) throw new Problem(401,"Please sign in to continue.");
  if (seller && !user?.seller) throw new Problem(403,"Seller access required.");
  if (get && (path === "/account/shop" || path === "/account/seller")) {
    const asset = path.endsWith("/seller") ? "/seller.html" : "/index.html";
    const response = await env.ASSETS.fetch(new Request(new URL(asset,url)));
    const page = new Response(response.body,response);
    page.headers.set("Cache-Control","private, no-store");
    return page;
  }
  if (get && path === "/seller.html") return Response.redirect(new URL("/account/seller",url),302);
  if (get && path === "/") return env.ASSETS.fetch(new Request(new URL("/index.html",url)));
  if (!privatePath && !path.startsWith("/api/")) return env.ASSETS.fetch(request);
  if (get && path === "/account/api/me") return json(user);
  if (get && path === "/api/products") return json((await db.prepare("SELECT " + productColumns + " FROM products ORDER BY id").all()).results);
  const detail = /^\/api\/products\/(\d+)(\/reviews)?$/.exec(path);
  if (get && detail) {
    if (detail[2]) return json(reviews.filter(review => review.productId === Number(detail[1])));
    const product = await db.prepare("SELECT " + productColumns + " FROM products WHERE id=?").bind(Number(detail[1])).first();
    if (!product) throw new Problem(404,"Product not found.");
    return json(product);
  }
  if (get && path === "/account/api/orders") return json((await db.prepare("SELECT orderId,total,status,createdAt FROM orders WHERE owner=? ORDER BY createdAt DESC").bind(user.id).all()).results);
  if (get && path === "/account/api/seller/orders") {
    const offset = integer(Number(url.searchParams.get("offset") || 0),0,10000000,"page");
    const rows = (await db.prepare("SELECT orderId,customer,items,status,total,deliveryMethod,createdAt FROM orders ORDER BY createdAt DESC,orderId DESC LIMIT 31 OFFSET ?").bind(offset).all()).results;
    return json({orders:rows.slice(0,30).map(row => ({...row,customer:JSON.parse(row.customer),items:JSON.parse(row.items)})),more:rows.length>30});
  }
  if (!post) throw new Problem(404,"Page not found.");
  const body = await readBody(request);
  if (path === "/account/api/logout") return logout(request,env);
  const limit = await env.WRITES.limit({key:user?.id || request.headers.get("CF-Connecting-IP") || "local"});
  if (!limit.success) throw new Problem(429,"Too many requests. Try again in a minute.");
  if (path === "/account/api/orders") return json(await placeOrder(db,user,body,request.headers.get("Idempotency-Key")),201);
  const product = /^\/account\/api\/seller\/products(?:\/(\d+))?$/.exec(path);
  if (product) return saveProduct(db,body,product[1] ? Number(product[1]) : null);
  if (path === "/account/api/seller/orders") {
    const previous = {shipped:"pending",delivered:"shipped"}[body.status];
    if (!["shipped","delivered"].includes(body.status)) throw new Problem(400,"Invalid order status.");
    const update = await db.prepare("UPDATE orders SET status=? WHERE orderId=? AND status=?").bind(body.status,field(body.orderId,"order"),previous).run();
    if (!update.meta.changes) throw new Problem(409,"This order has changed. Refresh the list.");
    return json({message:"Order updated."});
  }
  if (path === "/api/newsletter") {
    await db.prepare("INSERT INTO subscribers(email) VALUES(?) ON CONFLICT DO NOTHING").bind(emailField(body.email)).run();
    return json({message:"You’re on the list."},201);
  }
  if (path === "/api/support") {
    await db.prepare("INSERT INTO messages(email,name,message) VALUES(?,?,?)").bind(emailField(body.email),field(body.name,"name"),field(body.message,"message",2000)).run();
    return json({message:"Your message has been received."},201);
  }
  throw new Problem(404,"Page not found.");
}

export async function handle(request,env,identity) {
  let response;
  try { response = await dispatch(request,env,identity); }
  catch (err) {
    if (!(err instanceof Problem)) console.error("Store request failed", err.name);
    response = json({error:err instanceof Problem ? err.message : "Store temporarily unavailable."},err instanceof Problem ? err.status : 503);
  }
  const result = new Response(response.body,response);
  result.headers.set("X-Content-Type-Options","nosniff");
  result.headers.set("Referrer-Policy","same-origin");
  result.headers.set("X-Frame-Options","DENY");
  result.headers.set("Permissions-Policy","camera=(), microphone=(), geolocation=()");
  result.headers.set("Strict-Transport-Security","max-age=31536000");
  result.headers.set("Content-Security-Policy","frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'");
  return result;
}
export default { fetch: (request,env) => handle(request,env) };
