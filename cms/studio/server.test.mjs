import test from 'node:test';
import assert from 'node:assert/strict';
import { createStudioServer } from './server.mjs';

test('private Studio isolates tokens, rejects cross-origin writes and authenticates every access', async t => {
  const calls = [];
  const server = createStudioServer({ cms: 'http://cms.test', origin: 'http://studio.test', adminEmail: 'owner@example.com', secret: 's'.repeat(48), secure: true,
    fetch: async (url, options = {}) => {
      calls.push({ url, options });
      if (url.endsWith('/auth/login')) return Response.json({ data: { access_token: 'private-access', refresh_token: 'private-refresh', expires: 900000 } });
      if (url.includes('/users/me')) return Response.json({ data: { id: '00000000-0000-4000-a000-000000000001', email: 'owner@example.com', first_name: 'Owner', role: { id: 'admin-role' } } });
      if (url.endsWith('/auth/logout')) return Response.json({ data: null });
      return Response.json({ data: [] });
    },
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  let response = await fetch(base + '/api/products'); assert.equal(response.status, 401);
  response = await fetch(base + '/api/erp/items'); assert.equal(response.status, 401);
  response = await fetch(base + '/api/erp/recipes'); assert.equal(response.status, 401);
  response = await fetch(base + '/api/login', { method: 'POST', headers: { Origin: 'https://attacker.test', 'Content-Type': 'application/json' }, body: '{}' }); assert.equal(response.status, 403); assert.equal(calls.length, 0);
  response = await fetch(base + '/api/login', { method: 'POST', headers: { Origin: 'http://studio.test', 'Content-Type': 'text/plain' }, body: '{}' }); assert.equal(response.status, 415);
  response = await fetch(base + '/api/login', { method: 'POST', headers: { Origin: 'http://studio.test', 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'owner@example.com', password: 'secret' }) });
  assert.equal(response.status, 200);
  const raw = response.headers.get('set-cookie'), cookie = raw.split(';')[0];
  assert(raw.includes('HttpOnly')); assert(raw.includes('SameSite=Strict')); assert(raw.includes('Secure'));
  assert(!raw.includes('private-access')); assert(!raw.includes('private-refresh'));
  assert(!JSON.stringify(await response.json()).includes('private-'));
  response = await fetch(base + '/api/me', { headers: { Cookie: cookie } }); assert.equal(response.status, 200);
  response = await fetch(base + '/api/products', { headers: { Cookie: cookie } }); assert.equal(response.status, 200);
  response = await fetch(base + '/api/products?category=conchas&page=2&search=chocolate&limit=100', { headers: { Cookie: cookie } });
  assert.equal(response.status, 200);
  const catalogQuery = new URL(calls.at(-1).url).searchParams;
  assert.equal(catalogQuery.get('filter[category][_eq]'), 'conchas');
  assert.equal(catalogQuery.get('search'), 'chocolate');
  assert.equal(catalogQuery.get('page'), '2');
  assert.equal(catalogQuery.get('limit'), '100');
  response = await fetch(base + '/api/products?category=unknown', { headers: { Cookie: cookie } });
  assert.equal(response.status, 400);
  response = await fetch(base + '/api/erp/items', { headers: { Cookie: cookie } }); assert.equal(response.status, 200);
  response = await fetch(base + '/api/erp/items/00000000-0000-4000-a000-000000000001', { method: 'PATCH', headers: { Cookie: cookie, Origin: 'http://studio.test', 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'overwrite source', recipe: 'private' }) }); assert.equal(response.status, 400);
  response = await fetch(base + '/api/products', { method: 'POST', headers: { Cookie: cookie, Origin: 'http://studio.test', 'Content-Type': 'application/json' }, body: JSON.stringify({ name_es: 'X', source: 'malicious' }) }); assert.equal(response.status, 400);
  response = await fetch(base + '/api/orders', { method: 'POST', headers: { Cookie: cookie, Origin: 'http://studio.test', 'Content-Type': 'application/json' }, body: JSON.stringify({ payment_status: 'paid' }) }); assert.equal(response.status, 400);
  const profiles = calls.filter(call => call.url.includes('/users/me')); assert(profiles.length >= 4);
  response = await fetch(base + '/api/me', { headers: { Cookie: cookie + 'tampered' } }); assert.equal(response.status, 401);
  response = await fetch(base + '/server.mjs'); assert.equal(response.status, 404);
  response = await fetch(base + '/'); assert.equal(response.status, 200); assert(response.headers.get('content-security-policy').includes("frame-ancestors 'none'"));
});

