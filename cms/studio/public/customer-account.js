const es = document.documentElement.lang === 'es';
const form = document.querySelector('#account-login-form');
const submit = form.querySelector('button[type=submit]');
const logout = document.querySelector('#account-logout');
const error = document.querySelector('#account-error');

async function request(path, data) {
  const response = await fetch(`/account/api/${path}`, data === undefined ? {} : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
  });
  if (!response.ok) throw response.status;
  return response.json();
}

function show(profile, orders = []) {
  document.querySelector('#account-login').hidden = Boolean(profile);
  document.querySelector('#account-details').hidden = !profile;
  for (const field of document.querySelectorAll('[data-profile]')) {
    field.textContent = profile?.[field.dataset.profile] || (es ? 'Sin registrar' : 'Not provided');
  }
  document.querySelector('#account-no-orders').hidden = Boolean(orders.length);
  const items = orders.map(order => {
    const item = document.createElement('li');
    const status = order.payment_status === 'refunded' ? (es ? 'Reembolsado' : 'Refunded') : (es ? 'Pagado' : 'Paid');
    const date = new Intl.DateTimeFormat(es ? 'es-US' : 'en-US', { dateStyle: 'medium' }).format(new Date(order.date_created));
    item.textContent = `${order.number} · ${date} · ${status}`;
    return item;
  });
  document.querySelector('#account-orders').replaceChildren(...items);
}

async function load() {
  const { profile, orders } = await request('profile');
  show(profile, orders);
}

function report(status, signIn = false) {
  if (status === 429) error.textContent = es ? 'Demasiados intentos. Vuelve a intentarlo en unos minutos.' : 'Too many attempts. Try again in a few minutes.';
  else if (signIn && status === 401) error.textContent = es ? 'Revisa el correo y la contraseña.' : 'Check your email and password.';
  else error.textContent = es ? 'No pudimos abrir tu cuenta. Vuelve a intentarlo.' : 'We couldn’t open your account. Try again.';
}

form.onsubmit = async event => {
  event.preventDefault();
  submit.disabled = true;
  error.textContent = '';
  try {
    await request('login', Object.fromEntries(new FormData(form)));
    form.reset();
    await load();
  } catch (status) { report(status, true); }
  finally { submit.disabled = false; }
};

logout.onclick = async () => {
  logout.disabled = true;
  error.textContent = '';
  try { await request('logout', {}); show(null); form.elements.email.focus(); }
  catch (status) { report(status); }
  finally { logout.disabled = false; }
};

load().catch(status => { if (status !== 401) report(status); }).finally(() => { submit.disabled = false; });
