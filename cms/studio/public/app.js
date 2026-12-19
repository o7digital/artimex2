import { t, message, getLocale, initializeLanguage } from '/i18n.js';
import { createErpViews } from '/erp.js';
import { mountSiteEditor } from '/site-editor.js';
import { bindCustomerEditor, customerEditor, customerPayload } from '/customer-editor.js';
const $ = selector => document.querySelector(selector);
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
initializeLanguage();
const money = value => value === null || value === undefined ? t("Por confirmar") : new Intl.NumberFormat(getLocale() === 'es' ? 'es-US' : 'en-US', { style: 'currency', currency: 'USD' }).format(value / 100);
const date = value => value ? new Intl.DateTimeFormat(getLocale() === 'es' ? 'es-MX' : 'en-US', { dateStyle: 'medium', timeZone: 'America/Los_Angeles' }).format(new Date(value)) : '—';
const labels = { draft: t("Borrador"), published: t("Publicado"), archived: t("Archivado"), pending: t("Pendiente"), approved: t("Aprobado"), cancelled: t("Cancelado"), blocked: t("Por configurar"), processing: t("En proceso"), completed: t("Completado"), partial: t("Con incidencias"), interrupted: t("Reenviar archivo"), failed: 'Error', unpaid: t("Sin pago"), personal: t("Particular"), business: t("Profesional"), pickup: t("Retiro"), delivery: t("Entrega"), export: t("Salida"), import: t("Entrada"), order: t("Pedido"), stock: 'Stock', catalog: t("Catálogo") };
const badge = value => `<span class="badge ${esc(value)}">${esc(labels[value] || value || t("Pendiente"))}</span>`;
const paths = {
  overview: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  website: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18m-11 0v11"/>',
  items: '<path d="m12 3 9 5-9 5-9-5 9-5Zm-9 5v8l9 5 9-5V8m-9 5v8m-4.5-8.5 9-5"/>',
  recipes: '<path d="M9 3h6m-5 0v7l-5 8a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-8V3m-6 12h8"/>',
  workbook: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M4 10h16M4 15h16m-9-5v10"/>',
  products: '<path d="M5 20h14V9a3 3 0 0 0-2-5 5 5 0 0 0-10 0 3 3 0 0 0-2 5v11Z"/><path d="m9 9 2-3m2 6 2-3"/>',
  customers: '<circle cx="9" cy="8" r="3"/><path d="M3 21v-3a6 6 0 0 1 12 0v3m0-16a3 3 0 0 1 0 6m3 3a5 5 0 0 1 3 5v2"/>',
  orders: '<path d="M6 3h12v19l-3-2-3 2-3-2-3 2V3Z"/><path d="M9 8h6m-6 4h6m-6 4h3"/>',
  imports: '<path d="M5 3h10l4 4v14H5V3Zm10 0v5h4M8 15h8m-4-4v8m-3-3 3 3 3-3"/>',
  sync: '<path d="M4 7h16l-4-4m4 14H4l4 4M20 7v6M4 17v-6"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="m10 3-1 3-3 1-3 3v4l3 3 3 1 1 3h4l1-3 3-1 3-3v-4l-3-3-3-1-1-3h-4Z"/>',
};
const icon = name => `<svg viewBox="0 0 24 24" aria-hidden="true">${paths[name] || paths.overview}</svg>`;
const nav = [['overview', t("Resumen")], ['website', getLocale() === 'es' ? 'Editor del sitio' : 'Website editor'], ['items', t("Referencial ERP")], ['recipes', t("Formulaciones")], ['workbook', t("Importar formulaciones")], ['products', t("Catálogo de la tienda")], ['customers', t("Clientes")], ['orders', t("Pedidos")], ['imports', t("Importar catálogo CSV")], ['sync', t("Intercambios XML")], ['settings', t("Acceso y entorno")]];
const state = { user: null, import: null, jobTimer: null, renderId: 0, productFilterFocus: false };
const sections = () => state.user?.readOnly ? nav.filter(([key]) => key === 'overview' || key === 'products') : nav;
let toastTimer, unmountSiteEditor, productPhotoUrl;
function toast(message) { $('#toast').textContent = message; $('#toast').hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('#toast').hidden = true; }, 6000); }
function showLogin() { unmountSiteEditor?.(); state.user = null; state.import = null; state.renderId++; $('#studio-view').hidden = true; $('#login-view').hidden = false; $('#editor').close(); $('#editor-body').replaceChildren(); $('#page').replaceChildren(); clearTimeout(state.jobTimer); }
async function api(path, method = 'GET', data) {
  const multipart = data instanceof FormData;
  const response = await fetch(path, { method, headers: data === undefined || multipart ? {} : { 'Content-Type': 'application/json' }, body: data === undefined || multipart ? data : JSON.stringify(data), credentials: 'same-origin' });
  const result = await response.json();
  if (!response.ok) { if (response.status === 401) showLogin(); throw new Error(message(result.error) || t("No se pudo completar la solicitud.")); }
  return result;
}
function header(kicker, title, description, action = '') { return `<section class="page-head"><div><p class="eyebrow">${kicker}</p><h1>${title}</h1><p>${description}</p></div>${action ? `<div class="head-actions">${action}</div>` : ''}</section>`; }
function empty(title, description, action = '') { return `<div class="empty"><span class="empty-symbol">${icon(document.body.dataset.section)}</span><h2>${title}</h2><p>${description}</p>${action}</div>`; }
function notice(content) { return `<div class="notice"><span aria-hidden="true">i</span><div>${content}</div></div>`; }
function table(columns, rows) { return `<div class="table-wrap"><table><thead><tr>${columns.map(column => `<th scope="col">${column}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`; }
function dialog(title, html, customer = false) {
  $('#editor-title').textContent = title;
  $('#editor-body').innerHTML = html;
  $('#editor').classList.toggle('customer-editor', customer);
  $('#editor').showModal();
}
function formError(form, error) { form.querySelector('.error').textContent = error.message; }
function toggleNav(open) { $('#sidebar').classList.toggle('open', open); $('#nav-backdrop').hidden = !open; $('#menu-toggle').setAttribute('aria-expanded', String(open)); }
$('#menu-toggle').onclick = () => toggleNav(!$('#sidebar').classList.contains('open'));
$('#nav-backdrop').onclick = () => toggleNav(false);
$('#close-editor').onclick = () => $('#editor').close();
$('#editor').addEventListener('close', () => $('#customer-credentials')?.replaceChildren());
$('#editor').addEventListener('close', releaseProductPhoto);
$('#editor').addEventListener('click', event => { if (event.target === $('#editor')) { const r = $('#editor').getBoundingClientRect(); if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) $('#editor').close(); } });
$('#login-form').onsubmit = async event => {
  event.preventDefault(); const form = event.currentTarget, button = form.querySelector('button'); button.disabled = true; $('#login-error').textContent = '';
  try { await api('/api/login', 'POST', Object.fromEntries(new FormData(form))); form.reset(); await initialize(); }
  catch (error) { $('#login-error').textContent = error.message; } finally { button.disabled = false; }
};
$('#logout').onclick = async () => { try { await api('/api/logout', 'POST', {}); showLogin(); } catch (error) { toast(error.message); } };
async function initialize() {
  try {
    state.user = await api('/api/me');
    $('#login-view').hidden = true; $('#studio-view').hidden = false;
    $('#account-name').textContent = state.user.readOnly ? t("Vista previa") : state.user.name;
    $('.account-details small').textContent = state.user.readOnly ? t("Solo lectura") : t("Personal · Desarrollo");
    $('#preview-link').href = state.user.preview + (getLocale() === 'es' ? '/es/tienda/' : '/en/shop/');
    $('#navigation').innerHTML = sections().map(([key, name]) => `<a class="nav-item" href="#${key}" data-nav="${key}">${icon(key)}<span>${name}</span></a>`).join('');
    await render();
  } catch (error) { if (state.user) toast(error.message); else showLogin(); }
}
window.addEventListener('hashchange', () => { toggleNav(false); if (state.user) render(); });
async function render() {
  unmountSiteEditor?.();
  unmountSiteEditor = undefined;
  const section = (location.hash.slice(1) || 'overview').split('?')[0];
  const selected = sections().find(([key]) => key === section) || nav[0];
  const id = ++state.renderId; clearTimeout(state.jobTimer);
  document.body.dataset.section = selected[0];
  $('#breadcrumb').textContent = selected[1];
  document.querySelectorAll('[data-nav]').forEach(link => { const active = link.dataset.nav === selected[0]; link.classList.toggle('active', active); if (active) link.setAttribute('aria-current', 'page'); else link.removeAttribute('aria-current'); });
  $('#page').innerHTML = `<p class="loading" role="status">${t("Cargando tu espacio…")}</p>`;
  try {
    if (selected[0] === 'overview' && state.user.readOnly) await previewOverview(id);
    else if (selected[0] === 'overview') await overview(id);
    else if (selected[0] === 'website') {
      const locale = getLocale();
      const es = locale === 'es';
      $('#page').innerHTML = header('ARTIMEX BAKERY', selected[1], es ? 'Edita la página de inicio en inglés y español.' : 'Edit the home page in English and Spanish.') + '<div id="site-editor"></div>';
      unmountSiteEditor = mountSiteEditor($('#site-editor'), { api, locale, preview: state.user.preview });
    }
    else if (['items', 'recipes', 'workbook'].includes(selected[0])) await erpViews.render(selected[0], id);
    else if (['products', 'customers', 'orders'].includes(selected[0])) await list(selected[0], selected[0] === 'products' ? readProductFilters() : {}, id);
    else if (selected[0] === 'imports') await imports(id);
    else if (selected[0] === 'sync') await sync(id);
    else settings();
  } catch (error) { if (id === state.renderId) $('#page').innerHTML = notice(`<p>${esc(error.message)}</p><button class="button" id="retry">${t("Reintentar")}</button>`); $('#retry')?.addEventListener('click', render); }
}
async function overview(id) {
  const [data, erp] = await Promise.all([api('/api/overview'), api('/api/erp/overview')]); if (id !== state.renderId) return;
  $('#page').innerHTML = header(t("ARTIMEX · ADMINISTRACIÓN INTERNA"), t("Resumen de operaciones"), t("Revisa los datos de productos, las formulaciones importadas y los registros pendientes de validación."), `<a class="button gold" href="#items">${t("Ver referencial")}</a>`) +
    erpViews.stats(erp) + erpViews.charts(erp) +
    `<div class="grid-two"><article class="panel intro-card">${icon('imports')}<p class="eyebrow">${t("IMPORTACIÓN DEL CATÁLOGO")}</p><h2>${t("Importación del catálogo CSV")}</h2><p>${t("Carga un CSV de GlobalBake, relaciona las columnas y valida las fichas antes de importarlas.")}</p><a class="button" href="#imports">${t("Importar catálogo")}</a></article><article class="panel intro-card">${icon('sync')}<p class="eyebrow">${t("INTEGRACIÓN GLOBALBAKE")}</p><h2>${t("Intercambio de datos GlobalBake")}</h2><p>${t("Revisa las importaciones disponibles y los requisitos XML para intercambiar catálogo, existencias y pedidos con GlobalBake.")}</p><a class="button" href="#sync">${t("Consultar intercambios")}</a></article></div>` +
    notice(`<p><strong>${t("Entorno de desarrollo.")}</strong> ${t("El personal autorizado puede editar el catálogo y registrar borradores internos. Los pagos y el envío de pedidos a GlobalBake están deshabilitados.")}</p>`) +
    `<section class="panel"><div class="panel-header"><div><h2>${t("Registros comerciales")}</h2><p>${data.products} ${t("fichas de catálogo ·")} ${data.published} ${t("publicadas ·")} ${data.customers} ${t("clientes ·")} ${data.orders} ${t("borradores")}</p></div><a class="text-button" href="#items">${t("Explorar el referencial ERP")}</a></div>${erp.imports.length ? `<div class="panel-content"><p>${t("Última fuente:")} ${esc(erp.imports[0].filename)} · ${date(erp.imports[0].date_created)}</p><a class="text-button" href="#recipes">${t("Explorar las formulaciones privadas")}</a></div>` : empty(t("No hay archivos de origen"), t("Importa un informe GlobalBake para crear los registros internos de artículos y formulaciones."), `<a class="button" href="#workbook">${t("Importar informe GB")}</a>`)}</section>`;
  erpViews.bindCharts();
}
const listMeta = {
  products: [t("ADMINISTRACIÓN DEL CATÁLOGO"), t("Catálogo de la tienda"), t("Edita nombres, descripciones, imágenes, precios y estado de publicación de los productos."), t("Nuevo producto")],
  customers: [t("ADMINISTRACIÓN DE CLIENTES"), t("Registros de clientes"), t("Consulta los datos de clientes particulares y profesionales, su aprobación y su referencia GlobalBake."), t("Nuevo cliente")],
  orders: [t("ADMINISTRACIÓN DE PEDIDOS"), t("Borradores de pedido"), t("Crea y revisa borradores internos de pedido."), t("Nuevo borrador")],
};
const categoryLabels = { conchas: 'Conchas', pastries: t("Pan dulce"), savory: t("Pan salado"), other: t("Otros") };
const categoryOptions = Object.entries(categoryLabels);
const catalogPageSize = 100;

async function previewOverview(id) {
  const { products } = await api('/catalog');
  if (id !== state.renderId) return;
  const cards = categoryOptions.map(([key, label]) => {
    const count = products.filter(row => row.category === key).length;
    return `<article class="stat"><span>${label}</span><strong>${count}</strong><a class="text-button" href="#products?category=${key}">${t("Ver productos")}</a></article>`;
  });
  $('#page').innerHTML = header('ARTIMEX STUDIO · ' + t("Solo lectura"), t("Resumen del catálogo"), t("Consulta los productos publicados en la tienda de prueba."),
    `<a class="button gold" href="#products">${t("Catálogo de la tienda")} · ${products.length}</a>`) +
    `<div class="stats">${cards.join('')}</div>` +
    `<section class="panel catalog-list"><div class="panel-header"><h2>${t("Catálogo de la tienda")}</h2><a class="text-button" href="#products">${t("Ver todos")}</a></div>${productRows(products.slice(0, 5))}</section>`;
  bindProductPreview(products);
}

async function previewList(page, search, category) {
  const { products } = await api('/catalog');
  const query = search.trim().toLowerCase();
  const rows = products.filter(row => (!category || row.category === category) &&
    (!query || [row.name_en, row.name_es, row.globalbake_sku].some(value => value?.toLowerCase().includes(query))));
  return { data: rows.slice((page - 1) * catalogPageSize, page * catalogPageSize), meta: { filter_count: rows.length } };
}

function bindProductPreview(rows) {
  document.querySelectorAll('[data-view-product]').forEach(button => {
    button.onclick = () => {
      const row = rows.find(product => product.id === button.dataset.viewProduct);
      if (!row) return;
      const title = row[`name_${getLocale()}`] || row.name_en || row.name_es;
      const photo = row.image_url ? `<div class="product-image-preview"><img src="${esc(row.image_url)}" alt=""></div>` : '';
      const details = [[t("Nombre en inglés"), row.name_en], [t("Nombre en español"), row.name_es],
        [t("Descripción en inglés"), row.description_en], [t("Descripción en español"), row.description_es],
        ['SKU GlobalBake', row.globalbake_sku], [t("Precio USD / pieza"), money(row.price_cents)],
        [t("Piezas por caja"), row.units_per_case], [t("Stock en piezas"), row.stock_quantity]];
      dialog(title, photo + `<dl class="review-list">${details.map(([label, value]) =>
        `<div><dt>${label}</dt><dd>${esc(value ?? t("Por confirmar"))}</dd></div>`).join('')}</dl>`);
    };
  });
}

function readProductFilters() {
  const params = new URLSearchParams(location.hash.split('?')[1]);
  const category = params.get('category');
  return {
    page: Math.max(1, Math.min(10000, parseInt(params.get('page'), 10) || 1)),
    search: (params.get('search') || '').slice(0, 120),
    category: Object.hasOwn(categoryLabels, category) ? category : '',
  };
}

function changeProductFilters({ page, search, category }, focusCategory = false) {
  const params = new URLSearchParams();
  if (search) params.set('search', search);
  if (category) params.set('category', category);
  if (page > 1) params.set('page', String(page));
  const hash = params.size ? `#products?${params}` : '#products';
  if (location.hash !== hash) {
    state.productFilterFocus = focusCategory;
    location.hash = hash;
  }
}

