const strings = {
  en: {
    language: 'Page language', edit: 'Edit page', preview: 'Preview', draft: 'Save draft', publish: 'Publish to dev',
    loading: 'Loading the page…', instructions: 'Click green text to edit it. Select a photo or video to replace it.',
    seo: 'Protected SEO', text: 'Editable text', media: 'Photos and videos', metadata: 'Title and description',
    asset: 'Media to replace', url: 'Media URL', video: 'Artimex video', apply: 'Apply to preview',
    hint: 'Use an HTTPS link to the file. Clear the link to restore the original photo or remove the video.',
    saved: 'Draft saved.', published: 'Published to the dev site.', dirty: 'Unsaved edits.',
    failed: 'The visual preview did not load. Reload this section to try again.',
    photos: ['Hero · Bread', 'Hero · Conchas', 'Hero · Baker', 'Our story', 'Ingredients', 'Baking', 'Finishing', 'Careers'],
  },
  es: {
    language: 'Idioma de la página', edit: 'Editar página', preview: 'Vista previa', draft: 'Guardar borrador', publish: 'Publicar en dev',
    loading: 'Cargando la página…', instructions: 'Haz clic en el texto verde para editarlo. Selecciona una foto o un vídeo para cambiarlo.',
    seo: 'SEO protegido', text: 'Texto editable', media: 'Fotos y vídeos', metadata: 'Título y descripción',
    asset: 'Archivo que quieres cambiar', url: 'Enlace del archivo', video: 'Vídeo de Artimex', apply: 'Aplicar a la vista previa',
    hint: 'Usa un enlace HTTPS al archivo. Borra el enlace para restaurar la foto original o quitar el vídeo.',
    saved: 'Borrador guardado.', published: 'Publicado en el sitio dev.', dirty: 'Cambios sin guardar.',
    failed: 'No se pudo cargar la vista previa. Vuelve a abrir esta sección para intentarlo de nuevo.',
    photos: ['Portada · Pan', 'Portada · Conchas', 'Portada · Panadero', 'Nuestra historia', 'Ingredientes', 'Horneado', 'Acabado', 'Empleo'],
  },
};
const mediaKeys = ['photo.hero.0', 'photo.hero.1', 'photo.hero.2', 'photo.story', 'photo.craft.0',
  'photo.craft.1', 'photo.craft.2', 'photo.careers', 'video.url'];

