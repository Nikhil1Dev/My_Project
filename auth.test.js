const {test}=require('node:test');
const assert=require('node:assert/strict');
const os=require('node:os');
const fs=require('node:fs');
const path=require('node:path');
const {once}=require('node:events');
const {createServer,settings}=require('./server');
const {random,derive,authenticator}=require('./security');
const {google}=require('./customers');

test('production has no fallback to local development',()=>{
  assert.throws(()=>settings({NODE_ENV:'production'}),/Production requires/);
  assert.throws(()=>settings({DATABASE_URL:'postgres://localhost'}),/Supabase/);
});
test('Google starts with PKCE and a private short-lived cookie',async()=>{
  let header;
  const {url}=await google({secure:true,google:true,origin:'https://example.org',supabase:'https://demo.supabase.co',key:'test'}, {},
    {appendHeader:(_,value)=>{header=value;}});
  const params=new URL(url).searchParams;
  assert.equal(params.get('code_challenge_method'),'s256');
  assert.equal(params.get('redirect_to'),'https://example.org/api/auth/callback');
  assert.match(header,/HttpOnly.*Max-Age=600.*Secure/);
});
test('local access control',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kage-test-'));
  const password=random();
  const owner={email:'owner@example.org',password:await derive(password),secret:new (require('otpauth').Secret)({size:20}).base32};
  const config={...settings({}),dir,owner};
  const app=await createServer({...config,port:0});
  app.listen(0,'127.0.0.1');
  await once(app,'listening');
  const base='http://127.0.0.1:'+app.address().port;
  t.after(async()=>{
    await new Promise(resolve=>app.close(resolve));
    fs.rmSync(dir,{recursive:true,force:true});
  });
  async function call(route,data,cookie='',origin=base) {
    const res=await fetch(base+route,{method:data?'POST':'GET',redirect:'manual',headers:{cookie,origin,'Content-Type':'application/json'},body:data?JSON.stringify(data):undefined});
    const value=await res.text();
    return {status:res.status,body:value?res.headers.get('content-type')?.includes('application/json')?JSON.parse(value):value:null,
      cookie:res.headers.get('set-cookie')?.split(';')[0],location:res.headers.get('location')};
  }
  const alice={name:'A',email:'alice@example.org',password,role:'seller'};
  const bob={name:'B',email:'bob@example.org',password};
  let a,b,s;
  await t.test('private files and seller routes stay private',async()=>{
    for (const route of ['/.env','/.private/seller.json','/server.js','/data/users.json','/seller-dashboard.html','/package.json']) {
      assert.equal((await call(route)).status,404);
    }
    assert.equal((await call('/seller/dashboard')).location,'/seller/login');
    assert.equal((await call('/api/seller/orders')).status,401);
    assert.equal((await call('/api/auth/register',alice,'','https://example.org')).status,403);
    assert.equal((await call('/api/auth/phone',{phone:'+911234567890'})).status,404);
  });
  await t.test('public registration never grants seller permission',async()=>{
    a=await call('/api/auth/register',alice);
    assert.equal(a.status,201);
    assert.equal(a.body.user.role,'customer');
    assert.equal(a.body.user.password,undefined);
    assert.equal((await call('/api/seller/orders',null,a.cookie)).status,403);
    assert.equal((await call('/seller/dashboard',null,a.cookie)).location,'/seller/login');
    b=await call('/api/auth/register',bob);
    assert.equal(b.status,201);
  });
  await t.test('local sessions cannot sign in to a Supabase-backed server sharing the database',async()=>{
    const managed=await createServer({...config,port:0,supabase:'https://demo.supabase.co',key:'test'});
    managed.listen(0,'127.0.0.1');
    await once(managed,'listening');
    try {
      const url='http://127.0.0.1:'+managed.address().port+'/api/auth/me';
      const res=await fetch(url,{headers:{cookie:a.cookie}});
      assert.equal(res.status,401);
      assert.equal((await call('/api/auth/me',null,a.cookie)).status,200);
    } finally {
      await new Promise(resolve=>managed.close(resolve));
    }
  });
  await t.test('orders are scoped to the authenticated customer',async()=>{
    const order={userId:b.body.user.id,customer:{customerName:'Alice',address:'Test',city:'Test',email:alice.email,phone:'555',postalCode:'100000'},
      items:[{id:9,quantity:1}],deliveryMethod:'standard',paymentMethod:'cod'};
    const retired=await call('/api/orders',{...order,items:[{id:1,quantity:1}]},a.cookie);
    assert.equal(retired.status,400);
    const result=await call('/api/orders',order,a.cookie);
    assert.equal(result.status,201);
    assert.equal(result.body.userId,a.body.user.id);
    assert.equal(result.body.subtotal,299);
    assert.deepEqual((await call('/api/orders',null,b.cookie)).body,[]);
    assert.equal((await call('/api/orders',null,a.cookie)).body.length,1);
  });
  await t.test('seller requires a fresh authenticator code',async()=>{
    const input={email:owner.email,password};
    assert.equal((await call('/api/seller/login',input)).status,401);
    input.token=authenticator(owner).generate();
    s=await call('/api/seller/login',input);
    assert.equal(s.status,200);
    assert.equal((await call('/api/seller/login',input)).status,401);
    assert.equal((await call('/seller/dashboard',null,s.cookie)).status,200);
    assert.equal((await call('/api/seller/orders',null,s.cookie)).body.length,1);
    assert.equal((await call('/api/orders',null,s.cookie)).status,403);
  });
  await t.test('logout revokes sessions and password login works',async()=>{
    for (const {cookie} of [s,a]) {
      assert.equal((await call('/api/auth/logout',{},cookie)).status,200);
      assert.equal((await call('/api/auth/me',null,cookie)).status,401);
    }
    const signIn=await call('/api/auth/login',alice);
    assert.equal(signIn.status,200);
    assert.notEqual(signIn.cookie,a.cookie);
  });
  await t.test('failed seller attempts are throttled',async()=>{
    for (let i=0;i<5;i++) await call('/api/seller/login',{});
    assert.equal((await call('/api/seller/login',{})).status,429);
  });
});

