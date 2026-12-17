export function customerPage(locale, previewOrigin) {
  const es = locale === 'es';
  const other = es ? 'en' : 'es';
  const shop = new URL(es ? '/es/tienda/' : '/en/shop/', previewOrigin).href;
  const privacy = new URL(es ? '/es/aviso-de-privacidad/' : '/en/privacy-notice/', previewOrigin).href;
  return `<!doctype html>
<html lang="${locale}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <meta name="robots" content="noindex,nofollow">
  <title>${es ? 'Mi cuenta' : 'My account'} · Artimex Bakery</title>
  <link rel="icon" href="/favicon.svg">
  <link rel="stylesheet" href="/style.css">
  <link rel="stylesheet" href="/account/style.css">
  <script type="module" src="/account/ui.js"></script>
</head>
<body class="customer-page">
  <header class="customer-header">
    <a href="${shop}"><img src="/logo.png" width="110" height="68" alt="Artimex Bakery"></a>
    <nav aria-label="${es ? 'Tienda y lengua' : 'Store and language'}">
      <a href="${shop}">${es ? 'Volver a la tienda' : 'Back to the store'}</a>
      <a href="/account/${other}/" lang="${other}" hreflang="${other}">${es ? 'English' : 'Español'}</a>
    </nav>
  </header>
  <main>
    <h1>${es ? 'Mi cuenta' : 'My account'}</h1>
    <p id="account-error" class="error" role="alert"></p>
    <section id="account-login" class="account-card">
      <h2>${es ? 'Iniciar sesión' : 'Sign in'}</h2>
      <p>${es ? 'Usa el acceso que te dio el equipo de Artimex.' : 'Use the sign-in details provided by the Artimex team.'}</p>
      <form id="account-login-form" method="post" action="/account/api/login">
        <label>${es ? 'Correo electrónico' : 'Email address'}<input name="email" type="email" autocomplete="username" required maxlength="254"></label>
        <label>${es ? 'Contraseña' : 'Password'}<input name="password" type="password" autocomplete="current-password" required maxlength="1000"></label>
        <button class="button primary" type="submit" disabled>${es ? 'Iniciar sesión' : 'Sign in'}</button>
      </form>
      <p><a class="text-button" href="mailto:sales@artimex.com">${es ? 'Solicitar acceso o recuperar la contraseña' : 'Request access or help with your password'}</a></p>
    </section>
    <section id="account-details" hidden>
      <div class="account-card">
        <header><h2>${es ? 'Mis datos' : 'My details'}</h2><button class="button" id="account-logout" type="button">${es ? 'Cerrar sesión' : 'Sign out'}</button></header>
        <dl>
          <div><dt>${es ? 'Nombre' : 'Name'}</dt><dd data-profile="name"></dd></div>
          <div><dt>${es ? 'Correo electrónico' : 'Email address'}</dt><dd data-profile="email"></dd></div>
          <div><dt>${es ? 'Empresa' : 'Company'}</dt><dd data-profile="company"></dd></div>
          <div><dt>${es ? 'Dirección de entrega' : 'Delivery address'}</dt><dd data-profile="delivery_address"></dd></div>
        </dl>
      </div>
      <div class="account-card">
        <h2>${es ? 'Mis pedidos' : 'My orders'}</h2>
        <p id="account-no-orders">${es ? 'Todavía no tienes pedidos registrados.' : 'You don’t have any orders yet.'}</p>
        <ul id="account-orders"></ul>
      </div>
    </section>
  </main>
  <footer><a href="${privacy}">${es ? 'Privacidad' : 'Privacy'}</a></footer>
</body>
</html>`;
}
