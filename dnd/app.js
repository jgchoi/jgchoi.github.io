// D&D player app — Emma DM. Data: dndRooms/{code} in Firebase RTDB.
(function () {
  'use strict';
  var app = document.getElementById('app');
  var lang = localStorage.getItem('dnd-lang') || 'en';
  function t(k) { return (window.DD_I18N[lang] || window.DD_I18N.en)[k] || k; }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  var RACES = ['human', 'elf', 'dwarf', 'halfling'];
  var CLASSES = ['fighter', 'wizard', 'cleric', 'rogue', 'ranger', 'bard'];
  // 5e level-1 basics: hit die, base AC (starting armor), ability priority
  var CLASS_INFO = {
    fighter: { hitDie: 10, ac: 16, prio: ['str', 'con', 'dex', 'wis', 'cha', 'int'] },
    wizard:  { hitDie: 6,  ac: 12, prio: ['int', 'dex', 'con', 'wis', 'cha', 'str'] },
    cleric:  { hitDie: 8,  ac: 16, prio: ['wis', 'con', 'str', 'cha', 'dex', 'int'] },
    rogue:   { hitDie: 8,  ac: 14, prio: ['dex', 'con', 'int', 'cha', 'wis', 'str'] },
    ranger:  { hitDie: 10, ac: 14, prio: ['dex', 'wis', 'con', 'str', 'int', 'cha'] },
    bard:    { hitDie: 8,  ac: 13, prio: ['cha', 'dex', 'con', 'wis', 'int', 'str'] }
  };
  var RACE_BONUS = {
    human:    { str: 1, dex: 1, con: 1, int: 1, wis: 1, cha: 1 },
    elf:      { dex: 2, int: 1 },
    dwarf:    { con: 2, wis: 1 },
    halfling: { dex: 2, cha: 1 }
  };
  var STANDARD_ARRAY = [15, 14, 13, 12, 10, 8];
  var ABILITIES = ['str', 'dex', 'con', 'int', 'wis', 'cha'];

  function buildCharacter(name, race, klass) {
    var info = CLASS_INFO[klass];
    var abilities = {};
    info.prio.forEach(function (ab, i) { abilities[ab] = STANDARD_ARRAY[i]; });
    var bonus = RACE_BONUS[race] || {};
    ABILITIES.forEach(function (ab) { abilities[ab] += (bonus[ab] || 0); });
    var conMod = Math.floor((abilities.con - 10) / 2);
    var maxHp = info.hitDie + conMod;
    return {
      name: name, race: race, class: klass, level: 1,
      hp: maxHp, maxHp: maxHp, ac: info.ac,
      abilities: abilities, inventory: [], conditions: []
    };
  }

  firebase.initializeApp(window.firebaseConfig);
  var auth = firebase.auth();
  var db = firebase.database();
  var uid = null, roomCode = null, roomRef = null, myName = '';
  var state = { meta: null, players: {}, dice: {} };
  var draft = { race: 'human', class: 'fighter' };

  function langBtn() {
    return '<button class="dd-lang" id="langBtn">' + (lang === 'en' ? '한글' : 'English') + '</button>';
  }
  function bindLang() {
    var b = document.getElementById('langBtn');
    if (b) b.onclick = function () {
      lang = lang === 'en' ? 'ko' : 'en';
      localStorage.setItem('dnd-lang', lang);
      render();
    };
  }

  function renderHome(err) {
    var q = new URLSearchParams(location.search).get('room') || '';
    app.innerHTML = langBtn() +
      '<div class="dd-brand">' + t('title') + '</div>' +
      '<div class="dd-sub">' + t('subtitle') + '</div>' +
      '<div class="dd-card">' +
      '<input class="dd-input" id="code" inputmode="numeric" maxlength="4" placeholder="' + t('roomCode') + '" value="' + esc(q) + '">' +
      '<input class="dd-input" id="nick" maxlength="20" placeholder="' + t('nickname') + '">' +
      (err ? '<p style="color:#ff9c8a;margin-bottom:10px">' + esc(err) + '</p>' : '') +
      '<button class="dd-btn" id="joinBtn">' + t('join') + '</button></div>';
    bindLang();
    document.getElementById('joinBtn').onclick = function () {
      var code = document.getElementById('code').value.trim();
      var nick = document.getElementById('nick').value.trim();
      if (!/^\d{4}$/.test(code)) return renderHome(t('enterCode'));
      if (!nick) return renderHome(t('enterNick'));
      joinRoom(code, nick);
    };
  }

  function joinRoom(code, nick) {
    db.ref('dndRooms/' + code + '/meta').once('value').then(function (snap) {
      if (!snap.exists()) return renderHome(t('roomNotFound'));
      roomCode = code;
      myName = nick;
      localStorage.setItem('dnd-session', JSON.stringify({ code: code, nick: nick }));
      roomRef = db.ref('dndRooms/' + code);
      roomRef.child('players/' + uid + '/nick').set(nick);
      listen();
    }).catch(function () { renderHome(t('roomNotFound')); });
  }

  function listen() {
    ['meta', 'players', 'dice'].forEach(function (key) {
      roomRef.child(key).on('value', function (snap) {
        state[key] = snap.val() || (key === 'meta' ? null : {});
        render();
      });
    });
  }

  function me() { return (state.players || {})[uid] || null; }

  function renderCreate() {
    function choices(list, sel, kind) {
      return '<div class="dd-choices">' + list.map(function (x) {
        return '<button class="dd-choice' + (sel === x ? ' sel' : '') + '" data-' + kind + '="' + x + '">' + t(x) + '</button>';
      }).join('') + '</div>';
    }
    app.innerHTML = langBtn() +
      '<div class="dd-brand">' + t('title') + '</div>' +
      '<div class="dd-card"><h3>' + t('createChar') + '</h3>' +
      '<div class="dd-sub">' + esc((me() && me().nick) || myName) + '</div>' +
      '<div class="dd-label">' + t('race') + '</div>' + choices(RACES, draft.race, 'race') +
      '<div class="dd-label">' + t('klass') + '</div>' + choices(CLASSES, draft.class, 'class') +
      '<button class="dd-btn" id="startBtn">' + t('start') + '</button></div>';
    bindLang();
    app.querySelectorAll('[data-race]').forEach(function (b) {
      b.onclick = function () { draft.race = b.getAttribute('data-race'); renderCreate(); };
    });
    app.querySelectorAll('[data-class]').forEach(function (b) {
      b.onclick = function () { draft.class = b.getAttribute('data-class'); renderCreate(); };
    });
    document.getElementById('startBtn').onclick = function () {
      var name = (me() && me().nick) || myName;
      if (!name) return;
      var ch = buildCharacter(name, draft.race, draft.class);
      roomRef.child('players/' + uid + '/nick').set(name);
      roomRef.child('players/' + uid + '/character').set(ch);
      roomRef.child('log').push({ text: name + ' ' + t('joined'), at: Date.now() });
    };
  }

  function hpBar(hp, maxHp) {
    var pct = maxHp ? Math.max(0, Math.min(100, Math.round(hp / maxHp * 100))) : 0;
    return '<div class="dd-hpbar"><i style="width:' + pct + '%"></i></div>';
  }

  // Bilingual lines: English prominent, Korean smaller below.
  // Accepts {en, ko} objects or plain strings (legacy).
  function biHtml(en, ko, bold) {
    var wrap = function (txt, cls) {
      var inner = esc(txt);
      if (bold) inner = '<b>' + inner + '</b>';
      return '<div class="' + cls + '">' + inner + '</div>';
    };
    var out = '';
    if (en) out += wrap(en, 'dd-bi-en');
    if (ko && ko !== en) out += wrap(ko, 'dd-bi-ko');
    return out;
  }
  // Dice only when Emma asks: meta.diceRequest {pid|'all', die, reasonEn, reasonKo, at}
  function pendingDiceRequest() {
    var req = (state.meta || {}).diceRequest;
    if (!req || !req.die) return null;
    if (req.pid && req.pid !== 'all' && req.pid !== uid) return null;
    var done = [];
    try { done = JSON.parse(localStorage.getItem('dnd-rolled-' + roomCode) || '[]'); } catch (e) {}
    if (done.indexOf(req.at) >= 0) return null;
    // Also treat an existing dice entry for this request as done (other device).
    var already = Object.keys(state.dice || {}).some(function (id) {
      var d = state.dice[id];
      return d.pid === uid && d.requestAt === req.at;
    });
    return already ? null : req;
  }
  function rollRequested(req) {
    var result = 1 + Math.floor(Math.random() * req.die);
    roomRef.child('dice').push({ pid: uid, die: req.die, result: result,
      requestAt: req.at, at: Date.now() });
    var key = 'dnd-rolled-' + roomCode, done = [];
    try { done = JSON.parse(localStorage.getItem(key) || '[]'); } catch (e) {}
    done.push(req.at);
    localStorage.setItem(key, JSON.stringify(done.slice(-20)));
    render();
  }

  // Confirmation overlay lives on document.body so realtime re-renders
  // of the game screen cannot wipe it while it is open.
  function showLeaveConfirm() {
    if (document.getElementById('leaveConfirm')) return;
    var back = document.createElement('div');
    back.className = 'dd-confirm-back';
    back.id = 'leaveConfirm';
    back.innerHTML = '<div class="dd-confirm" role="alertdialog" aria-modal="true">' +
      '<p>' + t('leaveConfirm') + '</p>' +
      '<div class="dd-confirm-row">' +
      '<button class="dd-confirm-cancel" id="leaveCancel">' + t('cancel') + '</button>' +
      '<button class="dd-confirm-yes" id="leaveYes">' + t('leave') + '</button>' +
      '</div></div>';
    document.body.appendChild(back);
    function close() { back.remove(); }
    back.onclick = function (e) { if (e.target === back) close(); };
    document.getElementById('leaveCancel').onclick = close;
    document.getElementById('leaveYes').onclick = function () {
      localStorage.removeItem('dnd-session');
      location.href = location.pathname;
    };
  }

  function renderGame() {
    var m = me(), ch = m.character, meta = state.meta || {};
    var turn = meta.turn || null;
    var prev = document.getElementById('declareInput');
    var prevVal = prev ? prev.value : '';
    var html = '<div class="dd-game">';
    // Top bar: name, HP, turn, language
    html += '<div class="dd-topbar"><div class="dd-me"><b>' + esc(ch.name) + '</b>' +
      '<span>' + t('hp') + ' ' + ch.hp + '/' + ch.maxHp + ' · ' + t('ac') + ' ' + ch.ac + '</span></div>' +
      (turn ? '<div class="dd-turnchip' + (turn === uid ? ' mine' : '') + '">' +
        (turn === uid ? t('yourTurn') : t('turnOf') + ': ' + esc(nameOf(turn))) + '</div>' : '') +
      langBtn() + '</div>' + hpBar(ch.hp, ch.maxHp);
    html += '<div class="dd-halves">';
    // Character top half
    html += '<div class="dd-card dd-char"><div class="dd-charhead"><h3>' + esc(ch.name) + ' · ' + t(ch.race) + ' ' +
      t(ch.class) + ' · ' + t('level') + ' ' + ch.level + '</h3>' +
      '<button class="dd-leave" id="leaveBtn">' + t('leave') + '</button></div>' +
      '<div class="dd-stats">' + ABILITIES.map(function (ab) {
        var v = (ch.abilities || {})[ab] || 10;
        var mod = Math.floor((v - 10) / 2);
        return '<div class="dd-stat"><b>' + v + '</b><span>' + t(ab) + ' (' +
          (mod >= 0 ? '+' : '') + mod + ')</span></div>';
      }).join('') + '</div>' +
      '<div class="dd-charline">' + t('inventory') + ': ' +
      esc((ch.inventory || []).join(', ') || t('none')) + ' · ' + t('conditions') + ': ' +
      esc((ch.conditions || []).join(', ') || t('none')) + '</div></div>';
    // Party always visible
    html += '<div class="dd-card dd-partycard"><h3>' + t('party') + '</h3><div class="dd-party">' +
      Object.keys(state.players).map(function (pid) {
        var p = state.players[pid], c = p.character;
        if (!c) return '<div class="dd-member"><span>' + esc(p.nick || '') + '</span><span>…</span></div>';
        return '<div class="dd-member' + (turn === pid ? ' turn' : '') + '">' +
          '<span>' + esc(c.name) + ' (' + t(c.class) + ')</span>' +
          '<span class="hp">' + t('hp') + ' ' + c.hp + '/' + c.maxHp + '</span></div>';
      }).join('') + '</div></div></div>';
    // Dice roll bar only when Emma requests a roll
    var req = pendingDiceRequest();
    if (req) {
      html += '<div class="dd-rollbar"><div class="dd-roll-reason">' +
        biHtml(req.reasonEn || t('rollNow'), req.reasonKo || '') + '</div>' +
        '<button class="dd-rollbtn" id="rollBtn">d' + req.die + ' ' + t('roll') + '</button></div>';
    }
    // Declare row always visible
    html += '<div class="dd-declare"><div class="dd-row">' +
      '<input class="dd-input" id="declareInput" maxlength="300" placeholder="' + t('declarePh') + '">' +
      '<button id="sendBtn">' + t('send') + '</button></div></div>';
    html += '</div>';
    app.innerHTML = html;
    bindLang();
    var input = document.getElementById('declareInput');
    if (prevVal) input.value = prevVal;
    document.getElementById('sendBtn').onclick = sendDeclaration;
    input.onkeydown = function (e) { if (e.key === 'Enter') sendDeclaration(); };
    var rollBtn = document.getElementById('rollBtn');
    if (rollBtn) rollBtn.onclick = function () { rollRequested(req); };
    document.getElementById('leaveBtn').onclick = showLeaveConfirm;
  }

  function nameOf(pid) {
    var p = (state.players || {})[pid] || {};
    return (p.character && p.character.name) || p.nick || '?';
  }
  // Space actions are not publicly callable from a web page today (no public
  // link / HTTP endpoint for emma-dm-maseuteo). If an endpoint is provided,
  // set window.DD_SPACE_ACTION_URL and
  // these calls start working without further code changes. Until then the
  // master dashboard's own auto-respond loop drives progress.
  function invokeSpaceAction(action, args) {
    var url = window.DD_SPACE_ACTION_URL || '';
    if (!url) return Promise.resolve(null);
    return fetch(url, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ slug: 'emma-dm-maseuteo', action: action, args: args })
    }).then(function (r) { return r.json(); })
      .then(function (d) { return (d && d.data) || d; })
      .catch(function () { return null; });
  }
  function sendDeclaration() {
    var input = document.getElementById('declareInput');
    var text = input.value.trim();
    if (!text) return;
    input.value = '';
    roomRef.child('declarations').push({ pid: uid, text: text, at: Date.now() })
      .then(function () { invokeSpaceAction('dmautorespond', { code: roomCode }); });
  }
  function render() {
    if (!uid) return;
    if (!roomCode) return renderHome();
    var m = me();
    if (!m || !m.character) return renderCreate();
    renderGame();
  }

  auth.signInAnonymously().then(function (cred) {
    uid = cred.user.uid;
    var saved = null;
    try { saved = JSON.parse(localStorage.getItem('dnd-session') || 'null'); } catch (e) {}
    var q = new URLSearchParams(location.search).get('room');
    if (saved && saved.code && (!q || q === saved.code)) joinRoom(saved.code, saved.nick);
    else renderHome();
  }).catch(function () { renderHome(); });
})();