test('managed customer flows with simulated Supabase responses',async t=>{
  const {customer}=require('./customers');
  const config={secure:true,google:true,sms:true,origin:'https://example.org',supabase:'https://demo.supabase.co',key:'test'};
  const user={id:'demo',email:'demo@example.org',email_confirmed_at:new Date().toISOString(),user_metadata:{role:'seller',name:'Demo'}};
  const session={user,access_token:'mock',refresh_token:'mock',expires_in:3600,token_type:'bearer'};
  const calls=[];
  t.mock.method(global,'fetch',async(url,options)=>{
    const path=new URL(url).pathname;
    calls.push(path);
    if (path.endsWith('/token') && JSON.parse(options.body).auth_code) assert.ok(JSON.parse(options.body).code_verifier);
    const result=path.endsWith('/signup')||path.endsWith('/user')?user:
      path.endsWith('/verify')||path.endsWith('/token')?session:{};
    return Response.json(result);
  });
  const input={email:user.email,password:random(),name:'Demo',token:'123456',phone:'+911234567890'};
  const query=async(sql,id)=>{assert.match(sql,/DELETE FROM sessions/);assert.equal(id,user.id);};
  const run=action=>customer(action,input,config,query);
  assert.equal((await run('register')).next,'verify');
  assert.equal((await run('verify')).user.role,'customer');
  assert.equal((await run('login')).user.role,'customer');
  assert.equal((await run('phone')).next,'verify-phone');
  assert.equal((await run('verify-phone')).user.role,'customer');
  assert.equal((await run('recover')).next,'reset');
  assert.equal((await run('reset')).next,'login');
  assert.ok(calls.includes('/auth/v1/user'));
  let cookie;
  const res={appendHeader:(_,value)=>{cookie=value.split(';')[0];}};
  await google(config,{},res);
  assert.equal((await google(config,{headers:{cookie}},res,'demo-code')).role,'customer');
});
