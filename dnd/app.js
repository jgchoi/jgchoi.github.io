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
  var uid = null, roomCode = null, roomRef = null;
  var state = { meta: null, players: {}, narration: null, declarations: {}, dice: {}, log: {} };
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
      localStorage.setItem('dnd-session', JSON.stringify({ code: code, nick: nick }));
      roomRef = db.ref('dndRooms/' + code);
      roomRef.child('players/' + uid + '/nick').set(nick);
      listen();
    }).catch(function () { renderHome(t('roomNotFound')); });
  }

  function listen() {
    ['meta', 'players', 'narration', 'declarations', 'dice', 'log'].forEach(function (key) {
      roomRef.child(key).on('value', function (snap) {
        state[key] = snap.val() || (key === 'meta' || key === 'narration' ? null : {});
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
      '<input class="dd-input" id="cname" maxlength="24" placeholder="' + t('charName') + '">' +
      '<div class="dd-label">' + t('race') + '</div>' + choices(RACES, draft.race, 'race') +
      '<div class="dd-label">' + t('klass') + '</div>' + choices(CLASSES, draft.class, 'class') +
      '<button class="dd-btn" id="startBtn">' + t('start') + '</button></div>';
    bindLang();
    app.querySelectorAll('[data-race]').forEach(function (b) {
      b.onclick = function () { draft.race = b.getAttribute('data-race'); keepName(); renderCreate(); restoreName(); };
    });
    app.querySelectorAll('[data-class]').forEach(function (b) {
      b.onclick = function () { draft.class = b.getAttribute('data-class'); keepName(); renderCreate(); restoreName(); };
    });
    var saved = '';
    function keepName() { saved = document.getElementById('cname').value; }
    function restoreName() { document.getElementById('cname').value = saved; }
    document.getElementById('startBtn').onclick = function () {
      var name = document.getElementById('cname').value.trim();
      if (!name) { document.getElementById('cname').focus(); return; }
      var ch = buildCharacter(name, draft.race, draft.class);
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
  function narrLines(n) {
    if (!n) return '';
    if (typeof n === 'string') return biHtml(n, '');
    return biHtml(n.en || n.text || '', n.ko || '');
  }

  var openPanel = null; // sheet | party | dice | history | null
  function panelHtml(ch) {
    if (!openPanel) return '';
    var inner = '';
    if (openPanel === 'sheet') {
      inner = '<h3>' + esc(ch.name) + ' · ' + t(ch.race) + ' ' + t(ch.class) + ' · ' + t('level') + ' ' + ch.level + '</h3>' +
        '<div class="dd-stats">' + ABILITIES.map(function (ab) {
          var v = (ch.abilities || {})[ab] || 10;
          var mod = Math.floor((v - 10) / 2);
          return '<div class="dd-stat"><b>' + v + '</b><span>' + t(ab) + ' (' + (mod >= 0 ? '+' : '') + mod + ')</span></div>';
        }).join('') + '</div>' +
        '<div class="dd-label" style="margin-top:12px">' + t('inventory') + ': ' + esc((ch.inventory || []).join(', ') || t('none')) + '</div>' +
        '<div class="dd-label">' + t('conditions') + ': ' + esc((ch.conditions || []).join(', ') || t('none')) + '</div>' +
        '<button class="dd-btn ghost" id="leaveBtn" style="margin-top:12px">' + t('leave') + '</button>';
    } else if (openPanel === 'party') {
      inner = '<h3>' + t('party') + '</h3><div class="dd-party">' +
        Object.keys(state.players).map(function (pid) {
          var p = state.players[pid], c = p.character;
          if (!c) return '<div class="dd-member"><span>' + esc(p.nick || '') + '</span><span>…</span></div>';
          return '<div class="dd-member"><span>' + esc(c.name) + ' (' + t(c.class) + ')</span>' +
            '<span class="hp">' + t('hp') + ' ' + c.hp + '/' + c.maxHp + '</span></div>';
        }).join('') + '</div>';
    } else if (openPanel === 'dice') {
      inner = '<h3>' + t('dice') + '</h3><div class="dd-dice">' +
        [4, 6, 8, 10, 12, 20, 100].map(function (d) {
          return '<button class="dd-die" data-die="' + d + '">d' + d + '</button>';
        }).join('') + '</div>';
    } else if (openPanel === 'history') {
      var entries = [];
      Object.keys(state.declarations || {}).forEach(function (id) {
        var d = state.declarations[id];
        entries.push({ at: d.at || 0, html: '<span class="who">' + esc(nameOf(d.pid)) + '</span> ' + esc(d.text) });
      });
      Object.keys(state.dice || {}).forEach(function (id) {
        var d = state.dice[id];
        entries.push({ at: d.at || 0, html: '<span class="who">' + esc(nameOf(d.pid)) + '</span> d' + d.die + ' → <b>' + d.result + '</b>' });
      });
      Object.keys(state.log || {}).forEach(function (id) {
        var l = state.log[id];
        entries.push({ at: l.at || 0, html: esc(l.text) });
      });
      entries.sort(function (a, b) { return a.at - b.at; });
      inner = '<h3>' + t('history') + '</h3><div class="dd-log" id="logBox">' +
        entries.slice(-50).map(function (e) { return '<div>' + e.html + '</div>'; }).join('') + '</div>';
    }
    return '<div class="dd-sheet-backdrop" id="sheetBackdrop"><div class="dd-sheet" id="sheetBox">' +
      '<button class="dd-sheet-x" id="sheetX">×</button>' + inner + '</div></div>';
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
    // Scene + narration (fills remaining space, internal scroll only if long)
    html += '<div class="dd-stage">';
    if (meta.scene) {
      var sc = meta.scene;
      html += biHtml(sc.titleEn || sc.title || '', sc.titleKo || '', true) +
        biHtml(sc.descEn || sc.description || '', sc.descKo || '');
    } else html += '<div class="dd-narr">' + t('waitingScene') + '</div>';
    var narr = narrLines(state.narration);
    if (narr) html += '<div class="dd-narrbox"><div class="dd-narr-label">' + t('narration') + '</div>' + narr + '</div>';
    html += '</div>';
    // Panel buttons
    html += '<div class="dd-tabs">' +
      [['sheet', t('sheet')], ['party', t('party')], ['dice', t('dice')], ['history', t('history')]].map(function (x) {
        return '<button class="dd-tab" data-panel="' + x[0] + '">' + x[1] + '</button>';
      }).join('') + '</div>';
    // Declare row always visible
    html += '<div class="dd-declare"><div class="dd-row">' +
      '<button class="mic" id="micBtn">' + t('speak') + '</button>' +
      '<input class="dd-input" id="declareInput" maxlength="300" placeholder="' + t('declarePh') + '">' +
      '<button id="sendBtn">' + t('send') + '</button></div>' +
      '<p id="voiceMsg" class="dd-voicemsg"></p></div>';
    html += '</div>' + panelHtml(ch);
    app.innerHTML = html;
    bindLang();
    var input = document.getElementById('declareInput');
    if (prevVal) input.value = prevVal;
    document.getElementById('sendBtn').onclick = sendDeclaration;
    input.onkeydown = function (e) { if (e.key === 'Enter') sendDeclaration(); };
    document.getElementById('micBtn').onclick = startVoice;
    app.querySelectorAll('[data-panel]').forEach(function (b) {
      b.onclick = function () { openPanel = b.getAttribute('data-panel'); render(); };
    });
    var x = document.getElementById('sheetX');
    if (x) x.onclick = function () { openPanel = null; render(); };
    var bd = document.getElementById('sheetBackdrop');
    if (bd) bd.onclick = function (e) { if (e.target === bd) { openPanel = null; render(); } };
    var logBox = document.getElementById('logBox');
    if (logBox) logBox.scrollTop = logBox.scrollHeight;
    app.querySelectorAll('[data-die]').forEach(function (b) {
      b.onclick = function () {
        var die = parseInt(b.getAttribute('data-die'), 10);
        var result = 1 + Math.floor(Math.random() * die);
        roomRef.child('dice').push({ pid: uid, die: die, result: result, at: Date.now() });
        openPanel = null;
      };
    });
    var leave = document.getElementById('leaveBtn');
    if (leave) leave.onclick = function () {
      localStorage.removeItem('dnd-session');
      location.href = location.pathname;
    };
  }

  function nameOf(pid) {
    var p = (state.players || {})[pid] || {};
    return (p.character && p.character.name) || p.nick || '?';
  }
  // Space actions are not publicly callable from a web page today (no public
  // link / HTTP endpoint for emma-dm-maseuteo). If an endpoint is provided,
  // set window.DD_SPACE_ACTION_URL (and optionally DD_TRANSCRIBE_URL) and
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
  var recorder = null, recChunks = [];
  function voiceMsg(txt) {
    var el = document.getElementById('voiceMsg');
    if (el) el.textContent = txt || '';
  }
  function startVoice() {
    var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (SR) {
      var rec = new SR();
      rec.lang = lang === 'ko' ? 'ko-KR' : 'en-US';
      rec.interimResults = false;
      voiceMsg(t('listening'));
      rec.onresult = function (e) {
        document.getElementById('declareInput').value = e.results[0][0].transcript;
        voiceMsg('');
      };
      rec.onerror = function () { recordVoice(); };
      rec.onend = function () { if (document.getElementById('voiceMsg') &&
        document.getElementById('voiceMsg').textContent === t('listening')) voiceMsg(''); };
      try { rec.start(); return; } catch (e) { /* fall through to recording */ }
    }
    recordVoice();
  }
  // iOS Safari has no SpeechRecognition: record with MediaRecorder and send
  // the audio to the transcription endpoint (master Space transcribe action).
  function recordVoice() {
    var btn = document.getElementById('micBtn');
    if (recorder && recorder.state === 'recording') { recorder.stop(); return; }
    if (!navigator.mediaDevices || !window.MediaRecorder) { voiceMsg(t('voiceUnsupported')); return; }
    navigator.mediaDevices.getUserMedia({ audio: true }).then(function (stream) {
      recChunks = [];
      recorder = new MediaRecorder(stream);
      recorder.ondataavailable = function (e) { if (e.data.size) recChunks.push(e.data); };
      recorder.onstop = function () {
        stream.getTracks().forEach(function (tr) { tr.stop(); });
        if (btn) btn.textContent = t('speak');
        transcribe(new Blob(recChunks, { type: recorder.mimeType || 'audio/mp4' }));
      };
      recorder.start();
      if (btn) btn.textContent = t('stop');
      voiceMsg(t('tapStop'));
    }).catch(function () { voiceMsg(t('micDenied')); });
  }
  function transcribe(blob) {
    if (!window.DD_TRANSCRIBE_URL && !window.DD_SPACE_ACTION_URL) {
      voiceMsg(t('voiceNoServer')); return;
    }
    voiceMsg(t('transcribing'));
    var reader = new FileReader();
    reader.onload = function () {
      var args = { audioBase64: String(reader.result).split(',')[1],
        mimeType: blob.type || 'audio/mp4', language: lang };
      var p = window.DD_TRANSCRIBE_URL
        ? fetch(window.DD_TRANSCRIBE_URL, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(args)
          }).then(function (r) { return r.json(); })
            .then(function (d) { return (d && d.data) || d; })
        : invokeSpaceAction('transcribe', args);
      p.then(function (d) {
        var text = d && (d.text || d.transcript);
        if (text) { document.getElementById('declareInput').value = text; voiceMsg(''); }
        else voiceMsg(t('voiceNoServer'));
      }).catch(function () { voiceMsg(t('voiceNoServer')); });
    };
    reader.readAsDataURL(blob);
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
