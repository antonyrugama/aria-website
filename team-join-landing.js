(function () {
  // The static fallback sends browsers to the existing enrollment page, not another app-link host.
  var match = /^\/j\/([A-Za-z0-9_-]+)\/?$/.exec(window.location.pathname);
  if (!match) return;
  var code = match[1];
  if (/^[A-Za-z0-9-]{8}$/.test(code)) code = code.toUpperCase();
  if (!/^(?:[A-HJ-KM-NP-Z2-9]{3}-[A-HJ-KM-NP-Z2-9]{4}|[A-Za-z0-9_-]{32})$/.test(code)) return;

  var COPY = {
    es: {
      title: 'Únete a tu equipo | Aria',
      eyebrow: 'Código del equipo',
      heading: 'Únete a tu equipo',
      button: 'Continuar en el navegador',
      hint: 'Continúa para unirte a tu equipo con este código.',
      langLabel: 'Idioma'
    },
    en: {
      title: 'Join your team | Aria',
      eyebrow: 'Team code',
      heading: 'Join your team',
      button: 'Continue in browser',
      hint: 'Continue to join your team with this code.',
      langLabel: 'Language'
    }
  };
  var doc = document;
  var q = function (id) { return doc.getElementById(id); };
  var found = /(?:^|[?&])lang=(es|en)(?:&|$)/.exec(window.location.search || '');

  function render(lang) {
    var t = COPY[lang];
    doc.documentElement.lang = lang;
    doc.title = t.title;
    q('team-eyebrow').textContent = t.eyebrow;
    q('team-heading').textContent = t.heading;
    q('team-join-web').textContent = t.button;
    q('team-hint').textContent = t.hint;
    q('lang').setAttribute('aria-label', t.langLabel);
    var buttons = doc.querySelectorAll('#lang button');
    for (var i = 0; i < buttons.length; i += 1) {
      buttons[i].setAttribute('aria-pressed', String(buttons[i].getAttribute('data-lang') === lang));
    }
  }

  q('team-code').textContent = code;
  q('team-join-web').href = 'https://app.ariaforcoaches.com/j/' + encodeURIComponent(code);
  q('lang').addEventListener('click', function (event) {
    var next = event.target.getAttribute && event.target.getAttribute('data-lang');
    if (next && COPY[next]) render(next);
  });
  render(found ? found[1] : 'es');
  q('lang').hidden = false;
  q('not-found').hidden = true;
  q('team-join').hidden = false;
})();
