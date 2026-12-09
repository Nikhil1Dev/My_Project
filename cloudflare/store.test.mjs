import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { handle } from "./store.mjs";

const origin = "https://store.example";
const shopper = {id:"alice",email:"alice@example.test",seller:false};
const seller = {id:"seller",email:"seller@example.test",seller:true};
function fixture(t) {
  const sql = new DatabaseSync(":memory:");
  t.after(() => sql.close());
  for (const file of ["0001_store","0002_catalog","0003_sessions"]) sql.exec(readFileSync(new URL("./migrations/"+file+".sql",import.meta.url),"utf8"));
  function prepare(query,values=[]) {
    const statement = sql.prepare(query);
    return {bind:(...v)=>prepare(query,v),first:()=>statement.get(...values),all:()=>({results:statement.all(...values)}),run:()=>({meta:statement.run(...values)})};
  }
  const env = {DB:{prepare},WRITES:{limit:()=>({success:true})}};
  return { env, call:(path,user,data,headers={}) => handle(new Request(origin+path,{
    method:data ? "POST" : "GET", headers:{"Content-Type":"application/json",Origin:origin,...headers},
    body:data && JSON.stringify(data)
  }),env,user === undefined ? undefined : async () => user)};
}
const order = {customer:{customerName:"A",phone:"9876543210",address:"Test address",city:"Test city",postalCode:"400001",email:"alice@example.test"},
  deliveryMethod:"standard",paymentMethod:"cod",items:[{id:1,quantity:1,price:1}]};

test("protected routes fail closed, including missing Access configuration",async t=>{
  const {call} = fixture(t);
  assert.equal((await call("/account/shop",undefined)).status,303);
  for (const path of ["/account/seller","/account/api/orders","/account/api/seller/orders"]) {
    assert.equal((await call(path,undefined)).status,401);
  }
  assert.equal((await call("/account/api/seller/orders",shopper)).status,403);
  assert.equal((await call("/account/api/seller/products",shopper,{seller:true})).status,403);
  assert.equal((await call("/account/api/orders",shopper,order,{Origin:"https://elsewhere.example"})).status,403);
});

test("seller inventory, checkout retry, fulfillment and private order history",async t=>{
  const {call} = fixture(t);
  const products = await (await call("/api/products",null)).json();
  assert.equal(products.length,8);
  const product = {...products[0],stock:2};
  const key = {"Idempotency-Key":crypto.randomUUID()};
  assert.equal((await call("/account/api/orders",shopper,order,key)).status,409);
  assert.equal((await call("/account/api/seller/products/1",seller,product)).status,200);
  const receipt = await (await call("/account/api/orders",shopper,order,key)).json();
  assert.equal(receipt.total,product.price-Math.round(product.price*.03));
  assert.deepEqual(await (await call("/account/api/orders",shopper,order,key)).json(),receipt);
  assert.equal((await (await call("/api/products/1",null)).json()).stock,1);
  assert.equal((await call("/account/api/seller/products/1",seller,product)).status,409);
  const unavailable = {...order,items:[{id:1,quantity:1},{id:2,quantity:1}]};
  assert.equal((await call("/account/api/orders",shopper,unavailable,{"Idempotency-Key":crypto.randomUUID()})).status,409);
  assert.equal((await (await call("/api/products/1",null)).json()).stock,1);
  assert.deepEqual(await (await call("/account/api/orders",{...shopper,id:"bob"})).json(),[]);
  const listing = await (await call("/account/api/seller/orders",seller)).json();
  assert.equal(listing.orders[0].items[0].name,product.name);
  assert.equal(listing.orders[0].customer.city,"Test city");
  assert.equal((await call("/account/api/seller/orders",seller,{orderId:receipt.orderId,status:"delivered"})).status,409);
  for (const status of ["shipped","delivered"]) {
    assert.equal((await call("/account/api/seller/orders",seller,{orderId:receipt.orderId,status})).status,200);
    assert.equal((await (await call("/account/api/orders",shopper)).json())[0].status,status);
  }
});
test("creating a product and limits on writes",async t=>{
  const {call,env} = fixture(t);
  const p = await (await call("/api/products/1",null)).json();
  assert.equal((await call("/account/api/seller/products",seller,{...p,price:-1})).status,400);
  assert.equal((await call("/account/api/seller/products",seller,{...p,name:"New collectible",stock:7})).status,200);
  assert.equal((await (await call("/api/products/9",null)).json()).stock,7);
  env.WRITES.limit = () => ({success:false});
  assert.equal((await call("/api/newsletter",null,{email:"reader@example.test"})).status,429);
});
