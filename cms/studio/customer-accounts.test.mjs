import test from 'node:test';
import assert from 'node:assert/strict';
import { createStudioServer } from './server.mjs';

test('staff issues a customer sign-in scoped to its record and visible orders', async t => {
  const customer = {
    id: '00000000-0000-4000-a000-000000000001', name: 'Test Customer', email: 'buyer@example.com',
    status: 'approved', customer_type: 'personal', delivery_address: 'Test address', notes: 'Internal note',
    profile_details: [{ legal_name: 'Private legal name', customer_details: { tax: { id_type: 'ssn_last4', id: '0123' } } }],
  };
  let identity, revoked = false;
  const origin = 'http://studio.test';
  const server = createStudioServer({
    cms: 'http://directus.test', origin, adminEmail: 'staff@example.com', secret: 'customer-test-secret'.repeat(3),
    customerRole: 'customer-role', customerReadToken: 'account-reader', secure: true,
    fetch: async (endpoint, options) => {
      const url = new URL(endpoint);
      const token = options.headers.Authorization;
      const input = options.body ? JSON.parse(options.body) : {};
      const ok = data => Response.json({ data });
      switch (url.pathname) {
        case '/auth/login': {
          if (input.email === 'staff@example.com') return ok({ access_token: 'staff', refresh_token: 'staff-refresh', expires: 900000 });
          if (input.email === identity?.email && input.password === identity?.password) {
            return ok({ access_token: 'customer', refresh_token: 'customer-refresh', expires: 900000 });
          }
          return new Response(null, { status: 401 });
        }
        case '/auth/logout':
          if (input.refresh_token === 'customer-refresh') revoked = true;
          return ok(null);
        case '/users/me':
          return ok(token === 'Bearer staff' ? { id: 'staff', email: 'staff@example.com' } : { id: identity.id });
        case '/users':
          assert.equal(token, 'Bearer staff');
          return ok([]);
        case `/items/commerce_customers/${customer.id}`:
          assert.equal(token, 'Bearer staff');
          if (options.method === 'PATCH') {
            identity = input.account_user;
            assert.equal(identity.role, 'customer-role');
            assert.equal(identity.status, 'active');
            customer.account_user = identity.id;
          }
          return ok(customer);
        case '/items/commerce_customers':
          assert.equal(token, 'Bearer account-reader');
          return ok(url.searchParams.get('filter[account_user][_eq]') === customer.account_user ? [customer] : []);
        case '/items/commerce_orders':
          assert.equal(token, 'Bearer account-reader');
          assert.equal(url.searchParams.get('filter[customer][_eq]'), customer.id);
          assert.equal(url.searchParams.get('filter[status][_neq]'), 'draft');
          return ok([{ number: 'ART-123', payment_status: 'paid', notes: 'Internal order note' }]);
        default: assert.fail(endpoint);
      }
    },
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (path, data, cookie) => fetch(base + path, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin, ...(cookie ? { Cookie: cookie } : {}) },
    body: JSON.stringify(data),
  });

  const page = await fetch(base + '/account/es/');
  assert.equal(page.status, 200);
  assert.match(await page.text(), /<html lang="es">/);
  assert.equal((await fetch(base + '/account/api/profile')).status, 401);

  const staff = await post('/api/login', { email: 'staff@example.com', password: 'fixture' });
  const staffCookie = staff.headers.get('set-cookie').split(';')[0];
  const path = `/api/customers/${customer.id}/account`;
  const issue = await post(path, { reset: false }, staffCookie);
  assert.equal(issue.status, 200);
  const credentials = await issue.json();
  assert.equal(credentials.email, customer.email);
  assert.equal((await post(path, { reset: false }, staffCookie)).status, 409);

  const signIn = await post('/account/api/login', credentials);
  assert.equal(signIn.status, 200);
  const issued = signIn.headers.get('set-cookie');
  assert.match(issued, /^artimex_customer=.*Path=\/account; HttpOnly; SameSite=Strict;.*Secure/);
  const cookie = issued.split(';')[0];
  assert.equal((await fetch(base + '/api/customers', { headers: { Cookie: cookie } })).status, 401);
  assert.equal((await post(path, { reset: true }, cookie)).status, 401);
  const details = await fetch(base + '/account/api/profile?customer=someone-else', { headers: { Cookie: cookie } });
  assert.equal(details.status, 200);
  assert.deepEqual(await details.json(), {
    profile: { name: customer.name, email: customer.email, customer_type: customer.customer_type, delivery_address: customer.delivery_address },
    orders: [{ number: 'ART-123', payment_status: 'paid' }],
  });
  assert.equal((await post('/account/api/logout', {}, cookie)).status, 200);
  assert.equal(revoked, true);
});
