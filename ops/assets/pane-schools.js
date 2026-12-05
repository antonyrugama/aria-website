/* Schools: which schools are live in the app, and who runs each one?

   One pane, three pages, told apart by the querystring so every one of them
   is a real address a person can send to a colleague:

     schools.html                  the list, A to Z, with search
     schools.html?school=<id>      one school: publication, administrators
     schools.html?new=1            the form that creates one

   WHAT THIS PANE READS AND WRITES

   The routes are the backend's own /api/ops/schools router. They answer the
   bare payload, with no { data } wrapper, so this pane calls session.call
   itself rather than through the shell's fixture-hook reader:

     GET   /api/ops/schools?q&limit&offset   { schools[{ school, published }], nextOffset }
     GET   /api/ops/schools/:id              { school, contract, published, administrators[{ userId, capabilities }] }
     GET   /api/ops/schools/:id/logo         the crest, behind the bearer token, so it is read as a blob
     POST  /api/ops/schools                  create, 201 { school, contract }
     PATCH /api/ops/schools/:id/publication  { expectedVersion, published } -> { school, contract }
     PUT   /api/ops/schools/:id/administrator  { expectedVersion, administratorUserId } -> { school }
     POST  /api/ops/users/lookup             finds the account an administrator is made from

   What this pane does NOT write: the school's presentation (names, colours,
   welcome, crest). The school's own administrator edits those in Aria for
   coaches. Staff can publish a school and name who runs it, and nothing else.

   THE ERRORS CARRY NO WORDS

   The router answers { error: { code } } and nothing more, with the colour
   failures as error.failures[]. Every sentence on screen for a refusal is
   written here, keyed on the code. A message from the server is never shown,
   because there is not one.

   A WRITE IS NEVER RETRIED BEHIND THE OPERATOR

   Publishing and naming an administrator send the version the operator was
   looking at. A 409 means somebody saved the school since, and the answer is a
   reload and a fresh look, never a silent resend of the same version. A write
   that failed below HTTP, or with a 5xx, is a write whose outcome nobody
   knows, and the page says so rather than "nothing changed". */
