const http = require('node:http');
const path = require('node:path');
const fs = require('node:fs');
const {openDatabase} = require('./database');
const {createHandler} = require('./api');
const {check,validEmail} = require('./security');

const dir=path.join(__dirname,'.private');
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
  const {secure}=config;
  const origins=secure?[config.origin]:[];
  const server=http.createServer(createHandler(config,{
    query:db.query,origins,serve,
    loadSeller:config.dir===dir ? ()=>settings().owner : null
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
