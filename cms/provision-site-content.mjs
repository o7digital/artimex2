import { readFile } from 'node:fs/promises';
import { editorialCollection, editorialPublications } from './studio/site-content.mjs';

const target = JSON.parse(await readFile(new URL('./deployment.json', import.meta.url), 'utf8'));
const base = process.env.PUBLIC_URL?.replace(/\/$/, '');
const token = process.env.ADMIN_TOKEN;
if (process.env.CMS_ENVIRONMENT !== 'dev' || base !== target.directusUrl || !token) {
  throw new Error('Use the Artimex Railway Directus dev service variables.');
}

async function api(path, method = 'GET', data) {
  const response = await fetch(base + path, {
    method, redirect: 'error', signal: AbortSignal.timeout(30000),
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: data === undefined ? undefined : JSON.stringify(data),
  });
  const payload = await response.json();
  if (!response.ok) throw new Error(`${method} ${path}: HTTP ${response.status} ${payload.errors?.[0]?.message || ''}`);
  return payload.data;
}

const collections = await api('/collections');
const itemId = field => ({ field, type: 'string', schema: { max_length: 32 } });
for (const [collection, value] of [[editorialPublications, 'content'], [editorialCollection, 'draft']]) {
  if (collections.some(row => row.collection === collection)) continue;
  await api('/collections', 'POST', {
    collection,
    schema: {},
    meta: { icon: 'edit_note', display_template: '{{locale}} · {{revision}}' },
    fields: [
      { ...itemId('id'), schema: { is_primary_key: true, is_nullable: false, max_length: 32 } },
      { field: 'locale', type: 'string', schema: { is_nullable: false, max_length: 2 } },
      { field: 'revision', type: 'integer', schema: { is_nullable: false } },
      { field: value, type: 'json', schema: {}, meta: { interface: 'input-code', readonly: true } },
    ],
  });
}
const link = 'publication';
const fields = await api(`/fields/${editorialCollection}`);
if (!fields.some(row => row.field === link)) await api(`/fields/${editorialCollection}`, 'POST', itemId(link));
const relations = await api(`/relations/${editorialCollection}`);
if (!relations.some(row => row.field === link)) {
  await api('/relations', 'POST', { collection: editorialCollection, field: link, related_collection: editorialPublications, schema: { on_delete: 'RESTRICT' } });
}
const policies = await api('/policies?limit=-1');
const reader = policies.find(row => row.name === 'Artimex storefront reader');
if (!reader) throw new Error('The Artimex storefront reader policy is missing.');
const query = `/permissions?filter[policy][_eq]=${reader.id}&filter[collection][_eq]=${editorialPublications}`;
const existing = await api(query);
const read = existing.find(row => row.action === 'read');
const permission = { policy: reader.id, collection: editorialPublications, action: 'read', permissions: {}, fields: ['*'] };
await api(read ? `/permissions/${read.id}` : '/permissions', read ? 'PATCH' : 'POST', permission);
console.log('Artimex dev editorial collection and published-content reader are ready.');
