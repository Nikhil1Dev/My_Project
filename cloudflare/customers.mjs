import { createRemoteJWKSet, jwtVerify } from "jose";
import { Problem } from "./orders.mjs";

const keys = createRemoteJWKSet(new URL("https://www.googleapis.com/oauth2/v3/certs"));
const session = "__Host-kage-session";
const flow = "__Host-kage-login";
const random = () => crypto.randomUUID() + crypto.randomUUID();
const cookie = (name,value,age) => name + "=" + value + "; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=" + age;
function readCookie(request,name) {
  const prefix = name + "=";
  return (request.headers.get("Cookie") || "").split(";").map(v => v.trim()).find(v => v.startsWith(prefix))?.slice(prefix.length) || "";
}
async function digest(value) {
  const bytes = await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value));
  return btoa(String.fromCharCode(...new Uint8Array(bytes))).replaceAll("+","-").replaceAll("/","_").replaceAll("=","");
}
function redirect(location,cookies=[]) {
  const headers = new Headers({Location:location,"Cache-Control":"private, no-store"});
  cookies.forEach(value => headers.append("Set-Cookie",value));
  return new Response(null,{status:303,headers});
}
const viewOf = value => value === "checkout" ? "checkout" : "account";
export function sellerEmail(email,env) {
  return Boolean(email && (env.SELLER_EMAILS || "").toLowerCase().split(",").map(s=>s.trim()).includes(email.toLowerCase()));
}
export async function customerIdentity(request,env) {
  const token = readCookie(request,session);
  if (!/^[a-f0-9-]{72}$/.test(token)) return null;
  const user = await env.DB.prepare("SELECT subject AS id,email,name FROM customer_sessions WHERE digest=? AND expires>?")
    .bind(await digest(token),Date.now()).first();
  return user ? {...user,seller:sellerEmail(user.email,env)} : null;
}
export async function logout(request,env) {
  const token = readCookie(request,session);
  if (token) await env.DB.prepare("DELETE FROM customer_sessions WHERE digest=?").bind(await digest(token)).run();
  return Response.json({message:"Signed out."},{headers:{"Set-Cookie":cookie(session,"",0),"Cache-Control":"private, no-store"}});
}

export async function googleLogin(request,env) {
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) throw new Problem(503,"Customer sign-in has not been configured yet.");
  const url = new URL(request.url);
  const callback = url.origin + "/account/callback";
  if (url.pathname === "/account/login") {
    const state = random(), verifier = random(), nonce = random(), view = viewOf(url.searchParams.get("view"));
    const google = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    google.search = new URLSearchParams({client_id:env.GOOGLE_CLIENT_ID,redirect_uri:callback,response_type:"code",scope:"openid email profile",state,nonce,
      code_challenge:await digest(verifier),code_challenge_method:"S256"}).toString();
    return redirect(google.href,[cookie(flow,[state,verifier,nonce,view].join("."),600)]);
  }
  const [state,verifier,nonce,view] = readCookie(request,flow).split(".");
  if (!state || !nonce || !verifier || state !== url.searchParams.get("state") || !url.searchParams.get("code")) throw new Problem(401,"Sign-in was interrupted. Open your account to try again.");
  const token = await fetch("https://oauth2.googleapis.com/token",{method:"POST",body:new URLSearchParams({
    grant_type:"authorization_code",code:url.searchParams.get("code"),client_id:env.GOOGLE_CLIENT_ID,client_secret:env.GOOGLE_CLIENT_SECRET,
    redirect_uri:callback,code_verifier:verifier
  })});
  if (!token.ok) throw new Problem(401,"Sign-in expired. Open your account to try again.");
  const tokens = await token.json();
  let payload;
  try {
    ({payload} = await jwtVerify(tokens.id_token,keys,{issuer:["https://accounts.google.com","accounts.google.com"],audience:env.GOOGLE_CLIENT_ID,
      algorithms:["RS256"],requiredClaims:["exp","iat","sub","nonce","email"]}));
  } catch { throw new Problem(401,"Google sign-in could not be verified."); }
  if (payload.nonce !== nonce || payload.email_verified !== true || typeof payload.email !== "string" || !payload.sub ||
      (payload.azp && payload.azp !== env.GOOGLE_CLIENT_ID)) throw new Problem(401,"Google sign-in could not be verified.");
  const value = random();
  const ttl = 7*24*60*60;
  await env.DB.batch([
    env.DB.prepare("DELETE FROM customer_sessions WHERE expires <= ? OR digest = ?").bind(Date.now(),await digest(readCookie(request,session))),
    env.DB.prepare("INSERT INTO customer_sessions(digest,subject,name,email,expires) VALUES(?,?,?,?,?)")
      .bind(await digest(value),"google:"+payload.sub,String(payload.name || payload.email.split("@")[0]).slice(0,100),payload.email.toLowerCase(),Date.now()+ttl*1000)
  ]);
  return redirect("/account/shop?view="+viewOf(view),[cookie(session,value,ttl),cookie(flow,"",0)]);
}
