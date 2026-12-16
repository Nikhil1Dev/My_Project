const http = require('node:http');
const path = require('node:path');
const fs = require('node:fs');
const {openDatabase} = require('./database');
const {customer,google} = require('./customers');
const {digest,random,validEmail,matches,authenticator,cookie,setCookie,check,HttpError} = require('./security');

const dir=path.join(__dirname,'.private');
const products=require('./data/products.json');
const reviews=require('./data/reviews.json');
const deliveryOptions=[
  {id:'standard',name:'Standard delivery',description:'4–7 days',fee:0},
  {id:'express',name:'Express delivery',description:'1–2 days',fee:149}
];
function settings(env=process.env) {
  const secure=env.NODE_ENV==='production';
  const port=Number(env.PORT||3000);
  const origin=secure?env.APP_ORIGIN:'http://127.0.0.1:'+port;
  const sellerFile=path.join(dir,'seller.json');
  const seller=env.KAGE_SELLER || (!secure && fs.existsSync(sellerFile) && fs.readFileSync(sellerFile,'utf8'));
  const owner=seller?JSON.parse(seller):null;
  const supabase=env.SUPABASE_URL, key=env.SUPABASE_PUBLISHABLE_KEY;
  const databaseUrl=env.DATABASE_URL;
  if (secure && (!origin?.startsWith('https://') || new URL(origin).origin!==origin || !owner || !databaseUrl || !supabase || !key))
    throw new Error('Production requires an HTTPS APP_ORIGIN, database, Supabase Auth and a private seller. See README.');
  if (!!supabase!==!!key || (supabase && !supabase.startsWith('https://')) || (databaseUrl && !supabase))
    throw new Error('Check Supabase URL and publishable key. Local passwords cannot use a remote database.');
  if (owner && (!validEmail(owner.email)||!owner.secret||!/^[a-f0-9]{64}:[a-f0-9]{128}$/.test(owner.password)))
    throw new Error('Invalid seller configuration.');
  return {dir,secure,port,origin,owner,supabase,key,databaseUrl,ca:env.DATABASE_CA,
    google:!!supabase && env.GOOGLE_LOGIN==='true',sms:!!supabase && env.SMS_LOGIN==='true'};
}
async function body(req) {
  check(req.headers['content-type']?.split(';')[0].trim()==='application/json',415,'JSON required.');
  const chunks=[];
  let size=0;
  for await (const chunk of req) {
    size+=chunk.length;
    check(size<=65536,413,'Request too large.');
    chunks.push(chunk);
  }
  try {
    const data=JSON.parse(Buffer.concat(chunks).toString());
    if (data && typeof data==='object' && !Array.isArray(data)) return data;
  } catch {}
  throw new HttpError(400,'Invalid request.');
}
function send(res,status,data) {
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});
  res.end(JSON.stringify(data));
}
function redirect(res,location) {
  res.writeHead(303,{Location:location});
  res.end();
}
function serve(res,file) {
  const types={'.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript','.json':'application/json',
    '.svg':'image/svg+xml','.glb':'model/gltf-binary','.jpg':'image/jpeg','.png':'image/png','.webp':'image/webp','.woff2':'font/woff2'};
  const type=types[path.extname(file)];
  const target=path.join(__dirname,file);
  check(type && fs.statSync(target,{throwIfNoEntry:false})?.isFile(),404,'Not found.');
  res.writeHead(200,{'Content-Type':type});
  fs.createReadStream(target).on('error',()=>res.destroy()).pipe(res);
}