(function (global) {
  'use strict';

  var S = global.OpsPaneShell;
  var session = global.OpsSession;
  var Aria = global.Aria;
  var Jobs = global.OpsJobActions;
  var h = S.h;
  var icon = S.icon;
  var fmt = S.fmt;

  var SCHOOLS = '/api/ops/schools';
  var PAGE_SIZE = 25;
  var SEARCH_MAX = 100;
  var SIMILAR_LIMIT = 5;
  var CAPABILITY_TOTAL = 7;
  var MAX_ID = 2147483647;
  var FLASH_KEY = 'ops-schools-flash';
  var COACHES_ORIGIN = 'https://app.stadiora.com';
  var LIST_HREF = 'schools.html';
  var DEFAULT_PRIMARY = '#2F6AD0';
  var DEFAULT_SECONDARY = '#D7263D';
  var HEX = /^#[0-9a-f]{6}$/i;
  var UNSAFE_NAME = /[<>\u0000-\u001f\u007f]/;
  var LOGO_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
  var LOGO_MAX_BYTES = 2 * 1024 * 1024;

  /* ------------------------------------------------------------ small helpers */

  function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); }

  function code(text) { return h('span', { className: 'code', text: text }); }

  function schoolId(raw) {
    if (typeof raw !== 'string' || !/^[1-9]\d{0,9}$/.test(raw)) return null;
    var n = Number(raw);
    return n <= MAX_ID ? n : null;
  }

  function detailHref(id) { return LIST_HREF + '?school=' + encodeURIComponent(String(id)); }

  function canWrite() {
    var r = session.role();
    return r === 'owner' || r === 'operator';
  }

  function initials(name) {
    var words = String(name || '').split(/\s+/).filter(function (w) { return /[A-Za-z\u00C0-\u024F0-9]/.test(w); });
    if (!words.length) return '?';
    var first = Array.from(words[0].replace(/^[^A-Za-z\u00C0-\u024F0-9]+/, ''))[0] || '?';
    var second = words.length > 1 ? (Array.from(words[1].replace(/^[^A-Za-z\u00C0-\u024F0-9]+/, ''))[0] || '') : '';
    return (first + second).toUpperCase();
  }

  /* A colour only from the contract's own shape, so nothing the server sends
     can reach a stylesheet value as anything but six hex digits. */
  function paint(el, prop, value) {
    if (typeof value === 'string' && HEX.test(value)) el.style.setProperty(prop, value);
  }

  function statusPill(published) {
    if (published) {
      return h('span', { className: 'pill up' }, [icon('check'), h('span', { text: 'Published' })]);
    }
    return h('span', { className: 'pill ghost' }, [h('span', { text: 'Not published' })]);
  }

  function codeOf(err) { return err && err.code; }
  function statusOf(err) { return err && typeof err.status === 'number' ? err.status : 0; }

  /* A refusal that says the operator may not do this, whichever layer said it. */
  function isRefused(err) {
    var c = codeOf(err);
    return statusOf(err) === 403 || statusOf(err) === 401 || c === 'SCHOOL_ACCESS_DENIED' ||
      c === 'SCHOOL_STAFF_AUTH_REQUIRED' || c === 'ops_role_insufficient';
  }

  /* The write may have happened even if we could not read its result. */
  function isUnsure(err) {
    var s = statusOf(err);
    return s === 0 || s >= 500 || codeOf(err) === 'ops_unreachable' || codeOf(err) === 'ops_bad_response';
  }

  function isMissing(err) {
    return codeOf(err) === 'SCHOOL_NOT_FOUND' || (statusOf(err) === 404 && codeOf(err) !== 'SCHOOL_ADMINISTRATOR_NOT_FOUND');
  }

  var INELIGIBLE = 'SCHOOL_ADMINISTRATOR_INELIGIBLE';
  var INELIGIBLE_TEXT = 'This account can\u2019t be a school administrator. Choose an active coach account for someone 18 or older.';

  function newRequestId() {
    var c = global.crypto;
    if (c && typeof c.randomUUID === 'function') return c.randomUUID();
    var bytes = new Uint8Array(16);
    if (c && typeof c.getRandomValues === 'function') c.getRandomValues(bytes);
    else for (var i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256);
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    var hex = Array.prototype.map.call(bytes, function (b) { return (b + 256).toString(16).slice(1); }).join('');
    return hex.slice(0, 8) + '-' + hex.slice(8, 12) + '-' + hex.slice(12, 16) + '-' + hex.slice(16, 20) + '-' + hex.slice(20);
  }

  function readFlash() {
    try {
      var v = global.sessionStorage.getItem(FLASH_KEY);
      global.sessionStorage.removeItem(FLASH_KEY);
      return v || '';
    } catch (e) { return ''; }
  }

  function setFlash(v) {
    try { global.sessionStorage.setItem(FLASH_KEY, v); } catch (e) { /* the page opens without the line */ }
  }

  /* ------------------------------------------------------------------ crests */

  /* The crest is behind the bearer token, so an <img src> cannot fetch it. It
     is read as a blob and shown as a data: URL, which the page's CSP allows
     and which carries no address that could be opened out of context. Only the
     three raster types the backend serves are shown; anything else, and any
     failure, leaves the initials, which are always drawn first. */
  var crestCache = {};
  var crestQueue = [];
  var crestRunning = 0;
  var CREST_CONCURRENCY = 4;

  function readBlobAsDataUrl(blob) {
    return new Promise(function (resolve, reject) {
      var reader = new global.FileReader();
      reader.onload = function () { resolve(String(reader.result)); };
      reader.onerror = function () { reject(reader.error); };
      reader.readAsDataURL(blob);
    });
  }

  function fetchCrest(school) {
    var key = school.id + ':' + school.version;
    if (Object.prototype.hasOwnProperty.call(crestCache, key)) return Promise.resolve(crestCache[key]);
    return session.call(SCHOOLS + '/' + school.id + '/logo', {
      query: { version: school.version }, responseType: 'blob'
    }).then(function (blob) {
      if (!blob || LOGO_TYPES.indexOf(blob.type) === -1 || blob.size > LOGO_MAX_BYTES) return null;
      return readBlobAsDataUrl(blob);
    }).then(function (url) {
      crestCache[key] = url || null;
      return crestCache[key];
    }, function () {
      crestCache[key] = null;
      return null;
    });
  }

  function pumpCrests() {
    while (crestRunning < CREST_CONCURRENCY && crestQueue.length) {
      var job = crestQueue.shift();
      crestRunning++;
      fetchCrest(job.school).then(job.done).then(function () {
        crestRunning--;
        pumpCrests();
      });
    }
  }

  function crest(school, large) {
    var box = h('span', { className: 'crest' + (large ? ' lg' : ''), 'aria-hidden': 'true' });
    paint(box, '--crest-bg', school.colors && school.colors.primary);
    box.textContent = initials(school.displayName || school.name);
    if (typeof school.crestUrl === 'string' && school.crestUrl.indexOf('/api/public/schools/') === 0) {
      crestQueue.push({
        school: school,
        done: function (url) {
          if (!url || !box.isConnected) return;
          clear(box);
          box.appendChild(h('img', { src: url, alt: '' }));
        }
      });
      pumpCrests();
    }
    return box;
  }

  /* ----------------------------------------------------------- shared shapes */

  function noticeCard(kind, iconName, title, text, actions) {
    var body = h('div');
    body.appendChild(h('div', { className: 'alert-title', text: title }));
    if (text) {
      var line = h('div', { className: 'alert-text' });
      (Array.isArray(text) ? text : [text]).forEach(function (part) {
        line.appendChild(typeof part === 'string' ? document.createTextNode(part) : part);
      });
      body.appendChild(line);
    }
    if (actions && actions.length) body.appendChild(h('div', { className: 'row' }, actions));
    var accent = kind === 'bad' ? 'acc-bad' : kind === 'ok' ? 'acc-ok' : kind === 'warn' ? 'acc-warn' : '';
    var inner = h('div', { className: 'alert-card ' + kind }, [icon(iconName), body]);
    var card = h('div', { className: 'card' + (accent ? ' accent ' + accent : '') }, [inner]);
    card.setAttribute('tabindex', '-1');
    card.setAttribute('role', kind === 'ok' || kind === 'info' ? 'status' : 'alert');
    return card;
  }

  function viewerCard() {
    return noticeCard('info', 'eye', 'You can see schools but not change them',
      'Publishing and administrators need the Owner or Operator role. Buttons that change a school are not shown.');
  }

  function refusedCard() {
    return noticeCard('bad', 'lock', 'Your session cannot change schools',
      'Nothing was changed. Your role may have changed, or the session ended. Sign in again, or ask an owner.');
  }

  function unsureCard(what, reload) {
    var actions = reload ? [button('Reload school', 'refresh', reload)] : [h('a', { className: 'btn btn-sm', href: LIST_HREF, text: 'Open the list' })];
    return noticeCard('warn', 'warn', 'We could not confirm that', what, actions);
  }

  function button(label, iconName, onClick, className) {
    var b = h('button', { className: className || 'btn btn-sm', type: 'button' });
    if (iconName) b.appendChild(icon(iconName));
    b.appendChild(document.createTextNode(label));
    if (onClick) b.addEventListener('click', onClick);
    return b;
  }

  function backLink() {
    return h('a', { className: 'back', href: LIST_HREF }, [icon('chev'), document.createTextNode('All schools')]);
  }

  function notAvailable() {
    var box = h('div', { className: 'card' });
    var block = S.stateBlock('lock', 'This school is not available here', [
      'Demo schools, archived schools and wrong links all look like this. Demo schools can never be published.'
    ]);
    block.appendChild(h('a', { className: 'btn', href: LIST_HREF, text: 'All schools' }));
    box.appendChild(block);
    return box;
  }

  function readFailedCard(retry) {
    return noticeCard('bad', 'warn', 'Could not read schools',
      'Nothing on this page changed. Try again in a moment.',
      [button('Try again', 'refresh', retry)]);
  }

  var COLOUR_FIELD = { primary: 'Main colour', secondary: 'Second colour' };
  var COLOUR_REASON = {
    invalid: 'is not a valid colour',
    dark: 'is too dark on the dark theme',
    light: 'is too light on white',
    label: 'is hard to read with white or black text on it'
  };

  function colourFailureText(failure, colours) {
    var field = COLOUR_FIELD[failure.field] || 'A colour';
    var value = colours && colours[failure.field];
    var reason = COLOUR_REASON[failure.reason] || 'is hard to read';
    return { field: field, value: value, reason: reason, suggested: typeof failure.suggestedColor === 'string' && HEX.test(failure.suggestedColor) ? failure.suggestedColor.toUpperCase() : null };
  }

  function failuresOf(err) {
    return (err && Array.isArray(err.failures) ? err.failures : []).filter(function (f) { return f && typeof f.field === 'string'; });
  }

  /* ------------------------------------------------------------------ dialogs */

  /* The shell's own panel and focus trap, so a dialog here behaves exactly like
     the job-action dialogs: inert page behind it, Escape closes it, Tab stays
     inside it, focus returns to what opened it. */
  var dialogSeq = 0;

  function openDialog(spec) {
    if (!Jobs || !Jobs.openModal) throw new Error('pane-schools.js needs OpsJobActions');
    var titleId = 'schoolDialogTitle' + (++dialogSeq);
    var card = h('div', { className: 'modal-card sch-dialog' });
    card.appendChild(h('div', { className: 'card-head' }, [h('h2', { className: 'card-title', id: titleId, text: spec.title })]));
    var body = h('div', { className: 'd-body' });
    spec.body.forEach(function (n) { body.appendChild(n); });
    var alert = h('p', { className: 'form-alert d-dialog-alert', role: 'alert' });
    body.appendChild(alert);
    card.appendChild(body);
    var cancel = h('button', { className: 'btn', type: 'button', text: spec.cancelLabel });
    var go = h('button', { className: 'btn ' + (spec.danger ? 'btn-danger' : 'btn-primary'), type: 'button', text: spec.goLabel });
    card.appendChild(h('div', { className: 'd-actions' }, [cancel, h('span', { className: 'spacer' }), go]));
    var node = h('div', {
      className: 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': titleId, tabindex: '-1'
    }, [card]);

    var busy = false;
    var modal = Jobs.openModal(node, function () { return spec.focus ? spec.focus() : go.disabled ? cancel : go; }, function () { return !busy; });
    cancel.addEventListener('click', function () { if (!busy) modal.close(); });

    var api = {
      modal: modal,
      go: go,
      cancel: cancel,
      alert: function (message) {
        clear(alert);
        if (message) {
          alert.appendChild(icon('warn'));
          alert.appendChild(h('span', { text: message }));
        }
      },
      busy: function (on, label) {
        busy = on;
        cancel.disabled = on;
        go.disabled = on || (spec.canGo ? !spec.canGo() : false);
        go.textContent = on ? label : spec.goLabel;
      },
      refresh: function () { go.disabled = busy || (spec.canGo ? !spec.canGo() : false); }
    };
    go.addEventListener('click', function () { if (!go.disabled) spec.onGo(api); });
    if (spec.canGo) go.disabled = !spec.canGo();
    return api;
  }

  /* ------------------------------------------------------------ account finder */

  /* The same two fields and the same lookup the Look up a user pane uses,
     because an administrator is a Aria account and the only way to name one
     this pane trusts is one the operator has found and chosen. The reason is
     recorded against the account by the lookup route, not by this pane. */
  var finderSeq = 0;

  function accountFinder(opts) {
    var n = ++finderSeq;
    var onChange = opts.onChange || function () {};
    var box = h('div', { className: opts.className || 'sch-finder' });
    var accountId = 'schFindAccount' + n;
    var reasonId = 'schFindReason' + n;

    var account = h('input', {
      className: opts.inputClass, id: accountId, type: 'text', autocomplete: 'off', autocapitalize: 'off',
      spellcheck: 'false', maxlength: '254'
    });
    var reason = h('input', {
      className: opts.inputClass, id: reasonId, type: 'text', autocomplete: 'off', maxlength: '200'
    });
    var find = button('Find account', 'search', null, 'btn');
    var results = h('div', { className: 'match-list' });
    var status = h('p', { className: opts.statusClass, role: 'status' });
    var fields = h('div', { className: opts.fieldsClass }, [
      h('div', {}, [h('label', { className: opts.labelClass, for: accountId, text: opts.accountLabel || 'Account' }), account,
        h('div', { className: opts.hintClass, text: 'Full email, account id or usr- reference.' })]),
      h('div', {}, [h('label', { className: opts.labelClass, for: reasonId, text: 'Reason' }), reason,
        h('div', { className: opts.hintClass, text: 'Recorded against the account, like Look up a user.' })])
    ]);
    var findRow = h('div', { className: 'row' }, [find]);
    box.appendChild(fields);
    box.appendChild(findRow);
    box.appendChild(status);
    box.appendChild(results);

    var chosen = null;
    var seq = 0;
    var selfName = 'schFinder' + n;

    function say(message) { status.textContent = message || ''; }

    function userIdOf(match) {
      var m = /^usr-(\d{1,10})$/.exec(match && match.reference || '');
      var id = m ? Number(m[1]) : 0;
      return id >= 1 && id <= MAX_ID ? id : null;
    }

    function setChosen(match) {
      chosen = match ? { userId: userIdOf(match), reference: match.reference } : null;
      onChange(chosen);
    }

    function lineOf(match) {
      var parts = [];
      parts.push(code(match.reference));
      var bits = [];
      if (match.state && match.state.label) bits.push(match.state.label);
      if (match.tier && match.tier.label) bits.push(match.tier.label);
      var last = fmt.ago(match.lastActiveAt);
      bits.push(last === fmt.none ? 'last active not reported' : 'last active ' + last);
      return parts.concat([document.createTextNode(' \u00b7 ' + bits.join(' \u00b7 '))]);
    }

    function drawMatches(matches) {
      clear(results);
      var usable = matches.filter(userIdOf);
      var only = usable.length === 1;
      usable.forEach(function (m, i) {
        var radio = h('input', { className: 'radio', type: 'radio', name: selfName, value: m.reference });
        var main = h('div');
        main.appendChild(h('div', { className: 'match-main', text: m.maskedEmail || m.reference }));
        var sub = h('div', { className: 'match-sub' }, lineOf(m));
        main.appendChild(sub);
        var end = h('span');
        if (m.state && m.state.key && m.state.key !== 'active') {
          end.appendChild(h('span', { className: 'pill warn' }, [h('span', { text: 'Not active' })]));
        }
        var row = h('label', { className: 'match' + (only ? '' : ' is-off') }, [radio, main, end]);
        radio.addEventListener('change', function () {
          Array.prototype.forEach.call(results.children, function (r) { if (r.classList) r.classList.add('is-off'); });
          row.classList.remove('is-off');
          setChosen(m);
        });
        if (only) {
          radio.checked = true;
          setChosen(m);
        }
        results.appendChild(row);
        if (i === usable.length - 1) {
          var changeBtn = button('Change', null, function () { reset(true); }, 'btn btn-sm btn-ghost');
          changeBtn.setAttribute('aria-label', 'Change account');
          results.appendChild(changeBtn);
        }
      });
      if (usable.length) {
        if (fields.parentNode) box.removeChild(fields);
        if (findRow.parentNode) box.removeChild(findRow);
      }
    }

    function reset(focus) {
      seq++;
      clear(results);
      say('');
      if (!fields.parentNode) box.insertBefore(fields, status);
      if (!findRow.parentNode) box.insertBefore(findRow, status);
      setChosen(null);
      if (focus) account.focus();
    }

    function run() {
      var identifier = account.value.trim();
      var why = reason.value.trim();
      say('');
      if (!identifier) { say('Enter the account to look for.'); account.focus(); return; }
      if (why.length < 3) { say('Give a reason of at least 3 characters.'); reason.focus(); return; }
      var mine = ++seq;
      find.disabled = true;
      setChosen(null);
      clear(results);
      session.call('/api/ops/users/lookup', {
        method: 'POST', body: { identifier: identifier, reason: why, scope: 'all' }
      }).then(function (payload) {
        if (mine !== seq) return;
        find.disabled = false;
        var data = (payload && payload.data) || {};
        var matches = Array.isArray(data.matches) ? data.matches : [];
        if (!matches.length) { say('No account matches that. Check the spelling, or use the usr- reference.'); return; }
        drawMatches(matches);
        if (!results.children.length) { say('The accounts found could not be read here. Try the usr- reference.'); return; }
        if (!data.recorded) say('This lookup could not be recorded against the account.');
      }, function (err) {
        if (mine !== seq) return;
        find.disabled = false;
        say(codeOf(err) === 'ops_route_missing'
          ? 'This deployment does not answer account lookups.'
          : S.failureMessage(err));
      });
    }
    find.addEventListener('click', run);
    [account, reason].forEach(function (input) {
      input.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); run(); }
      });
    });

    return {
      node: box,
      chosen: function () { return chosen; },
      reset: reset,
      focus: function () { account.focus(); },
      say: say
    };
  }

  /* ------------------------------------------------------------------ the list */

  function renderList(content) {
    var write = canWrite();
    var state = { q: '', rows: [], next: null, token: 0, timer: null };

    if (!write) {
      content.appendChild(h('div', { className: 'stack' }, [viewerCard()]));
    }

    var input = h('input', {
      type: 'search', placeholder: 'Search schools by name', 'aria-label': 'Search schools by name',
      autocomplete: 'off', spellcheck: 'false', maxlength: String(SEARCH_MAX)
    });
    var tools = h('div', { className: 'sch-tools' }, [
      h('div', { className: 'field' }, [icon('search'), input]),
      h('div', { className: 'spacer' })
    ]);
    if (write) tools.appendChild(h('a', { id: 'schools-new', className: 'btn btn-primary', href: LIST_HREF + '?new=1', text: 'New school' }));
    content.appendChild(tools);
    var region = S.region(content);

    function row(item) {
      var s = item.school;
      var sub = s.displayName && s.displayName !== s.name ? 'Shown as ' + s.displayName : 'Same name in the app';
      var ver = 'v' + s.version;
      return h('a', { className: 'sch-row', href: detailHref(s.id) }, [
        crest(s, false),
        h('span', {}, [h('div', { className: 'sch-name', text: s.name }), h('div', { className: 'sch-sub', text: sub })]),
        h('span', { className: 'sch-city', text: s.city || fmt.none }),
        h('span', { className: 'sch-status' }, [statusPill(item.published), h('span', { className: 'sch-ver-inline', text: ver })]),
        h('span', { className: 'sch-ver', text: ver }),
        icon('chev', 'chev')
      ]);
    }

    function listCard(focusFrom) {
      var box = h('div', { className: 'card' });
      box.appendChild(S.cardHead('Schools', 'Real schools, A to Z. Demo schools are not listed.'));
      var body = h('div', { className: 'card-body sch-body' });
      body.appendChild(h('div', { className: 'sch-head' }, [
        h('span'), h('span', { text: 'School' }), h('span', { text: 'City' }),
        h('span', { text: 'Public list' }), h('span', { text: 'Version' }), h('span')
      ]));
      var list = h('div', { className: 'sch-list' });
      state.rows.forEach(function (item) { list.appendChild(row(item)); });
      body.appendChild(list);
      box.appendChild(body);
      var foot = h('div', { className: 'card-foot' }, [h('span', { text: 'Showing ' + fmt.plural(state.rows.length, 'school') })]);
      if (state.next !== null) {
        foot.appendChild(h('span', { className: 'spacer' }));
        foot.appendChild(button('Show more', null, loadMore));
      }
      box.appendChild(foot);
      if (typeof focusFrom === 'number') {
        var target = list.children[focusFrom];
        if (target) global.setTimeout(function () { target.focus(); }, 0);
      }
      return box;
    }

    function explainer() {
      return h('div', { id: 'schools-note', className: 'note' }, [icon('info'), h('div', {}, [
        h('b', { text: 'Published' }),
        document.createTextNode(' means a staff member confirmed the school has a signed agreement with Stadiora and put it in the public school list. Families only see published schools.')
      ])]);
    }

    function draw(focusFrom) {
      if (!state.rows.length) {
        if (state.q) {
          var none = h('div', { className: 'card' }, [S.stateBlock('search', 'No school matches \u201c' + state.q + '\u201d', [
            'Search looks at the full name. Demo schools never match.'
          ])]);
          region.show(none);
          return;
        }
        var empty = h('div', { className: 'card' });
        var block = S.stateBlock('empty', 'No schools yet', ['Create the first one, or wait for a coach to start one.']);
        if (write) block.appendChild(h('a', { className: 'btn btn-primary', href: LIST_HREF + '?new=1', text: 'New school' }));
        empty.appendChild(block);
        region.empty(empty);
        return;
      }
      var wrap = h('div', { className: 'sch-stack' }, [listCard(focusFrom), explainer()]);
      region.show(wrap);
    }

    function query(offset) {
      var q = { limit: PAGE_SIZE, offset: offset };
      if (state.q) q.q = state.q;
      return session.call(SCHOOLS, { query: q });
    }

    function take(payload) {
      var schools = payload && Array.isArray(payload.schools) ? payload.schools : [];
      var usable = schools.filter(function (item) {
        return item && item.school && schoolId(String(item.school.id)) !== null;
      });
      var next = payload && typeof payload.nextOffset === 'number' ? payload.nextOffset : null;
      return { rows: usable, next: next };
    }

    function load() {
      var token = ++state.token;
      region.loading([{ type: 'rows', count: 5 }]);
      query(0).then(function (payload) {
        if (token !== state.token) return;
        var got = take(payload);
        state.rows = got.rows;
        state.next = got.next;
        draw();
      }, function () {
        if (token !== state.token) return;
        region.degraded(readFailedCard(load));
      });
    }

    function loadMore() {
      var token = ++state.token;
      var before = state.rows.length;
      query(state.next).then(function (payload) {
        if (token !== state.token) return;
        var got = take(payload);
        state.rows = state.rows.concat(got.rows);
        state.next = got.next;
        draw(before);
      }, function () {
        if (token !== state.token) return;
        S.toast('warn', 'Could not load more schools. Try again.');
      });
    }

    input.addEventListener('input', function () {
      global.clearTimeout(state.timer);
      state.timer = global.setTimeout(function () {
        var q = input.value.trim().slice(0, SEARCH_MAX);
        if (q === state.q) return;
        state.q = q;
        load();
      }, 300);
    });
    input.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      global.clearTimeout(state.timer);
      var q = input.value.trim().slice(0, SEARCH_MAX);
      if (q === state.q) return;
      state.q = q;
      load();
    });

    load();
  }

  /* ----------------------------------------------------------------- one school */

  function renderDetail(content, id) {
    var write = canWrite();
    var region = S.region(content);
    var model = null;
    var notice = null;
    var refreshing = false;

    function load(saved) {
      notice = saved || null;
      refreshing = true;
      if (saved) {
        draw();
        saved.focus();
      } else {
        region.loading([{ type: 'block', height: 78 }, { type: 'rows', count: 3 }]);
      }
      return session.call(SCHOOLS + '/' + id).then(function (payload) {
        refreshing = false;
        if (!payload || !payload.school || schoolId(String(payload.school.id)) === null) {
          region.show(shell([notAvailable()]));
          return;
        }
        model = {
          school: payload.school,
          published: !!payload.published,
          administrators: Array.isArray(payload.administrators) ? payload.administrators : []
        };
        var refocus = saved && document.activeElement === saved;
        draw();
        if (refocus) saved.focus();
      }, function (err) {
        refreshing = false;
        if (isMissing(err) || codeOf(err) === 'SCHOOL_INVALID_REQUEST') {
          region.show(shell([notAvailable()]));
          return;
        }
        var retry = readFailedCard(function () { load(saved); });
        var refocus = saved && document.activeElement === saved;
        region.degraded(shell([saved, retry]));
        if (refocus) retry.focus();
      });
    }

    function shell(nodes) {
      var wrap = h('div', { className: 'sch-stack' }, [backLink()]);
      nodes.forEach(function (n) { if (n) wrap.appendChild(n); });
      return wrap;
    }

    function say(next, focus) {
      notice = next;
      draw();
      if (focus !== false && notice) {
        var card = document.querySelector('[data-sch-notice]');
        if (card) card.focus();
      }
    }

    function reloadNotice(card) {
      card.setAttribute('data-sch-notice', '');
      return card;
    }

    function conflictCard(version) {
      return reloadNotice(noticeCard('warn', 'warn', 'This school changed since you opened it',
        'Someone saved it after you loaded version ' + version + ', so nothing was changed. Reload, check what changed, then try again.',
        [button('Reload school', 'refresh', function () { load(); })]));
    }

    function contrastCard(err) {
      var parts = failuresOf(err).map(function (f) {
        var t = colourFailureText(f, model.school.colors);
        var bits = [t.field + ' '];
        if (t.value) bits.push(code(t.value), document.createTextNode(' '));
        bits.push(document.createTextNode(t.reason + '. '));
        if (t.suggested) bits.push(document.createTextNode('Suggested: '), code(t.suggested), document.createTextNode('. '));
        return bits;
      });
      var text = [];
      parts.forEach(function (bits) { bits.forEach(function (b) { text.push(b); }); });
      text.push('The administrator changes colours in Aria for coaches.');
      return reloadNotice(noticeCard('warn', 'warn', 'Its colours are hard to read, so it cannot be published', text));
    }

    function failure(err, dialog, version, what) {
      if (isRefused(err)) { dialog.modal.close(); say(reloadNotice(refusedCard())); return; }
      if (codeOf(err) === 'SCHOOL_VERSION_CONFLICT') { dialog.modal.close(); say(conflictCard(version)); return; }
      if (codeOf(err) === 'SCHOOL_CONTRAST_FAILED') { dialog.modal.close(); say(contrastCard(err)); return; }
      if (isMissing(err)) { dialog.modal.close(); notice = null; region.show(shell([notAvailable()])); return; }
      if (isUnsure(err)) {
        dialog.modal.close();
        say(reloadNotice(unsureCard(what + ' The request may or may not have gone through. Reload the school to see where it stands.', function () { load(); })));
        return;
      }
      dialog.busy(false);
      dialog.alert('That did not go through. Nothing changed.');
    }

    function savedCard(title, text) {
      return reloadNotice(noticeCard('ok', 'check', title, text));
    }

    /* ---- publication */

    function setPublished(want, version, dialog) {
      dialog.alert('');
      dialog.busy(true, want ? 'Publishing' : 'Unpublishing');
      session.call(SCHOOLS + '/' + id + '/publication', {
        method: 'PATCH', body: { expectedVersion: version, published: want }
      }).then(function (res) {
        if (!res || !res.school) throw { status: 0, code: 'ops_bad_response' };
        model.school = res.school;
        model.published = !!(res.contract && res.contract.contracted);
        dialog.modal.close();
        var name = model.school.name;
        var title = model.published ? name + ' is published' : name + ' is not published';
        var text = model.published
          ? 'It is in the public school list as version ' + model.school.version + '.'
          : 'It is out of the public school list as version ' + model.school.version + '. The contract confirmation is cleared.';
        S.toast('check', title);
        S.announce(title);
        say(savedCard(title, text));
      }).catch(function (err) {
        failure(err, dialog, version, want ? 'We could not confirm whether it was published.' : 'We could not confirm whether it was unpublished.');
      });
    }

    function publishDialog() {
      var s = model.school;
      var version = s.version;
      var check = h('input', { type: 'checkbox' });
      var label = h('label', { className: 'd-check' }, [check, h('span', {}, [
        document.createTextNode('I confirm Stadiora has a signed agreement with this school.'),
        h('small', { text: 'Your confirmation is recorded with your name. Aria does not check contract or billing terms.' })
      ])]);
      var dlg = openDialog({
        title: 'Publish ' + s.name + '?',
        body: [
          h('p', { text: 'It goes into the public school list. Families can pick it, and its teams\u2019 join codes start working.' }),
          label,
          h('p', { className: 'd-meta' }, [
            document.createTextNode('Publishing version '), code('v' + version),
            document.createTextNode('. If the school changed since you opened it, nothing is published and you will be asked to reload.')
          ])
        ],
        cancelLabel: 'Cancel', goLabel: 'Publish',
        focus: function () { return check; },
        canGo: function () { return check.checked; },
        onGo: function (api) { if (check.checked) setPublished(true, version, api); }
      });
      check.addEventListener('change', function () { dlg.refresh(); });
    }

    function unpublishDialog() {
      var s = model.school;
      var version = s.version;
      var list = h('ul', { className: 'd-list' }, [
        'It leaves the public school list.',
        'Join codes for its teams stop working, and new sign-up requests are refused.',
        'Athletes keep their teams, but the app stops showing the school\u2019s crest and colours.',
        'The contract confirmation is cleared. Publishing again needs a new confirmation.'
      ].map(function (t) { return h('li', { text: t }); }));
      openDialog({
        title: 'Unpublish ' + s.name + '?',
        body: [list, h('p', { className: 'd-meta' }, [
          document.createTextNode('Unpublishing version '), code('v' + version), document.createTextNode('. Nothing is deleted.')
        ])],
        cancelLabel: 'Keep it published', goLabel: 'Unpublish', danger: true,
        onGo: function (api) { setPublished(false, version, api); }
      });
    }

    /* ---- administrators */

    function adminDialog() {
      var s = model.school;
      var version = s.version;
      var picked = null;
      var finder = accountFinder({
        inputClass: 'f-input', labelClass: 'f-label', hintClass: 'f-hint', statusClass: 'f-hint',
        fieldsClass: 'sch-gap', onChange: function (c) { picked = c; if (dlg) dlg.refresh(); }
      });
      var dlg = openDialog({
        title: 'Add an administrator',
        body: [
          h('p', { text: 'Find the person\u2019s Aria account. They should already have signed in to Aria for coaches.' }),
          finder.node,
          h('p', { className: 'd-meta', text: 'They can run the school in Aria for coaches: crest, colours, welcome, teams, places, reports and messages. Current administrators keep their access.' })
        ],
        cancelLabel: 'Cancel', goLabel: 'Make administrator',
        focus: function () { return finder.node.querySelector('input'); },
        canGo: function () { return !!(picked && picked.userId); },
        onGo: function (api) {
          if (!picked || !picked.userId) return;
          var userId = picked.userId;
          api.alert('');
          api.busy(true, 'Adding');
          session.call(SCHOOLS + '/' + id + '/administrator', {
            method: 'PUT', body: { expectedVersion: version, administratorUserId: userId }
          }).then(function (res) {
            if (!res || !res.school) throw { status: 0, code: 'ops_bad_response' };
            api.modal.close();
            S.toast('check', 'Administrator added.');
            S.announce('Administrator added.');
            load(savedCard('Administrator added', 'usr-' + userId + ' can now run ' + res.school.name + ' in Aria for coaches.'));
          }).catch(function (err) {
            if (codeOf(err) === 'SCHOOL_ADMINISTRATOR_NOT_FOUND') {
              api.busy(false);
              finder.reset(false);
              api.alert('That account no longer exists. Nobody was added. Find the account again.');
              finder.focus();
              return;
            }
            // Before failure(): this 403 is about the account, not the operator's session.
            if (codeOf(err) === INELIGIBLE) {
              api.busy(false);
              finder.reset(false);
              api.alert(INELIGIBLE_TEXT);
              finder.focus();
              return;
            }
            failure(err, api, version, 'We could not confirm whether the administrator was added.');
          });
        }
      });
    }

    function lookupLink(userId) {
      var a = h('a', { href: 'users.html', text: 'Look up this account' });
      a.addEventListener('click', function (e) {
        e.preventDefault();
        if (Aria && Aria.lookup) Aria.lookup('usr-' + userId);
      });
      return a;
    }

    function capabilityLine(admin) {
      var n = Array.isArray(admin.capabilities) ? admin.capabilities.length : null;
      if (n === null) return 'School administrator';
      return 'School administrator \u00b7 ' + (n >= CAPABILITY_TOTAL ? 'all ' + CAPABILITY_TOTAL + ' school permissions' : n + ' of ' + CAPABILITY_TOTAL + ' school permissions');
    }

    function copyLink() {
      var url = COACHES_ORIGIN + '/administration/settings/branding?institutionId=' + encodeURIComponent(String(id));
      var clip = global.navigator && global.navigator.clipboard;
      function shown() {
        var host = document.querySelector('[data-sch-copy]');
        if (!host || host.querySelector('input')) return;
        var field = h('input', { className: 'f-input', type: 'text', readonly: 'readonly', value: url, 'aria-label': 'Link for the administrator' });
        host.appendChild(field);
        field.focus();
        field.select();
      }
      if (clip && clip.writeText) {
        clip.writeText(url).then(function () {
          S.toast('check', 'Link copied.');
          S.announce('Link copied.');
        }, shown);
      } else shown();
    }

    function detailAction(label, action, className) {
      var control = button(label, null, function () { if (!refreshing) action(); }, className);
      control.disabled = refreshing;
      return control;
    }

    function draw() {
      var s = model.school;
      var pub = model.published;
      var nodes = [];
      if (notice) nodes.push(notice);
      if (!write) nodes.push(viewerCard());

      nodes.push(h('section', { className: 'hero sch-hero ' + (pub ? 'st-ok' : 'st-warn') }, [
        crest(s, true),
        h('div', {}, [
          h('h2', { className: 'hero-title', text: s.name + (pub ? ' is published' : ' is not published') }),
          h('p', {
            className: 'hero-sub',
            text: (pub ? 'In the public school list \u00b7 contract confirmed by staff' : 'Not in the public school list \u00b7 contract not confirmed') +
              ' \u00b7 version ' + s.version
          })
        ])
      ]));

      var contract = h('div', { className: 'card' });
      contract.appendChild(S.cardHead('Contract and publication'));
      var kv = h('div', { className: 'kvl' });
      function kvRow(k, nodes2) { kv.appendChild(h('div', {}, [h('span', { className: 'k', text: k }), h('span', { className: 'v' }, nodes2)])); }
      function word(tone, text) { return h('span', { className: 'state-word' }, [h('span', { className: 'dot ' + tone }), document.createTextNode(text)]); }
      kvRow('Contract', [word(pub ? 'ok' : 'warn', pub ? 'Confirmed by staff' : 'Not confirmed')]);
      kvRow('Public school list', [
        word(pub ? 'ok' : 'warn', pub ? 'Listed' : 'Not listed'),
        h('span', { className: 'tiny', text: pub ? 'Families can find it and join its teams' : 'Families cannot find it or join its teams' })
      ]);
      kvRow('Public record', [
        code('/api/public/schools/' + s.id),
        h('span', { className: 'tiny', text: pub ? 'answers version ' + s.version : 'answers not found' })
      ]);
      contract.appendChild(h('div', { className: 'card-body' }, [
        kv,
        h('p', { className: 'f-hint', text: 'This is a staff confirmation that Stadiora has a signed agreement with the school. Aria does not check contract or billing terms.' })
      ]));
      if (write) {
        var actions = h('div', { className: 'card-actions' });
        if (pub) {
          actions.appendChild(detailAction('Unpublish', unpublishDialog, 'btn btn-danger'));
          actions.appendChild(h('span', { className: 'tiny', text: 'Removes it from the list and clears the confirmation.' }));
        } else {
          actions.appendChild(detailAction('Confirm contract and publish', publishDialog, 'btn btn-primary'));
        }
        contract.appendChild(actions);
      }

      var admins = h('div', { className: 'card' });
      admins.appendChild(S.cardHead('Administrators', 'Run the school in Aria for coaches',
        write ? [detailAction('Add administrator', adminDialog)] : null));
      var adminBody = h('div', { className: 'card-body' });
      if (!model.administrators.length) {
        adminBody.appendChild(h('p', { className: 'f-hint', text: 'No administrator is set. Add one so someone can run the school in Aria for coaches.' }));
      }
      model.administrators.forEach(function (a) {
        if (!a || typeof a.userId !== 'number') return;
        adminBody.appendChild(h('div', { className: 'adm-row' }, [
          h('div', {}, [h('div', { className: 'sch-name' }, [code('usr-' + a.userId)]), h('div', { className: 'sch-sub', text: capabilityLine(a) })]),
          lookupLink(a.userId)
        ]));
      });
      admins.appendChild(adminBody);
      admins.appendChild(h('div', { className: 'card-foot' }, [
        icon('lock', 'ico'),
        h('span', { text: 'Administrators edit crest, colours and welcome in Aria for coaches. They cannot confirm a contract or publish.' })
      ]));

      var preview = h('div', { className: 'preview' });
      var top = h('div', { className: 'preview-top' }, [
        crest(s, false),
        h('div', {}, [h('div', { className: 'preview-name', text: s.displayName || s.name }), h('div', { className: 'preview-city', text: s.city || '' })])
      ]);
      preview.appendChild(top);
      var swatches = h('div', { className: 'swatches' });
      ['primary', 'secondary'].forEach(function (k) {
        var value = s.colors && s.colors[k];
        if (typeof value !== 'string' || !HEX.test(value)) return;
        var chip = h('i');
        paint(chip, '--swatch', value);
        swatches.appendChild(h('span', { className: 'swatch' }, [chip, document.createTextNode(value.toUpperCase())]));
      });
      if (swatches.children.length) preview.appendChild(swatches);
      var welcome = h('div', { className: 'welcome' });
      [['en', 'EN'], ['es', 'ES'], ['pt', 'PT']].forEach(function (pair) {
        var text = s.welcome && typeof s.welcome[pair[0]] === 'string' ? s.welcome[pair[0]] : '';
        if (text) welcome.appendChild(h('div', {}, [h('b', { text: pair[1] }), h('span', { text: text })]));
      });
      if (welcome.children.length) preview.appendChild(welcome);
      else preview.appendChild(h('p', { className: 'f-hint', text: 'No welcome message yet.' }));

      var copyBtn = h('button', { className: 'f-link', type: 'button', text: 'Copy link for the administrator' });
      copyBtn.addEventListener('click', copyLink);
      var copyHost = h('div', { 'data-sch-copy': '' });
      var previewCard = h('div', { className: 'card' });
      previewCard.appendChild(S.cardHead('What the public list shows',
        pub ? 'This is the entry in the public school list now.' : 'Not in the list. Publishing shows exactly this.',
        [h('span', { className: 'pill ghost' }, [h('span', { className: 'mono', text: 'v' + s.version })])]));
      previewCard.appendChild(h('div', { className: 'card-body' }, [
        preview,
        h('p', { className: 'f-hint' }, [
          document.createTextNode('The school\u2019s administrator edits crest, colours and welcome in Aria for coaches, under Administration, Settings, Branding. '),
          copyBtn
        ]),
        copyHost
      ]));

      var grid = h('div', { className: 'grid g-main' }, [h('div', { className: 'sch-stack' }, [contract, admins]), previewCard]);
      nodes.push(grid);
      region.show(shell(nodes));
    }

    var flash = readFlash();
    load().then(function () {
      if (flash && model) {
        say(savedCard(flash, 'It starts unpublished. Confirm the contract and publish it from here once the contract is confirmed.'), true);
        S.announce(flash);
      }
    });
  }

  /* ------------------------------------------------------------- the new school */

  function renderNew(content) {
    if (!canWrite()) {
      content.appendChild(h('div', { className: 'stack' }, [
        backLink(),
        viewerCard()
      ]));
      return;
    }

    var requestId = newRequestId();
    var pendingCreate = null;
    var picked = null;
    var sending = false;
    var rows = {};

    function field(id, label, opts) {
      var input = h('input', {
        className: 'f-input', id: id, type: 'text', autocomplete: 'off', spellcheck: 'false',
        maxlength: String(opts.max)
      });
      if (opts.value) input.value = opts.value;
      var count = h('span', { className: 'count', text: opts.optional ? 'optional' : '0/' + opts.max });
      var err = h('div', { className: 'f-err', id: id + 'Err' });
      err.hidden = true;
      var wrap = h('div', { className: opts.full ? 'full' : '' }, [
        h('label', { className: 'f-label', for: id }, [document.createTextNode(label), count]),
        input
      ]);
      if (opts.hint) wrap.appendChild(h('div', { className: 'f-hint', text: opts.hint }));
      wrap.appendChild(err);
      function sync() {
        if (!opts.optional) count.textContent = Array.from(input.value).length + '/' + opts.max;
      }
      input.addEventListener('input', function () { sync(); problem(null); });
      function problem(message, extra) {
        clear(err);
        err.hidden = !message;
        if (message) {
          err.appendChild(h('span', { text: message }));
          if (extra) err.appendChild(extra);
          input.setAttribute('aria-invalid', 'true');
          input.setAttribute('aria-describedby', id + 'Err');
        } else {
          input.removeAttribute('aria-invalid');
          input.removeAttribute('aria-describedby');
        }
      }
      sync();
      return { node: wrap, input: input, problem: problem };
    }

    function colourField(id, label, initial) {
      var swatch = h('i');
      var f = field(id, label, { max: 7, optional: true, value: initial });
      f.node.querySelector('.count').textContent = '';
      var holder = h('div', { className: 'f-color' }, [swatch, f.input]);
      var labelEl = f.node.querySelector('label');
      f.node.insertBefore(holder, labelEl.nextSibling);
      function paintSwatch() {
        var v = normaliseColour(f.input.value);
        if (v) swatch.style.setProperty('--swatch', v); else swatch.style.removeProperty('--swatch');
      }
      f.input.addEventListener('input', paintSwatch);
      paintSwatch();
      f.repaint = paintSwatch;
      return f;
    }

    function normaliseColour(raw) {
      var v = String(raw || '').trim();
      if (/^[0-9a-f]{6}$/i.test(v)) v = '#' + v;
      return HEX.test(v) ? v.toUpperCase() : null;
    }

    rows.name = field('schName', 'Full name', { max: 160, full: true });
    rows.display = field('schDisplay', 'Name in the app', { max: 28, hint: 'What families see in the school list.' });
    rows.city = field('schCity', 'City', { max: 100, optional: true });
    rows.primary = colourField('schPrimary', 'Main colour', DEFAULT_PRIMARY);
    rows.secondary = colourField('schSecondary', 'Second colour', DEFAULT_SECONDARY);

    var finderProblem = h('div', { className: 'f-err full', id: 'schFinderErr' });
    finderProblem.hidden = true;
    var finder = accountFinder({
      className: 'sch-finder full', inputClass: 'f-input', labelClass: 'f-label', hintClass: 'f-hint',
      statusClass: 'f-hint', fieldsClass: 'form-grid', accountLabel: 'Administrator account',
      onChange: function (c) { picked = c; if (c) finderError(null); }
    });
    var finderInput = finder.node.querySelector('input');
    finderInput.addEventListener('input', function () { finderError(null); });

    // Same pairing field() uses, so the focused account input reads its error aloud.
    function finderError(message) {
      finderProblem.hidden = !message;
      finderProblem.textContent = message || '';
      if (message) {
        finderInput.setAttribute('aria-invalid', 'true');
        finderInput.setAttribute('aria-describedby', 'schFinderErr');
      } else {
        finderInput.removeAttribute('aria-invalid');
        finderInput.removeAttribute('aria-describedby');
      }
    }

    var form = h('form', { novalidate: 'novalidate' });
    var grid = h('div', { className: 'form-grid' });
    grid.appendChild(rows.name.node);
    grid.appendChild(rows.display.node);
    grid.appendChild(rows.city.node);
    grid.appendChild(rows.primary.node);
    grid.appendChild(rows.secondary.node);
    grid.appendChild(h('div', { className: 'full f-hint', text: 'Both colours must be readable in light and dark. The administrator can change them, and add the crest and welcome, in Aria for coaches.' }));
    grid.appendChild(h('div', { className: 'full f-sep' }));
    grid.appendChild(h('div', { className: 'full' }, [
      h('div', { className: 'f-section', text: 'Administrator' }),
      h('div', { className: 'f-hint', text: 'Required. They run the school in Aria for coaches.' })
    ]));
    grid.appendChild(finder.node);
    grid.appendChild(finderProblem);

    var banner = h('div', { className: 'sch-gap' });
    var submit = h('button', { className: 'btn btn-primary', type: 'submit', text: 'Create school' });
    var actions = h('div', { className: 'card-actions' }, [
      h('a', { className: 'btn', href: LIST_HREF, text: 'Cancel' }), h('span', { className: 'spacer' }), submit
    ]);
    form.appendChild(h('div', { className: 'card-body' }, [grid]));
    form.appendChild(actions);

    var formCard = h('div', { className: 'card' }, [
      S.cardHead('New school', 'It starts unpublished. Publish it from its page once the contract is confirmed.'),
      form
    ]);

    var similarList = h('div', { className: 'similar' });
    var similarCard = h('div', { className: 'card sch-similar' }, [
      S.cardHead('Already here?', 'Schools whose name contains yours'),
      h('div', { className: 'card-body' }, [
        similarList,
        h('p', { className: 'f-hint', text: 'Coaches can start a school themselves. If it is the same school, open it and publish that one instead of making a second.' })
      ])
    ]);
    similarList.appendChild(h('p', { className: 'f-hint', text: 'Type the full name to see schools that already have it.' }));

    var similarSeq = 0;
    var similarTimer = null;
    function drawSimilar(items) {
      clear(similarList);
      if (!items.length) {
        similarList.appendChild(h('p', { className: 'f-hint', text: 'No school has that name yet.' }));
        return;
      }
      items.forEach(function (item) {
        var s = item.school;
        var sub = [s.city, item.published ? 'published' : 'not published', 'v' + s.version].filter(Boolean).join(' \u00b7 ');
        similarList.appendChild(h('div', { className: 'similar-row' }, [
          h('div', {}, [h('div', { className: 'sch-name', text: s.name }), h('div', { className: 'sch-sub', text: sub })]),
          h('a', { href: detailHref(s.id), text: 'Open' })
        ]));
      });
    }
    rows.name.input.addEventListener('input', function () {
      global.clearTimeout(similarTimer);
      similarTimer = global.setTimeout(function () {
        var q = rows.name.input.value.trim().slice(0, SEARCH_MAX);
        var mine = ++similarSeq;
        if (q.length < 3) {
          clear(similarList);
          similarList.appendChild(h('p', { className: 'f-hint', text: 'Type the full name to see schools that already have it.' }));
          return;
        }
        session.call(SCHOOLS, { query: { q: q, limit: SIMILAR_LIMIT } }).then(function (payload) {
          if (mine !== similarSeq) return;
          var items = payload && Array.isArray(payload.schools) ? payload.schools.filter(function (i) { return i && i.school && schoolId(String(i.school.id)) !== null; }) : [];
          drawSimilar(items);
        }, function () {
          if (mine !== similarSeq) return;
          clear(similarList);
          similarList.appendChild(h('p', { className: 'f-hint', text: 'Could not check for similar names just now.' }));
        });
      }, 400);
    });

    content.appendChild(h('div', { className: 'stack' }, [
      backLink(), banner,
      h('div', { className: 'grid g-main' }, [formCard, similarCard])
    ]));

    function validate() {
      var first = null;
      function bad(f, message) { f.problem(message); if (!first) first = f.input; }
      var name = rows.name.input.value.trim();
      var display = rows.display.input.value.trim();
      var city = rows.city.input.value.trim();
      if (!name || Array.from(name).length > 160 || UNSAFE_NAME.test(name)) {
        bad(rows.name, 'Enter the school\u2019s full name, up to 160 characters, without < or >.');
      } else rows.name.problem(null);
      if (!display || Array.from(display).length > 28 || UNSAFE_NAME.test(display)) {
        bad(rows.display, 'Enter the name families see in the app, up to 28 characters, without < or >.');
      } else rows.display.problem(null);
      if (city && (Array.from(city).length > 100 || UNSAFE_NAME.test(city))) {
        bad(rows.city, 'Keep the city to 100 characters, without < or >.');
      } else rows.city.problem(null);
      var primary = normaliseColour(rows.primary.input.value);
      var secondary = normaliseColour(rows.secondary.input.value);
      if (!primary) bad(rows.primary, 'Use a colour like #2F6AD0.'); else rows.primary.problem(null);
      if (!secondary) bad(rows.secondary, 'Use a colour like #D7263D.'); else rows.secondary.problem(null);
      if (!picked || !picked.userId) {
        finderError('Find the account and choose it. A school needs an administrator.');
        if (!first) first = finderInput;
      }
      if (first) { first.focus(); return null; }
      return {
        requestId: requestId, name: name, displayName: display, city: city || undefined,
        colors: { primary: primary, secondary: secondary },
        welcome: { es: '', en: '', pt: '' },
        administratorUserId: picked.userId,
        published: false
      };
    }

    function showBanner(card) {
      clear(banner);
      if (card) {
        banner.appendChild(card);
        card.focus();
      }
    }

    function lockDetails(locked) {
      Array.prototype.forEach.call(grid.querySelectorAll('input, button'), function (control) {
        control.disabled = locked;
      });
    }

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (sending) return;
      showBanner(null);
      var body = pendingCreate || validate();
      if (!body) return;
      sending = true;
      lockDetails(true);
      submit.disabled = true;
      submit.textContent = 'Creating';
      session.call(SCHOOLS, { method: 'POST', body: body }).then(function (res) {
        var id = res && res.school && schoolId(String(res.school.id));
        if (!id) throw { status: 0, code: 'ops_bad_response' };
        setFlash('School created');
        global.location.assign(detailHref(id));
      }).catch(function (err) {
        sending = false;
        submit.disabled = false;
        if (isUnsure(err)) pendingCreate = body;
        lockDetails(!!pendingCreate);
        submit.textContent = pendingCreate ? 'Retry original request' : 'Create school';
        var c = codeOf(err);
        if (c === 'SCHOOL_SETUP_REQUEST_CONFLICT') {
          showBanner(noticeCard('warn', 'warn', 'This form was already sent with different details',
            'A school may already exist from the first try. Check the list before creating it again.',
            [h('a', { className: 'btn btn-sm', href: LIST_HREF, text: 'Open the list' })]));
          return;
        }
        // A refusal of a replay cannot tell us whether the original request succeeded.
        if (pendingCreate) {
          showBanner(unsureCard('A school may already exist from the first try. Retry the original request or check the list.'));
          return;
        }
        // Before isRefused(): this 403 is about the account, not the operator's session.
        if (c === INELIGIBLE) {
          requestId = newRequestId();
          finder.reset(false);
          finderError(INELIGIBLE_TEXT);
          finder.focus();
          return;
        }
        if (isRefused(err)) { showBanner(refusedCard()); return; }
        requestId = newRequestId();
        if (c === 'SCHOOL_CONTRAST_FAILED') {
          failuresOf(err).forEach(function (f) {
            var target = rows[f.field];
            if (!target) return;
            var t = colourFailureText(f, { primary: body.colors.primary, secondary: body.colors.secondary });
            var use = null;
            if (t.suggested) {
              use = h('button', { className: 'btn btn-sm', type: 'button', text: 'Use ' + t.suggested });
              use.addEventListener('click', function () {
                target.input.value = t.suggested;
                target.repaint();
                target.problem(null);
                target.input.focus();
              });
            }
            target.problem(t.field + ' ' + (t.value || '') + ' ' + t.reason + '.', use);
          });
          var firstBad = document.querySelector('[aria-invalid="true"]');
          if (firstBad) firstBad.focus();
          return;
        }
        if (c === 'SCHOOL_ADMINISTRATOR_NOT_FOUND') {
          finder.reset(false);
          finderError('That account no longer exists. Nobody was set as administrator. Find the account again.');
          finder.focus();
          return;
        }
        showBanner(noticeCard('bad', 'warn', 'That did not go through', 'Nothing was created. Check the details and try again.'));
      });
    });
  }

  /* ------------------------------------------------------------------ the pane */

  S.definePane('schools', function (content) {
    var params = new global.URLSearchParams(global.location.search);
    if (params.has('new')) { renderNew(content); return; }
    if (params.has('school')) {
      var id = schoolId(params.get('school'));
      if (id === null) {
        content.appendChild(h('div', { className: 'stack' }, [backLink(), notAvailable()]));
        return;
      }
      renderDetail(content, id);
      return;
    }
    renderList(content);
  });
})(window);
