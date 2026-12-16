const {test} = require('node:test');
const assert = require('node:assert/strict');

test('Worker routes storefront and API requests separately and fails closed without configuration', async () => {
  const {default: worker} = await import('./worker.mjs');
  const origin = 'https://store.example';
  const env = {APP_ORIGIN:origin, ASSETS:{fetch:()=>new Response('storefront')}};
  const get = path => worker.fetch(new Request(origin + path), env);
  assert.equal(await (await get('/')).text(), 'storefront');
  assert.equal((await (await get('/api/health')).json()).status, 'ok');
  assert.ok(Array.isArray(await (await get('/api/products')).json()));
  const login = () => worker.fetch(new Request(origin+'/api/auth/login', {
    method:'POST', headers:{origin, 'content-type':'application/json'}, body:'{}'
  }), env);
  const missingDb = await login();
  assert.equal(missingDb.status,503);
  assert.match((await missingDb.json()).error,/database/);
  env.DB = {};
  const missingProvider = await login();
  assert.equal(missingProvider.status,503);
  assert.match((await missingProvider.json()).error,/Sign-in/);
  env.SUPABASE_URL = 'https://demo.supabase.co';
  env.SUPABASE_PUBLISHABLE_KEY = 'test';
  assert.equal((await (await get('/api/auth/options')).json()).managed,true);
  const wrongOrigin = await worker.fetch(new Request('https://other.example/api/auth/options'),env);
  assert.equal(wrongOrigin.status,403);
});