test('Studio preview uses published products only and cannot call staff endpoints', async t => {
  const origin = 'https://studio.test';
  const previewUserId = '00000000-0000-4000-a000-000000000002';
  let currentId = previewUserId;
  const server = createStudioServer({
    cms: 'https://cms.test', origin, adminEmail: 'owner@example.com', secret: 's'.repeat(48), previewUserId, readToken: 'catalog',
    fetch: async (url, options) => {
      const { pathname, searchParams } = new URL(url);
      if (pathname === '/auth/login') return Response.json({ data: { access_token: 'viewer', refresh_token: 'refresh', expires: 900000 } });
      if (pathname === '/users/me') return Response.json({ data: { id: currentId } });
      if (pathname === '/auth/logout') return new Response(null, { status: 204 });
      assert.equal(pathname, '/items/commerce_products');
      assert.equal(options.headers.Authorization, 'Bearer catalog');
      assert.deepEqual(JSON.parse(searchParams.get('filter')), { status: { _eq: 'published' } });
      return Response.json({ data: [{ id: 'bread', name_en: 'Bread', notes: 'private' }] });
    },
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  const headers = { Origin: origin, 'Content-Type': 'application/json' };
  const login = await fetch(base + '/api/login', { method: 'POST', headers, body: JSON.stringify({ email: 'preview@example.com', password: 'test' }) });
  assert.equal(login.status, 200);
  headers.Cookie = login.headers.get('set-cookie').split(';')[0];
  const get = path => fetch(base + path, { headers });
  const me = await (await get('/api/me')).json();
  assert.equal(me.readOnly, true);
  assert.equal(me.directus, undefined);
  assert.deepEqual((await (await get('/catalog')).json()).products, [{ id: 'bread', name_en: 'Bread' }]);
  for (const path of ['/api/overview', '/api/customers', '/api/orders', '/api/erp/recipes', '/api/site-content/es', '/api/products', '/api/imports']) {
    assert.equal((await get(path)).status, 403, path);
  }
  for (const [method, path] of [['POST', '/api/products'], ['PATCH', '/api/site-content/en'], ['POST', '/api/imports/inspect']]) {
    assert.equal((await fetch(base + path, { method, headers, body: '{}' })).status, 403, path);
  }
  currentId = 'another-user';
  assert.equal((await get('/api/me')).status, 403);
  assert.equal((await fetch(base + '/api/logout', { method: 'POST', headers })).status, 200);
});

test('a valid Directus account outside the allowed Studio identity is refused', async t => {
  const server = createStudioServer({ cms: 'http://cms.test', origin: 'http://studio.test', adminEmail: 'owner@example.com', secret: 's'.repeat(48),
    fetch: async url => Response.json({ data: url.includes('/users/me') ? { id: 'stranger', email: 'stranger@example.com', role: { id: 'other' } } : { access_token: 'token', refresh_token: 'refresh', expires: 900000 } }),
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); t.after(() => new Promise(resolve => server.close(resolve)));
  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/login`, { method: 'POST', headers: { Origin: 'http://studio.test', 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'stranger@example.com', password: 'secret' }) });
  assert.equal(response.status, 403); assert(!response.headers.get('set-cookie'));
});
