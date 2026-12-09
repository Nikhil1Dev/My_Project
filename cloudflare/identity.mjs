import { createRemoteJWKSet, jwtVerify } from "jose";

let cachedKeys;
let cachedIssuer;
export async function verifiedIdentity(request, env) {
  const issuer = env.ACCESS_ISSUER;
  const token = request.headers.get("Cf-Access-Jwt-Assertion");
  const audience = env.SELLER_AUD;
  if (!token || !/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(issuer) || !audience) return null;
  if (cachedIssuer !== issuer) {
    cachedKeys = createRemoteJWKSet(new URL(issuer + "/cdn-cgi/access/certs"));
    cachedIssuer = issuer;
  }
  try {
    const { payload } = await jwtVerify(token, cachedKeys, {
      issuer, audience, algorithms: ["RS256"], requiredClaims: ["sub","exp","iat","email"]
    });
    if (payload.type !== "app" || typeof payload.email !== "string" || typeof payload.sub !== "string" || !payload.sub) return null;
    const email = payload.email.trim().toLowerCase();
    const sellers = (env.SELLER_EMAILS || "").toLowerCase().split(",").map(value => value.trim()).filter(Boolean);
    return { id: payload.sub, name: email.split("@")[0], email, seller: sellers.includes(email) };
  } catch {
    return null;
  }
}
