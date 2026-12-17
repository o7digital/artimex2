import { t } from '/i18n.js';

const contactLimit = 25;
const sections = [
  ['identity', 'Identidad'],
  ['contacts', 'Contactos'],
  ['addresses', 'Direcciones'],
  ['tax', 'Datos fiscales'],
  ['access', 'Acceso y notas'],
];
const departments = [
  ['', 'Seleccionar área'], ['purchasing', 'Compras'], ['accounting', 'Facturación y contabilidad'],
  ['tax', 'Responsable fiscal'], ['operations', 'Operaciones'], ['management', 'Gerencia'], ['other', 'Otra área'],
];
const translateOptions = entries => entries.map(([value, label]) => [value, t(label)]);
const phoneFields = [
  ['phone', 'Teléfono fijo'], ['extension', 'Extensión'], ['mobile', 'Móvil'], ['whatsapp', 'WhatsApp'], ['fax', 'Fax'],
];
const addressFields = [
  ['line1', 'Calle y número', 200], ['line2', 'Piso, suite o unidad', 120], ['district', 'Colonia o barrio', 100],
  ['city', 'Ciudad o municipio', 100], ['region', 'Estado o provincia', 100], ['postal_code', 'Código postal', 24],
  ['country', 'País', 80],
];

function phones(input, values = {}) {
  return phoneFields.map(([key, label]) => input(key, t(label), values[key],
    key === 'extension' ? 'inputmode="numeric" maxlength="15"' : 'type="tel" maxlength="40"')).join('');
}

function contactCard(contact, { input, select, esc }) {
  return `<fieldset class="customer-group" data-contact>
    <legend>${esc(contact.name || t('Colaborador'))}</legend>
    <div class="fields">
      ${input('name', t('Nombre del colaborador'), contact.name, 'required maxlength="160"')}
      ${select('department', t('Área'), translateOptions(departments), contact.department || '')}
      ${input('job_title', t('Puesto'), contact.job_title, 'maxlength="120"')}
      ${input('email', t('Correo electrónico'), contact.email, 'type="email" maxlength="254"')}
      ${phones(input, contact)}
    </div>
    <button type="button" class="text-button" data-remove-contact>${t('Quitar contacto')}</button>
  </fieldset>`;
}

function addressGroup(key, title, value, input) {
  return `<fieldset class="customer-group fields" data-customer-detail="${key}">
    <legend>${t(title)}</legend>
    ${addressFields.map(([field, label, length]) => input(field, t(label), value?.[field], `maxlength="${length}"`)).join('')}
  </fieldset>`;
}

export function customerEditor(row, helpers, account) {
  const { input, select, esc } = helpers;
  const { office, contacts, shipping, billing, tax } = row.customer_details || {};
  return `<form id="item-form" class="customer-form">
    <nav class="customer-edit-nav" aria-label="${t('Secciones de la ficha del cliente')}">
      ${sections.map(([key, label], index) => `<button type="button" class="button" data-customer-tab="${key}" aria-controls="customer-${key}" aria-pressed="${index === 0}">${t(label)}</button>`).join('')}
    </nav>
    <div class="customer-edit-content">
      <section id="customer-identity" data-customer-section="identity">
        <div class="fields" data-customer-record>
          ${input('name', t('Nombre del contacto principal'), row.name, 'required maxlength="2000"')}
          ${input('email', t('Correo de la cuenta'), row.email, 'type="email" required maxlength="254"')}
          ${input('company', t('Nombre comercial'), row.company, 'maxlength="255"')}
          ${input('legal_name', t('Razón social o nombre fiscal'), row.legal_name, 'maxlength="200"')}
          ${select('customer_type', t('Tipo de cliente'), ['personal', 'business'], row.customer_type || 'personal')}
          ${select('status', t('Estado de la cuenta'), ['pending', 'approved', 'archived'], row.status || 'pending')}
        </div>
        <fieldset class="customer-group fields" data-customer-detail="office">
          <legend>${t('Teléfonos generales')}</legend>
          ${phones(input, office)}
        </fieldset>
      </section>
      <section id="customer-contacts" data-customer-section="contacts" hidden>
        <div class="customer-section-heading">
          <h3>${t('Colaboradores del cliente')}</h3>
          <button type="button" class="button" id="add-customer-contact">${t('Agregar contacto')}</button>
        </div>
        <p class="help" id="customer-contacts-empty">${t('Agrega a las personas de compras, facturación u otras áreas.')}</p>
        <div id="customer-contacts-list">${(contacts || []).map(contact => contactCard(contact, helpers)).join('')}</div>
      </section>
      <section id="customer-addresses" data-customer-section="addresses" hidden>
        <div class="customer-addresses">
          ${addressGroup('shipping', 'Dirección de entrega', shipping, input)}
          ${addressGroup('billing', 'Dirección de facturación', billing, input)}
        </div>
        ${row.delivery_address && !Object.keys(shipping || {}).length ? `<label data-customer-record>${t('Dirección registrada anteriormente')}<textarea name="delivery_address" maxlength="2000">${esc(row.delivery_address)}</textarea></label>` : ''}
      </section>
      <section id="customer-tax" data-customer-section="tax" hidden>
        <fieldset class="customer-group fields" data-customer-detail="tax">
          <legend>${t('Identificación fiscal')}</legend>
          ${select('entity', t('Tipo de contribuyente'), translateOptions([
            ['', 'Seleccionar tipo'], ['organization', 'Persona moral'], ['individual', 'Persona física'],
          ]), tax?.entity || '')}
          ${input('country', t('País fiscal'), tax?.country, 'maxlength="80"')}
          ${select('id_type', t('Tipo de identificación fiscal'), translateOptions([
            ['', 'Seleccionar tipo'], ['ein', 'EIN'], ['rfc', 'RFC'], ['vat', 'IVA / VAT'], ['other', 'Otro Tax ID'], ['ssn_last4', 'SSN · últimos 4 dígitos'],
          ]), tax?.id_type || '')}
          <label><span id="customer-tax-id-label">${t('Número de identificación fiscal')}</span>
            <input name="id" value="${esc(tax?.id)}" maxlength="50" autocomplete="off">
          </label>
        </fieldset>
      </section>
      <section id="customer-access" data-customer-section="access" hidden>
        <div data-customer-record>
          ${input('globalbake_customer_id', t('Referencia cliente GlobalBake'), row.globalbake_customer_id, 'maxlength="200"')}
          <label>${t('Notas privadas')}<textarea name="notes" maxlength="8000">${esc(row.notes)}</textarea></label>
        </div>
        ${account}
      </section>
    </div>
    <div class="customer-edit-footer">
      <p class="error" role="alert"></p>
      <div class="form-actions">
        <button type="button" class="button" id="cancel-edit">${t('Cancelar')}</button>
        <button type="submit" class="button primary">${t('Guardar cambios')}</button>
      </div>
    </div>
  </form>`;
}

