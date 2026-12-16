type Fields = Record<string, string>;

const studio = 'https://studio-dev-037f6348.up.railway.app';
const textSelector = '[data-site-field], [data-site-copy]';
const photoSelector = 'img[data-site-photo]';

export function initializeSiteContent() {
  const body = document.body;
  if (body.dataset.siteContent !== 'enabled') return;
  const locale = document.documentElement.lang;
  const studioOrigin = body.dataset.studioOrigin || studio;
  const framed = window.parent !== window && new URLSearchParams(location.search).get('studio') === '1';
  const videoSection = document.querySelector<HTMLElement>('#site-video');
  const video = videoSection?.querySelector('video');
  let values: Fields = {};
  let editing = false;
  const originalText = new WeakMap<HTMLElement, string>();
  const originalImages = new WeakMap<HTMLImageElement, { src: string; sources: string[] }>();
  const send = (data: object) => window.parent.postMessage(data, studioOrigin);

  function paint() {
    body.toggleAttribute('data-site-editing', editing);
    document.querySelectorAll<HTMLElement>(textSelector).forEach(node => {
      const key = node.dataset.siteField ?? node.dataset.siteCopy ?? '';
      if (node.closest('astro-island[ssr]')) return;
      if (!originalText.has(node)) originalText.set(node, node.textContent || '');
      const value = values[key] ?? originalText.get(node) ?? '';
      if (node !== document.activeElement && node.textContent !== value) node.textContent = value;
      if (node.dataset.siteField) {
        if (editing) {
          node.contentEditable = 'plaintext-only';
          node.setAttribute('aria-label', originalText.get(node) || node.dataset.sitePlaceholder || key);
        } else {
          node.removeAttribute('contenteditable');
          node.removeAttribute('aria-label');
        }
      }
    });
    document.querySelectorAll<HTMLImageElement>(photoSelector).forEach(image => {
      const picture = image.closest('picture');
      const sources = [...(picture?.querySelectorAll('source') || [])];
      if (!originalImages.has(image)) originalImages.set(image, {
        src: image.getAttribute('src') || '', sources: sources.map(source => source.srcset),
      });
      const original = originalImages.get(image)!;
      const replacement = values[image.dataset.sitePhoto || ''];
      const src = replacement || original.src;
      if (src !== image.getAttribute('src')) image.setAttribute('src', src);
      sources.forEach((source, index) => {
        const srcset = replacement ? '' : original.sources[index];
        if (source.srcset !== srcset) source.srcset = srcset;
      });
    });
    if (!videoSection || !video) return;
    const src = values['video.url'] || '';
    videoSection.hidden = !editing && !src;
    video.hidden = !src;
    if ((video.getAttribute('src') || '') !== src) {
      if (src) video.src = src;
      else { video.removeAttribute('src'); video.load(); }
    }
    video.setAttribute('aria-label', values['video.title'] || (locale === 'es' ? 'Vídeo de Artimex' : 'Artimex video'));
  }

  const hero = document.querySelector('#top');
  hero?.closest('astro-island')?.addEventListener('astro:hydrate', paint, { once: true });
  if (hero) new MutationObserver(records => {
    if (records.some(record => [...record.addedNodes].some(node => node instanceof Element))) paint();
  }).observe(hero, { childList: true, subtree: true });

  if (!framed) {
    if (body.dataset.siteContentFeed !== 'enabled') return;
    fetch(`/api/site-content?locale=${locale}`)
      .then(response => response.ok ? response.json() : null)
      .then(result => { if (result?.fields) { values = result.fields; paint(); } })
      .catch(() => {});
    return;
  }

  window.addEventListener('message', event => {
    if (event.source !== window.parent || event.origin !== studioOrigin || event.data?.type !== 'artimex:editor') return;
    values = event.data.fields;
    editing = event.data.editing;
    paint();
  });
  body.addEventListener('input', event => {
    const node = event.target instanceof HTMLElement ? event.target : null;
    const key = node?.dataset.siteField;
    if (!editing || !node || !key) return;
    const value = node.textContent || '';
    values[key] = value;
    document.querySelectorAll<HTMLElement>('[data-site-copy]').forEach(copy => {
      if (copy.dataset.siteCopy === key) copy.textContent = value;
    });
    send({ type: 'artimex:change', locale, key, value });
  });
  body.addEventListener('keydown', event => {
    if (editing && event.target instanceof HTMLElement && event.target.dataset.siteField) {
      event.stopPropagation();
      if (event.key === 'Enter') event.preventDefault();
    }
  }, true);
  body.addEventListener('click', event => {
    if (!(event.target instanceof Element)) return;
    const anchor = event.target.closest('a');
    if (anchor && !anchor.getAttribute('href')?.startsWith('#')) event.preventDefault();
    const image = event.target.closest<HTMLImageElement>(photoSelector);
    if (editing && image) send({ type: 'artimex:photo', key: image.dataset.sitePhoto });
  });
  send({
    type: 'artimex:ready',
    locale,
    title: document.title,
    description: document.querySelector<HTMLMetaElement>('meta[name="description"]')?.content,
  });
}