function productRows(rows) {
  const locale = getLocale();
  return table([t("Producto"), t("Categoría"), 'SKU GlobalBake', t("Precio USD / pieza"), 'Stock', t("Estado"), ''],
    rows.map(row => {
      const name = row[`name_${locale}`] || row.name_es || row.name_en;
      const alternate = row[`name_${locale === 'en' ? 'es' : 'en'}`];
      const description = row[`description_${locale}`]?.trim();
      const details = [...new Set([alternate, description])].filter(value => value && value !== name);
      const category = Object.hasOwn(categoryLabels, row.category) ? categoryLabels[row.category] : t("Sin categoría");
      const source = productPhotoSource(row);
      const image = source
        ? `<img class="product-photo" src="${esc(source)}" alt="" loading="lazy">`
        : '<span class="product-placeholder" aria-hidden="true">A</span>';
      return `<tr>
        <td><div class="cell-title">${image}<div><strong>${esc(name)}</strong>${details.map(value => `<small>${esc(value)}</small>`).join('')}</div></div></td>
        <td><span class="catalog-category">${esc(category)}</span></td>
        <td>${esc(row.globalbake_sku || t("Por confirmar"))}</td><td>${money(row.price_cents)}</td>
        <td>${row.stock_quantity ?? t("Por confirmar")}</td><td>${badge(state.user.readOnly ? 'published' : row.status)}</td>
        <td>${state.user.readOnly ? `<button class="text-button" data-view-product="${esc(row.id)}">${t("Ver ficha")}</button>`
          : `<button class="text-button" data-edit="${esc(row.id)}">${t("Editar")}</button>`}</td>
      </tr>`;
    }));
}