export function bindCustomerEditor(form, helpers) {
  const tabs = [...form.querySelectorAll('[data-customer-tab]')];
  const panels = [...form.querySelectorAll('[data-customer-section]')];
  const content = form.querySelector('.customer-edit-content');
  function showSection(key) {
    tabs.forEach(tab => tab.setAttribute('aria-pressed', String(tab.dataset.customerTab === key)));
    panels.forEach(panel => { panel.hidden = panel.dataset.customerSection !== key; });
    content.scrollTop = 0;
  }
  tabs.forEach(tab => { tab.onclick = () => showSection(tab.dataset.customerTab); });
  let firstInvalid;
  form.addEventListener('invalid', event => {
    if (firstInvalid) return;
    firstInvalid = event.target;
    const panel = event.target.closest('[data-customer-section]');
    if (panel.hidden) showSection(panel.dataset.customerSection);
    queueMicrotask(() => { firstInvalid = undefined; });
  }, true);

  const add = form.querySelector('#add-customer-contact');
  const list = form.querySelector('#customer-contacts-list');
  function refreshContacts() {
    add.disabled = list.children.length >= contactLimit;
    form.querySelector('#customer-contacts-empty').hidden = Boolean(list.children.length);
  }
  add.onclick = () => {
    list.insertAdjacentHTML('beforeend', contactCard({}, helpers));
    list.lastElementChild.querySelector('[name="name"]').focus();
    refreshContacts();
  };
  list.onclick = event => {
    const remove = event.target.closest('[data-remove-contact]');
    if (!remove) return;
    remove.closest('[data-contact]').remove();
    refreshContacts();
    add.focus();
  };
  refreshContacts();

  const tax = form.querySelector('[data-customer-detail="tax"]');
  const taxType = tax.querySelector('[name="id_type"]');
  const taxId = tax.querySelector('[name="id"]');
  function showTaxType() {
    const last4 = taxType.value === 'ssn_last4';
    taxId.maxLength = last4 ? 4 : 50;
    taxId.inputMode = last4 ? 'numeric' : 'text';
    taxId.pattern = last4 ? '[0-9]{4}' : '.*';
    taxId.disabled = !taxType.value;
    tax.querySelector('#customer-tax-id-label').textContent = t(last4 ? 'Últimos 4 dígitos del SSN' : 'Número de identificación fiscal');
  }
  taxType.onchange = () => { taxId.value = ''; showTaxType(); };
  showTaxType();
}

const valuesIn = element => Object.fromEntries([...element.querySelectorAll('[name]')].map(field => [field.name, field.value]));
export function customerPayload(form) {
  const record = Object.assign({}, ...[...form.querySelectorAll('[data-customer-record]')].map(valuesIn));
  const customer_details = Object.fromEntries([...form.querySelectorAll('[data-customer-detail]')]
    .map(group => [group.dataset.customerDetail, valuesIn(group)]));
  customer_details.contacts = [...form.querySelectorAll('[data-contact]')].map(valuesIn);
  return { ...record, customer_details };
}
