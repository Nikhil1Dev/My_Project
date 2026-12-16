const crypto = require('node:crypto');
const {promisify} = require('node:util');
const OTPAuth = require('otpauth');
const scrypt = promisify(crypto.scrypt);
const digest = value => crypto.createHash('sha256').update(value).digest('hex');
const random = () => crypto.randomBytes(32).toString('hex');
const validEmail = value => typeof value==='string' && value.length<=254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
const validPassword = value => typeof value==='string' && value.length>=15 && value.length<=128;
async function derive(password,salt=random()) {
  const key=await scrypt(password,salt,64,{N:131072,r:8,p:1,maxmem:192*1024*1024});
  return salt+':'+key.toString('hex');
}
async function matches(password,encoded) {
  const [salt,hash]=encoded.split(':');
  const actual=(await derive(password,salt)).split(':')[1];
  return crypto.timingSafeEqual(Buffer.from(actual,'hex'),Buffer.from(hash,'hex'));
}
function authenticator(owner) {
  return new OTPAuth.TOTP({issuer:'ASTRA',label:owner.email,secret:owner.secret,period:30,digits:6});
}
function cookie(req,name) {
  return (req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith(name+'='))?.slice(name.length+1)||'';
}
function setCookie(res,name,value,ttl,secure) {
  res.appendHeader('Set-Cookie',name+'='+value+'; Path=/; HttpOnly; SameSite=Lax; Max-Age='+ttl+(secure?'; Secure':''));
}
class HttpError extends Error {
  constructor(status,message) {super(message); this.status=status;}
}
function check(condition,status=400,message='Check the details and try again.') {
  if (!condition) throw new HttpError(status,message);
}
module.exports={digest,random,validEmail,validPassword,derive,matches,authenticator,cookie,setCookie,check,HttpError};
