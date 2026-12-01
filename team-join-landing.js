(function () {
  // The static fallback sends browsers to the existing enrollment page, not another app-link host.
  var match = /^\/j\/([A-Za-z0-9_-]+)\/?$/.exec(window.location.pathname);
  if (!match) return;
  var code = match[1];
  if (/^[A-Za-z0-9-]{8}$/.test(code)) code = code.toUpperCase();
  if (!/^(?:[A-HJ-KM-NP-Z2-9]{3}-[A-HJ-KM-NP-Z2-9]{4}|[A-Za-z0-9_-]{32})$/.test(code)) return;
  document.documentElement.lang = 'en';
  document.title = 'Join your team';
  document.getElementById('team-code').textContent = code;
  document.getElementById('team-join-web').href = 'https://app.ariaforcoaches.com/j/' + encodeURIComponent(code);
  document.getElementById('not-found').hidden = true;
  document.getElementById('team-join').hidden = false;
})();
