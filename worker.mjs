import api from './api.js';
import schema from './schema.js';

const initialized = new WeakSet();
function databaseQuery(db) {
  return async (sql, ...params) => {
    if (!initialized.has(db)) {
      const statements = schema.split(';').map(s => s.trim()).filter(Boolean);
      await db.batch(statements.map(statement => db.prepare(statement)));
      initialized.add(db);
    }
    const statement = db.prepare(sql);
    return (await (params.length ? statement.bind(...params) : statement).all()).results;
  };
}

function unavailable(message, status = 503) {
  return Response.json({error:message}, {status, headers:{'Cache-Control':'no-store'}});
}

// Adapt just the request stream and JSON/cookie response methods used by the shared API.
async function handleApi(request, env, url) {
  const origin = env.APP_ORIGIN;
  if (url.origin !== origin || url.protocol !== 'https:') return unavailable('Unknown storefront origin.', 403);
  const publicPath = /^\/api\/(health|products(?:\/\d+(?:\/reviews)?)?|delivery-options)$/.test(url.pathname)
    && request.method === 'GET';
  if (!publicPath) {
    if (!env.DB) return unavailable('The store database is not configured.');
    if (!env.SUPABASE_URL?.startsWith('https://') || !env.SUPABASE_PUBLISHABLE_KEY) {
      return unavailable('Sign-in is not configured on this deployment.');
    }
  }
  const config = {
    secure:true, origin, supabase:env.SUPABASE_URL, key:env.SUPABASE_PUBLISHABLE_KEY,
    google:env.GOOGLE_LOGIN==='true', sms:env.SMS_LOGIN==='true'
  };
  const req = {
    method:request.method, url:url.pathname + url.search,
    headers:{...Object.fromEntries(request.headers),host:url.host},
    socket:{remoteAddress:request.headers.get('CF-Connecting-IP') || 'unknown'},
    async *[Symbol.asyncIterator]() {
      if (request.body) yield* request.body;
    }
  };
  const headers = new Headers();
  let response, status;
  const res = {
    setHeader:(k,v)=>headers.set(k,v),
    appendHeader:(k,v)=>headers.append(k,v),
    writeHead(code, fields) {
      status=code;
      for (const [k,v] of Object.entries(fields)) headers.set(k,v);
    },
    end(body) { response = new Response(body, {status,headers}); }
  };
  const handle = api.createHandler(config,{
    origins:[origin], query:databaseQuery(env.DB),
    serve() { response = unavailable('Not found.',404); }
  });
  await handle(req,res);
  return response;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
    try {
      return await handleApi(request,env,url);
    } catch (error) {
      console.error('Worker API error',error.name);
      return unavailable('The store API is unavailable. Please try again later.');
    }
  }
};
