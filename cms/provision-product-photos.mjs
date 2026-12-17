import { readFile } from 'node:fs/promises';
import { productPhotoFolder } from './studio/product-photos.mjs';

const deployment = JSON.parse(await readFile(new URL('./deployment.json', import.meta.url), 'utf8'));
const url = process.env.PUBLIC_URL?.replace(/\/$/, '');
const token = process.env.ADMIN_TOKEN;
const secretFile = process.env.ARTIMEX_PRODUCT_PHOTO_TOKEN_FILE;
if (process.env.CMS_ENVIRONMENT !== 'dev' || url !== deployment.directusUrl || !token || !secretFile) {
  throw new Error('Use the Artimex Directus dev variables and a private ARTIMEX_PRODUCT_PHOTO_TOKEN_FILE.');
}
const readToken = (await readFile(secretFile, 'utf8')).trim();
if (!/^[a-f\d]{64}$/i.test(readToken)) throw new Error('Expected a 32-byte hexadecimal reader token.');

async function api(path, method = 'GET', data) {
  const response = await fetch(url + path, {
    method, redirect: 'error', signal: AbortSignal.timeout(30000),
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: data === undefined ? undefined : JSON.stringify(data),
  });
  const payload = await response.json();
  if (!response.ok) {
    throw Object.assign(new Error(`${method} ${path}: HTTP ${response.status} ${payload.errors?.[0]?.message || ''}`), { status: response.status });
  }
  return payload.data;
}

const [folder] = await api(`/folders?filter[id][_eq]=${productPhotoFolder}&fields=id&limit=1`);
if (!folder) await api('/folders', 'POST', { id: productPhotoFolder, name: 'Store product photos' });

const collection = 'commerce_products';
const field = 'image_file';
const fields = await api(`/fields/${collection}`);
if (!fields.some(row => row.field === field)) {
  await api(`/fields/${collection}`, 'POST', {
    field, type: 'uuid', schema: { is_nullable: true },
    meta: { special: ['file'], interface: 'file-image', display: 'image' },
  });
}
const relations = await api(`/relations/${collection}`);
if (!relations.some(row => row.field === field)) {
  await api('/relations', 'POST', { collection, field, related_collection: 'directus_files', schema: { on_delete: 'RESTRICT' } });
}

const readerName = 'Artimex product photo reader';
const [policy] = await api(`/policies?filter[name][_eq]=${encodeURIComponent(readerName)}&limit=1`);
const reader = policy || await api('/policies', 'POST', { name: readerName, icon: 'image', admin_access: false, app_access: false });
const permissions = await api(`/permissions?filter[policy][_eq]=${reader.id}&limit=-1`);
if (!permissions.some(row => row.collection === 'directus_files' && row.action === 'read')) {
  const permission = { policy: reader.id, collection: 'directus_files', action: 'read', fields: ['*'] };
  try {
    await api('/permissions', 'POST', { ...permission, permissions: { folder: { _eq: productPhotoFolder } } });
  } catch (error) {
    if (error.status !== 403 || !error.message.includes('custom_permission_rules_enabled')) throw error;
    // The Core edition restricts row rules. The private Studio proxy enforces the folder and publication checks.
    await api('/permissions', 'POST', { ...permission, permissions: {} });
  }
}
const [existingRole] = await api(`/roles?filter[name][_eq]=${encodeURIComponent(readerName)}&limit=1`);
const role = existingRole || await api('/roles', 'POST', { name: readerName, icon: 'image', policies: [{ policy: reader.id }] });
const [service] = await api(`/users?filter[role][_eq]=${role.id}&fields=id&limit=1`);
if (service) await api(`/users/${service.id}?fields=id`, 'PATCH', { token: readToken });
else await api('/users?fields=id', 'POST', { role: role.id, first_name: readerName, token: readToken, status: 'active' });
console.log('Artimex dev product-photo folder, field and reader are ready.');
