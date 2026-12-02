/*
 * Team-code landing for runwitharia.com/j/<code> (Aria Athletics school team links).
 *
 * GitHub Pages has no server routes, so 404.html loads this file for every missing path. A path that is
 * a team join link renders the landing; anything else keeps the plain not-found view. The browser button
 * goes to the existing enrollment page, not another app-link host.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else api.start(root);
})(typeof window !== 'undefined' ? window : this, function () {
  // Aria Athletics is not public in either store yet (App Store review pending, Google Play changes in review).
  // While false, the store buttons stay hidden and the page tells the athlete to open the link on the phone that
  // has the app, or to ask their coach. To go live once both listings are public, flip this single line to true.
  var ATHLETICS_STORE_LINKS_LIVE = false;

  var IOS_URL = 'https://apps.apple.com/app/id6828098705';
  var ANDROID_URL = 'https://play.google.com/store/apps/details?id=com.stadiora.liftwitharia';

  var COPY = {
    es: {
      title: 'Únete a tu equipo | Aria',
      eyebrow: 'Código del equipo',
      heading: 'Únete a tu equipo',
      button: 'Continuar en el navegador',
      ios: 'Descargar en App Store',
      android: 'Descargar en Google Play',
      hint: 'Continúa en el navegador, o instala Aria Athletics, ábrela e ingresa este código.',
      hintNoStore: 'Abre este enlace en el teléfono donde tienes instalada Aria Athletics, o pregunta a tu coach cómo conseguir la app.',
      langLabel: 'Idioma'
    },
    en: {
      title: 'Join your team | Aria',
      eyebrow: 'Team code',
      heading: 'Join your team',
      button: 'Continue in browser',
      ios: 'Download on the App Store',
      android: 'Get it on Google Play',
      hint: 'Continue in your browser, or install Aria Athletics, open it and enter this code.',
      hintNoStore: 'Open this link on the phone where Aria Athletics is installed, or ask your coach how to get the app.',
      langLabel: 'Language'
    }
  };

  function parseTeamPath(pathname) {
    var match = /^\/j\/([A-Za-z0-9_-]+)\/?$/.exec(pathname);
    if (!match) return null;
    var code = match[1];
    if (/^[A-Za-z0-9-]{8}$/.test(code)) code = code.toUpperCase();
    return /^(?:[A-HJ-KM-NP-Z2-9]{3}-[A-HJ-KM-NP-Z2-9]{4}|[A-Za-z0-9_-]{32})$/.test(code) ? code : null;
  }

  function pickLanguage(search) {
    var match = /(?:^|[?&])lang=(es|en)(?:&|$)/.exec(search || '');
    return match ? match[1] : 'es';
  }

  // storeLinksLive overrides the constant (tests only); the page itself always uses the constant.
  function start(win, storeLinksLive) {
    var live = typeof storeLinksLive === 'boolean' ? storeLinksLive : ATHLETICS_STORE_LINKS_LIVE;
    var doc = win.document;
    var loc = win.location;
    var code = parseTeamPath(loc.pathname);
    if (!code) return;

    var q = function (id) { return doc.getElementById(id); };

    function render(lang) {
      var t = COPY[lang];
      // Keep the chosen language in the URL so a reload or shared link does not fall back to Spanish.
      // Other query parameters and the hash are preserved.
      try {
        var params = (loc.search || '').replace(/^\?/, '').split('&').filter(function (kv) { return kv && !/^lang=/.test(kv); });
        params.push('lang=' + lang);
        win.history.replaceState(null, '', loc.pathname + '?' + params.join('&') + (loc.hash || ''));
      } catch (e) { /* history unavailable: the page still renders in the chosen language */ }
      doc.documentElement.lang = lang;
      doc.title = t.title;
      q('team-eyebrow').textContent = t.eyebrow;
      q('team-heading').textContent = t.heading;
      q('team-join-web').textContent = t.button;
      q('team-store-ios-label').textContent = t.ios;
      q('team-store-android-label').textContent = t.android;
      q('team-hint').textContent = live ? t.hint : t.hintNoStore;
      q('lang').setAttribute('aria-label', t.langLabel);
      var buttons = doc.querySelectorAll('#lang button');
      for (var i = 0; i < buttons.length; i += 1) {
        buttons[i].setAttribute('aria-pressed', String(buttons[i].getAttribute('data-lang') === lang));
      }
    }

    q('team-code').textContent = code;
    q('team-join-web').href = 'https://app.ariaforcoaches.com/j/' + encodeURIComponent(code);
    if (live) {
      q('team-store-ios').href = IOS_URL;
      q('team-store-android').href = ANDROID_URL;
    }
    q('team-store-ios').hidden = !live;
    q('team-store-android').hidden = !live;
    q('lang').addEventListener('click', function (event) {
      var next = event.target.getAttribute && event.target.getAttribute('data-lang');
      if (next && COPY[next]) render(next);
    });
    render(pickLanguage(loc.search));
    q('lang').hidden = false;
    q('not-found').hidden = true;
    q('team-join').hidden = false;
  }

  return { parseTeamPath: parseTeamPath, pickLanguage: pickLanguage, start: start, ATHLETICS_STORE_LINKS_LIVE: ATHLETICS_STORE_LINKS_LIVE, IOS_URL: IOS_URL, ANDROID_URL: ANDROID_URL };
});
