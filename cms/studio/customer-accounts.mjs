import { randomBytes } from 'node:crypto';
import { InputError, stableId } from './commerce.mjs';

const customerBase = '/items/commerce_customers';
const profileFields = ['name', 'email', 'company', 'customer_type', 'delivery_address'];
const orderFields = ['number', 'date_created', 'subtotal_cents', 'currency', 'payment_status'];
const projection = (row, fields) => Object.fromEntries(fields.map(field => [field, row[field]]));
const invalidSignIn = () => new InputError('Correo o contraseña incorrectos.', 401);

export function createCustomerAccounts({ api, reader, role }) {
  const attempts = new Map();
  function configured() {
    if (!reader || !role) throw new InputError('El acceso de clientes todavía no está disponible.', 503);
  }

  async function accountFor(access) {
    const { data: user } = await api('/users/me?fields=id', access);
    if (!user?.id) throw invalidSignIn();
    const params = new URLSearchParams({
      'filter[account_user][_eq]': user.id,
      fields: ['id', 'status', ...profileFields].join(','),
      limit: '1',
    });
    const { data: [customer] } = await api(`${customerBase}?${params}`, reader);
    if (!customer || customer.status === 'archived') throw invalidSignIn();
    return customer;
  }

  async function revoke(refresh) {
    if (refresh) await api('/auth/logout', null, 'POST', { refresh_token: refresh }).catch(() => {});
  }

  return {
    async signIn(input, ip) {
      configured();
      const now = Date.now();
      for (const [key, value] of attempts) if (value.until <= now) attempts.delete(key);
      if (attempts.size > 10000) attempts.delete(attempts.keys().next().value);
      const attempt = attempts.get(ip) || { count: 0, until: now + 15 * 60000 };
      if (attempt.count >= 10) throw new InputError('Demasiados intentos. Espera 15 minutos.', 429);
      attempt.count++;
      attempts.set(ip, attempt);
      const email = typeof input?.email === 'string' ? input.email.trim().toLowerCase() : '';
      const password = input?.password;
      if (email.length > 254 || !email || typeof password !== 'string' || !password || password.length > 1000) throw invalidSignIn();
      let auth;
      try {
        ({ data: auth } = await api('/auth/login', null, 'POST', { email, password, mode: 'json' }));
        await accountFor(auth.access_token);
      } catch (error) {
        await revoke(auth?.refresh_token);
        if ([400, 401, 403, 404].includes(error.status)) throw invalidSignIn();
        throw error;
      }
      attempts.delete(ip);
      return { access: auth.access_token, refresh: auth.refresh_token, accessUntil: now + auth.expires, until: now + 86400000 };
    },

    async details(access) {
      configured();
      const customer = await accountFor(access);
      const params = new URLSearchParams({
        'filter[customer][_eq]': customer.id,
        'filter[status][_neq]': 'draft',
        'filter[payment_status][_in]': 'paid,refunded',
        fields: orderFields.join(','),
        limit: '50',
        sort: '-date_created,-id',
      });
      const { data: orders } = await api(`/items/commerce_orders?${params}`, reader);
      return { profile: projection(customer, profileFields), orders: orders.map(row => projection(row, orderFields)) };
    },

    async issue(customer, staffToken, reset) {
      configured();
      if (customer.status === 'archived') throw new InputError('La ficha archivada no puede tener acceso.');
      const email = customer.email?.trim().toLowerCase();
      if (!email) throw new InputError('Guarda el correo del cliente antes de crear su acceso.');
      const password = randomBytes(24).toString('base64url') + '9a!';
      if (reset) {
        if (!customer.account_user) throw new InputError('La ficha todavía no tiene acceso.', 409);
        const { data: user } = await api(`/users/${customer.account_user}?fields=role,email`, staffToken);
        if (user.role !== role) throw new InputError('La ficha no está vinculada a una cuenta de cliente.', 409);
        await api(`/users/${customer.account_user}?fields=id`, staffToken, 'PATCH', { password });
        return { email: user.email, password };
      }
      if (customer.account_user) throw new InputError('Esta ficha ya tiene un acceso de cliente.', 409);
      const lookup = new URLSearchParams({ 'filter[email][_eq]': email, fields: 'id', limit: '1' });
      const { data: existing } = await api(`/users?${lookup}`, staffToken);
      if (existing.length) throw new InputError('Ya existe un usuario con este correo en Directus.', 409);
      await api(`${customerBase}/${customer.id}?fields=id,account_user`, staffToken, 'PATCH', {
        account_user: { id: stableId(`customer-account:${customer.id}`), email, password, role, status: 'active' },
      });
      return { email, password };
    },

    revoke,
  };
}
