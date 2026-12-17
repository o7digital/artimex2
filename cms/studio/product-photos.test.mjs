import assert from 'node:assert/strict';
import test from 'node:test';
import sharp from 'sharp';
import { createStudioServer } from './server.mjs';
import { productPhotoFolder } from './product-photos.mjs';

test('product upload creates a WebP photo and only publishes it with its product', async t => {
  const productId = '00000000-0000-4000-a000-000000000001';
  const fileId = '00000000-0000-4000-a000-000000000002';
  const privateId = '00000000-0000-4000-a000-000000000003';
  const origin = 'https://studio.test';
  let product = { id: productId, name_es: 'Pan de prueba', status: 'draft', image_url: 'https://images.test/old.jpg' };
  let uploaded;
  const server = createStudioServer({
    cms: 'http://cms.test', origin, adminEmail: 'owner@example.com', secret: 's'.repeat(48),
    readToken: 'catalog', photoReadToken: 'photos',
    fetch: async (url, options) => {
      const { pathname, searchParams } = new URL(url);
      const token = options.headers.Authorization;
      if (pathname === '/auth/login') return Response.json({ data: { access_token: 'staff', refresh_token: 'refresh', expires: 900000 } });
      if (pathname === '/users/me') return Response.json({ data: { email: 'owner@example.com' } });
      if (pathname === '/files' && options.method === 'POST') {
        assert.equal(token, 'Bearer staff');
        assert.equal(options.body.get('folder'), productPhotoFolder);
        const file = options.body.get('file');
        assert.equal(file.type, 'image/webp');
        uploaded = Buffer.from(await file.arrayBuffer());
        return Response.json({ data: { id: fileId } });
      }
      if (pathname === `/items/commerce_products/${productId}`) {
        if (options.method === 'PATCH') product = { ...product, ...JSON.parse(options.body) };
        return Response.json({ data: product });
      }
      if (pathname === '/items/commerce_products') {
        assert.equal(token, 'Bearer catalog');
        if (searchParams.has('filter[image_file][_eq]')) {
          assert.equal(searchParams.get('filter[status][_eq]'), 'published');
          assert.equal(searchParams.get('filter[image_file][_eq]'), fileId);
        }
        return Response.json({ data: product.status === 'published' ? [product] : [] });
      }
      if (pathname.startsWith('/files/')) return Response.json({
        data: { type: 'image/webp', filesize: uploaded.length, folder: pathname.endsWith(privateId) ? 'private' : productPhotoFolder },
      });
      if (pathname === `/assets/${fileId}`) return new Response(uploaded, { headers: { 'Content-Type': 'image/webp' } });
      assert.fail(url);
    },
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  const login = await fetch(base + '/api/login', {
    method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'owner@example.com', password: 'test-password' }),
  });
  assert.equal(login.status, 200);
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const productPath = `${base}/api/products/${productId}`;
  const publicPhoto = `${base}/catalog/photos/${fileId}`;
  function upload(photo) {
    const form = new FormData();
    form.set('product', JSON.stringify({ name_es: 'Pan de prueba', image_illustrative: false }));
    form.set('photo', photo, 'bread.png');
    return fetch(productPath, { method: 'PATCH', headers: { Origin: origin, Cookie: cookie }, body: form });
  }
  const invalid = await upload(new Blob(['invalid'], { type: 'image/png' }));
  assert.equal(invalid.status, 400);
  assert.equal(product.image_url, 'https://images.test/old.jpg');
  const png = await sharp({ create: { width: 1700, height: 30, channels: 3, background: '#bc8957' } }).png().toBuffer();
  const result = await upload(new Blob([png], { type: 'image/png' }));
  assert.equal(result.status, 200);
  assert.equal((await result.json()).image_file, fileId);
  assert.equal(product.image_url, null);
  assert.equal((await sharp(uploaded).metadata()).width, 1600);
  assert.equal((await fetch(publicPhoto)).status, 404);
  assert.equal((await fetch(`${base}/api/product-photos/${fileId}`)).status, 401);
  const preview = await fetch(`${base}/api/product-photos/${fileId}`, { headers: { Cookie: cookie } });
  assert.equal(preview.status, 200);
  assert.equal(preview.headers.get('content-type'), 'image/webp');
  assert.equal((await fetch(`${base}/api/product-photos/${privateId}`, { headers: { Cookie: cookie } })).status, 404);

  const published = await fetch(productPath, {
    method: 'PATCH', headers: { Origin: origin, Cookie: cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ status: 'published' }),
  });
  assert.equal(published.status, 200);
  const catalog = await (await fetch(base + '/catalog')).json();
  assert.equal(catalog.products[0].image_url, `${origin}/catalog/photos/${fileId}`);
  assert.equal(catalog.products[0].image_file, undefined);
  assert.deepEqual(Buffer.from(await (await fetch(publicPhoto)).arrayBuffer()), uploaded);
});