async function createServer(config=settings()) {
  const db=await openDatabase(config);
  const {query}=db;
  const {secure}=config;
  let owner=config.owner;
  let ownerId=owner?'seller:'+digest(JSON.stringify(owner)):null;
  const sessionKey=secure?'__Host-kage_session':'kage_session';
  // A local test session must never count as a login to a Supabase project.
  const sessionDigest=token=>digest(config.supabase ? config.supabase+'\0'+token : token);
  const origins=secure?[config.origin]:[];
  let hashing=0;
  async function limitedHash(fn) {
    check(hashing<2,503,'Busy. Please retry shortly.');
    hashing++;
    try {return await fn();} finally {hashing--;}
  }
  async function throttle(key,max) {
    const now=Date.now();
    await query('DELETE FROM limits WHERE expires<=?',now);
    const [row]=await query('INSERT INTO limits VALUES(?,1,?) ON CONFLICT(bucket) DO UPDATE SET attempts=limits.attempts+1 RETURNING attempts',
      digest(key),now+600000);
    check(row.attempts<=max,429,'Too many attempts. Try again in 10 minutes.');
  }
  async function session(req) {
    const token=cookie(req,sessionKey);
    if (!token) return null;
    const [row]=await query('SELECT profile FROM sessions WHERE digest=? AND expires>?',sessionDigest(token),Date.now());
    if (!row) return null;
    const user=JSON.parse(row.profile);
    if (user.role==='seller' && user.id!==ownerId) return null;
    return user;
  }
  async function revoke(req,res) {
    await query('DELETE FROM sessions WHERE digest=? OR expires<=?',sessionDigest(cookie(req,sessionKey)),Date.now());
    setCookie(res,sessionKey,'',0,secure);
  }
  async function issue(req,res,user) {
    const token=random(), ttl=user.role==='seller'?1800:3600;
    await query('DELETE FROM sessions WHERE digest=? OR expires<=?',sessionDigest(cookie(req,sessionKey)),Date.now());
    await query('INSERT INTO sessions VALUES(?,?,?,?)',sessionDigest(token),user.id,JSON.stringify(user),Date.now()+ttl*1000);
    setCookie(res,sessionKey,token,ttl,secure);
  }
  async function sellerLogin(input) {
    const invalid='Check your email, password and authenticator code.';
    if (!owner && !secure && config.dir===dir) {
      owner=settings().owner;
      if (owner) ownerId='seller:'+digest(JSON.stringify(owner));
    }
    check(owner,503,'Seller setup is required on the server.');
    check(typeof input.password==='string' && input.password.length<=128 && typeof input.token==='string' && /^\d{6}$/.test(input.token),401,invalid);
    const ok=await limitedHash(()=>matches(input.password,owner.password));
    check(ok && String(input.email).trim().toLowerCase()===owner.email,401,invalid);
    const timestamp=Date.now();
    const delta=authenticator(owner).validate({token:input.token,timestamp,window:1});
    check(delta!==null,401,invalid);
    const rows=await query('INSERT INTO seller_codes VALUES(?,?) ON CONFLICT(identity) DO UPDATE SET last_step=excluded.last_step WHERE seller_codes.last_step<excluded.last_step RETURNING identity',
      ownerId,Math.floor(timestamp/30000)+delta);
    check(rows.length,401,'Wait for a fresh authenticator code.');
    return {role:'seller',id:ownerId,name:'Seller',email:owner.email};
  }

  async function handle(req,res) {
    res.setHeader('Cache-Control','no-store');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('X-Frame-Options','DENY');
    res.setHeader('Content-Security-Policy',"frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'self'");
    if (secure) res.setHeader('Strict-Transport-Security','max-age=31536000');
    const origin=(secure?'https://':'http://')+req.headers.host;
    check(origins.includes(origin),403,'Unknown host.');
    const url=new URL(req.url,origin);
    check(url.origin===origin,403);
    const p=url.pathname;
    const post=req.method==='POST';
    check(post || req.method==='GET',405,'Method not allowed.');
    if (post) {
      check(req.headers.origin===origin,403,'Same-origin requests only.');
      await throttle('post:'+req.socket.remoteAddress,120);
    }
    const ok=data=>send(res,200,data);
    if (p==='/api/health') return ok({status:'ok',service:'astra-api'});
    if (p==='/api/auth/options' && !post) return ok({google:config.google,sms:config.sms,managed:!!config.supabase});
    if (p==='/api/auth/me' && !post) {
      const user=await session(req);
      check(user,401,'Please sign in.');
      return ok(user);
    }
    if (p==='/api/auth/logout' && post) {
      await revoke(req,res);
      return ok({message:'Logged out.'});
    }
    if (p==='/api/auth/callback' && !post) {
      try {
        check(url.searchParams.get('code'));
        const user=await google(config,req,res,url.searchParams.get('code'));
        await issue(req,res,user);
        return redirect(res,'/?login=success');
      } catch {return redirect(res,'/?login=failed');}
    }
    if (p==='/api/seller/login' && post) {
      await throttle('seller:'+req.socket.remoteAddress,8);
      const user=await sellerLogin(await body(req));
      await issue(req,res,user);
      return ok({user});
    }
    if (p.startsWith('/api/auth/') && post) {
      const action=p.slice('/api/auth/'.length);
      check(['register','login','phone','verify-phone','verify','recover','reset','google'].includes(action),404);
      const input=await body(req);
      await throttle('auth:'+req.socket.remoteAddress,35);
      await throttle(action+':'+String(input.email||input.phone||req.socket.remoteAddress).trim().toLowerCase(),action==='phone'?3:8);
      if (action==='google') return ok(await google({...config,origin},req,res));
      const run=()=>customer(action,input,config,query);
      const result=config.supabase?await run():await limitedHash(run);
      if (result.user) await issue(req,res,result.user);
      return send(res,action==='register'?201:200,result);
    }
    if (p==='/seller/login' && !post) return serve(res,'seller-login.html');
    if (p==='/seller/dashboard' || p.startsWith('/api/seller/')) {
      const user=await session(req);
      if (p==='/seller/dashboard' && !post) return user?.role==='seller'?serve(res,'seller-dashboard.html'):redirect(res,'/seller/login');
      check(user,401,'Sign in required.');
      check(user.role==='seller',403,'Seller access required.');
      if (p==='/api/seller/orders' && !post) {
        const rows=await query('SELECT payload FROM orders ORDER BY created DESC LIMIT 100');
        return ok(rows.map(r=>JSON.parse(r.payload)));
      }
      throw new HttpError(404,'Not found.');
    }
    if (p==='/api/orders') {
      const user=await session(req);
      check(user,401,'Sign in before checking out.');
      check(user.role==='customer',403,'Use a customer account to shop.');
      if (!post) {
        const rows=await query('SELECT payload FROM orders WHERE customer=? ORDER BY created DESC',user.id);
        return ok(rows.map(r=>JSON.parse(r.payload)));
      }
      const order=await body(req);
      const option=deliveryOptions.find(x=>x.id===order.deliveryMethod);
      check(option && ['cod','upi','card'].includes(order.paymentMethod) && Array.isArray(order.items) && order.items.length && order.items.length<=100);
      const details={};
      for (const key of ['customerName','email','address','city','phone','postalCode']) {
        const value=order.customer?.[key];
        check(typeof value==='string' && value.trim() && value.length<=500);
        details[key]=value.trim();
      }
      check(validEmail(details.email));
      let subtotal=0;
      const items=order.items.map(item=>{
        const product=products.find(x=>x.id===item?.id);
        check(product && Number.isInteger(item.quantity) && item.quantity>0 && item.quantity<=99);
        subtotal+=product.price*item.quantity;
        return {id:item.id,quantity:item.quantity};
      });
      const first=!(await query('SELECT id FROM orders WHERE customer=? LIMIT 1',user.id)).length;
      const code=String(order.coupon).trim().toUpperCase();
      const coupon=!first && ['ASTRA5','KAGE5'].includes(code)?'ASTRA5':null;
      const discount=Math.round(subtotal*(first?0.03:coupon?0.05:0));
      const saved={orderId:'ASTRA-'+random().slice(0,16).toUpperCase(),userId:user.id,customer:details,items,
        deliveryMethod:option.id,deliveryAddress:details.address,deliveryFee:option.fee,subtotal,discount,
        discountLabel:first?'3% first-order discount':coupon?'5% ASTRA5 coupon':null,coupon,total:subtotal-discount+option.fee,
        paymentMethod:order.paymentMethod,paymentStatus:order.paymentMethod==='cod'?'pending':'authorized_test',
        status:'pending',createdAt:new Date().toISOString()};
      await query('INSERT INTO orders VALUES(?,?,?,?)',saved.orderId,user.id,saved.createdAt,JSON.stringify(saved));
      return send(res,201,saved);
    }
    if (post && (p==='/api/newsletter'||p==='/api/support')) {
      const data=await body(req);
      check(validEmail(data.email));
      if (p==='/api/newsletter') {
        await query('INSERT INTO subscribers VALUES(?) ON CONFLICT(email) DO NOTHING',data.email.toLowerCase());
        return send(res,201,{message:"You're on the list. Welcome to the inner circle."});
      }
      check(typeof data.name==='string' && data.name.trim() && typeof data.message==='string' && data.message.trim());
      await query('INSERT INTO messages VALUES(?,?)',random(),JSON.stringify({name:data.name,email:data.email,message:data.message,createdAt:new Date().toISOString()}));
      return send(res,201,{message:'Your message is with the ASTRA support crew.'});
    }
    check(!post,404,'Not found.');
    if (p==='/api/products') return ok(products);
    if (p==='/api/delivery-options') return ok(deliveryOptions);
    const product=p.match(/^\/api\/products\/(\d+)(\/reviews)?$/);
    if (product) {
      const item=products.find(x=>x.id===Number(product[1]));
      check(item,404,'Product not found.');
      return ok(product[2]?reviews.filter(x=>x.productId===item.id):item);
    }
    const file=p==='/'?'index.html':p.slice(1);
    check(['index.html','script.js','scene.js','styles.css','manifest.json','seller.js','seller.css'].includes(file)
      || /^assets\/(?:[\w-]+\/)*[\w-]+\.[a-z0-9]+$/.test(file),404,'Not found.');
    serve(res,file);
  }
  const server=http.createServer((req,res)=>handle(req,res).catch(error=>{
    if (res.headersSent) return res.destroy();
    if (error instanceof HttpError) return send(res,error.status,{error:error.message});
    console.error('Request failed:',error.code||error.name);
    send(res,500,{error:'Something went wrong. Please try again.'});
  }));
  server.on('listening',()=>{
    if (!secure) origins.push('http://127.0.0.1:'+server.address().port,'http://localhost:'+server.address().port);
  });
  server.on('close',()=>db.close());
  return server;
}
if (require.main===module) {
  if (fs.existsSync(path.join(__dirname,'.env'))) process.loadEnvFile(path.join(__dirname,'.env'));
  const config=settings();
  createServer(config).then(server=>server.listen(config.port,config.secure?'0.0.0.0':'127.0.0.1',
    ()=>console.log('ASTRA storefront running at '+config.origin))).catch(error=>{
      console.error('Could not start the database:',error.code||error.name);
      process.exit(1);
    });
}
module.exports={createServer,settings};
