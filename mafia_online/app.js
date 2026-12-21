// Mafia - main app. Host phone adjudicates; players act on their own phones.
(function () {
  'use strict';
  var G = window.MafiaGame;
  var app = document.getElementById('app');
  var lang = localStorage.getItem('mafia-lang') || 'en';
  var t = window.MafiaI18n.makeT(lang);
  var DISCUSS_SEC = 120, DEFENSE_SEC = 30, MORNING_SEC = 7, RESULT_SEC = 6;

  firebase.initializeApp(window.firebaseConfig);
  var auth = firebase.auth(), db = firebase.database();
  var uid = null, mode = null; // 'host' | 'player'
  var code = null, roomRef = null;
  var state = { meta: null, players: {}, pub: {}, secret: null, actions: {}, mafiaPicks: {} };
  var myNick = localStorage.getItem('mafia-nick') || '';
  var hostTimer = null, lastHostPhaseKey = '', lastTtsKey = '', wakeLock = null;
  var confirmLock = {}; // local: night picks already confirmed this phase

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function brand() { return '<div class="mk-brand" style="font-size:19px">MAFIA</div>'; }
  function langToggle() {
    return '<div class="mk-lang"><button data-lang="ko" class="' + (lang === 'ko' ? 'on' : '') + '">한글</button>' +
      '<button data-lang="en" class="' + (lang === 'en' ? 'on' : '') + '">English</button></div>';
  }
  function bindLang() {
    app.querySelectorAll('.mk-lang button').forEach(function (b) {
      b.onclick = function () {
        lang = b.dataset.lang; localStorage.setItem('mafia-lang', lang);
        t = window.MafiaI18n.makeT(lang);
        if (mode === 'host' && roomRef) roomRef.child('meta/hostLang').set(lang);
        render();
      };
    });
  }
  function playersList() {
    return Object.keys(state.players || {}).map(function (id) {
      var p = state.players[id]; p.id = id; return p;
    }).sort(function (a, b) { return (a.joinedAt || 0) - (b.joinedAt || 0); });
  }
  function alivePlayers() { return playersList().filter(function (p) { return p.alive; }); }
  function nickOf(id) { return (state.players[id] || {}).nick || '?'; }
  function av(n) { return '<span class="mk-av">' + esc((n || '?')[0]) + '</span>'; }
  function plist(list, waitingIds) {
    return '<div class="mk-players">' + list.map(function (p) {
      var wait = waitingIds && waitingIds.indexOf(p.id) >= 0;
      return '<span class="mk-p' + (p.alive ? '' : ' dead') + (wait ? ' wait' : '') + '">' +
        av(p.nick) + esc(p.nick) + (wait ? '<span class="mk-dot off"></span>' : '') + '</span>';
    }).join('') + '</div>';
  }
  function phaseLabel() {
    var m = state.meta || {};
    var names = { lobby: t('roomOpen'), roleCheck: t('roleCheck'),
      night: t('night') + ' ' + m.day, morning: t('morning'),
      discuss: t('day') + ' ' + m.day + ' · ' + t('discussion'),
      vote: t('day') + ' ' + m.day + ' · ' + t('vote'),
      defense: t('finalDefense'), yesno: t('defenseOver'),
      result: t('voteResults'), ended: t('voteResults') };
    return names[m.phase] || m.phase || '';
  }
  function requestWakeLock() {
    if (!('wakeLock' in navigator)) return;
    navigator.wakeLock.request('screen').then(function (wl) { wakeLock = wl; }).catch(function () {});
  }
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible' && mode) requestWakeLock();
  });

  // ---------- audio / TTS (host only) ----------
  function playMusic(file) {
    var bgm = document.getElementById('bgm');
    if (!file) { bgm.pause(); return; }
    if (bgm.dataset.file !== file) { bgm.src = file; bgm.dataset.file = file; }
    bgm.volume = 0.35; bgm.play().catch(function () {});
  }
  var VOICE_PREFS = {
    en: ['Google US English', 'Samantha', 'Microsoft Aria', 'Microsoft Jenny',
         'Microsoft Ava', 'Karen', 'Moira', 'Daniel', 'Google UK English Female',
         'Microsoft Zira', 'Alex'],
    ko: ['Google \ud55c\uad6d\uc5b4', 'Yuna', 'Microsoft SunHi', 'Microsoft Heami']
  };
  function pickVoice(speakLang) {
    var voices = speechSynthesis.getVoices() || [];
    if (!voices.length) return null;
    var prefs = VOICE_PREFS[speakLang === 'ko' ? 'ko' : 'en'];
    for (var i = 0; i < prefs.length; i++) {
      var hit = voices.find(function (v) { return v.name.indexOf(prefs[i]) >= 0; });
      if (hit) return hit;
    }
    var prefix = speakLang === 'ko' ? 'ko' : 'en';
    var local = voices.filter(function (v) { return v.lang && v.lang.indexOf(prefix) === 0; });
    return local.find(function (v) { return /natural|neural|premium|enhanced/i.test(v.name); }) ||
           local.find(function (v) { return v.lang === (prefix === 'ko' ? 'ko-KR' : 'en-US'); }) ||
           local[0] || null;
  }
  if ('speechSynthesis' in window) {
    speechSynthesis.getVoices();
    speechSynthesis.onvoiceschanged = function () { speechSynthesis.getVoices(); };
  }
  // iOS Safari only allows speech that was unlocked by a user tap, and a
  // cancel() right before speak() can silently kill the new utterance.
  var audioUnlocked = false;
  function unlockAudio() {
    if (audioUnlocked) return;
    audioUnlocked = true;
    if ('speechSynthesis' in window) {
      var u = new SpeechSynthesisUtterance(' ');
      u.volume = 0;
      speechSynthesis.speak(u);
      speechSynthesis.resume();
    }
    var bgm = document.getElementById('bgm');
    if (bgm && !bgm.src) {
      bgm.src = 'night.mp3'; bgm.dataset.file = 'night.mp3';
      bgm.volume = 0;
      bgm.play().then(function () { bgm.pause(); bgm.volume = 0.35; }).catch(function () {});
    }
  }
  document.addEventListener('pointerdown', unlockAudio);
  document.addEventListener('touchend', unlockAudio);

  function speak(text, speakLang) {
    if (!('speechSynthesis' in window)) return;
    var u = new SpeechSynthesisUtterance(text);
    u.lang = speakLang === 'ko' ? 'ko-KR' : 'en-US';
    var voice = pickVoice(speakLang);
    if (voice) u.voice = voice;
    u.rate = 0.95; u.pitch = 1.0; u.volume = 1;
    if (speechSynthesis.speaking || speechSynthesis.pending) {
      speechSynthesis.cancel();
      setTimeout(function () { speechSynthesis.resume(); speechSynthesis.speak(u); }, 120);
    } else {
      speechSynthesis.resume();
      speechSynthesis.speak(u);
    }
  }
  function hostAnnounce() {
    if (mode !== 'host' || !state.meta) return;
    var m = state.meta, key = m.phase + ':' + m.day + ':' + (m.announcement ? m.announcement.kind + (m.announcement.name || '') : '');
    if (key === lastTtsKey) return; lastTtsKey = key;
    var ht = window.MafiaI18n.makeT(m.hostLang || lang);
    if (m.phase === 'night') { playMusic('night.mp3'); speak(ht('ttsNight'), m.hostLang); }
    else if (m.phase === 'morning') {
      playMusic('day.mp3');
      var a = m.announcement || {};
      speak(ht('ttsMorning') + ' ' + (a.kind === 'killed' ? ht('killedByMafia', { name: a.name }) : ht('nobodyDied')), m.hostLang);
    }
    else if (m.phase === 'discuss') { playMusic('day.mp3'); speak(ht('ttsDiscussion'), m.hostLang); }
    else if (m.phase === 'vote') { playMusic('vote.mp3'); speak(ht('ttsVote'), m.hostLang); }
    else if (m.phase === 'defense') { playMusic('final.mp3'); speak(ht('ttsDefense', { name: nickOf(m.defenseTarget) }), m.hostLang); }
    else if (m.phase === 'yesno') { playMusic('vote.mp3'); speak(ht('ttsYesNo'), m.hostLang); }
    else if (m.phase === 'ended' || m.phase === 'lobby') playMusic(null);
  }

  // ---------- entry screens ----------
  function renderHome() {
    var params = new URLSearchParams(location.search);
    var preCode = params.get('room') || '';
    app.innerHTML = brand() + langToggle() +
      '<div class="mk-h">' + t('hostRoom') + '</div><p class="mk-sub">' + t('hostDesc') + '</p>' +
      '<div style="height:16px"></div><button class="mk-btn" id="btn-host">' + t('createRoom') + '</button>' +
      '<div style="height:34px"></div><div class="mk-h" style="font-size:26px">' + t('joinGame') + '</div>' +
      '<p class="mk-sub">' + t('joinDesc') + '</p><div style="height:18px"></div>' +
      '<div class="mk-label" style="text-align:left;margin-bottom:8px">' + t('roomCodeAuto') + '</div>' +
      '<input class="mk-input" id="in-code" maxlength="4" inputmode="numeric" value="' + esc(preCode) + '" style="letter-spacing:.4em;font-size:22px;text-align:center">' +
      '<div style="height:16px"></div><div class="mk-label" style="text-align:left;margin-bottom:8px">' + t('nickname') + '</div>' +
      '<input class="mk-input" id="in-nick" maxlength="10" value="' + esc(myNick) + '">' +
      '<div style="height:14px"></div><button class="mk-btn" id="btn-join">' + t('join') + '</button>' +
      '<p class="mk-note" id="home-err" style="color:#ff9a9a;margin-top:12px"></p>' +
      '<div class="mk-spacer"></div><p class="mk-note">' + t('noLogin') + '</p>';
    bindLang();
    document.getElementById('btn-host').onclick = createRoom;
    document.getElementById('btn-join').onclick = function () {
      var c = document.getElementById('in-code').value.trim();
      var nick = document.getElementById('in-nick').value.trim();
      var err = document.getElementById('home-err');
      if (!/^\d{4}$/.test(c)) { err.textContent = t('enterCode'); return; }
      if (!nick) { err.textContent = t('enterNick'); return; }
      joinRoom(c, nick, err);
    };
  }

  function randomCode() { return String(Math.floor(1000 + Math.random() * 9000)); }

  function createRoom() {
    mode = 'host'; code = randomCode();
    roomRef = db.ref('rooms/' + code);
    roomRef.child('meta').once('value').then(function (snap) {
      if (snap.exists()) { createRoom(); return; }
      return roomRef.set({
        meta: { hostUid: uid, hostLang: lang, status: 'lobby', phase: 'lobby', day: 1,
                phaseEndsAt: null, announcement: null, defenseTarget: null, createdAt: Date.now() },
        players: {}, pub: { waiting: [] }
      });
    }).then(function () {
      localStorage.setItem('mafia-host-room', code);
      localStorage.setItem('mafia-session', JSON.stringify({ mode: 'host', code: code }));
      requestWakeLock(); listenRoom(); render();
    }).catch(function (e) { alert(e.message); });
  }

  function joinRoom(c, nick, errEl) {
    var ref = db.ref('rooms/' + c);
    ref.child('meta').once('value').then(function (snap) {
      if (!snap.exists()) { errEl.textContent = t('roomNotFound'); return null; }
      var meta = snap.val();
      return ref.child('players').once('value').then(function (ps) {
        var players = ps.val() || {};
        var existingId = Object.keys(players).find(function (id) { return players[id].nick === nick; });
        if (existingId && existingId !== uid && players[existingId].connected) {
          errEl.textContent = t('nickTaken'); return null;
        }
        if (meta.status !== 'lobby' && !existingId) {
          errEl.textContent = t('gameInProgress'); return null;
        }
        mode = 'player'; code = c; roomRef = ref; myNick = nick;
        localStorage.setItem('mafia-nick', nick);
        localStorage.setItem('mafia-room', c);
        localStorage.setItem('mafia-session', JSON.stringify({ mode: 'player', code: c }));
        if (existingId && existingId !== uid) {
          // nickname re-entry on a new device: ask host to rebind identity
          return ref.child('claims/' + uid).set({ nick: nick, at: Date.now() }).then(function () {
            requestWakeLock(); listenRoom(); render();
          });
        }
        var me = players[uid] || { nick: nick, alive: true, joinedAt: Date.now() };
        me.nick = nick; me.connected = true;
        return ref.child('players/' + uid).set(me).then(function () {
          ref.child('players/' + uid + '/connected').onDisconnect().set(false);
          requestWakeLock(); listenRoom(); render();
        });
      });
    }).catch(function (e) { errEl.textContent = e.message; });
  }

  function listenRoom() {
    roomRef.child('meta').on('value', function (s) { state.meta = s.val(); onState(); });
    roomRef.child('players').on('value', function (s) { state.players = s.val() || {}; onState(); });
    roomRef.child('pub').on('value', function (s) { state.pub = s.val() || {}; onState(); });
    if (mode === 'host') {
      roomRef.child('secret').on('value', function (s) { state.allSecret = s.val() || {}; onState(); });
      roomRef.child('actions').on('value', function (s) { state.allActions = s.val() || {}; onState(); });
      roomRef.child('claims').on('value', function (s) { handleClaims(s.val() || {}); });
      roomRef.child('mafiaPicks').on('value', function (s) { state.mafiaPicks = s.val() || {}; onState(); });
    } else {
      roomRef.child('secret/' + uid).on('value', function (s) { state.secret = s.val(); onState(); });
      roomRef.child('actions').on('value', function (s) { state.allActions = s.val() || {}; onState(); });
      roomRef.child('mafiaPicks').on('value', function (s) { state.mafiaPicks = s.val() || {}; onState(); },
        function () { /* not mafia: no access, fine */ });
    }
    db.ref('.info/connected').on('value', function (s) {
      state.connected = !!s.val(); renderConnBanner();
    });
  }
  function renderConnBanner() {
    var el = document.getElementById('conn-banner');
    if (state.connected === false && mode) {
      if (!el) {
        el = document.createElement('div'); el.id = 'conn-banner';
        el.style.cssText = 'position:fixed;top:0;left:0;right:0;background:#c53a3a;color:#fff;text-align:center;padding:9px;font-weight:800;font-size:13px;z-index:50';
        document.body.appendChild(el);
      }
      el.textContent = t('reconnecting');
    } else if (el) el.remove();
  }
  function onState() {
    if (!state.meta) return;
    if (mode === 'host') { hostDrive(); hostAnnounce(); }
    render();
  }

  // ---------- host adjudication ----------
  function setMeta(patch) { return roomRef.child('meta').update(patch); }
  function aliveIds() { return alivePlayers().map(function (p) { return p.id; }); }
  function rolesMap() {
    var r = {};
    Object.keys(state.allSecret || {}).forEach(function (id) { r[id] = state.allSecret[id].role; });
    return r;
  }
  function nightKey() { return 'n' + state.meta.day; }
  function nightActions() { return (state.allActions || {})[nightKey()] || {}; }

  function startGame() {
    var list = playersList();
    if (list.length < 3) return;
    var roles = G.shuffle(G.rolesForCount(list.length));
    var secret = {}, players = {};
    list.forEach(function (p, i) {
      secret[p.id] = { role: roles[i], policeHistory: {}, mediumHistory: [], soldierShieldUsed: false };
      if (roles[i] === 'mafia') {
        secret[p.id].teammates = list.filter(function (q, j) { return roles[j] === 'mafia' && q.id !== p.id; })
          .map(function (q) { return q.nick; });
      }
      if (roles[i] === 'loverA' || roles[i] === 'loverB') {
        var other = list.find(function (q, j) {
          return (roles[j] === 'loverA' || roles[j] === 'loverB') && q.id !== p.id;
        });
        if (other) secret[p.id].loverName = other.nick;
      }
      players[p.id] = { nick: p.nick, alive: true, joinedAt: p.joinedAt || Date.now(), connected: !!p.connected };
    });
    confirmLock = {};
    roomRef.update({
      secret: secret, players: players, actions: null, mafiaPicks: null,
      pub: { waiting: list.map(function (p) { return p.id; }), votes: {}, yesno: {}, reveal: null, result: null },
      'meta/status': 'playing', 'meta/phase': 'roleCheck', 'meta/day': 1,
      'meta/phaseEndsAt': null, 'meta/announcement': null, 'meta/defenseTarget': null,
      'meta/lastExecuted': null
    });
  }
  function toLobby() {
    var players = {};
    playersList().forEach(function (p) {
      players[p.id] = { nick: p.nick, alive: true, joinedAt: p.joinedAt || Date.now(), connected: !!p.connected };
    });
    roomRef.update({
      players: players, secret: null, actions: null, mafiaPicks: null,
      pub: { waiting: [] },
      'meta/status': 'lobby', 'meta/phase': 'lobby', 'meta/day': 1,
      'meta/phaseEndsAt': null, 'meta/announcement': null, 'meta/defenseTarget': null
    });
  }
  function forceStop() {
    roomRef.update({ 'meta/status': 'stopped', 'meta/phase': 'stopped', 'meta/phaseEndsAt': null });
    playMusic(null); if ('speechSynthesis' in window) speechSynthesis.cancel();
  }
  function endGame(winner) {
    var reveal = playersList().map(function (p) {
      return { nick: p.nick, role: (state.allSecret[p.id] || {}).role || 'citizen', alive: !!p.alive };
    });
    roomRef.update({
      'meta/status': 'ended', 'meta/phase': 'ended', 'meta/phaseEndsAt': null,
      'pub/reveal': reveal, 'pub/result': { winner: winner }, 'pub/waiting': []
    });
  }
  function checkWinAndEnd() {
    var roles = rolesMap();
    var ps = playersList().map(function (p) { return { alive: !!p.alive, role: roles[p.id] }; });
    var w = G.checkWin(ps);
    if (w) { endGame(w); return true; }
    return false;
  }
  function scheduleHost(ms, fn) {
    clearTimeout(hostTimer);
    hostTimer = setTimeout(fn, Math.max(0, ms));
  }

  function hostDrive() {
    var m = state.meta;
    if (!m || m.status === 'lobby' || m.status === 'stopped' || m.status === 'ended') return;
    var phase = m.phase, day = m.day;

    if (phase === 'roleCheck') {
      var ready = (state.allActions || {}).ready || {};
      var waiting = playersList().filter(function (p) { return !ready[p.id]; }).map(function (p) { return p.id; });
      syncWaiting(waiting);
      if (!waiting.length && playersList().length >= 3) beginNight(1);
      return;
    }

    if (phase === 'night') {
      processNightSideEffects();
      var acts = nightActions();
      var alive = aliveIds();
      var roles = rolesMap();
      var aliveMafia = alive.filter(function (id) { return roles[id] === 'mafia'; });
      var picks = ((state.mafiaPicks || {})[nightKey()]) || {};
      var agreed = day > 1 ? G.mafiaAgreement(picks, aliveMafia) : 'night1';
      var waitingN = alive.filter(function (id) {
        if (roles[id] === 'mafia' && day > 1) return !agreed;
        return !(acts[id] && acts[id].done);
      });
      syncWaiting(waitingN);
      if (!waitingN.length) resolveNightPhase(agreed);
      return;
    }

    if (phase === 'morning') {
      scheduleHost((m.phaseEndsAt || 0) - Date.now(), function () {
        if (state.meta.phase !== 'morning') return;
        setMeta({ phase: 'discuss', phaseEndsAt: Date.now() + DISCUSS_SEC * 1000 });
      });
      return;
    }
    if (phase === 'discuss') {
      scheduleHost((m.phaseEndsAt || 0) - Date.now(), function () {
        if (state.meta.phase !== 'discuss') return;
        roomRef.update({ 'pub/votes': {}, 'pub/waiting': aliveIds() });
        setMeta({ phase: 'vote', phaseEndsAt: null });
      });
      return;
    }
    if (phase === 'vote') {
      var votes = (state.pub || {}).votes || {};
      var waitingV = aliveIds().filter(function (id) { return !votes[id]; });
      syncWaiting(waitingV);
      if (!waitingV.length) {
        var tally = G.tallyVotes(votes, rolesMap());
        if (!tally.topId) {
          roomRef.update({ 'pub/result': { kind: tally.tie ? 'tie' : 'noExecution' }, 'pub/waiting': [] });
          setMeta({ phase: 'result', phaseEndsAt: Date.now() + RESULT_SEC * 1000, defenseTarget: null });
        } else {
          setMeta({ phase: 'defense', defenseTarget: tally.topId,
                    phaseEndsAt: Date.now() + DEFENSE_SEC * 1000 });
        }
      }
      return;
    }
    if (phase === 'defense') {
      scheduleHost((m.phaseEndsAt || 0) - Date.now(), function () {
        if (state.meta.phase !== 'defense') return;
        roomRef.update({ 'pub/yesno': {}, 'pub/waiting': aliveIds() });
        setMeta({ phase: 'yesno', phaseEndsAt: null });
      });
      return;
    }
    if (phase === 'yesno') {
      var yn = (state.pub || {}).yesno || {};
      var waitingY = aliveIds().filter(function (id) { return !yn[id]; });
      syncWaiting(waitingY);
      if (!waitingY.length) resolveYesNo(yn);
      return;
    }
    if (phase === 'result') {
      scheduleHost((m.phaseEndsAt || 0) - Date.now(), function () {
        if (state.meta.phase !== 'result') return;
        if (checkWinAndEnd()) return;
        beginNight(state.meta.day + 1);
      });
      return;
    }
  }
  var lastWaitingJson = '';
  function syncWaiting(ids) {
    var j = JSON.stringify(ids.slice().sort());
    if (j === lastWaitingJson) return;
    lastWaitingJson = j;
    roomRef.child('pub/waiting').set(ids);
  }

  function beginNight(day) {
    // medium history entry for tonight
    var roles = rolesMap();
    var mediumId = Object.keys(roles).find(function (id) { return roles[id] === 'medium'; });
    var updates = {
      'meta/phase': 'night', 'meta/day': day, 'meta/phaseEndsAt': null,
      'meta/announcement': null, 'meta/defenseTarget': null,
      'pub/waiting': aliveIds(), 'pub/result': null
    };
    if (mediumId && state.players[mediumId] && state.players[mediumId].alive) {
      var hist = ((state.allSecret[mediumId] || {}).mediumHistory || []).slice();
      var lastExec = state.meta.lastExecuted;
      var entry;
      if (day === 1) entry = { night: 1, kind: 'none' };
      else if (lastExec && lastExec.day === day - 1) {
        entry = { night: day, kind: 'executed', name: lastExec.name,
                  result: lastExec.role === 'mafia' ? 'mafia' : 'citizen' };
      } else entry = { night: day, kind: 'none' };
      if (!hist.some(function (e) { return e.night === day; })) {
        hist.push(entry);
        updates['secret/' + mediumId + '/mediumHistory'] = hist;
      }
    }
    roomRef.update(updates);
  }

  // police result + soldier intel, written by host as soon as police confirms
  function processNightSideEffects() {
    var roles = rolesMap(), acts = nightActions(), day = state.meta.day;
    var policeId = Object.keys(roles).find(function (id) { return roles[id] === 'police'; });
    if (!policeId || !acts[policeId] || !acts[policeId].pick || !acts[policeId].locked) return;
    var target = acts[policeId].pick;
    var hist = (state.allSecret[policeId] || {}).policeHistory || {};
    if (!hist[target]) {
      var nh = Object.assign({}, hist);
      nh[target] = { result: roles[target] === 'mafia' ? 'mafia' : 'citizen', night: day };
      roomRef.child('secret/' + policeId + '/policeHistory').set(nh);
    }
    if (roles[target] === 'soldier') {
      var cur = (state.allSecret[target] || {}).investigatedBy;
      if (!cur || cur.night !== day) {
        roomRef.child('secret/' + target + '/investigatedBy')
          .set({ name: nickOf(policeId), night: day });
      }
    }
  }

  function resolveNightPhase(agreedTarget) {
    var m = state.meta, acts = nightActions(), roles = rolesMap();
    if (m.day === 1) { // no killing on night 1
      setMeta({ phase: 'discuss', phaseEndsAt: Date.now() + DISCUSS_SEC * 1000, announcement: null });
      roomRef.child('pub/waiting').set([]);
      return;
    }
    var doctorId = Object.keys(roles).find(function (id) { return roles[id] === 'doctor'; });
    var doctorTarget = doctorId && acts[doctorId] ? acts[doctorId].pick : null;
    var byId = {};
    playersList().forEach(function (p) { byId[p.id] = { role: roles[p.id], alive: !!p.alive }; });
    var soldierId = Object.keys(roles).find(function (id) { return roles[id] === 'soldier'; });
    var res = G.resolveNight({
      mafiaTarget: agreedTarget, doctorTarget: doctorTarget, playersById: byId,
      soldierShieldUsed: soldierId ? !!(state.allSecret[soldierId] || {}).soldierShieldUsed : false
    });
    var updates = {
      'meta/phase': 'morning',
      'meta/phaseEndsAt': Date.now() + MORNING_SEC * 1000,
      'meta/announcement': res.killedId
        ? { kind: 'killed', name: nickOf(res.killedId) }
        : { kind: 'none' },
      'pub/waiting': []
    };
    if (res.killedId) updates['players/' + res.killedId + '/alive'] = false;
    if (res.shieldUsedNow && soldierId) updates['secret/' + soldierId + '/soldierShieldUsed'] = true;
    roomRef.update(updates).then(function () {
      // win check after morning announcement would hide the result; check now
      // but keep morning visible briefly via ended phase delay
      var roles2 = rolesMap();
      var ps = playersList().map(function (p) {
        return { alive: p.id === res.killedId ? false : !!p.alive, role: roles2[p.id] };
      });
      var w = G.checkWin(ps);
      if (w) scheduleHost(MORNING_SEC * 1000, function () { endGame(w); });
    });
  }

  function resolveYesNo(yn) {
    var m = state.meta, target = m.defenseTarget, roles = rolesMap();
    var tally = G.tallyYesNo(yn, roles);
    var updates = { 'pub/waiting': [], 'meta/phase': 'result',
                    'meta/phaseEndsAt': Date.now() + RESULT_SEC * 1000 };
    if (!tally.execute) {
      updates['pub/result'] = { kind: 'noExecution', yes: tally.yes, no: tally.no };
      updates['meta/lastExecuted'] = null;
    } else if (roles[target] === 'politician') {
      updates['pub/result'] = { kind: 'politician', name: nickOf(target), yes: tally.yes, no: tally.no };
      updates['meta/lastExecuted'] = null;
    } else {
      updates['players/' + target + '/alive'] = false;
      updates['pub/result'] = { kind: 'executed', name: nickOf(target), yes: tally.yes, no: tally.no };
      updates['meta/lastExecuted'] = { id: target, name: nickOf(target), role: roles[target], day: m.day };
    }
    roomRef.update(updates);
  }

  function handleClaims(claims) {
    if (mode !== 'host') return;
    Object.keys(claims).forEach(function (newUid) {
      var nick = claims[newUid].nick;
      var oldId = Object.keys(state.players).find(function (id) {
        return state.players[id].nick === nick && id !== newUid;
      });
      if (!oldId) { roomRef.child('claims/' + newUid).remove(); return; }
      var updates = {};
      updates['players/' + newUid] = Object.assign({}, state.players[oldId], { connected: true });
      updates['players/' + oldId] = null;
      if (state.allSecret && state.allSecret[oldId]) {
        updates['secret/' + newUid] = state.allSecret[oldId];
        updates['secret/' + oldId] = null;
      }
      updates['claims/' + newUid] = null;
      roomRef.update(updates);
      roomRef.child('players/' + newUid + '/connected').onDisconnect().set(false);
    });
  }

  // ---------- rendering ----------
  function overrideBtn() {
    if (mode !== 'host') return '';
    var m = state.meta || {};
    if (m.status !== 'playing') return '';
    return '<button class="mk-override" id="btn-override">' + t('stopGame') + '</button>';
  }
  function bindOverride() {
    var b = document.getElementById('btn-override');
    if (!b) return;
    b.onclick = function () {
      showSheet(t('stopAsk'), t('stopDesc'), [
        { label: t('restartSame'), cls: 'mk-btn', fn: startGame },
        { label: t('backLobby'), cls: 'mk-btn ghost', fn: toLobby },
        { label: t('forceStop'), cls: 'mk-btn danger', fn: forceStop },
        { label: t('cancel'), cls: 'mk-btn ghost', fn: null }
      ]);
    };
  }
  function showSheet(title, sub, buttons) {
    var m = document.createElement('div'); m.className = 'mk-menu';
    m.innerHTML = '<div class="sheet"><div style="font-weight:900;font-size:18px;margin-bottom:4px">' +
      esc(title) + '</div><p class="mk-sub" style="margin-bottom:16px">' + esc(sub) + '</p>' +
      buttons.map(function (b, i) {
        return (i ? '<div style="height:10px"></div>' : '') +
          '<button class="' + b.cls + '" data-i="' + i + '">' + esc(b.label) + '</button>';
      }).join('') + '</div>';
    document.body.appendChild(m);
    m.querySelectorAll('button').forEach(function (el) {
      el.onclick = function () { var fn = buttons[+el.dataset.i].fn; m.remove(); if (fn) fn(); };
    });
    m.onclick = function (e) { if (e.target === m) m.remove(); };
  }
  function confirmPick(name, fn) {
    showSheet(t('confirmAsk', { name: name }), t('confirmSub'), [
      { label: t('confirm'), cls: 'mk-btn', fn: fn },
      { label: t('cancel'), cls: 'mk-btn ghost', fn: null }
    ]);
  }
  function roleCardHtml(role) {
    var info = G.ROLE_INFO[role] || G.ROLE_INFO.citizen;
    var descKey = 'roleDesc' + role.charAt(0).toUpperCase() + role.slice(1).replace(/[AB]$/, '');
    var extra = '';
    if (role === 'mafia' && state.secret && state.secret.teammates) {
      extra = '<br><br>' + t('teammate') + ': ' + esc(state.secret.teammates.join(', '));
    }
    if ((role === 'loverA' || role === 'loverB') && state.secret && state.secret.loverName) {
      extra = '<br><br>' + t('yourLover') + ': ' + esc(state.secret.loverName);
    }
    return '<div class="rt">' + t(info.team === 'mafia' ? 'evilSide' : 'citizenSide') + '</div>' +
      '<div class="rn">' + esc(info[lang] || info.en) + '</div>' +
      '<p class="rd">' + esc(t(descKey)) + extra + '</p>';
  }
  function bindHoldRole() {
    var btn = document.getElementById('btn-hold-role');
    if (!btn || !state.secret) return;
    var show = function () {
      if (document.getElementById('peek-card')) return;
      var m = document.createElement('div'); m.className = 'mk-menu'; m.id = 'peek-card';
      m.style.justifyContent = 'center'; m.style.alignItems = 'center';
      m.innerHTML = '<div class="mk-rolecard" style="margin:0">' + roleCardHtml(state.secret.role) +
        '</div><p class="mk-note" style="margin-top:16px">' + t('releaseHide') + '</p>';
      document.body.appendChild(m);
    };
    var hide = function () { var m = document.getElementById('peek-card'); if (m) m.remove(); };
    btn.addEventListener('pointerdown', show);
    ['pointerup', 'pointerleave', 'pointercancel'].forEach(function (e) {
      btn.addEventListener(e, hide); document.addEventListener(e, hide);
    });
  }
  function holdRoleBtn() {
    if (mode !== 'player' || !state.secret) return '';
    return '<button class="mk-btn ghost" id="btn-hold-role">' + t('holdRole') + '</button>' +
      '<p class="mk-note" style="margin-top:11px">' + t('screenStaysOn') + '</p>';
  }
  function timerHtml() {
    var m = state.meta || {};
    if (!m.phaseEndsAt) return '';
    var remain = Math.max(0, Math.round((m.phaseEndsAt - Date.now()) / 1000));
    var mm = String(Math.floor(remain / 60)).padStart(2, '0');
    var ss = String(remain % 60).padStart(2, '0');
    var total = m.phase === 'discuss' ? DISCUSS_SEC : DEFENSE_SEC;
    var pct = Math.min(100, Math.round(remain / total * 100));
    return '<div class="mk-timer">' + mm + ':' + ss + '</div>' +
      '<div class="mk-bar"><i style="width:' + pct + '%"></i></div>';
  }
  setInterval(function () {
    var m = state.meta;
    if (mode && m && m.phaseEndsAt && (m.phase === 'discuss' || m.phase === 'defense')) render();
  }, 1000);

  function render() {
    if (!mode) { renderHome(); return; }
    if (!state.meta) { app.innerHTML = brand() + '<p class="mk-sub">…</p>'; return; }
    var m = state.meta;
    if (m.status === 'stopped') {
      app.innerHTML = brand() + langToggle() + '<div class="mk-h">' + t('gameStopped') + '</div>' +
        '<div class="mk-spacer"></div>' +
        (mode === 'host' ? '<button class="mk-btn" id="btn-lobby">' + t('backLobby') + '</button>' : '');
      bindLang();
      var bl = document.getElementById('btn-lobby');
      if (bl) bl.onclick = toLobby;
      return;
    }
    if (m.phase === 'lobby') return renderLobby();
    if (m.phase === 'ended') return renderEnded();
    if (mode === 'host') return renderHostPhase();
    return renderPlayerPhase();
  }

  function leaveRoom() {
    localStorage.removeItem('mafia-session');
    localStorage.removeItem('mafia-host-room');
    localStorage.removeItem('mafia-room');
    if (roomRef) roomRef.off();
    mode = null; code = null; roomRef = null;
    state = { meta: null, players: {}, pub: {}, secret: null, allSecret: {}, allActions: {}, mafiaPicks: {} };
    renderHome();
  }
  function leaveBtn() {
    return '<div style="height:10px"></div><button class="mk-btn ghost" id="btn-leave">' +
      t('leaveRoom') + '</button>';
  }
  function bindLeave() {
    var b = document.getElementById('btn-leave');
    if (b) b.onclick = leaveRoom;
  }

  function renderLobby() {
    var list = playersList();
    if (mode === 'host') {
      var joinUrl = location.origin + location.pathname + '?room=' + code;
      app.innerHTML = brand() + langToggle() +
        '<div class="mk-h">' + t('roomOpen') + '</div><p class="mk-sub">' + t('scanOrCode') + '</p>' +
        '<div style="height:16px"></div><div class="mk-card"><div id="qr" style="width:176px;height:176px;margin:6px auto;background:#fff;border-radius:18px;padding:14px"></div>' +
        '<div class="mk-label">' + t('roomCode') + '</div><div class="mk-code">' + code + '</div></div>' +
        '<div style="height:16px"></div><div class="mk-label" style="text-align:left;margin-bottom:9px">' +
        t('playersJoined') + ' · ' + list.length + '</div>' + plist(list) +
        '<div class="mk-spacer"></div><button class="mk-btn" id="btn-start" ' +
        (list.length < 3 ? 'disabled style="opacity:.45"' : '') + '>' + t('startGame') + '</button>' +
        '<p class="mk-note" style="margin-top:11px">' + t('startHint') + '</p>' + leaveBtn();
      bindLang();
      try { new QRCode(document.getElementById('qr'), { text: joinUrl, width: 148, height: 148 }); } catch (e) {}
      document.getElementById('btn-start').onclick = startGame;
      bindLeave();
    } else {
      app.innerHTML = brand() + langToggle() +
        '<div class="mk-h">' + t('roomOpen') + '</div>' +
        '<p class="mk-sub">' + t('roomCode') + ' ' + code + ' · ' + esc(myNick) + '</p>' +
        '<div style="height:20px"></div><div class="mk-label" style="text-align:left;margin-bottom:9px">' +
        t('playersJoined') + ' · ' + list.length + '</div>' + plist(list) +
        '<div class="mk-spacer"></div><p class="mk-note">' + t('waitingStart') + '</p>' + leaveBtn();
      bindLang(); bindLeave();
    }
  }

  function renderEnded() {
    var reveal = (state.pub || {}).reveal || [];
    var winner = ((state.pub || {}).result || {}).winner;
    app.innerHTML = brand() + langToggle() +
      '<div class="mk-h" style="text-align:center;margin-top:20px">' +
      t(winner === 'mafia' ? 'mafiaWin' : 'citizensWin') + '</div>' +
      '<p class="mk-sub" style="text-align:center">' + t(winner === 'mafia' ? 'mafiaTookOver' : 'allMafiaGone') + '</p>' +
      '<div style="height:18px"></div><div class="mk-recap">' +
      reveal.map(function (r) {
        var info = G.ROLE_INFO[r.role] || G.ROLE_INFO.citizen;
        var cls = r.role === 'mafia' ? 'mk-tag m' : (r.role === 'citizen' ? 'mk-tag' : 'mk-tag s');
        return '<div class="mk-rrow"><span>' + esc(r.nick) + '</span><span class="' + cls + '">' +
          esc(info[lang] || info.en) + (r.alive ? '' : ' · ' + t('dead')) + '</span></div>';
      }).join('') + '</div><div class="mk-spacer"></div>' +
      (mode === 'host'
        ? '<button class="mk-btn" id="btn-again">' + t('playAgain') + '</button>' +
          '<div style="height:10px"></div><button class="mk-btn ghost" id="btn-lobby">' + t('backLobby') + '</button>'
        : '<p class="mk-note">' + t('waitingStart') + '</p>') + leaveBtn();
    bindLang(); bindLeave();
    var ba = document.getElementById('btn-again'); if (ba) ba.onclick = startGame;
    var bl = document.getElementById('btn-lobby'); if (bl) bl.onclick = toLobby;
  }

  function announcementHtml() {
    var a = state.meta.announcement || {};
    if (a.kind === 'killed') return t('killedByMafia', { name: a.name });
    return t('nobodyDied');
  }
  function resultHtml() {
    var r = (state.pub || {}).result || {};
    if (r.kind === 'executed') return t('executed', { name: r.name });
    if (r.kind === 'politician') return t('politicianSurvived', { name: r.name });
    if (r.kind === 'tie') return t('tieNoExecution');
    return t('noExecution');
  }
  function voteRowsHtml() {
    var votes = (state.pub || {}).votes || {};
    var byTarget = {};
    Object.keys(votes).forEach(function (voter) {
      var target = votes[voter];
      (byTarget[target] = byTarget[target] || []).push(nickOf(voter));
    });
    var rows = Object.keys(byTarget).sort(function (a, b) {
      return byTarget[b].length - byTarget[a].length;
    }).map(function (target) {
      var name = target === 'skip' ? t('skip') : nickOf(target);
      return '<div class="mk-vrow"><div class="mk-vtop"><span>' + esc(name) + '</span><span>' +
        byTarget[target].length + ' ' + t('votes') + '</span></div>' +
        '<div class="mk-vwho">' + byTarget[target].map(esc).join(' · ') + '</div></div>';
    }).join('');
    return '<div class="mk-vote">' + rows + '</div>';
  }

  function renderHostPhase() {
    var m = state.meta, waiting = (state.pub || {}).waiting || [];
    var head = brand() + overrideBtn() + '<div style="height:14px"></div>' +
      '<span class="mk-phase">' + esc(phaseLabel()) + '</span>';
    var body = '';
    if (m.phase === 'roleCheck') {
      body = '<div class="mk-h">' + t('roleCheck') + '</div>' +
        '<p class="mk-sub">' + t('night1Starts') + '</p><div style="height:20px"></div>' +
        plist(playersList(), waiting);
    } else if (m.phase === 'night') {
      var alive = alivePlayers();
      body = '<div class="mk-h">' + t('nightFallen') + '</div><p class="mk-sub">' + t('nightHostDesc') + '</p>' +
        '<div style="height:22px"></div><div class="mk-card">' +
        '<div class="mk-label" style="text-align:left;margin-bottom:11px">' + t('done') + ' ' +
        (alive.length - waiting.length) + ' / ' + alive.length + '</div>' +
        '<div class="mk-bar"><i style="width:' + (alive.length ? Math.round((alive.length - waiting.length) / alive.length * 100) : 0) + '%"></i></div>' +
        '<div style="height:16px"></div><div class="mk-label" style="text-align:left;margin-bottom:9px">' +
        t('waitingFor') + '</div>' + plist(alive.filter(function (p) { return waiting.indexOf(p.id) >= 0; }), waiting) +
        '</div><div class="mk-spacer"></div><p class="mk-note">' + t('hostNoSecrets') + '</p>';
    } else if (m.phase === 'morning') {
      body = '<div class="mk-h" style="text-align:center">' + t('morning') + '</div>' +
        '<div style="height:14px"></div><div class="mk-card" style="text-align:center">' +
        '<div class="mk-label">' + t('lastNight') + '</div>' +
        '<p style="font-size:18px;line-height:1.65;margin:12px 0 4px">' + esc(announcementHtml()) + '</p></div>' +
        '<div style="height:18px"></div>' + plist(playersList()) +
        '<div class="mk-spacer"></div><p class="mk-note">' + t('discussionSoon') + '</p>';
    } else if (m.phase === 'discuss') {
      body = timerHtml() + '<p class="mk-sub" style="text-align:center;margin-top:14px">' + t('discussDesc') + '</p>' +
        '<div style="height:22px"></div>' + plist(alivePlayers()) +
        '<div class="mk-spacer"></div><button class="mk-btn" id="btn-start-vote">' +
        t('startVoteNow') + '</button><p class="mk-note" style="margin-top:11px">' +
        t('voteAutoStart') + '</p>';
    } else if (m.phase === 'vote') {
      body = '<div class="mk-h">' + t('voteResults') + '</div>' + voteRowsHtml() +
        '<div style="height:16px"></div><div class="mk-label" style="text-align:left;margin-bottom:9px">' +
        t('waitingFor') + '</div>' + plist(alivePlayers().filter(function (p) { return waiting.indexOf(p.id) >= 0; }), waiting);
    } else if (m.phase === 'defense') {
      body = '<div class="mk-h">' + t('finalDefense') + '</div>' + voteRowsHtml() + timerHtml() +
        '<div class="mk-spacer"></div><div class="mk-card" style="text-align:center"><b>' +
        esc(t('defenseAsk', { name: nickOf(m.defenseTarget) })) + '</b>' +
        '<div class="mk-note" style="margin-top:6px">' + t('defenseThen') + '</div></div>';
    } else if (m.phase === 'yesno') {
      var yn = (state.pub || {}).yesno || {};
      var yes = Object.values(yn).filter(function (v) { return v === 'yes'; }).length;
      var no = Object.values(yn).filter(function (v) { return v === 'no'; }).length;
      body = '<div class="mk-h" style="text-align:center">' + esc(t('executeAsk', { name: nickOf(m.defenseTarget) })) + '</div>' +
        '<div style="height:20px"></div><div class="mk-card" style="text-align:center;font-size:20px;font-weight:900">' +
        t('yesExecute') + ' ' + yes + ' · ' + t('noSpare') + ' ' + no + '</div>' +
        '<div style="height:16px"></div><div class="mk-label" style="text-align:left;margin-bottom:9px">' +
        t('waitingFor') + '</div>' + plist(alivePlayers().filter(function (p) { return waiting.indexOf(p.id) >= 0; }), waiting);
    } else if (m.phase === 'result') {
      body = '<div class="mk-h" style="text-align:center">' + t('voteResults') + '</div>' +
        '<div style="height:16px"></div><div class="mk-card" style="text-align:center">' +
        '<p style="font-size:18px;line-height:1.65;margin:6px 0">' + esc(resultHtml()) + '</p></div>' +
        '<div style="height:18px"></div>' + plist(playersList());
    }
    app.innerHTML = head + body;
    bindOverride();
    var bv = document.getElementById('btn-start-vote');
    if (bv) bv.onclick = function () {
      if (state.meta.phase !== 'discuss') return;
      roomRef.update({ 'pub/votes': {}, 'pub/waiting': aliveIds() });
      setMeta({ phase: 'vote', phaseEndsAt: null });
    };
  }

  function myPlayer() { return state.players[uid] || {}; }
  function targetGrid(list, opts) {
    opts = opts || {};
    return '<div class="mk-grid" id="target-grid">' + list.map(function (p) {
      var tags = (opts.tags && opts.tags[p.id]) || '';
      var dis = opts.disabled && opts.disabled[p.id];
      return '<button class="mk-sel' + (opts.selected === p.id ? ' on' : '') + '" data-id="' + p.id + '"' +
        (dis ? ' disabled' : '') + '>' + esc(p.nick) +
        (p.id === uid ? '<small>' + t('me') + '</small>' : '') + tags + '</button>';
    }).join('') + '</div>';
  }
  function bindTargets(fn) {
    app.querySelectorAll('#target-grid .mk-sel').forEach(function (b) {
      b.onclick = function () { fn(b.dataset.id); };
    });
  }
  function setNightAction(patch) {
    var key = 'actions/n' + state.meta.day + '/' + uid;
    return roomRef.child(key).update(patch);
  }
  var CAP_COLORS = ['c1', 'c2', 'c3'];

  function renderPlayerPhase() {
    var m = state.meta, me = myPlayer();
    var head = brand() + '<div style="height:12px"></div><span class="mk-phase">' + esc(phaseLabel()) + '</span>';

    if (!me.alive && m.phase !== 'roleCheck') {
      app.innerHTML = head +
        '<div class="mk-h" style="text-align:center;margin-top:26px">' + t('youDied') + '</div>' +
        '<p class="mk-sub" style="text-align:center">' + t('spectateDesc') + '</p>' +
        '<div style="height:22px"></div><div class="mk-card"><div class="mk-label" style="text-align:left;margin-bottom:10px">' +
        esc(t('nowPhase', { phase: phaseLabel() })) + '</div>' + plist(playersList()) + '</div>' +
        '<div class="mk-spacer"></div><p class="mk-note">' + t('rolesRevealedEnd') + '</p>';
      return;
    }
    if (m.phase === 'roleCheck') {
      var ready = ((state.allActions || {}).ready || {})[uid];
      app.innerHTML = head +
        '<div class="mk-rolecard" id="rolecard"><div id="role-inner"><div class="q">?</div>' +
        '<p class="rd" style="margin-top:14px">' + t('holdCard') + '</p></div></div>' +
        '<p class="mk-note">' + t('keepSecret') + '</p><div class="mk-spacer"></div>' +
        '<button class="mk-btn" id="btn-ready" ' + (ready ? 'disabled style="opacity:.45"' : '') + '>' +
        t('gotIt') + '</button><p class="mk-note" style="margin-top:11px">' + t('night1Starts') + '</p>';
      var card = document.getElementById('rolecard'), inner = document.getElementById('role-inner');
      var orig = inner.innerHTML;
      var show = function () { if (state.secret) inner.innerHTML = roleCardHtml(state.secret.role); };
      var hide = function () { inner.innerHTML = orig; };
      card.addEventListener('pointerdown', show);
      ['pointerup', 'pointerleave', 'pointercancel'].forEach(function (e) { card.addEventListener(e, hide); });
      document.getElementById('btn-ready').onclick = function () {
        roomRef.child('actions/ready/' + uid).set(true);
      };
      return;
    }
    if (m.phase === 'night') return renderPlayerNight(head);
    if (m.phase === 'morning') {
      app.innerHTML = head + '<div class="mk-h" style="text-align:center">' + t('morning') + '</div>' +
        '<div style="height:14px"></div><div class="mk-card" style="text-align:center">' +
        '<div class="mk-label">' + t('lastNight') + '</div>' +
        '<p style="font-size:18px;line-height:1.65;margin:12px 0 4px">' + esc(announcementHtml()) + '</p></div>' +
        '<div style="height:18px"></div>' + plist(playersList()) +
        '<div class="mk-spacer"></div>' + holdRoleBtn();
      bindHoldRole(); return;
    }
    if (m.phase === 'discuss') {
      app.innerHTML = head + timerHtml() +
        '<div style="height:20px"></div>' + plist(alivePlayers()) +
        '<div class="mk-spacer"></div>' + holdRoleBtn();
      bindHoldRole(); return;
    }
    if (m.phase === 'vote') {
      var votes = (state.pub || {}).votes || {};
      var myVote = votes[uid];
      var counts = {};
      Object.keys(votes).forEach(function (v) { counts[votes[v]] = (counts[votes[v]] || 0) + 1; });
      var list = alivePlayers().concat([{ id: 'skip', nick: t('skip'), alive: true }]);
      var tags = {};
      list.forEach(function (p) {
        var parts = [];
        if (counts[p.id]) parts.push(counts[p.id] + ' ' + t('votes'));
        if (myVote === p.id) parts.push(t('myVote'));
        if (parts.length) tags[p.id] = '<small>' + esc(parts.join(' · ')) + '</small>';
      });
      app.innerHTML = head + '<div class="mk-h" style="font-size:26px">' + t('whoExecute') + '</div>' +
        '<p class="mk-sub">' + t('publicVote') + '</p><div style="height:16px"></div>' +
        targetGrid(list, { selected: myVote, tags: tags }) +
        '<div style="height:14px"></div>' + voteRowsHtml() +
        '<div class="mk-spacer"></div><p class="mk-note">' + t('voteChangeable') + '</p>' + holdRoleBtn();
      bindTargets(function (id) { roomRef.child('pub/votes/' + uid).set(id); });
      bindHoldRole(); return;
    }
    if (m.phase === 'defense') {
      app.innerHTML = head + '<div class="mk-h">' + t('finalDefense') + '</div>' + voteRowsHtml() + timerHtml() +
        '<div class="mk-spacer"></div><div class="mk-card" style="text-align:center"><b>' +
        esc(t('defenseAsk', { name: nickOf(m.defenseTarget) })) + '</b>' +
        '<div class="mk-note" style="margin-top:6px">' + t('defenseThen') + '</div></div>' + holdRoleBtn();
      bindHoldRole(); return;
    }
    if (m.phase === 'yesno') {
      var yn = (state.pub || {}).yesno || {};
      var mine = yn[uid];
      app.innerHTML = head +
        '<div class="mk-h" style="text-align:center;margin-top:30px">' +
        esc(t('executeAsk', { name: nickOf(m.defenseTarget) })) + '</div>' +
        '<p class="mk-sub" style="text-align:center">' + t('executeRule') + '</p>' +
        '<div style="height:28px"></div>' +
        '<button class="mk-btn danger" id="btn-yes" ' + (mine === 'yes' ? 'style="outline:3px solid #fff"' : '') + '>' + t('yesExecute') + '</button>' +
        '<div style="height:12px"></div>' +
        '<button class="mk-btn ghost" id="btn-no" ' + (mine === 'no' ? 'style="outline:3px solid #fff"' : '') + '>' + t('noSpare') + '</button>' +
        '<div class="mk-spacer"></div><p class="mk-note">' + t('voted') + ' ' +
        Object.keys(yn).length + ' / ' + alivePlayers().length + '</p>' + holdRoleBtn();
      document.getElementById('btn-yes').onclick = function () { roomRef.child('pub/yesno/' + uid).set('yes'); };
      document.getElementById('btn-no').onclick = function () { roomRef.child('pub/yesno/' + uid).set('no'); };
      bindHoldRole(); return;
    }
    if (m.phase === 'result') {
      app.innerHTML = head + '<div class="mk-h" style="text-align:center">' + t('voteResults') + '</div>' +
        '<div style="height:16px"></div><div class="mk-card" style="text-align:center">' +
        '<p style="font-size:18px;line-height:1.65;margin:6px 0">' + esc(resultHtml()) + '</p></div>' +
        '<div style="height:18px"></div>' + plist(playersList()) +
        '<div class="mk-spacer"></div>' + holdRoleBtn();
      bindHoldRole(); return;
    }
    app.innerHTML = head + '<p class="mk-sub">…</p>';
  }

  function renderPlayerNight(head) {
    var m = state.meta, role = state.secret ? state.secret.role : 'citizen';
    var acts = ((state.allActions || {})['n' + m.day]) || {};
    var mine = acts[uid] || {};
    var alive = alivePlayers();

    // --- first night ---
    if (m.day === 1) {
      if (role === 'police') return renderPolice(head, mine, alive);
      if (role === 'mafia' || role === 'loverA' || role === 'loverB') {
        var names = role === 'mafia'
          ? (state.secret.teammates || [])
          : [state.secret.loverName].filter(Boolean);
        app.innerHTML = head + '<div class="mk-h" style="font-size:26px">' +
          t(role === 'mafia' ? 'meetTeammates' : 'yourLover') + '</div>' +
          '<p class="mk-sub">' + t('night1NoKill') + '</p><div style="height:20px"></div>' +
          '<div class="mk-card" style="text-align:center"><div class="mk-label">' +
          t(role === 'mafia' ? 'teammates' : 'yourLover') + '</div>' +
          '<div class="mk-caps" style="justify-content:center;margin-top:12px">' +
          names.map(function (n, i) {
            return '<span class="mk-cap ' + CAP_COLORS[i % 3] + '"><i></i>' + esc(n) + '</span>';
          }).join('') + '</div></div><div class="mk-spacer"></div>' +
          '<button class="mk-btn" id="btn-done" ' + (mine.done ? 'disabled style="opacity:.45"' : '') + '>' +
          t('gotIt') + '</button>';
        document.getElementById('btn-done').onclick = function () { setNightAction({ done: true }); };
        return;
      }
      return renderDummy(head, mine, alive);
    }

    // --- regular nights ---
    if (role === 'mafia') {
      var picks = (state.mafiaPicks || {})['n' + m.day] || {};
      var mafiaIds = Object.keys(picks);
      // include self in color order stability: sort by joinedAt
      var order = playersList().map(function (p) { return p.id; });
      mafiaIds.sort(function (a, b) { return order.indexOf(a) - order.indexOf(b); });
      var tags = {};
      alive.forEach(function (p) {
        var caps = mafiaIds.filter(function (mid) { return picks[mid] === p.id; })
          .map(function (mid) {
            return '<span class="mk-cap ' + CAP_COLORS[mafiaIds.indexOf(mid) % 3] + '"><i></i>' +
              esc(nickOf(mid)) + '</span>';
          }).join('');
        tags[p.id] = '<div class="mk-caps">' + caps + '</div>';
      });
      var aliveMafiaCount = (state.secret.teammates || []).length + 1;
      var agreed = mafiaIds.length >= aliveMafiaCount &&
        mafiaIds.every(function (mid) { return picks[mid] === picks[mafiaIds[0]]; });
      app.innerHTML = head + '<div class="mk-h" style="font-size:26px">' + t('whoEliminate') + '</div>' +
        '<p class="mk-sub">' + t('mafiaPickDesc') + '</p><div style="height:16px"></div>' +
        targetGrid(alive, { selected: picks[uid], tags: tags }) +
        '<div style="height:14px"></div><div class="mk-result ' + (agreed ? 'good' : 'info') +
        '" style="font-size:13.5px;padding:12px">' + t(agreed ? 'agreed' : 'notAgreed') + '</div>' +
        '<div class="mk-spacer"></div>' + holdRoleBtn();
      bindTargets(function (id) {
        if (aliveMafiaCount === 1) {
          confirmPick(nickOf(id), function () {
            roomRef.child('mafiaPicks/n' + m.day + '/' + uid).set(id);
            setNightAction({ locked: true, done: true });
          });
        } else {
          roomRef.child('mafiaPicks/n' + m.day + '/' + uid).set(id);
          setNightAction({ touched: true });
        }
      });
      bindHoldRole(); return;
    }
    if (role === 'police') return renderPolice(head, mine, alive);
    if (role === 'doctor') {
      app.innerHTML = head + '<div class="mk-h" style="font-size:26px">' + t('whoSave') + '</div>' +
        '<p class="mk-sub">' + t('doctorDesc') + '</p><div style="height:16px"></div>' +
        targetGrid(alive, { selected: mine.pick }) +
        '<div class="mk-spacer"></div><p class="mk-note">' + t('doneWaitMorning') + '</p>' + holdRoleBtn();
      bindTargets(function (id) {
        if (mine.locked) return;
        confirmPick(nickOf(id), function () { setNightAction({ pick: id, locked: true, done: true }); });
      });
      bindHoldRole(); return;
    }
    if (role === 'medium') {
      var hist = (state.secret.mediumHistory || []).slice();
      var today = hist.find(function (e) { return e.night === m.day; });
      app.innerHTML = head + '<div class="mk-h" style="font-size:26px">' + t('mediumTitle') + '</div>' +
        '<p class="mk-sub">' + t('mediumDesc') + '</p><div style="height:18px"></div>' +
        '<div class="mk-recap">' + hist.map(function (e) {
          if (e.kind === 'none') {
            return '<div class="mk-rrow"><span>' + t('night') + ' ' + e.night + '</span>' +
              '<span class="mk-tag" style="background:rgba(255,255,255,.1);color:#9aa3c7">' +
              t('nobodyDiedTag') + '</span></div>';
          }
          return '<div class="mk-rrow"><span>' + t('day') + ' ' + (e.night - 1) + ' ' +
            t('executedTag') + ' · ' + esc(e.name) + '</span>' +
            '<span class="mk-tag' + (e.result === 'mafia' ? ' m' : '') + '">' +
            t(e.result === 'mafia' ? 'mafia' : 'citizen') + '</span></div>';
        }).join('') + '</div>' +
        (today && today.kind === 'none'
          ? '<div style="height:14px"></div><div class="mk-result info" style="font-size:13.5px;padding:12px">' +
            t('noCheckToday') + '</div>' : '') +
        '<div class="mk-spacer"></div><button class="mk-btn" id="btn-done" ' +
        (mine.done ? 'disabled style="opacity:.45"' : '') + '>' + t('gotIt') + '</button>';
      document.getElementById('btn-done').onclick = function () { setNightAction({ done: true }); };
      return;
    }
    if (role === 'soldier') {
      var inv = state.secret.investigatedBy;
      var invTonight = inv && inv.night === m.day;
      app.innerHTML = head + '<div class="mk-h" style="font-size:26px">' + t('soldierTitle') + '</div>' +
        '<div style="height:18px"></div><div class="mk-result info">' +
        esc(invTonight ? t('policeInvestigatedYou', { name: inv.name }) : t('nobodyInvestigatedYou')) + '</div>' +
        '<div style="height:12px"></div><div class="mk-card" style="text-align:center">' +
        '<div class="mk-label">' + t('shield') + '</div><p style="margin:8px 0 2px;font-weight:800">' +
        t(state.secret.soldierShieldUsed ? 'shieldUsed' : 'shieldReady') + '</p></div>' +
        '<div class="mk-spacer"></div><button class="mk-btn" id="btn-done" ' +
        (mine.done ? 'disabled style="opacity:.45"' : '') + '>' + t('gotIt') + '</button>';
      document.getElementById('btn-done').onclick = function () { setNightAction({ done: true }); };
      return;
    }
    return renderDummy(head, mine, alive);
  }

  function renderDummy(head, mine, alive) {
    app.innerHTML = head + '<div class="mk-h" style="font-size:26px">' + t('pickOne') + '</div>' +
      '<p class="mk-sub">' + t('nightEndsMorning') + '</p><div style="height:16px"></div>' +
      targetGrid(alive, { selected: mine.pick }) +
      '<div class="mk-spacer"></div><p class="mk-note">' + t('doneWaitMorning') + '</p>' + holdRoleBtn();
    bindTargets(function (id) { setNightAction({ pick: id, done: true }); });
    bindHoldRole();
  }

  function renderPolice(head, mine, alive) {
    var hist = (state.secret && state.secret.policeHistory) || {};
    var tags = {}, disabled = {};
    alive.forEach(function (p) {
      if (hist[p.id]) {
        disabled[p.id] = true;
        var h = hist[p.id];
        var when = mine.pick === p.id && h.night === state.meta.day
          ? t('justNow') : t('checkedNight', { n: h.night });
        tags[p.id] = '<div class="mk-caps"><span class="mk-cap" style="background:' +
          (h.result === 'mafia' ? '#ff9a9a' : '#a9efc6') + '"><i></i>' +
          t(h.result === 'mafia' ? 'mafia' : 'citizen') + ' · ' + when + '</span></div>';
      }
    });
    var resultHtml2 = '';
    if (mine.pick && hist[mine.pick]) {
      var r = hist[mine.pick].result;
      resultHtml2 = '<div style="height:14px"></div><div class="mk-result ' +
        (r === 'mafia' ? 'bad' : 'good') + '">' +
        esc(t(r === 'mafia' ? 'isMafia' : 'isCitizen', { name: nickOf(mine.pick) })) + '</div>';
    }
    app.innerHTML = head + '<div class="mk-h" style="font-size:26px">' + t('whoInvestigate') + '</div>' +
      '<p class="mk-sub">' + t('policeDesc') + '</p><div style="height:16px"></div>' +
      targetGrid(alive, { selected: mine.pick, tags: tags, disabled: disabled }) +
      resultHtml2 +
      '<div class="mk-spacer"></div>' +
      (mine.pick && hist[mine.pick] && !mine.done
        ? '<button class="mk-btn" id="btn-done">' + t('gotIt') + '</button>'
        : '<p class="mk-note">' + t('onlyYouSee') + '</p>') + holdRoleBtn();
    bindTargets(function (id) {
      if (mine.locked) return;
      confirmPick(nickOf(id), function () { setNightAction({ pick: id, locked: true }); });
    });
    var bd = document.getElementById('btn-done');
    if (bd) bd.onclick = function () { setNightAction({ done: true }); };
    bindHoldRole();
  }

  // ---------- boot ----------
  function restoreSession() {
    var sess = null;
    try { sess = JSON.parse(localStorage.getItem('mafia-session') || 'null'); } catch (e) {}
    if (!sess) {
      var hc = localStorage.getItem('mafia-host-room');
      var pc = localStorage.getItem('mafia-room');
      if (hc) sess = { mode: 'host', code: hc };
      else if (pc) sess = { mode: 'player', code: pc };
    }
    if (!sess || !sess.code) { renderHome(); return; }
    var ref = db.ref('rooms/' + sess.code);
    ref.child('meta').once('value').then(function (snap) {
      if (!snap.exists()) { leaveRoom(); return null; }
      var meta = snap.val();
      if (sess.mode === 'host') {
        if (meta.hostUid !== uid) { leaveRoom(); return null; }
        mode = 'host'; code = sess.code; roomRef = ref;
        if (meta.hostLang) { lang = meta.hostLang; }
        requestWakeLock(); listenRoom(); render();
        return null;
      }
      return ref.child('players/' + uid).once('value').then(function (ps) {
        if (!ps.exists()) { leaveRoom(); return; }
        mode = 'player'; code = sess.code; roomRef = ref;
        myNick = ps.val().nick || myNick;
        ref.child('players/' + uid + '/connected').set(true);
        ref.child('players/' + uid + '/connected').onDisconnect().set(false);
        requestWakeLock(); listenRoom(); render();
      });
    }).catch(function () { renderHome(); });
  }

  auth.onAuthStateChanged(function (user) {
    if (user) { uid = user.uid; if (!mode) restoreSession(); return; }
    auth.signInAnonymously().catch(function (e) {
      app.innerHTML = brand() + '<p class="mk-sub">' + esc(e.message) + '</p>';
    });
  });
})();