async function list(name, { page = 1, search = '', category = '' } = {}, id = state.renderId) {
  const products = name === 'products';
  const pageSize = products ? catalogPageSize : 25;
  const params = new URLSearchParams({ page: String(page), search });
  if (products) params.set('limit', String(pageSize));
  if (category) params.set('category', category);
  const readOnly = products && state.user.readOnly;
  const result = readOnly ? await previewList(page, search, category) : await api(`/api/${name}?${params}`);
  if (id !== state.renderId) return;
  const [kicker, title, description, action] = listMeta[name];
  const rows = result.data, total = result.meta?.filter_count ?? rows.length;
  if (products && page > 1 && !rows.length) {
    changeProductFilters({ page: Math.max(1, Math.ceil(total / pageSize)), search, category });
    return;
  }
  let contents;
  if (!rows.length) contents = empty(search || category ? t("Sin resultados.") : t("No hay registros"),
    category ? t("Prueba con otra categoría o cambia la búsqueda.") : search ? t("Prueba con otro nombre o referencia.")
      : readOnly ? t("No hay productos publicados.") : products ? t("Importa un CSV GlobalBake o crea una ficha de producto.")
        : name === 'customers' ? t("Registra los datos de los clientes y revisa su estado de aprobación.") : t("Crea un borrador con un cliente aprobado y precios confirmados."));
  else if (products) contents = productRows(rows);
  else if (name === 'customers') contents = table([t("Cliente"), t("Correo"), t("Tipo"), t("Estado"), t("Acceso de cliente"), ''], rows.map(row => `<tr><td><div class="cell-title"><span class="product-placeholder" aria-hidden="true">${esc(row.name?.slice(0, 1))}</span><div><strong>${esc(row.name)}</strong><small>${esc(row.company || row.legal_name)}</small></div></div></td><td>${esc(row.email)}</td><td>${badge(row.customer_type)}</td><td>${badge(row.status)}</td><td>${row.account_user ? t("Cuenta vinculada") : t("Sin cuenta")}</td><td><button class="text-button" data-edit="${row.id}">${t("Ver ficha")}</button></td></tr>`));
  else contents = table([t("Pedido"), t("Fecha"), 'Subtotal', t("Estado"), t("Pago"), 'GlobalBake', ''], rows.map(row => `<tr><td>${esc(row.number)}</td><td>${date(row.date_created)}</td><td>${money(row.subtotal_cents)}</td><td>${badge(row.status)}</td><td>${badge(row.payment_status)}</td><td>${badge(row.erp_status)}</td><td><button class="text-button" data-edit="${row.id}">${t("Abrir")}</button></td></tr>`));
  const filters = products ? select('category', t("Filtrar por categoría"), [['', t("Todas las categorías")], ...categoryOptions], category) : '';
  const reset = products && (search || category) ? `<button class="text-button" type="button" id="clear-catalog-filters">${t("Limpiar filtros")}</button>` : '';
  const pageText = products ? `${t("Página")} ${page} / ${Math.max(1, Math.ceil(total / pageSize))}` : `${t("Página")} ${page} · ${total} ${t("registros")}`;
  $('#page').innerHTML = (readOnly ? header(t("Solo lectura"), title, t("Consulta los productos publicados en la tienda de prueba.")) :
    header(kicker, title, description, `<button class="button gold" id="create-item">${action}</button>`)) +
    (name === 'orders' ? notice(`<p>${t("Los borradores no reservan stock, no cobran y no se envían al ERP. Los precios negociados B2B, impuestos y entrega están pendientes de configuración.")}</p>`) : '') +
    `<section class="panel${products ? ' catalog-list' : ''}">
      <div class="toolbar"><form id="search-form" class="search-form">
        ${filters}<label hidden for="list-search">${t("Buscar")}</label>
        <input id="list-search" name="search" type="search" value="${esc(search)}" maxlength="120" placeholder="${t("Buscar por nombre o referencia")}" aria-label="${t("Buscar por nombre o referencia")}">
        <button class="button" type="submit">${t("Buscar")}</button>${reset}
      </form><span class="help" role="status">${total} ${products ? t("productos") : name === 'customers' ? t("clientes") : t("pedidos")}</span></div>
      ${contents}<div class="pagination"><span>${pageText}</span><div>
        <button class="button" id="previous-page" ${page === 1 ? 'disabled' : ''}>${t("Anterior")}</button>
        <button class="button" id="next-page" ${page * pageSize >= total ? 'disabled' : ''}>${t("Siguiente")}</button>
      </div></div></section>`;
  const navigate = filters => {
    if (products) changeProductFilters(filters);
    else list(name, filters).catch(error => toast(error.message));
  };
  const form = $('#search-form');
  const enteredFilters = () => ({ page: 1, search: form.elements.search.value.trim(), category: form.elements.category?.value || '' });
  form.onsubmit = event => { event.preventDefault(); navigate(enteredFilters()); };
  if (products) {
    form.elements.category.onchange = () => changeProductFilters(enteredFilters(), true);
    if (state.productFilterFocus) {
      form.elements.category.focus({ preventScroll: true });
      state.productFilterFocus = false;
    }
    $('#clear-catalog-filters')?.addEventListener('click', () => changeProductFilters({ page: 1 }));
  }
  $('#previous-page').onclick = () => navigate({ page: page - 1, search, category });
  $('#next-page').onclick = () => navigate({ page: page + 1, search, category });
  if (readOnly) return bindProductPreview(rows);
  $('#create-item').onclick = () => (name === 'orders' ? orderForm() : editForm(name, {})).catch(error => toast(error.message));
  document.querySelectorAll('[data-edit]').forEach(button => { button.onclick = async () => { try { const result = await api(`/api/${name}/${button.dataset.edit}`); if (name === 'orders') orderDetail(result.data); else await editForm(name, result.data); } catch (error) { toast(error.message); } }; });
}
const input = (name, label, value = '', options = '') => `<label>${label}<input name="${name}" value="${esc(value ?? '')}" ${options}></label>`;
function select(name, label, values, value) { return `<label>${label}<select name="${name}">${values.map(item => { const [key, text] = Array.isArray(item) ? item : [item, labels[item] || item]; return `<option value="${esc(key)}" ${key === value ? 'selected' : ''}>${esc(text)}</option>`; }).join('')}</select></label>`; }
function productPhotoSource(row) {
  return row.image_file ? `/api/product-photos/${encodeURIComponent(row.image_file)}` : row.image_url || '';
}
function releaseProductPhoto() {
  if (productPhotoUrl) URL.revokeObjectURL(productPhotoUrl);
  productPhotoUrl = undefined;
}
function productPhotoFields(row) {
  return `<fieldset class="field-full product-image-editor">
    <legend>${t("Foto del producto")}</legend>
    <div class="product-image-preview">
      <img id="product-image" alt="${t("Vista previa de la foto del producto")}" hidden>
      <p id="product-image-empty" class="help">${t("Este producto no tiene foto.")}</p>
    </div>
    <div class="product-image-controls">
      <label>${t("Subir una foto")}<input name="photo" type="file" accept="image/jpeg,image/png,image/webp"></label>
      <p class="help">${t("JPG, PNG o WebP · Hasta 8 MB")}</p>
      ${input('image_url', t("Fotografía · URL HTTPS"), row.image_url, 'type="url" maxlength="2000"')}
      <button type="button" class="text-button" id="remove-product-photo">${t("Quitar foto")}</button>
      <input name="remove_photo" type="hidden" value="">
      <label class="check-label"><input name="image_illustrative" type="checkbox" ${row.image_illustrative ? 'checked' : ''}><span>${t("Imagen ilustrativa de la familia de producto")}</span></label>
      <p id="product-image-status" class="help" role="status" hidden></p>
    </div>
  </fieldset>`;
}
function bindProductPhoto(form, row) {
  const elements = form.elements;
  const preview = $('#product-image');
  const empty = $('#product-image-empty');
  const remove = $('#remove-product-photo');
  const status = $('#product-image-status');
  const show = source => {
    preview.hidden = !source;
    empty.hidden = Boolean(source);
    remove.hidden = !source;
    if (source) preview.src = source;
    else preview.removeAttribute('src');
  };
  const report = text => {
    status.textContent = text;
    status.hidden = !text;
  };
  const showUrl = () => {
    const source = elements.image_url.value.trim();
    if (source.startsWith('https://')) show(source);
    else show(!source && row.image_file && !elements.remove_photo.value ? productPhotoSource(row) : '');
  };
  preview.onerror = () => report(t("No se pudo mostrar la foto."));
  elements.photo.onchange = () => {
    releaseProductPhoto();
    report('');
    const file = elements.photo.files[0];
    if (!file) { showUrl(); return; }
    if (!file.size) {
      elements.photo.value = '';
      showUrl();
      report(t("Selecciona una foto JPG, PNG o WebP."));
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      elements.photo.value = '';
      showUrl();
      report(t("La foto no puede superar 8 MB."));
      return;
    }
    elements.remove_photo.value = '';
    elements.image_illustrative.checked = false;
    productPhotoUrl = URL.createObjectURL(file);
    show(productPhotoUrl);
  };
  elements.image_url.oninput = () => {
    elements.photo.value = '';
    elements.remove_photo.value = '';
    releaseProductPhoto();
    report('');
    showUrl();
  };
  remove.onclick = () => {
    elements.photo.value = '';
    elements.image_url.value = '';
    elements.image_illustrative.checked = false;
    elements.remove_photo.value = row.image_file ? '1' : '';
    releaseProductPhoto();
    report('');
    show('');
  };
  show(productPhotoSource(row));
}
async function editForm(name, row) {
  const product = name === 'products';
  let fields;
  if (product) fields = productPhotoFields(row) + input('name_es', t("Nombre en español"), row.name_es, 'maxlength="2000"') + input('name_en', t("Nombre en inglés"), row.name_en, 'maxlength="2000"') +
    input('globalbake_sku', 'SKU GlobalBake', row.globalbake_sku, 'maxlength="120"') + select('status', t("Estado"), row.id ? ['draft', 'published', 'archived'] : ['draft'], row.status || 'draft') +
    input('price', t("Precio B2C por pieza · USD"), row.price_cents === null || row.price_cents === undefined ? '' : (row.price_cents / 100).toFixed(2), 'type="number" min="0" max="1000000" step="0.01"') + input('stock_quantity', t("Stock en piezas"), row.stock_quantity, 'type="number" min="0" max="100000000" step="1"') +
    input('units_per_case', t("Piezas por caja"), row.units_per_case, 'type="number" min="1" max="100000000" step="1"') + select('category', t("Categoría"), categoryOptions, row.category || 'other') +
    `<label class="field-full">${t("Descripción en español")}<textarea name="description_es" maxlength="8000">${esc(row.description_es)}</textarea></label><label class="field-full">${t("Descripción en inglés")}<textarea name="description_en" maxlength="8000">${esc(row.description_en)}</textarea></label>` +
    `<div class="field-full"><label class="check-label"><input name="enabled_b2c" type="checkbox" ${row.enabled_b2c ? 'checked' : ''}><span>${t("Mostrar en el catálogo para particulares")}</span></label><label class="check-label"><input name="enabled_b2b" type="checkbox" ${row.enabled_b2b ? 'checked' : ''}><span>${t("Mostrar en el catálogo para profesionales")}</span></label></div>`;
  const account = !product && row.id && row.status !== 'archived' ? `<section class="customer-access">
    <h3>${t("Acceso de cliente")}</h3>
    <button type="button" class="button" id="issue-customer-access">${row.account_user ? t("Restablecer contraseña") : t("Crear acceso")}</button>
    <div id="customer-credentials"></div>
  </section>` : '';
  const helpers = { input, select, esc };
  if (product) {
    dialog(`${row.id ? t("Editar") : t("Nuevo")} ${t("producto")}`, `<form id="item-form"><div class="fields">${fields}</div><p class="error" role="alert"></p><div class="form-actions"><button type="button" class="button" id="cancel-edit">${t("Cancelar")}</button><button type="submit" class="button primary">${t("Guardar cambios")}</button></div></form>`);
    bindProductPhoto($('#item-form'), row);
  } else {
    dialog(row.name || t("Nuevo cliente"), customerEditor(row, helpers, account), true);
    bindCustomerEditor($('#item-form'), helpers);
  }
  const issue = $('#issue-customer-access');
  if (issue) issue.onclick = async () => {
    const reset = Boolean(row.account_user);
    if (reset && !confirm(t("¿Restablecer la contraseña de este cliente?"))) return;
    issue.disabled = true;
    try {
      const credentials = await api(`/api/customers/${row.id}/account`, 'POST', { reset });
      if (issue.isConnected && $('#editor').open) {
        const locale = getLocale();
        $('#customer-credentials').innerHTML = `<p>${t("Entrega estos datos al cliente por un canal privado. La contraseña se muestra una sola vez.")}</p>
          <a class="text-button" target="_blank" rel="noopener" href="/account/${locale}/">${t("Abrir acceso de cliente")}</a>
          <label>${t("Correo electrónico")}<input readonly value="${esc(credentials.email)}"></label>
          <label>${t("Contraseña")}<input readonly value="${esc(credentials.password)}"></label>`;
      }
      await render();
    } catch (error) { issue.disabled = false; toast(error.message); }
  };
  $('#cancel-edit').onclick = () => $('#editor').close();
  $('#item-form').onsubmit = async event => {
    event.preventDefault(); const form = event.currentTarget, button = form.querySelector('[type=submit]'), values = product ? Object.fromEntries(new FormData(form)) : customerPayload(form); button.disabled = true;
    if (product) { values.price_cents = values.price === '' ? null : Math.round(Number(values.price) * 100); delete values.price; for (const key of ['stock_quantity', 'units_per_case']) values[key] = values[key] === '' ? null : Number(values[key]); values.enabled_b2c = form.elements.enabled_b2c.checked; values.enabled_b2b = form.elements.enabled_b2b.checked; values.image_illustrative = form.elements.image_illustrative.checked; }
    let payload = values;
    if (product) {
      const { photo, remove_photo, ...fields } = values;
      if (remove_photo) fields.image_file = null;
      payload = fields;
      if (photo?.size) {
        payload = new FormData();
        payload.set('product', JSON.stringify(fields));
        payload.set('photo', photo);
      }
    }
    try { await api(`/api/${name}${row.id ? `/${row.id}` : ''}`, row.id ? 'PATCH' : 'POST', payload); $('#editor').close(); toast(t("Cambios guardados.")); await render(); } catch (error) { formError(form, error); } finally { button.disabled = false; }
  };
}
async function allItems(name) {
  const rows = []; let page = 1;
  for (;;) { const result = await api(`/api/${name}?page=${page}`); rows.push(...result.data); if (page * 25 >= (result.meta?.filter_count ?? result.data.length)) return rows; if (page >= 80) throw new Error(t("Hay más de 2.000 registros. Crea el borrador desde Directus.")); page++; }
}
async function orderForm() {
  const [products, customers] = await Promise.all([allItems('products'), allItems('customers')]);
  const available = products.filter(row => row.status !== 'archived' && row.price_cents !== null), approved = customers.filter(row => row.status === 'approved' && row.customer_type === 'personal');
  if (!available.length || !approved.length) { dialog(t("Requisitos del borrador"), empty(t("Faltan registros obligatorios"), t("Necesitas un cliente particular aprobado y al menos un producto con precio confirmado. Los precios profesionales B2B se configurarán con GlobalBake."))); return; }
  const key = crypto.randomUUID();
  dialog(t("Nuevo borrador"), notice(`<p>${t("Se calcula con los precios guardados. Sin pago, impuestos ni reserva de stock.")}</p>`) + `<form id="order-form">${select('customer', t("Cliente particular aprobado"), approved.map(row => [row.id, `${row.name} · ${row.email}`]), approved[0].id)}${select('fulfillment', t("Entrega"), ['pickup', 'delivery'], 'pickup')}<label>${t("Dirección de entrega (obligatoria si es entrega)")}<textarea name="delivery_address"></textarea></label><div id="order-lines"></div><button type="button" class="text-button" id="add-line">${t("Agregar producto")}</button><label>${t("Notas")}<textarea name="notes" maxlength="8000"></textarea></label><p class="error" role="alert"></p><div class="form-actions"><button type="submit" class="button primary">${t("Guardar borrador")}</button></div></form>`);
  function addLine() {
    const div = document.createElement('div'); div.className = 'order-line'; div.innerHTML = select('product', t("Producto"), available.map(row => [row.id, `${row.name_es || row.name_en} · ${money(row.price_cents)}`]), available[0].id) + input('quantity', t("Cantidad"), '1', 'type="number" required min="1" max="999" step="1"') + `<button type="button" class="icon-button" aria-label="${t("Quitar línea")}">×</button>`;
    div.querySelector('button').onclick = () => div.remove(); $('#order-lines').append(div);
  }
  addLine(); $('#add-line').onclick = addLine;
  $('#order-form').onsubmit = async event => {
    event.preventDefault(); const form = event.currentTarget, button = form.querySelector('[type=submit]'); button.disabled = true;
    const values = { customer: form.elements.customer.value, fulfillment: form.elements.fulfillment.value, delivery_address: form.elements.delivery_address.value, notes: form.elements.notes.value, idempotency_key: key, lines: [...form.querySelectorAll('.order-line')].map(row => ({ product: row.querySelector('select').value, quantity: Number(row.querySelector('input').value) })) };
    try { await api('/api/orders', 'POST', values); $('#editor').close(); toast(t("Borrador registrado. No se ha cobrado ni enviado al ERP.")); await render(); } catch (error) { formError(form, error); } finally { button.disabled = false; }
  };
}
function orderDetail(row) {
  dialog(row.number, `<dl class="order-meta"><div><dt>${t("Estado")}</dt><dd>${badge(row.status)}</dd></div><div><dt>${t("Pago")}</dt><dd>${badge(row.payment_status)}</dd></div><div><dt>GlobalBake</dt><dd>${badge(row.erp_status)}</dd></div><div><dt>${t("Entrega")}</dt><dd>${esc(labels[row.fulfillment])}</dd></div></dl>` + table([t("Producto"), 'SKU', t("Cantidad"), t("Importe")], (row.lines || []).map(line => `<tr><td>${esc(line.name_snapshot)}</td><td>${esc(line.sku_snapshot || t("Pendiente"))}</td><td>${line.quantity}</td><td>${money(line.line_total_cents)}</td></tr>`)) + `<div class="panel-content"><p>Subtotal: ${money(row.subtotal_cents)}</p><p>${t("Impuestos y entrega: por configurar.")}</p><p>${esc(row.delivery_address)}</p><p>${esc(row.notes)}</p></div>` + notice(`<p>${t("El contrato XML GlobalBake está pendiente de validación. Este borrador no se ha transmitido.")}</p>`) + (row.status === 'draft' ? `<button class="button danger" id="cancel-order">${t("Cancelar borrador")}</button>` : ''));
  if ($('#cancel-order')) $('#cancel-order').onclick = async () => { try { await api(`/api/orders/${row.id}`, 'PATCH', { status: 'cancelled' }); $('#editor').close(); toast(t("Borrador cancelado.")); render(); } catch (error) { toast(error.message); } };
}
function importTable(rows) { return table([t("Archivo"), t("Fecha"), t("Estado"), t("Creados"), t("Actualizados"), t("Errores"), ''], rows.map(row => `<tr><td>${esc(row.filename)}</td><td>${date(row.date_created)}</td><td>${badge(row.status)}</td><td>${row.created_count}</td><td>${row.updated_count}</td><td>${row.failed_count}</td><td><button class="text-button" data-import="${row.id}">${t("Ver informe")}</button></td></tr>`)); }
async function imports(id) {
  const jobs = await api('/api/imports'); if (id !== state.renderId) return;
  $('#page').innerHTML = header(t("GLOBALBAKE · IMPORTACIÓN CSV"), t("Importación del catálogo CSV"), t("Carga un CSV GlobalBake, relaciona sus columnas y revisa la validación antes de importar.")) +
    `<div class="steps"><span class="step active">${t("Elegir archivo")}</span><span class="step">${t("Relacionar columnas")}</span><span class="step">${t("Revisar e importar")}</span></div><section class="panel"><div class="panel-content"><p class="eyebrow">${t("ARCHIVO DE CATÁLOGO")}</p><div class="upload-zone"><h3>${t("Selecciona un archivo de catálogo")}</h3><p>${t("CSV GlobalBake · Hasta 2 MB y 2.000 filas · Coma, punto y coma o tabulación")}</p><label for="csv-file" class="help">${t("Seleccionar CSV")}</label><input id="csv-file" type="file" accept=".csv,text/csv"></div><p class="help">${t("Conserva los SKU exactamente como aparecen en GlobalBake. Los ceros iniciales forman parte de la referencia.")}</p><div id="import-work"></div></div></section>` +
    `<section class="panel"><div class="panel-header"><div><h2>${t("Historial de importaciones")}</h2><p>${t("Los informes permanecen guardados en tu espacio privado.")}</p></div></div>${jobs.data.length ? importTable(jobs.data) : empty(t("No hay importaciones de catálogo"), t("El primer archivo importado aparecerá en este historial."))}</section>`;
  $('#csv-file').onchange = async event => {
    const file = event.target.files[0]; if (!file) return;
    try {
      if (file.size > 2 * 1024 * 1024) throw new Error(t("El archivo supera los 2 MB."));
      const bytes = await file.arrayBuffer(); let csv;
      try { csv = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { csv = new TextDecoder('windows-1252').decode(bytes); }
      state.import = { csv, filename: file.name };
      const parsed = await api('/api/imports/inspect', 'POST', { csv }); mappingForm(parsed);
    } catch (error) { $('#import-work').innerHTML = `<p class="error" role="alert">${esc(error.message)}</p>`; }
  };
  document.querySelectorAll('[data-import]').forEach(button => { button.onclick = () => importReport(button.dataset.import).catch(error => toast(error.message)); });
}
function mappingForm(parsed) {
  const fields = [['globalbake_sku', t("SKU GlobalBake · obligatorio")], ['name_es', t("Nombre o descripción en español")], ['name_en', t("Nombre en inglés")], ['price_cents', t("Precio unitario en USD")], ['stock_quantity', t("Existencias en piezas")], ['units_per_case', t("Piezas por caja")]];
  $('.steps').innerHTML = `<span class="step">${t("Archivo elegido")}</span><span class="step active">${t("Relacionar columnas")}</span><span class="step">${t("Revisar e importar")}</span>`;
  $('#import-work').innerHTML = `<form id="mapping-form"><div class="panel-header"><div><h2>${t("Asignación de columnas")}</h2><p>${parsed.count} ${t("filas ·")} ${esc(state.import.filename)}</p></div></div><div class="mapping-grid">${fields.map(([key, name]) => select(key, name, [['', t("No importar esta columna")], ...parsed.headers.map(header => [header, header])], parsed.suggested[key] || '')).join('')}</div><label class="check-label"><input type="checkbox" name="price-confirm"><span>${t("Confirmo que el precio seleccionado es por pieza y en USD; el stock está expresado en piezas.")}</span></label><p class="help">${t("Los campos sin columna o vacíos conservan su valor anterior. Los nuevos productos se crean como borrador.")}</p><p class="error" role="alert"></p><div class="form-actions"><button class="button primary" type="submit">${t("Revisar importación")}</button></div></form>`;
  $('#mapping-form').onsubmit = async event => {
    event.preventDefault(); const form = event.currentTarget, button = form.querySelector('[type=submit]'); button.disabled = true;
    const mapping = Object.fromEntries([...new FormData(form)].filter(([key, value]) => key !== 'price-confirm' && value));
    state.import.mapping = mapping; state.import.options = { delimiter: parsed.delimiter, priceUnit: form.elements['price-confirm'].checked ? 'usd' : '', stockUnit: form.elements['price-confirm'].checked ? 'piece' : '' };
    try { const preview = await api('/api/imports/preview', 'POST', state.import); previewForm(preview, parsed); } catch (error) { formError(form, error); } finally { button.disabled = false; }
  };
}
function previewForm(preview, parsed) {
  $('.steps').innerHTML = `<span class="step">${t("Archivo elegido")}</span><span class="step">${t("Columnas relacionadas")}</span><span class="step active">${t("Revisar e importar")}</span>`;
  $('#import-work').innerHTML = `<div class="panel-header"><h2>${t("Vista previa de importación")}</h2></div><div class="import-counts"><span>${preview.count} ${t("filas")}</span><strong>${preview.valid} ${t("válidas")}</strong><span>${preview.invalid} ${t("con error")}</span></div>` +
    table([t("Línea"), 'SKU', t("Producto"), t("Precio"), t("Resultado")], preview.rows.slice(0, 50).map(row => `<tr><td>${row.line}</td><td>${esc(row.product?.globalbake_sku || '—')}</td><td>${esc(row.product?.name_es || row.product?.name_en || '—')}</td><td>${money(row.product?.price_cents)}</td><td>${row.valid ? badge('approved') : esc(row.error)}</td></tr>`)) +
    `<p class="help">${t("Se muestran las primeras")} ${Math.min(50, preview.count)} ${t("filas. Se validaron las")} ${preview.count} ${t("filas del archivo.")}</p><p class="error" id="import-error" role="alert"></p><div class="form-actions"><button class="button" id="back-mapping">${t("Ajustar columnas")}</button><button class="button primary" id="commit-import" ${preview.invalid ? 'disabled' : ''}>${t("Importar")} ${preview.valid} ${t("productos")}</button></div>`;
  $('#back-mapping').onclick = () => mappingForm(parsed);
  $('#commit-import').onclick = async event => {
    event.currentTarget.disabled = true;
    try { const result = await api('/api/imports/commit', 'POST', state.import); toast(t("Importación iniciada. Puedes seguir su resultado.")); await importReport(result.job, true); } catch (error) { $('#import-error').textContent = error.message; event.target.disabled = false; }
  };
}
async function importReport(id, poll = false) {
  const result = await api(`/api/imports/${id}`), row = result.data;
  dialog(t("Informe de importación"), `<p>${esc(row.filename)} · ${badge(row.status)}</p><div class="import-counts"><strong>${row.created_count} ${t("creados")}</strong><strong>${row.updated_count} ${t("actualizados")}</strong><span>${row.failed_count} ${t("errores")}</span></div>` + table([t("Línea"), 'SKU', t("Resultado")], (row.report || []).map(item => `<tr><td>${item.line}</td><td>${esc(item.sku)}</td><td>${esc(message(item.error) || (item.status === 'created' ? t("Creado") : t("Actualizado")))}</td></tr>`)) + (row.status === 'processing' ? `<p class="help">${t("El trabajo continúa en el servidor. Si el servicio se reinicia o la sesión vence, reenvía el mismo archivo para reanudar sin duplicar SKU.")}</p>` : `<p class="help">${t("El informe está guardado. Los errores pueden retomarse reenviando el archivo.")}</p>`));
  if (poll && row.status === 'processing') state.jobTimer = setTimeout(() => { if ($('#editor').open) importReport(id, true).catch(error => toast(error.message)); }, 2000);
}
async function sync(id) {
  const jobs = await api('/api/sync'); if (id !== state.renderId) return;
  $('#page').innerHTML = header(t("DATOS DE ENTRADA Y SALIDA"), t("Intercambio de datos GlobalBake"), t("Revisa el estado de los intercambios de catálogo, existencias y pedidos con GlobalBake.")) +
    notice(`<p><strong>${t("Formato XML pendiente de validación.")}</strong> ${t("Necesitamos ejemplos aceptados por tu instalación, su versión, el medio de transporte y los acuses de recepción.")}</p>`) +
    `<div class="grid-two"><section class="panel intro-card">${icon('imports')}<p class="eyebrow">${t("GLOBALBAKE A ARTIMEX")}</p><h2>${t("Catálogo y stock.")}</h2><div class="flow"><p><strong>GlobalBake</strong></p><p>${t("Archivo de productos y existencias")}</p><p>${t("Revisión de SKU, unidades y precios")}</p><p><strong>${t("Catálogo de la tienda")}</strong></p></div><span class="badge pending">${t("CSV disponible · XML por configurar")}</span></section><section class="panel intro-card">${icon('orders')}<p class="eyebrow">${t("ARTIMEX A GLOBALBAKE")}</p><h2>${t("Pedidos y confirmaciones.")}</h2><div class="flow"><p><strong>${t("Pedido validado")}</strong></p><p>${t("Cola de exportación y contrato XML")}</p><p>${t("Transmisión y acuse GlobalBake")}</p><p><strong>${t("Referencia ERP confirmada")}</strong></p></div><span class="badge blocked">${t("Envío pendiente del contrato XML")}</span></section></div>` +
    `<section class="panel"><div class="panel-header"><div><h2>${t("Análisis de estructura XML")}</h2><p>${t("Analiza su estructura. No se guarda ni se transmite a GlobalBake.")}</p></div></div><div class="panel-content"><label>${t("Archivo XML de ejemplo")}<input id="xml-file" type="file" accept=".xml,text/xml,application/xml"></label><p class="help">${t("Hasta 1 MB. El análisis no certifica compatibilidad con GlobalBake.")}</p><div id="xml-result"></div></div></section>` +
    `<section class="panel"><div class="panel-header"><h2>${t("Requisitos de integración GlobalBake")}</h2></div><div class="panel-content"><ul class="requirements"><li>${t("Versión instalada y módulos de integración habilitados.")}</li><li>${t("Ejemplo de catálogo y stock con SKU, unidades y precios.")}</li><li>${t("Pedido XML aceptado, acuse positivo y ejemplo de rechazo.")}</li><li>${t("Esquema XSD, si existe, y documentación de los campos.")}</li><li>${t("Transporte, acceso de prueba y reglas de reintento.")}</li><li>${t("Tarifas B2B, impuestos, mínimos y condiciones de entrega.")}</li></ul></div></section>` +
    `<section class="panel"><div class="panel-header"><h2>${t("Cola de intercambios")}</h2></div>${jobs.data.length ? table([t("Dirección"), t("Entidad"), t("Estado"), t("Intentos"), t("Detalle")], jobs.data.map(row => `<tr><td>${esc(labels[row.direction])}</td><td>${esc(labels[row.entity])}</td><td>${badge(row.status)}</td><td>${row.attempts}</td><td>${esc(message(row.last_error) || '—')}</td></tr>`)) : empty(t("No hay intercambios"), t("Los borradores registrados tendrán una entrada de exportación pendiente de configurar."))}</section>`;
  $('#xml-file').onchange = async event => {
    const file = event.target.files[0]; if (!file) return;
    try { if (file.size > 1024 * 1024) throw new Error(t("El XML supera 1 MB.")); const result = await api('/api/xml/analyze', 'POST', { xml: await file.text() }); $('#xml-result').innerHTML = `<div class="import-counts"><strong>${t("Elemento raíz:")} ${esc(result.root)}</strong><span>${result.paths.length} ${t("rutas detectadas")}</span></div><pre class="paths">${esc(result.paths.join('\n'))}</pre><p class="help">${esc(message(result.message))}</p>`; } catch (error) { $('#xml-result').innerHTML = `<p class="error" role="alert">${esc(error.message)}</p>`; }
  };
}
function settings() {
  $('#page').innerHTML = header(t("ADMINISTRACIÓN DEL ESPACIO"), t("Acceso y entorno"), t("Consulta la cuenta conectada, el entorno de trabajo y los accesos administrativos.")) + `<section class="panel"><div class="panel-header"><h2>${t("Cuenta conectada")}</h2></div><div class="panel-content"><p><strong>${esc(state.user.name)}</strong></p><p>${esc(state.user.email)}</p><p>${t("Entorno: desarrollo · Sitio conectado: vista previa.")}</p><div class="form-actions"><a class="button" href="${esc(state.user.preview)}${getLocale() === 'es' ? '/es/tienda/' : '/en/shop/'}" target="_blank" rel="noopener">${t("Abrir vista previa de la tienda")}</a><a class="button" href="${esc(state.user.directus)}/admin/" target="_blank" rel="noopener">${t("Abrir Directus")}</a></div></div></section>` + notice(`<p>${t("Los productos, clientes y borradores se guardan en tu base privada. Publicar una ficha la hace disponible en la API del catálogo; no activa pagos ni envía pedidos a GlobalBake.")}</p>`);
}
const erpViews = createErpViews({ api, esc, badge, header, empty, notice, table, dialog, select, input, toast, state, date, render });
// Wait for the initial session check before allowing a sign-in submission.
initialize().finally(() => { $('#login-form [type=submit]').disabled = false; });
