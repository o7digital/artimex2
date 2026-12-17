import { readFile } from 'node:fs/promises';

const deployment = JSON.parse(await readFile(new URL('./deployment.json', import.meta.url), 'utf8'));
const url = process.env.PUBLIC_URL?.replace(/\/$/, '');
const token = process.env.ADMIN_TOKEN;
const secretFile = process.env.ARTIMEX_CUSTOMER_TOKEN_FILE;
if (process.env.CMS_ENVIRONMENT !== 'dev' || url !== deployment.directusUrl || !token || !secretFile) {
  throw new Error('Use the Artimex Directus dev variables and a private ARTIMEX_CUSTOMER_TOKEN_FILE.');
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
  if (!response.ok) throw new Error(`${method} ${path}: HTTP ${response.status} ${payload.errors?.[0]?.extensions?.code || ''}`);
  return payload.data;
}

const collection = 'commerce_customers';
const field = 'account_user';
const fields = await api(`/fields/${collection}`);
if (!fields.some(row => row.field === field)) {
  await api(`/fields/${collection}`, 'POST', {
    field, type: 'uuid', schema: { is_nullable: true, is_unique: true },
    meta: { interface: 'select-dropdown-m2o', special: ['m2o'], readonly: true },
  });
}
const relations = await api(`/relations/${collection}`);
if (!relations.some(row => row.field === field)) {
  await api('/relations', 'POST', { collection, field, related_collection: 'directus_users', schema: { on_delete: 'SET NULL' } });
}

const readerName = 'Artimex customer portal reader';
const [policy] = await api(`/policies?filter[name][_eq]=${encodeURIComponent(readerName)}&limit=1`);
const reader = policy || await api('/policies', 'POST', { name: readerName, icon: 'badge', admin_access: false, app_access: false });
const permissions = await api(`/permissions?filter[policy][_eq]=${reader.id}&limit=-1`);
for (const collection of ['commerce_customers', 'commerce_orders']) {
  if (!permissions.some(row => row.collection === collection && row.action === 'read')) {
    await api('/permissions', 'POST', { policy: reader.id, collection, action: 'read', permissions: {}, fields: ['*'] });
  }
}

const roles = await api('/roles?limit=-1');
const customerName = 'Artimex customer account';
const role = roles.find(row => row.name === customerName)
  || await api('/roles', 'POST', { name: customerName, icon: 'person_outline' });
const serviceRole = roles.find(row => row.name === readerName)
  || await api('/roles', 'POST', { name: readerName, icon: 'badge', policies: [{ policy: reader.id }] });
const [service] = await api(`/users?filter[role][_eq]=${serviceRole.id}&fields=id&limit=1`);
if (service) await api(`/users/${service.id}?fields=id`, 'PATCH', { token: readToken });
else await api('/users?fields=id', 'POST', { role: serviceRole.id, first_name: readerName, token: readToken, status: 'active' });
console.log(role.id);
