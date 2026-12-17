import { readFile } from 'node:fs/promises';

const deployment = JSON.parse(await readFile(new URL('./deployment.json', import.meta.url), 'utf8'));
const url = process.env.PUBLIC_URL?.replace(/\/$/, '');
const token = process.env.ADMIN_TOKEN;
if (process.env.CMS_ENVIRONMENT !== 'dev' || url !== deployment.directusUrl || !token) {
  throw new Error('Use the Artimex Directus dev service variables to provision customer details.');
}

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

const collection = 'commerce_customer_details';
const parent = 'commerce_customers';
const alias = 'profile_details';
const existing = await api('/collections');
if (!existing.some(item => item.collection === collection)) {
  await api('/collections', 'POST', {
    collection, schema: {}, meta: { icon: 'badge', hidden: true },
    fields: [
      { field: 'id', type: 'uuid', schema: { is_primary_key: true, is_nullable: false }, meta: { special: ['uuid'], hidden: true } },
      { field: 'customer', type: 'uuid', schema: { is_unique: true, is_nullable: false }, meta: { special: ['m2o'], interface: 'select-dropdown-m2o' } },
      { field: 'legal_name', type: 'string', schema: { max_length: 200, is_nullable: true }, meta: { interface: 'input' } },
      { field: 'customer_details', type: 'json', schema: { is_nullable: true }, meta: { interface: 'input-code', special: ['cast-json'], options: { language: 'json' } } },
    ],
  });
}
const fields = await api(`/fields/${parent}`);
if (!fields.some(field => field.field === alias)) {
  await api(`/fields/${parent}`, 'POST', {
    field: alias, type: 'alias', schema: null, meta: { special: ['o2m'], interface: 'list-o2m' },
  });
}
const relations = await api(`/relations/${collection}`);
if (!relations.some(relation => relation.field === 'customer')) {
  await api('/relations', 'POST', {
    collection, field: 'customer', related_collection: parent,
    schema: { on_delete: 'CASCADE' }, meta: { one_field: alias, one_deselect_action: 'delete' },
  });
}
console.log('Artimex dev private customer details are ready.');
