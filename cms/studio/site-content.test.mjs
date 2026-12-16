import test from 'node:test';
import assert from 'node:assert/strict';
import { createSiteContent } from './site-content.mjs';

function fixture() {
  const rows = new Map();
  const publications = [];
  return createSiteContent(async (path, token, method, data) => {
    if (!method) {
      const locale = /\[locale\]\[_eq\]=(en|es)/.exec(path)[1];
      if (token === 'reader') assert.match(path, /site_editorial_publications.*fields=content$/);
      const candidates = token === 'reader' ? publications : [...rows.values()];
      const latest = candidates.filter(row => row.locale === locale).at(-1);
      return { data: latest ? [latest] : [] };
    }
    assert.equal(token, 'author');
    assert.equal(method, 'POST');
    if (rows.has(data.id)) throw new Error('Primary key already exists');
    rows.set(data.id, data);
    if (data.publication) publications.push(data.publication);
    return { data };
  });
}

test('published content is separate from drafts and the other locale', async () => {
  const content = fixture();
  const fields = { 'intro.note': 'A new sentence', 'photo.story': 'https://cdn.example/story.webp' };
  assert.deepEqual(await content.edit('en', 'author', { revision: 0, action: 'draft', fields }), { revision: 1, fields });
  assert.deepEqual(await content.published('en', 'reader'), { fields: {} });
  await content.edit('en', 'author', { revision: 1, action: 'publish', fields });
  assert.deepEqual(await content.published('en', 'reader'), { fields });
  assert.deepEqual(await content.edit('es', 'author'), { revision: 0, fields: {} });
  await content.edit('en', 'author', { revision: 2, action: 'draft', fields: { 'intro.note': 'Another draft' } });
  assert.deepEqual(await content.published('en', 'reader'), { fields });
});

test('rejects protected SEO fields, invalid media and simultaneous writes', async () => {
  const content = fixture();
  const save = fields => content.edit('en', 'author', { revision: 0, action: 'publish', fields });
  await assert.rejects(save({ 'seo.title': 'A new title' }), /campo está protegido/);
  await assert.rejects(save({ 'business.body': 'New SEO copy' }), /campo está protegido/);
  await assert.rejects(save({ 'photo.story': 'javascript:alert(1)' }), /enlace HTTPS/);
  await assert.rejects(save({ 'video.url': 'https://cdn.example/clip.mp4' }), /título al vídeo/);
  const results = await Promise.allSettled([save({ 'intro.note': 'First update' }), save({ 'intro.note': 'Second update' })]);
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
  assert.equal(results.find(result => result.status === 'rejected').reason.status, 409);
});
