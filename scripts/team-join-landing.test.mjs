import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);
const landing = require('../team-join-landing.js');
const read = (name) => readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');

const CODE = 'ABC-2345';

// A page whose location follows history.replaceState, so a "reload" is a second start() on the same location.
function fakePage(url) {
  const { pathname, search, hash } = new URL(url, 'https://runwitharia.com');
  const els = {};
  const doc = {
    documentElement: {},
    getElementById(id) {
      return els[id] ||= { id, hidden: false, textContent: '', attrs: {}, listeners: {},
        getAttribute(k) { return this.attrs[k]; }, setAttribute(k, v) { this.attrs[k] = v; },
        addEventListener(t, f) { this.listeners[t] = f; } };
    },
    querySelectorAll: () => [],
  };
  const location = { pathname, search, hash };
  const history = {
    replaceState(_s, _t, next) {
      const u = new URL(next, 'https://runwitharia.com');
      location.pathname = u.pathname; location.search = u.search; location.hash = u.hash;
    },
  };
  return { win: { document: doc, location, history }, doc, els, location };
}

const toggle = (page, lang) => page.els.lang.listeners.click({ target: { getAttribute: (n) => (n === 'data-lang' ? lang : null) } });

test('team paths: 8-char and 32-char codes only, nothing deeper', () => {
  assert.equal(landing.parseTeamPath('/j/abc-2345'), 'ABC-2345');
  assert.equal(landing.parseTeamPath('/j/' + 'a'.repeat(32) + '/'), 'a'.repeat(32));
  for (const path of ['/j', '/j/', '/j/ABC-2345/x', '/j/ABC-0OIL', '/j/short', '/invites/ABC-2345', '/J/ABC-2345']) {
    assert.equal(landing.parseTeamPath(path), null, path);
  }
});

test('language toggle persists in the URL: toggle, then reload keeps it, other params and hash survive', () => {
  const first = fakePage(`/j/${CODE}?ref=qr&lang=es#top`);
  landing.start(first.win);
  assert.equal(first.doc.documentElement.lang, 'es');

  toggle(first, 'en');
  assert.equal(first.doc.documentElement.lang, 'en');
  assert.equal(first.location.search, '?ref=qr&lang=en');
  assert.equal(first.location.hash, '#top');

  const reloaded = fakePage(`${first.location.pathname}${first.location.search}${first.location.hash}`);
  landing.start(reloaded.win);
  assert.equal(reloaded.doc.documentElement.lang, 'en');
  assert.equal(reloaded.els['team-join-web'].textContent, 'Continue in browser');
});

test('default is Spanish and the default choice also lands in the URL', () => {
  const page = fakePage(`/j/${CODE}`);
  landing.start(page.win);
  assert.equal(page.doc.documentElement.lang, 'es');
  assert.equal(page.location.search, '?lang=es');
  toggle(page, 'en');
  toggle(page, 'es');
  assert.equal(page.location.search, '?lang=es');
});

test('store buttons stay hidden and dead-link free while ATHLETICS_STORE_LINKS_LIVE is off (the shipped default)', () => {
  assert.equal(landing.ATHLETICS_STORE_LINKS_LIVE, false);
  for (const [lang, hint] of [['es', /teléfono donde tienes instalada Aria Athletics.*pregunta a tu coach/], ['en', /phone where Aria Athletics is installed.*ask your coach/]]) {
    const page = fakePage(`/j/${CODE}?lang=${lang}`);
    landing.start(page.win);
    assert.equal(page.els['team-join-web'].href, `https://app.ariaforcoaches.com/j/${CODE}`);
    assert.equal(page.els['team-store-ios'].hidden, true);
    assert.equal(page.els['team-store-android'].hidden, true);
    assert.equal(page.els['team-store-ios'].href, undefined);
    assert.equal(page.els['team-store-android'].href, undefined);
    assert.match(page.els['team-hint'].textContent, hint);
    assert.doesNotMatch(page.els['team-hint'].textContent, /App Store|Google Play/);
  }
});

test('with the constant on, the Athletics store buttons are wired; no main-Aria listing is used', () => {
  const page = fakePage(`/j/${CODE}`);
  landing.start(page.win, true);
  assert.equal(page.els['team-join-web'].href, `https://app.ariaforcoaches.com/j/${CODE}`);
  assert.equal(page.els['team-store-ios'].hidden, false);
  assert.equal(page.els['team-store-android'].hidden, false);
  assert.equal(page.els['team-store-ios'].href, 'https://apps.apple.com/app/id6828098705');
  assert.equal(page.els['team-store-android'].href, 'https://play.google.com/store/apps/details?id=com.stadiora.liftwitharia');
  assert.equal(page.els['team-store-ios-label'].textContent, 'Descargar en App Store');
  assert.equal(page.els['team-store-android-label'].textContent, 'Descargar en Google Play');
  assert.match(page.els['team-hint'].textContent, /instala Aria Athletics/);
  assert.ok(!/6760048203|com\.runwitharia\.mobile/.test(read('team-join-landing.js')));
});

test('non-team paths leave the not-found view alone', () => {
  const page = fakePage('/nope');
  landing.start(page.win);
  assert.equal(page.els['not-found'], undefined);
});

test('404.html carries every element the team landing drives', () => {
  const html = read('404.html');
  const script = read('team-join-landing.js');
  const ids = new Set([...script.matchAll(/\bq\('([a-z-]+)'\)/g)].map((m) => m[1]));
  assert.ok(ids.size >= 10);
  for (const id of ids) assert.match(html, new RegExp(`id="${id}"`), `missing #${id}`);
  assert.match(html, /<script src="\/team-join-landing\.js"><\/script>/);
});
