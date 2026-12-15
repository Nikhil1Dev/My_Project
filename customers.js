const {createClient} = require('@supabase/supabase-js');
const {check,random,derive,matches,validPassword,validEmail,cookie,setCookie} = require('./security');

const invalid='Unable to sign in. Check your credentials and try again.';
function client(config,storage) {
  return createClient(config.supabase,config.key,{
    auth:{flowType:'pkce',storageKey:'kage',storage,autoRefreshToken:false,
          persistSession:!!storage,detectSessionInUrl:false}
  }).auth;
}
function profile(user) {
  check(user?.id && (user.email_confirmed_at || user.phone_confirmed_at),401,invalid);
  const name=user.user_metadata?.name || user.user_metadata?.full_name;
  return {id:user.id,role:'customer',email:user.email||'',phone:user.phone||'',
    name:typeof name==='string' && name.trim()?name.trim().slice(0,80):'Collector',createdAt:user.created_at};
}

async function google(config,req,res,code) {
  check(config.google,404);
  const key=config.secure?'__Host-kage_pkce':'kage_pkce';
  const memory=new Map();
  const storage={getItem:k=>memory.get(k)??null,setItem:(k,v)=>memory.set(k,v),removeItem:k=>memory.delete(k)};
  if (code) {
    const verifier=cookie(req,key);
    setCookie(res,key,'',0,config.secure);
    check(verifier && code.length<1024,401,invalid);
    memory.set('kage-code-verifier',Buffer.from(verifier,'base64url').toString());
    const {data,error}=await client(config,storage).exchangeCodeForSession(code);
    check(!error && data.session,401,invalid);
    return profile(data.user);
  }
  const {data,error}=await client(config,storage).signInWithOAuth({
    provider:'google',options:{redirectTo:config.origin+'/api/auth/callback',skipBrowserRedirect:true}
  });
  const verifier=memory.get('kage-code-verifier');
  check(!error && verifier && data.url,503,'Google sign-in is unavailable.');
  setCookie(res,key,Buffer.from(verifier).toString('base64url'),600,config.secure);
  return {url:data.url};
}

async function customer(action,input,config,query) {
  const email=typeof input.email==='string'?input.email.trim().toLowerCase():'';
  const name=typeof input.name==='string'?input.name.trim():'';
  const {password,phone,token}=input;
  if (action==='phone' || action==='verify-phone') {
    check(config.sms,404);
    check(typeof phone==='string' && /^\+[1-9]\d{7,14}$/.test(phone),400,'Include your country code.');
    const auth=client(config);
    if (action==='phone') {
      const {error}=await auth.signInWithOtp({phone});
      check(!error,400,'Unable to send a code right now.');
      return {next:'verify-phone'};
    }
    check(typeof token==='string' && /^\d{6,10}$/.test(token));
    const {data,error}=await auth.verifyOtp({phone,token,type:'sms'});
    check(!error && data.session,401,invalid);
    return {user:profile(data.user)};
  }
  check(validEmail(email),400,'Enter a valid email address.');
  if (action==='register') check(name && name.length<=80,400,'Enter your name.');
  if (action==='register'||action==='reset') check(validPassword(password),400,'Use 15–128 characters for your password.');
  if (action==='login') check(typeof password==='string' && password.length<=128,401,invalid);

  // Local accounts exist only on a loopback development server.
  if (!config.supabase) {
    if (action==='register') {
      const id=random(), createdAt=new Date().toISOString();
      const rows=await query('INSERT INTO local_customers VALUES(?,?,?,?,?) ON CONFLICT(email) DO NOTHING RETURNING id',
        id,email,name,await derive(password),createdAt);
      check(rows.length,409,'Unable to register this address. Try signing in.');
      return {user:{id,name,email,createdAt,role:'customer'}};
    }
    check(action==='login',404);
    const [row]=await query('SELECT * FROM local_customers WHERE email=?',email);
    const ok=row?await matches(password,row.password):await derive(password).then(()=>false);
    check(ok,401,invalid);
    return {user:{id:row.id,name:row.name,email,createdAt:row.created,role:'customer'}};
  }

  const auth=client(config);
  if (action==='register') {
    const {error}=await auth.signUp({email,password,options:{data:{name}}});
    check(!error || error.code==='user_already_exists',400,'Registration failed. Please try again later.');
    return {next:'verify'};
  }
  if (action==='recover') {
    await auth.resetPasswordForEmail(email);
    return {next:'reset'};
  }
  if (action==='login') {
    const {data,error}=await auth.signInWithPassword({email,password});
    check(!error && data.session,401,invalid);
    return {user:profile(data.user)};
  }
  check(['verify','reset'].includes(action) && typeof token==='string' && /^\d{6,10}$/.test(token));
  const {data,error}=await auth.verifyOtp({email,token,type:action==='reset'?'recovery':'signup'});
  check(!error && data.session,401,'Code invalid or expired.');
  if (action==='reset') {
    const result=await auth.updateUser({password});
    check(!result.error,400,'Could not update your password. Request a new code.');
    await query('DELETE FROM sessions WHERE account=?',data.user.id);
    await auth.signOut();
    return {next:'login'};
  }
  return {user:profile(data.user)};
}
module.exports={customer,google};