export function mountSiteEditor(root, { api, locale, preview }) {
  const t = strings[locale];
  const controller = new AbortController();
  const origin = new URL(preview).origin;
  const pages = new Map();
  let page, editing = true, ready = false, timeout, busy = false;
  root.innerHTML = `
    <div class="site-editor-toolbar">
      <label>${t.language}<select data-editor-language><option value="en">English</option><option value="es">Español</option></select></label>
      <div class="site-editor-actions">
        <button class="button" type="button" data-editor-mode aria-pressed="true">${t.edit}</button>
        <button class="button" type="button" data-editor-mode aria-pressed="false">${t.preview}</button>
        <button class="button" type="button" data-editor-save="draft" disabled>${t.draft}</button>
        <button class="button primary" type="button" data-editor-save="publish" disabled>${t.publish}</button>
      </div>
    </div>
    <p class="site-editor-status" role="status">${t.loading}</p>
    <div class="site-editor-workspace">
      <iframe title="${t.preview}" sandbox="allow-same-origin allow-scripts" referrerpolicy="no-referrer"></iframe>
      <aside class="site-editor-inspector">
        <p class="site-editor-mark editing-text">${t.text}</p>
        <details class="site-editor-mark editing-seo"><summary>${t.seo}</summary><strong>${t.metadata}</strong><p data-editor-title></p><p data-editor-description></p></details>
        <form class="site-editor-mark editing-media">
          <strong>${t.media}</strong>
          <label>${t.asset}<select data-editor-media>${mediaKeys.map((key, index) => `<option value="${key}">${t.photos[index] || t.video}</option>`).join('')}</select></label>
          <label>${t.url}<input type="url" maxlength="2048" placeholder="https://" /></label>
          <p>${t.hint}</p>
          <button class="button" type="submit">${t.apply}</button>
        </form>
      </aside>
    </div>`;
  const find = selector => root.querySelector(selector);
  const frame = find('iframe');
  const language = find('[data-editor-language]');
  const status = find('[role="status"]');
  const media = find('[data-editor-media]');
  const url = find('input');
  const modeButtons = root.querySelectorAll('[data-editor-mode]');
  const saveButtons = root.querySelectorAll('[data-editor-save]');
  const mediaButtons = root.querySelectorAll('form input, form select, form button');
  language.value = locale;

  function reflect() {
    language.disabled = busy;
    saveButtons[0].disabled = !ready || busy || !page?.dirty;
    saveButtons[1].disabled = !ready || busy;
    mediaButtons.forEach(control => { control.disabled = !ready || busy; });
  }

  function send() {
    frame.contentWindow?.postMessage({ type: 'artimex:editor', fields: page.fields, editing }, origin);
  }

  async function load() {
    const selected = language.value;
    ready = false;
    clearTimeout(timeout);
    status.textContent = t.loading;
    reflect();
    try {
      if (!pages.has(selected)) {
        const loaded = await api(`/api/site-content/${selected}`);
        if (controller.signal.aborted) return;
        pages.set(selected, { ...loaded, dirty: false });
      }
      if (language.value !== selected) return;
      page = pages.get(selected);
      frame.src = new URL(`/${selected}/?studio=1`, origin).href;
      timeout = setTimeout(() => { if (!ready) status.textContent = t.failed; }, 12000);
    } catch (error) {
      status.textContent = error.message;
    }
  }

  window.addEventListener('message', event => {
    if (event.origin !== origin || event.source !== frame.contentWindow || !page) return;
    const { type, key, value } = event.data || {};
    if (type === 'artimex:ready' && event.data.locale === language.value) {
      clearTimeout(timeout);
      ready = true;
      find('[data-editor-title]').textContent = event.data.title;
      find('[data-editor-description]').textContent = event.data.description;
      url.value = page.fields[media.value] || '';
      status.textContent = page.dirty ? t.dirty : t.instructions;
      send();
      reflect();
    }
    if (type === 'artimex:change' && ready && event.data.locale === language.value &&
      typeof key === 'string' && typeof value === 'string' && !mediaKeys.includes(key)) {
      page.fields[key] = value;
      page.dirty = true;
      status.textContent = t.dirty;
      reflect();
    }
    if (type === 'artimex:photo' && ready && mediaKeys.includes(key)) {
      media.value = key;
      url.value = page.fields[key] || '';
      url.focus();
    }
  }, { signal: controller.signal });

  language.onchange = load;
  media.onchange = () => { url.value = page.fields[media.value] || ''; };
  modeButtons.forEach((button, index) => {
    button.onclick = () => {
      editing = index === 0;
      modeButtons.forEach((item, i) => item.setAttribute('aria-pressed', String(i === index)));
      if (ready) send();
    };
  });
  find('form').onsubmit = event => {
    event.preventDefault();
    if (!ready) return;
    const value = url.value.trim();
    const format = media.value === 'video.url' ? /\.(mp4|webm)$/i : /\.(jpg|jpeg|png|webp|avif)$/i;
    const parsed = value && URL.canParse(value) ? new URL(value) : null;
    if (value && (!parsed || parsed.protocol !== 'https:' || parsed.username || parsed.password || !format.test(parsed.pathname))) {
      status.textContent = t.hint;
      return;
    }
    page.fields[media.value] = value;
    page.dirty = true;
    status.textContent = t.dirty;
    reflect();
    send();
  };
  saveButtons.forEach(button => {
    button.onclick = async () => {
      busy = true;
      reflect();
      const payload = { revision: page.revision, action: button.dataset.editorSave, fields: { ...page.fields } };
      try {
        const result = await api(`/api/site-content/${language.value}`, 'PATCH', payload);
        page.revision = result.revision;
        page.dirty = Object.keys(page.fields).some(key => page.fields[key] !== payload.fields[key]);
        status.textContent = page.dirty ? t.dirty : payload.action === 'publish' ? t.published : t.saved;
      } catch (error) {
        status.textContent = error.message;
      } finally {
        busy = false;
        reflect();
      }
    };
  });
  load();
  return () => { controller.abort(); clearTimeout(timeout); };
}
