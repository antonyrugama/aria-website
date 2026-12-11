/* The pane registry: the one place that knows what a pane is called, what
   question it owns, which filters are real for it, which roles may open it,
   and which delivery wave builds it.

   This used to live inside assets/shell.js. It moved out when the v2 shell
   arrived: a pane page boots one pane shell, more than one exists here, and
   a second copy of this table is the one way a pane page could start
   disagreeing with the rail about its own name, its own question, or which
   roles may open it. Whichever pane shell a page boots reads this file; no
   shell declares a pane. How many there are, and which panes are on which,
   are deliberately not written: a population not written cannot go stale.

   Loaded before whichever shell a page uses. A page that loads a shell and not
   this file throws at boot rather than rendering a shell with no panes in it;
   scripts/ops-shell-pane-v2.test.mjs asserts the pairing across every page in
   ops/ so that a missing tag is caught here rather than in production.

   Public surface: window.OpsPaneRegistry = { PANES, GROUPS, DESTINATIONS,
   panesOf, WAVES, RANGES, SCOPES, ENVS, maskContactDetails }. Everything on it
   is read-only by convention; nothing mutates it. */
(function (global) {
  'use strict';

  /* wave       which delivery slice builds the pane's contents
     scope      the All / Mobile / Coaches Web control applies
     scopeNote  shown in the filter bar where the absence needs explaining
     range      false, or the list of ranges this pane offers
     env        the production / staging control applies
     filterNote shown in the filter bar for a control a built pane cannot yet
                honour, so the absence is stated rather than faked
     roles      roles allowed to open the pane at all, omitted means everyone
     destination the one of five places this pane lives under: today, growth,
                health, money or ai, or null for a pane the navigation does not
                carry (the users lookup is reached from the header search and
                Settings from the avatar menu). The rail and the phone bar draw
                the five; a pane page highlights its destination and lists its
                siblings in a row under the title. assets/aria.js declares the
                five itself and this file cannot edit it, so
                scripts/ops-shell-pane-v2.test.mjs checks every value here
                against what aria.js drew, and the pair cannot drift.
     datedHead  the pane writes its own line under the title (a date and when
                it last read) instead of the one-line question the others show
     plainHead  the title stands alone: no line under it at all. The question
                stays here for the places that print it, such as the card a
                pane that is not built yet draws and the tour
     subnav     false on a destination's home that links to its other pages from
                its own cards, so no row of siblings is drawn above them. The
                destination's other pages still draw the row, home first
     legacy     { to, carry }: this pane's file used to be another pane's, so a
                link to it that carries one of the `carry` parameters was made
                for the pane named in `to`. The shell hands it on, parameters
                included, before it asks for a session or draws anything, so
                the old link keeps the window it was written for instead of
                landing on a page that has no such control
     scopeInPane the pane draws the App control itself, inside its own form, so
                the shell draws no App segment for it. The shell still does
                everything else `scope` means: it reads the querystring, writes
                a change back, carries the selection on links to the pane, and
                fires ops:filters. Where the control is drawn is the pane's
                business; whether a deep link or a hand-off from another pane
                keeps its App selection is not.
     heading    the title drawn in the top bar, where it is not the label. The
                three Aria AI pages share one title and are told apart by the
                row of tabs under it, which wears the labels
     headIcon   an icon drawn beside that title

     A pane that has been built declares only the filters its own reads can act
     on. A control that changes nothing is worse than no control: picking
     Staging and being left looking at production, with the selection sitting
     in the bar as though it had been applied, is the failure mode that matters
     here. The same goes for one value inside a list: a window whose only
     outcome is a refusal card is an option in name only, which is why no pane
     below offers 'custom' even though RANGES still names it.

     Where a filter is in the approved design but nothing can carry it yet,
     filterNote says so where the control would have been.

     scripts/ops-registry-filters.test.mjs holds this to the panes themselves.
     It boots every pane that declares a filter, once per value the registry
     offers, and reads back the call the pane made, so a filter declared here
     that never reaches a read, and a value whose only answer is a refusal,
     both turn it red. Declaring one is therefore a claim about behaviour
     rather than a line in a table. That file's own header states what it does
     not cover and where uncovered claims are held instead; this comment does
     not repeat it, because a copy of a coverage map goes stale the day the
     map moves and nothing turns red when it does. */
  var WAVES = {
    W2: 'Operate panes',
    W3: 'Understand panes',
    W4: 'Ship and support panes',
    W5: 'Settings pane'
  };

  var RANGES = {
    '24h': 'Last 24 hours',
    '7d': 'Last 7 days',
    '14d': 'Last 14 days',
    '30d': 'Last 30 days',
    '90d': 'Last 90 days',
    'month': 'This month',
    'last-month': 'Last month',
    '3m': 'Last 3 months',
    '12m': 'Last 12 months',
    'open': 'Open now',
    'custom': 'Custom'
  };

  var PANES = {
    overview: {
      file: 'index.html', icon: 'overview', label: 'Today', group: 'Right now',
      destination: 'today', datedHead: true,
      question: 'Is anything urgent, and are people using it?',
      /* Everything Today draws is the state of things right now, across every
         app, in production. None of the three controls can be carried into the
         read that answers it, and a page that says so in a banner is a page
         with something to apologise for: there is no control, so there is no
         note either. */
      wave: 'W2', scope: false, range: false, env: false
    },
    jobs: {
      file: 'jobs-live.html', icon: 'live', label: 'Happening now', group: 'Right now',
      destination: 'health',
      question: 'What is Aria working on, and is anything stuck?',
      /* The pane now reads GET /api/ops/jobs, and none of the three controls
         survives the change either. The job lifecycle record is keyed by job
         type rather than by app, so no app narrows it; it is written by
         production workers only, so an environment control has one answer; and
         a range control would contradict the page, which is the present tense
         and always covers exactly now. A control that cannot reach the read
         behind it says the narrowing is available when it is not, which is the
         same defect as a button with no route. The note below is what is
         actually true about them. */
      wave: 'W2', scope: false, range: false, env: false,
      filterNote: 'The job lifecycle record is kept per job type and is written by production ' +
        'workers only, so there is no app or environment filter'
    },
    history: {
      file: 'run-history.html', icon: 'history', label: 'What happened', group: 'Right now',
      destination: 'health',
      question: 'Why did this fail, and is it happening to other people?',
      /* The window is real: the route counts and lists over it, and every
         figure on the pane is labelled with it. The app and environment
         controls were not, for the same two reasons as Happening now above.
         Custom is gone from the window list for the reason it is absent from
         the two panes below: this bar carries a range name and nothing else,
         so a custom window has no start and no end, and the only outcome it
         could reach was a refusal card. A value whose one answer is a refusal
         is an option in name only. */
      wave: 'W2', scope: false, range: ['24h', '7d', '30d'], rangeDefault: '7d', env: false,
      /* Reworded when the pane stopped drawing the alerting record and started
         drawing the runs. The old note described a filter set that is still
         absent for a different reason: the run record carries no client app
         and no environment, so there is nothing an app control could narrow.
         Request type and outcome are on the pane itself, built from what the
         window actually holds. Stadiora/Aria#5563. */
      filterNote: 'The run record carries no app or environment, so request type and ' +
        'outcome are the narrowings — both are on the pane'
    },
    alerts: {
      file: 'alerts.html', icon: 'pulse', label: 'Health', group: 'Right now',
      destination: 'health', datedHead: true, subnav: false,
      /* Until Health took this file, alerts.html was Problems, and the window
         was the one thing a link to it could say: ?range=open, 7d or 30d. Those
         links are in bookmarks, chat and old alert messages, and Health draws
         nothing a window could narrow, so a link that still names one goes to
         Problems with it. A bare alerts.html is Health. */
      legacy: { to: 'problems', carry: ['range'] },
      question: 'Is anything wrong, and is Aria keeping up?',
      /* Health reads the present and the last day, and nothing it draws can be
         narrowed: the window is part of each figure's name. So no control, and
         so no note about one. The deeper pages below carry their own windows.
         No row of sibling pages either: the cards link to them, and each of
         them has the row back. */
      wave: 'W2', scope: false, range: false, env: false
    },
    problems: {
      file: 'problems.html', icon: 'alerts', label: 'Problems', group: 'Right now',
      destination: 'health', plainHead: true,
      question: 'What needs a person right now, and who is on it?',
      /* The window is real: it is applied to the problems that were read, and
         the count line under the list says so. The environment is not, because
         a problem carries no environment to filter on. */
      wave: 'W2', scope: false, range: ['open', '7d', '30d'], env: false,
      filterNote: 'Problems are production only, so there is no environment filter'
    },
    wearables: {
      file: 'wearables.html', icon: 'wearables', label: 'Wearable sync', group: 'Right now',
      destination: 'health',
      question: 'Is wearable data arriving, and which provider is failing?',
      /* A sync run carries the app that sent it, or none when the server
         started it, and never Mobile or Coaches Web, so the registry's App
         control has nothing to narrow. The pane draws its own App and Window
         controls instead, over the one answer it reads. The ledger is written
         by production only. Stadiora/Aria#12704. */
      wave: 'W2', scope: false, range: false, env: false,
      filterNote: 'Sync runs are production only; App and Window are the pane\'s own controls'
    },
    analytics: {
      file: 'analytics.html', icon: 'analytics', label: 'Growth', group: 'How we are doing',
      destination: 'growth', datedHead: true,
      question: 'Who is using the app, and is that growing?',
      /* Growth draws one week of production, across both apps, and says which
         week. None of the three controls can honestly move it: the people and
         the daily lines are the last seven whole UTC days, the comings back are
         whole signup weeks over the last thirty, and the figure at the top is
         the platform's own distinct count. A bar that offers a window the page
         then ignores is the failure this registry exists to prevent, so the bar
         is absent. Every control the old People and usage page had is on Usage
         detail, which this page links to. */
      wave: 'W3', scope: false, range: false, env: false
    },
    spend: {
      file: 'spend.html', icon: 'spend', label: 'Money', group: 'How we are doing',
      destination: 'money', datedHead: true,
      question: 'What are we paying for, and how does it compare with last month?',
      /* No control from the shell's bar applies, and none is drawn. Cloud spend
         is billed per piece of infrastructure, so there is no app scope to
         offer; the bill is one production figure, so there is no environment;
         and the window is a month, which the shell's range names cannot say.
         The pane draws its own month picker in the shared bar instead, and
         offers exactly the four windows the cost route answers (this month,
         last month, 3 months, 12 months). Custom is not among them because
         that route refuses it (ops_cost_range_unsupported) rather than
         inventing bounds. */
      wave: 'W3', scope: false, range: false, env: false
    },
    commissions: {
      file: 'commissions.html', icon: 'spend', label: 'Coach commissions', group: 'How we are doing',
      destination: 'money',
      question: 'Which coach commissions are waiting for a decision, and what has been decided?',
      /* The month, the tab and the audit filters are this pane's own controls,
         drawn in the shared bar: none of the shell's App, range or environment
         controls reaches the commissions reads. Every role can read; only the
         Owner and Operator decide, and only the Owner publishes an agreement. */
      wave: 'W3', scope: false, range: false, env: false
    },
    delivery: {
      file: 'delivery.html', icon: 'spark', label: 'Delivery', group: 'How we are doing',
      destination: 'ai', datedHead: true, heading: 'Aria AI', headIcon: 'spark',
      question: 'Is Aria getting its work done, and what does it cost?',
      /* Everything here is the last day, the last week and this month of
         what Aria ran, across every app, in production. None of the three
         controls reaches the reads that answer it, so there is no control and
         no note about one. */
      wave: 'W3', scope: false, range: false, env: false
    },
    review: {
      file: 'review.html', icon: 'person', label: 'Human review', group: 'How we are doing',
      destination: 'ai', heading: 'Aria AI', headIcon: 'spark', plainHead: true,
      question: 'Which answers need a person to rate them or settle a disagreement?',
      wave: 'W3', scope: false, range: false, env: false, roles: ['owner', 'operator', 'viewer']
    },
    evals: {
      file: 'evaluations.html', icon: 'eval', label: 'More', group: 'How we are doing',
      destination: 'ai', heading: 'Aria AI', headIcon: 'spark',
      question: 'Where do I run scenarios, and check datasets and evidence?',
      wave: 'W3', scope: false, range: false, env: false, roles: ['owner', 'operator', 'viewer']
    },
    releases: {
      file: 'releases.html', icon: 'release', label: 'App releases', group: 'Apps and people',
      destination: 'growth',
      question: 'Which app version is where, and is the newest one healthy?',
      /* No range. Every figure on this pane is the current state of a store
         track: ops_release_snapshots is upserted per track, so it holds what is
         on that track now and no history to window. The read API accepts and
         echoes a range, but not one field in the response varies by it, so a
         range control here would move, repaint identically, and imply a filter
         that does not exist. That is the failure this registry exists to
         prevent, so the control is removed rather than labelled. */
      wave: 'W4', scope: false, range: false, env: false,
      filterNote: 'Store tracks are current state, so there is no window to choose'
    },
    usage: {
      file: 'usage.html', icon: 'analytics', label: 'Usage detail', group: 'How we are doing',
      destination: 'growth',
      question: 'What does usage look like in a window I choose, for one app?',
      /* Custom is deliberately not offered, for the same reason as Cloud costs
         below and one that bites harder here. This bar carries a range name and
         nothing else, so a custom window reaches the usage API with no start and
         no end. That route does not refuse it: it answers over the widest window
         retention allows. Left in the list it would draw confident figures for a
         window the operator never chose, with nothing on screen saying so, which
         is worse than the cost pane's honest failure card. It comes back when
         this bar grows date controls to fill it. */
      wave: 'W3', scope: true, range: ['7d', '14d', '30d', '90d'], rangeDefault: '30d', env: true
    },
    schools: {
      file: 'schools.html', icon: 'users', label: 'Schools', group: 'Apps and people',
      destination: 'growth',
      question: 'Which schools are live in the app, and who runs each one?',
      wave: 'W4', scope: false, range: false, env: false
    },
    users: {
      file: 'users.html', icon: 'users', label: 'Look up a user', group: 'Apps and people',
      destination: null, datedHead: true,
      question: 'What is going on with this one account?',
      wave: 'W4', scope: true, scopeInPane: true, range: false, env: false
    },
    settings: {
      file: 'settings.html', icon: 'settings', label: 'Settings', group: 'Apps and people',
      destination: null,
      question: 'Who can get in, what do we keep, and for how long?',
      wave: 'W5', scope: false, range: false, env: false, roles: ['owner']
    }
  };

  var GROUPS = ['Right now', 'How we are doing', 'Apps and people'];

  /* The five places the navigation offers, in order. `home` is the pane a
     destination opens on, and a destination's other panes follow it in the
     order PANES declares them. */
  var DESTINATIONS = [
    { id: 'today',  label: 'Today',   home: 'overview' },
    { id: 'growth', label: 'Growth',  home: 'analytics' },
    { id: 'health', label: 'Health',  home: 'alerts' },
    { id: 'money',  label: 'Money',   home: 'spend' },
    { id: 'ai',     label: 'Aria AI', home: 'delivery' }
  ];

  /* The panes under one destination, home first. A destination with a single
     pane has nothing to list. */
  function panesOf(destinationId) {
    var home = null;
    DESTINATIONS.forEach(function (d) { if (d.id === destinationId) home = d.home; });
    var ids = Object.keys(PANES).filter(function (id) {
      return PANES[id].destination === destinationId && id !== home;
    });
    return home ? [home].concat(ids) : ids;
  }

  var SCOPES = [
    { v: 'all', l: 'All' },
    { v: 'mobile', l: 'Mobile' },
    { v: 'coaches', l: 'Coaches Web' }
  ];

  var ENVS = [
    { v: 'production', l: 'Production' },
    { v: 'staging', l: 'Staging' }
  ];

  /* Anything that looks like a contact detail, replaced before it reaches the
     DOM. The replacement names the kind of thing it hid, because an operator
     reading a sentence with a hole in it needs to know a hole is what they are
     looking at. */
  var CONTACT_DETAIL = /[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+/g;

  function maskContactDetails(text) {
    if (typeof text !== 'string' || !text) return '';
    return text.replace(CONTACT_DETAIL, '[hidden contact detail]');
  }

  global.OpsPaneRegistry = {
    PANES: PANES,
    GROUPS: GROUPS,
    DESTINATIONS: DESTINATIONS,
    panesOf: panesOf,
    WAVES: WAVES,
    RANGES: RANGES,
    SCOPES: SCOPES,
    ENVS: ENVS,
    maskContactDetails: maskContactDetails
  };
})(window);
