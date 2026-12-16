import { InputError } from './commerce.mjs';

export const editorialCollection = 'site_editorial_revisions';
export const editorialPublications = 'site_editorial_publications';
const textFields = new Set([
  ...[0, 1, 2].flatMap(index => ['kicker', 'first', 'second', 'body'].map(key => `hero.${index}.${key}`)),
  'intro.eyebrow', 'intro.first', 'intro.second', 'intro.note',
  'story.eyebrow', 'story.title', 'story.titleEm', 'story.introduction', 'story.originEyebrow',
  'story.originTitle', 'story.originText', 'story.craftEyebrow', 'story.craftTitle', 'story.craftIntro',
  'story.craftClosing', 'story.craftPairing',
  ...[0, 1, 2].flatMap(index => ['title', 'body', 'pairing'].map(key => `story.craft.${index}.${key}`)),
  ...[0, 1].flatMap(index => ['eyebrow', 'title', 'introduction'].map(key => `story.audience.${index}.${key}`)),
  ...[0, 1].flatMap(index => [0, 1, 2].flatMap(item => ['title', 'text'].map(key => `story.audience.${index}.${item}.${key}`))),
  'collection.eyebrow', 'collection.first', 'collection.second', 'collection.body',
  'business.eyebrow', 'business.first', 'business.second', 'business.sub',
  'careers.eyebrow', 'careers.first', 'careers.second', 'careers.body', 'careers.note', 'careers.caption', 'careers.resume',
  'vendors.eyebrow', 'vendors.first', 'vendors.second', 'vendors.body', 'vendors.note', 'vendors.invitation', 'vendors.detail',
  ...[0, 1, 2].flatMap(index => ['title', 'body'].map(key => `vendors.${index}.${key}`)),
  'location.eyebrow', 'location.first', 'location.second', 'contact.eyebrow', 'contact.title', 'contact.body',
  'video.title', 'video.caption',
]);
const photoFields = new Set(['photo.hero.0', 'photo.hero.1', 'photo.hero.2', 'photo.story',
  'photo.craft.0', 'photo.craft.1', 'photo.craft.2', 'photo.careers']);

function mediaUrl(value, file) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password && file.test(url.pathname);
  } catch { return false; }
}

function fields(values, strict) {
  if (!values || typeof values !== 'object' || Array.isArray(values)) {
    if (strict) throw new InputError('El contenido debe ser un objeto.');
    return {};
  }
  return Object.fromEntries(Object.entries(values).filter(([key, value]) => {
    const video = key === 'video.url';
    const photo = photoFields.has(key);
    const valid = typeof value === 'string' && value.length <= (video || photo ? 2048 : 2000) && (
      video ? !value || mediaUrl(value, /\.(mp4|webm)$/i)
        : photo ? !value || mediaUrl(value, /\.(jpg|jpeg|png|webp|avif)$/i)
          : textFields.has(key) && (value.trim() || key.startsWith('video.'))
    );
    if (!valid && strict) throw new InputError(video ? 'Usa un enlace HTTPS a un vídeo MP4 o WebM.'
      : photo ? 'Usa un enlace HTTPS a una foto JPG, PNG, WebP o AVIF.' : 'El campo está protegido o el texto no es válido.');
    return valid;
  }));
}

const emptyRevision = { revision: 0, draft: {} };

export function createSiteContent(api) {
  async function latest(locale, token, collection, columns) {
    const { data } = await api(`/items/${collection}?filter[locale][_eq]=${locale}&sort=-revision&limit=1&fields=${columns}`, token);
    return data[0];
  }
  const revisionFor = async (locale, token) => await latest(locale, token, editorialCollection, 'revision,draft') || emptyRevision;

  return {
    async published(locale, token) {
      const item = await latest(locale, token, editorialPublications, 'content');
      return { fields: fields(item?.content) };
    },
    async edit(locale, token, input) {
      const current = await revisionFor(locale, token);
      if (input === undefined) return { revision: current.revision, fields: fields(current.draft) };
      if (!input || !Number.isSafeInteger(input.revision) || !['draft', 'publish'].includes(input.action)) {
        throw new InputError('La solicitud de edición no es válida.');
      }
      const draft = fields(input.fields, true);
      const conflict = () => new InputError('Otra sesión guardó cambios. Recarga el editor antes de guardar.', 409);
      if (input.revision !== current.revision) throw conflict();
      if (input.action === 'publish' && draft['video.url'] && !draft['video.title']?.trim()) {
        throw new InputError('Añade un título al vídeo antes de publicarlo.');
      }
      const revision = current.revision + 1;
      const id = `${locale}-${revision}`;
      try {
        const publication = input.action === 'publish' ? { id, locale, revision, content: draft } : undefined;
        await api(`/items/${editorialCollection}`, token, 'POST', { id, locale, revision, draft, publication });
      } catch (error) {
        if ((await revisionFor(locale, token)).revision !== current.revision) throw conflict();
        throw error;
      }
      return { revision, fields: draft };
    },
  };
}
