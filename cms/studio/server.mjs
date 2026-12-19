import http from 'node:http';
import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { InputError, validateProduct, validateCustomer, readCsv, previewImport, inspectXml, makeOrder, stableId, checksum } from './commerce.mjs';
import { createErp } from './erp.mjs';
import { hasConchaText, productCategories, publicProduct, publicProductFields } from './catalog-contract.mjs';
import { createSiteContent } from './site-content.mjs';
import { createCustomerAccounts } from './customer-accounts.mjs';
import { customerPage } from './customer-page.mjs';
import { createProductPhotos, productPhotoLimit } from './product-photos.mjs';

const uuid = /^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i;
const collections = { products: 'commerce_products', customers: 'commerce_customers', orders: 'commerce_orders', imports: 'commerce_imports', sync: 'commerce_sync_jobs' };
const customerDetailFields = '*,profile_details.id,profile_details.legal_name,profile_details.customer_details';
function withCustomerDetails(row) {
  const { profile_details, ...customer } = row;
  const detail = profile_details?.[0];
  return detail ? { ...customer, legal_name: detail.legal_name, customer_details: detail.customer_details } : customer;
}
export function createStudioServer(options = {}) {
  const config = {
    cms: process.env.DIRECTUS_URL, cmsPublic: process.env.PUBLIC_DIRECTUS_URL, secret: process.env.STUDIO_SESSION_SECRET,
    origin: process.env.STUDIO_ORIGIN, adminEmail: process.env.STUDIO_ADMIN_EMAIL,
    editorRole: process.env.STUDIO_EDITOR_ROLE_ID, readToken: process.env.STOREFRONT_READ_TOKEN,
    previewUserId: process.env.STUDIO_PREVIEW_USER_ID,
    customerRole: process.env.STUDIO_CUSTOMER_ROLE_ID, customerReadToken: process.env.STUDIO_CUSTOMER_READ_TOKEN,
    photoReadToken: process.env.STUDIO_PRODUCT_PHOTO_READ_TOKEN,
    preview: process.env.STUDIO_PREVIEW_URL || 'https://artimex2-git-dev-olivier-steineur.vercel.app',
    secure: process.env.NODE_ENV === 'production', fetch, ...options,
  };
  if (!config.cms || !config.origin || !config.secret || config.secret.length < 32 || !config.adminEmail) throw new Error('Configure DIRECTUS_URL, STUDIO_ORIGIN, STUDIO_ADMIN_EMAIL and STUDIO_SESSION_SECRET (32+ characters).');
  const key = createHash('sha256').update(config.secret).digest();
  const attempts = new Map(), refreshing = new Map();
  let importQueue = Promise.resolve();
  const activeImports = new Set();
  function seal(data) {
    const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', key, iv);
    const encrypted = Buffer.concat([cipher.update(JSON.stringify(data)), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64url');
  }
  function session(req, customer = false) {
    try {
      const prefix = customer ? 'artimex_customer=' : 'artimex_studio=';
      const cookie = (req.headers.cookie || '').split(';').map(value => value.trim()).find(value => value.startsWith(prefix))?.slice(prefix.length);
      if (!cookie || cookie.length > 3800) return null;
      const bytes = Buffer.from(cookie, 'base64url');
      const decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12));
      decipher.setAuthTag(bytes.subarray(12, 28));
      const value = JSON.parse(Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString());
      return value.until > Date.now() && Boolean(value.customer) === customer ? value : null;
    } catch { return null; }
  }
  function cookie(res, value, customer = false) {
    const encoded = value ? seal(customer ? { ...value, customer: true } : value) : '';
    if (encoded.length > 3800) throw new InputError('No se pudo guardar la sesión.', 500);
    const age = value ? (customer ? 1 : 7) * 86400 : 0;
    res.setHeader('Set-Cookie', `artimex_${customer ? 'customer' : 'studio'}=${encoded}; Path=${customer ? '/account' : '/'}; HttpOnly; SameSite=Strict; Max-Age=${age}${config.secure ? '; Secure' : ''}`);
  }
  async function api(path, token, method = 'GET', data) {
    const response = await config.fetch(config.cms.replace(/\/$/, '') + path, {
      method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(data === undefined || data instanceof FormData ? {} : { 'Content-Type': 'application/json' }) },
      body: data === undefined ? undefined : data instanceof FormData ? data : JSON.stringify(data), signal: AbortSignal.timeout(30000), redirect: 'error',
    });
    const payload = response.status === 204 ? null : await response.json().catch(() => null);
    if (!response.ok) {
      const status = [401, 403, 404, 409, 429].includes(response.status) ? response.status : 502;
      throw new InputError(status === 401 ? 'Sesión terminada. Vuelve a entrar.' : status === 403 ? 'Tu cuenta no tiene acceso a esta acción.' : 'Directus no pudo completar la solicitud. Revisa los datos e inténtalo de nuevo.', status);
    }
    return payload;
  }
  const erp = createErp({ api });
  const editorial = createSiteContent(api);
  const accounts = createCustomerAccounts({ api, reader: config.customerReadToken, role: config.customerRole });
  const photos = createProductPhotos({
    api, assetReader: config.photoReadToken, catalogReader: config.readToken, origin: config.origin,
    fetchAsset: (id, token) => config.fetch(`${config.cms.replace(/\/$/, '')}/assets/${id}`, {
      headers: { Authorization: `Bearer ${token}` }, redirect: 'error', signal: AbortSignal.timeout(15000),
    }),
  });
  const previewOrigin = new URL(config.preview).origin;
  function studioAccess(profile) {
    if (config.previewUserId && profile?.id === config.previewUserId) return 'preview';
    if (profile?.email?.toLowerCase() === config.adminEmail.toLowerCase() ||
      (config.editorRole && (profile?.role?.id || profile?.role) === config.editorRole)) return 'staff';
    return null;
  }
  async function refreshSession(req, res, customer = false) {
    const s = session(req, customer);
    if (!s) throw new InputError('Inicia sesión para continuar.', 401);
    if (s.accessUntil < Date.now() + 15000) {
      const refreshKey = checksum(s.refresh);
      let entry = refreshing.get(refreshKey);
      if (!entry || entry.until < Date.now()) {
        const promise = api('/auth/refresh', null, 'POST', { refresh_token: s.refresh, mode: 'json' }).then(result => result.data);
        entry = { promise, until: Date.now() + 10000 }; refreshing.set(refreshKey, entry);
        if (refreshing.size > 100) for (const [id, item] of refreshing) if (item.until < Date.now()) refreshing.delete(id);
      }
      const auth = await entry.promise;
      s.access = auth.access_token; s.refresh = auth.refresh_token; s.accessUntil = Date.now() + auth.expires;
      cookie(res, s, customer);
    }
    return s;
  }
  async function authenticate(req, res) {
    const s = await refreshSession(req, res);
    const { data: profile } = await api('/users/me?fields=id,email,first_name,last_name,role.id', s.access);
    const access = studioAccess(profile);
    if (!access) throw new InputError('Esta cuenta no tiene acceso al Studio Artimex.', 403);
    return { profile, access: s.access, readOnly: access === 'preview' };
  }
  async function requestBytes(req, limit) {
    if (Number(req.headers['content-length']) > limit) throw new InputError('Archivo demasiado grande.', 413);
    const chunks = []; let size = 0;
    for await (const chunk of req) { size += chunk.length; if (size > limit) throw new InputError('Archivo demasiado grande.', 413); chunks.push(chunk); }
    return Buffer.concat(chunks);
  }
  async function body(req) {
    if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] || '')) throw new InputError('Se requiere JSON.', 415);
    const bytes = await requestBytes(req, 3 * 1024 * 1024);
    try { return JSON.parse(bytes.toString()); } catch { throw new InputError('JSON inválido.'); }
  }
  async function productBody(req) {
    const type = req.headers['content-type'] || '';
    if (!/^multipart\/form-data;/i.test(type)) return { input: await body(req) };
    const bytes = await requestBytes(req, productPhotoLimit + 256 * 1024);
    try {
      const form = await new Response(bytes, { headers: { 'Content-Type': type } }).formData();
      const photo = form.get('photo');
      if (!(photo instanceof File)) throw new Error('Photo missing');
      return { input: JSON.parse(form.get('product')), photo };
    } catch { throw new InputError('No se pudo leer la foto del producto.'); }
  }
  function send(res, data, status = 200) { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(data)); }
  async function getItem(name, id, access, fields = '*') {
    if (!uuid.test(id || '')) throw new InputError('Identificador inválido.');
    return (await api(`/items/${collections[name]}/${id}?fields=${fields}`, access)).data;
  }
  async function runImport(job, payload, token) {
    const report = []; let created = 0, updated = 0, failed = 0;
    try {
      const preview = previewImport(payload.csv, payload.mapping, payload.options);
      for (const row of preview.rows) {
        try {
          const filter = encodeURIComponent(JSON.stringify({ globalbake_sku: { _eq: row.product.globalbake_sku } }));
          const existing = (await api(`/items/commerce_products?filter=${filter}&fields=id&limit=1`, token)).data;
          if (existing.length) { await api(`/items/commerce_products/${existing[0].id}`, token, 'PATCH', { ...row.product, source: 'globalbake', erp_synced_at: new Date().toISOString() }); updated++; }
          else { await api('/items/commerce_products', token, 'POST', { ...row.product, id: stableId(`sku:${row.product.globalbake_sku}`), status: 'draft', source: 'globalbake', erp_synced_at: new Date().toISOString() }); created++; }
          report.push({ line: row.line, sku: row.product.globalbake_sku, status: existing.length ? 'updated' : 'created' });
        } catch (error) { failed++; report.push({ line: row.line, sku: row.product.globalbake_sku, status: 'failed', error: error.message }); }
        if (report.length % 25 === 0) await api(`/items/commerce_imports/${job.id}`, token, 'PATCH', { created_count: created, updated_count: updated, failed_count: failed, report });
      }
      await api(`/items/commerce_imports/${job.id}`, token, 'PATCH', { status: failed ? 'partial' : 'completed', created_count: created, updated_count: updated, failed_count: failed, report, completed_at: new Date().toISOString() });
    } catch { await api(`/items/commerce_imports/${job.id}`, token, 'PATCH', { status: 'interrupted', report, created_count: created, updated_count: updated, failed_count: failed }).catch(() => {}); }
    finally { activeImports.delete(job.id); }
  }
  return http.createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    res.setHeader('Content-Security-Policy', `default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' https: data: blob:; font-src 'self'; connect-src 'self'; frame-src ${previewOrigin}; frame-ancestors 'none'; base-uri 'none'; form-action 'self'`);
    let customerRequest = false;
    try {
      const url = new URL(req.url, config.origin), path = url.pathname;
      customerRequest = path.startsWith('/account/');
      const editorialLocale = /^\/(?:api\/)?site-content\/(en|es)$/.exec(path)?.[1];
      if (!['GET', 'HEAD', 'POST', 'PATCH'].includes(req.method)) { res.setHeader('Allow', 'GET, HEAD, POST, PATCH'); throw new InputError('Método no permitido.', 405); }
      if (!['GET', 'HEAD'].includes(req.method) && req.headers.origin !== config.origin) throw new InputError('Origen no permitido.', 403);
      const customerLanguage = /^\/account\/(en|es)\/?$/.exec(path)?.[1];
      if (customerLanguage && ['GET', 'HEAD'].includes(req.method)) {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        return res.end(req.method === 'HEAD' ? undefined : customerPage(customerLanguage, previewOrigin));
      }
      if (path === '/account/api/login' && req.method === 'POST') {
        const ip = req.headers['x-railway-client-ip'] || req.socket.remoteAddress;
        cookie(res, await accounts.signIn(await body(req), ip), true);
        return send(res, { ok: true });
      }
      if (path === '/account/api/logout' && req.method === 'POST') {
        await accounts.revoke(session(req, true)?.refresh);
        cookie(res, null, true);
        return send(res, { ok: true });
      }
      if (path === '/account/api/profile' && req.method === 'GET') {
        const s = await refreshSession(req, res, true);
        return send(res, await accounts.details(s.access));
      }
      if (path === '/health' && req.method === 'GET') {
        const response = await config.fetch(`${config.cms.replace(/\/$/, '')}/server/ping`, { signal: AbortSignal.timeout(5000) });
        return send(res, { status: response.ok ? 'ok' : 'unavailable', environment: 'dev' }, response.ok ? 200 : 503);
      }
      if (editorialLocale && path.startsWith('/site-content/') && req.method === 'GET') {
        if (!config.readToken) throw new InputError('Contenido no configurado.', 503);
        return send(res, await editorial.published(editorialLocale, config.readToken));
      }
      if (path === '/catalog' && req.method === 'GET') {
        if (!config.readToken) throw new InputError('Catálogo no configurado.', 503);
        const filter = encodeURIComponent(JSON.stringify({ status: { _eq: 'published' } }));
        const fields = [...publicProductFields, ...(photos.enabled ? ['image_file'] : [])].join(',');
        const result = await api(`/items/commerce_products?filter=${filter}&fields=${fields}&limit=2001&sort=name_es`, config.readToken);
        if (result.data.length > 2000) throw new InputError('Catálogo demasiado grande. Configura paginación antes de publicar.', 503);
        return send(res, { products: result.data.map(row => publicProduct(row?.image_file
          ? { ...row, image_url: photos.publicUrl(row.image_file) } : row)).filter(Boolean), currency: 'USD', checkoutEnabled: false });
      }
      const catalogPhoto = path.match(/^\/catalog\/photos\/([^/]+)$/)?.[1];
      if (uuid.test(catalogPhoto || '') && ['GET', 'HEAD'].includes(req.method)) return await photos.serve(req, res, catalogPhoto);
      if (path === '/api/login' && req.method === 'POST') {
        const ip = String(req.headers['x-railway-client-ip'] || req.headers['x-forwarded-for'] || req.socket.remoteAddress).split(',')[0].trim();
        const entry = attempts.get(ip) || { count: 0, until: Date.now() + 15 * 60000 };
        if (entry.until < Date.now()) { entry.count = 0; entry.until = Date.now() + 15 * 60000; }
        if (entry.count >= 8) throw new InputError('Demasiados intentos. Espera 15 minutos.', 429);
        entry.count++; attempts.set(ip, entry);
        if (attempts.size > 10000) for (const [id, value] of attempts) if (value.until < Date.now()) attempts.delete(id);
        const input = await body(req);
        if (typeof input.email !== 'string' || input.email.length > 254 || typeof input.password !== 'string' || !input.password || input.password.length > 1000) throw new InputError('Revisa tus credenciales.');
        const result = await api('/auth/login', null, 'POST', { email: input.email.trim(), password: input.password, mode: 'json' });
        const auth = result.data;
        const { data: profile } = await api('/users/me?fields=id,email,first_name,last_name,role.id', auth.access_token);
        if (!studioAccess(profile)) { await api('/auth/logout', null, 'POST', { refresh_token: auth.refresh_token }).catch(() => {}); throw new InputError('Esta cuenta no tiene acceso al Studio Artimex.', 403); }
        attempts.delete(ip);
        cookie(res, { access: auth.access_token, refresh: auth.refresh_token, accessUntil: Date.now() + auth.expires, until: Date.now() + 7 * 86400000 });
        return send(res, { ok: true });
      }
      if (path === '/api/logout' && req.method === 'POST') {
        const s = session(req);
        if (s?.refresh) await api('/auth/logout', null, 'POST', { refresh_token: s.refresh }).catch(() => {});
        cookie(res, null); return send(res, { ok: true });
      }
      if (path.startsWith('/api/')) {
        const s = await authenticate(req, res), token = s.access;
        // The preview UI uses the same published /catalog projection as the storefront.
        if (s.readOnly) {
          if (path === '/api/me' && req.method === 'GET') return send(res, { readOnly: true, preview: config.preview, environment: 'dev' });
          throw new InputError('Tu cuenta no tiene acceso a esta acción.', 403);
        }
        const productPhoto = path.match(/^\/api\/product-photos\/([^/]+)$/)?.[1];
        if (uuid.test(productPhoto || '') && ['GET', 'HEAD'].includes(req.method)) return await photos.serve(req, res, productPhoto, token);
        const access = /^\/api\/customers\/([a-f\d-]+)\/account$/i.exec(path)?.[1];
        if (access && req.method === 'POST') {
          const input = await body(req);
          if (typeof input?.reset !== 'boolean') throw new InputError('Selecciona la acción de acceso.');
          const customer = await getItem('customers', access, token);
          return send(res, await accounts.issue(customer, token, input.reset));
        }
        if (editorialLocale && req.method === 'GET') return send(res, await editorial.edit(editorialLocale, token));
        if (editorialLocale && req.method === 'PATCH') return send(res, await editorial.edit(editorialLocale, token, await body(req)));
        if (path.startsWith('/api/erp/')) return send(res, await erp.handle(path, req.method, url, token, ['POST', 'PATCH'].includes(req.method) ? await body(req) : undefined));
        if (path === '/api/me' && req.method === 'GET') return send(res, { name: s.profile.first_name || 'Olivier', email: s.profile.email, preview: config.preview, directus: config.cmsPublic || config.cms, environment: 'dev' });
        if (path === '/api/overview' && req.method === 'GET') {
          const [products, customers, orders, imports] = await Promise.all([
            api('/items/commerce_products?aggregate[count]=*&groupBy[]=status', token),
            api('/items/commerce_customers?aggregate[count]=*&groupBy[]=status', token),
            api('/items/commerce_orders?aggregate[count]=*&groupBy[]=status', token),
            api('/items/commerce_imports?limit=5&sort=-date_created&fields=id,filename,status,date_created,created_count,updated_count,failed_count', token),
          ]);
          const count = result => result.data.reduce((sum, item) => sum + Number(typeof item.count === 'object' ? item.count['*'] : item.count), 0);
          return send(res, { products: count(products), published: count({ data: products.data.filter(row => row.status === 'published') }), customers: count(customers), orders: count(orders), imports: imports.data, xmlConnected: false, checkoutEnabled: false });
        }
        if (path === '/api/imports/inspect' && req.method === 'POST') { const input = await body(req); const parsed = readCsv(input.csv, input.delimiter); return send(res, { headers: parsed.headers, suggested: parsed.suggested, delimiter: parsed.delimiter, count: parsed.rows.length, sample: parsed.rows.slice(0, 5) }); }
        if (path === '/api/imports/preview' && req.method === 'POST') { const input = await body(req); return send(res, previewImport(input.csv, input.mapping, input.options)); }
        if (path === '/api/imports/commit' && req.method === 'POST') {
          const input = await body(req), preview = previewImport(input.csv, input.mapping, input.options);
          if (preview.invalid) throw new InputError('Corrige todas las líneas antes de importar.');
          const signature = checksum(JSON.stringify([preview.checksum, Object.entries(input.mapping).sort(), input.options]));
          const id = stableId(`import:${signature}`);
          const existing = (await api(`/items/commerce_imports?filter[id][_eq]=${id}&limit=1`, token)).data[0];
          if (existing?.status === 'completed' || activeImports.has(id)) return send(res, { job: id, status: existing?.status || 'processing' }, 202);
          const job = { id, filename: typeof input.filename === 'string' ? input.filename.slice(0, 200) : 'catalog.csv', checksum: signature, status: 'processing', row_count: preview.count, created_count: 0, updated_count: 0, failed_count: 0, mapping: input.mapping, report: [] };
          await api(`/items/commerce_imports${existing ? `/${id}` : ''}`, token, existing ? 'PATCH' : 'POST', job);
          activeImports.add(id);
          importQueue = importQueue.then(() => runImport(job, input, token)).catch(() => activeImports.delete(id));
          return send(res, { job: id, status: 'processing' }, 202);
        }
        if (path === '/api/xml/analyze' && req.method === 'POST') { const input = await body(req); return send(res, inspectXml(input.xml)); }
        if (path === '/api/orders' && req.method === 'POST') {
          const input = await body(req);
          if (!uuid.test(input.idempotency_key || '')) throw new InputError('La clave de solicitud es obligatoria.');
          const id = stableId(`order:${s.profile.id}:${input.idempotency_key}`), requestHash = checksum(JSON.stringify(input));
          const previous = (await api(`/items/commerce_orders?filter[id][_eq]=${id}&limit=1`, token)).data[0];
          if (previous) { if (previous.request_hash !== requestHash) throw new InputError('Esta clave ya corresponde a otro borrador.', 409); return send(res, previous); }
          if (!Array.isArray(input.lines) || input.lines.some(line => !uuid.test(line?.product || ''))) throw new InputError('Productos inválidos.');
          const customer = await getItem('customers', input.customer, token);
          const filter = encodeURIComponent(JSON.stringify({ id: { _in: input.lines.map(line => line.product) } }));
          const products = (await api(`/items/commerce_products?filter=${filter}&limit=100`, token)).data;
          const order = makeOrder(input, products, customer);
          const payload = { ...order, id, number: `ART-${new Date().toISOString().slice(0, 10).replaceAll('-', '')}-${id.slice(0, 8).toUpperCase()}`, request_hash: requestHash, lines: order.lines.map(line => ({ ...line, id: randomUUID() })), sync_jobs: [{ id: stableId(`export:${id}`), direction: 'export', entity: 'order', status: 'blocked', idempotency_key: `order:${id}`, last_error: 'Contrato XML, transporte y acuse GlobalBake pendientes.' }] };
          try { return send(res, (await api('/items/commerce_orders', token, 'POST', payload)).data, 201); }
          catch (error) { const retry = (await api(`/items/commerce_orders?filter[id][_eq]=${id}&limit=1`, token)).data[0]; if (retry?.request_hash === requestHash) return send(res, retry); throw error; }
        }
        const match = path.match(/^\/api\/(products|customers|orders|imports|sync)(?:\/([a-f\d-]+))?$/i);
        if (match) {
          const [, name, id] = match, collection = collections[name];
          if (req.method === 'GET') {
            if (id) {
              const fields = name === 'customers' ? customerDetailFields : name === 'orders' ? '*,lines.*,sync_jobs.*' : '*';
              const item = await getItem(name, id, token, fields);
              if (name === 'imports' && item.status === 'processing' && !activeImports.has(id)) item.status = 'interrupted';
              return send(res, { data: name === 'customers' ? withCustomerDetails(item) : item });
            }
            const page = Math.max(1, Math.min(10000, Number(url.searchParams.get('page')) || 1));
            const search = (url.searchParams.get('search') || '').slice(0, 120);
            const params = new URLSearchParams({ limit: '25', page: String(page), sort: '-date_created', meta: 'filter_count' });
            if (search) params.set('search', search);
            if (name === 'customers') params.set('fields', 'id,name,company,email,customer_type,status,account_user,date_created,profile_details.legal_name');
            if (name === 'products') {
              const limit = parseInt(url.searchParams.get('limit'), 10) || 25;
              params.set('limit', String(Math.max(1, Math.min(limit, 100))));
              params.set('sort', 'name_es,name_en,id');
              const category = url.searchParams.get('category');
              if (category) {
                if (!productCategories.includes(category)) throw new InputError('Categoría inválida.');
                params.set('filter[category][_eq]', category);
              }
            }
            const data = await api(`/items/${collection}?${params}`, token);
            if (name === 'customers') data.data = data.data.map(withCustomerDetails);
            if (name === 'imports') data.data = data.data.map(row => row.status === 'processing' && !activeImports.has(row.id) ? { ...row, status: 'interrupted' } : row);
            return send(res, data);
          }
          if (['products', 'customers'].includes(name) && ['POST', 'PATCH'].includes(req.method)) {
            if ((req.method === 'PATCH') !== Boolean(id)) throw new InputError('Identificador inválido.');
            const { input, photo } = name === 'products' ? await productBody(req) : { input: await body(req) };
            const validated = name === 'products' ? validateProduct(input, !id) : validateCustomer(input, !id);
            let current;
            if (id) {
              current = await getItem(name, id, token, name === 'customers' ? customerDetailFields : '*');
              const combined = { ...current, ...validated };
              if (name === 'products' && !combined.name_es && !combined.name_en) throw new InputError('Conserva al menos un nombre de producto.');
              if (name === 'customers' && !(combined.name && combined.email)) throw new InputError('Nombre y correo son obligatorios.');
              if (name === 'customers' && current.account_user && current.email?.toLowerCase() !== combined.email.toLowerCase()) {
                const { data: linked } = await api(`/users/${current.account_user}?fields=role`, token);
                if (linked.role !== config.customerRole) throw new InputError('La ficha no está vinculada a una cuenta de cliente.', 409);
                validated.account_user = { id: current.account_user, email: combined.email.toLowerCase() };
              }
              if (name === 'products' && hasConchaText(combined)) validated.category = 'conchas';
            } else if (validated.status === 'published') throw new InputError('Guarda primero el producto como borrador.');
            if (name === 'products' && photos.enabled && validated.image_url) validated.image_file = null;
            const upload = photo && await photos.upload(photo, token);
            if (upload) Object.assign(validated, { image_file: upload, image_url: null });
            const values = id ? validated : { id: randomUUID(), ...validated };
            if (name === 'customers') {
              const { legal_name, customer_details } = values;
              delete values.legal_name;
              delete values.customer_details;
              const detail = current?.profile_details?.[0];
              if ((legal_name !== undefined && (legal_name || detail?.legal_name)) || customer_details) {
                const record = { id: detail?.id || stableId(`customer-details:${id || values.id}`) };
                if (legal_name !== undefined) record.legal_name = legal_name;
                if (customer_details) record.customer_details = { ...detail?.customer_details, ...customer_details };
                values.profile_details = { [detail ? 'update' : 'create']: [record] };
              }
            }
            try {
              const fields = name === 'customers' ? `?fields=${customerDetailFields}` : '';
              const saved = await api(`/items/${collection}${id ? `/${id}` : ''}${fields}`, token, id ? 'PATCH' : 'POST', values);
              return send(res, name === 'customers' ? withCustomerDetails(saved.data) : saved.data, id ? 200 : 201);
            } catch (error) {
              if (upload && error.status < 500) await api(`/files/${upload}`, token, 'DELETE').catch(() => {});
              throw error;
            }
          }
          if (name === 'orders' && id && req.method === 'PATCH') {
            const input = await body(req);
            if (input.status !== 'cancelled' || Object.keys(input).length !== 1) throw new InputError('Solo se puede cancelar un borrador desde el Studio.');
            const current = await getItem(name, id, token, '*,sync_jobs.id,sync_jobs.status');
            if (current.status !== 'draft') throw new InputError('Esta orden ya no es un borrador.', 409);
            return send(res, (await api(`/items/${collection}/${id}`, token, 'PATCH', { status: 'cancelled', sync_jobs: (current.sync_jobs || []).filter(job => job.status === 'blocked').map(job => ({ id: job.id, status: 'cancelled' })) })).data);
          }
        }
        throw new InputError('Ruta no encontrada.', 404);
      }
      if (!['GET', 'HEAD'].includes(req.method)) throw new InputError('Ruta no encontrada.', 404);
      const files = { '/': ['index.html', 'text/html'], '/app.js': ['app.js', 'text/javascript'], '/erp.js': ['erp.js', 'text/javascript'], '/site-editor.js': ['site-editor.js', 'text/javascript'], '/customer-editor.js': ['customer-editor.js', 'text/javascript'], '/i18n.js': ['i18n.js', 'text/javascript'], '/style.css': ['style.css', 'text/css'], '/studio-theme.css': ['studio-theme.css', 'text/css'], '/account/ui.js': ['customer-account.js', 'text/javascript'], '/account/style.css': ['customer-account.css', 'text/css'], '/favicon.svg': ['favicon.svg', 'image/svg+xml'], '/logo.png': ['logo.png', 'image/png'], '/bakery.webp': ['bakery.webp', 'image/webp'], '/sans.woff2': ['sans.woff2', 'font/woff2'], '/sans-bold.woff2': ['sans-bold.woff2', 'font/woff2'], '/serif.woff2': ['serif.woff2', 'font/woff2'] };
      if (!files[path]) throw new InputError('Ruta no encontrada.', 404);
      const [file, type] = files[path];
      const bytes = await readFile(new URL(`./public/${file}`, import.meta.url));
      res.writeHead(200, { 'Content-Type': `${type}${type.startsWith('text/') ? '; charset=utf-8' : ''}` }); res.end(req.method === 'HEAD' ? undefined : bytes);
    } catch (error) {
      if (error.status === 401) cookie(res, null, customerRequest);
      send(res, { error: error instanceof InputError ? error.message : 'El servicio no está disponible. Inténtalo de nuevo.' }, error.status || 503);
    }
  });
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const port = Number(process.env.PORT || 4180);
  createStudioServer().listen(port, '0.0.0.0', () => console.log(`Artimex Studio listening on port ${port}`));
}
