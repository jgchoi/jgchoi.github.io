// Mafia - main app. Host phone adjudicates; players act on their own phones.
(function () {
  'use strict';
  var G = window.MafiaGame;
  var app = document.getElementById('app');
  var lang = localStorage.getItem('mafia-lang') || 'en';
  var t = window.MafiaI18n.makeT(lang);
  var APP_VERSION = '1.1.31';
  var HOST_PASS = '0078'; // bump patch on every release
  function versionFooter() {
    return '<p class="mk-note" style="opacity:.55;margin-top:14px">v' + APP_VERSION + '</p>';
  }
  var DISCUSS_SEC = 120, DEFENSE_SEC = 30, MORNING_SEC = 7, RESULT_SEC = 10;

  firebase.initializeApp(window.firebaseConfig);
  var auth = firebase.auth(), db = firebase.database();
  var uid = null, mode = null; // 'host' | 'player'
  var FIXED_CODE = '0000'; // single room for everyone
  var code = null, roomRef = null;
  var awaitingClaim = false, joinedOnce = false, waitingHostRef = null;
  var state = { meta: null, players: {}, pub: {}, secret: null, actions: {}, mafiaPicks: {} };
  var myNick = localStorage.getItem('mafia-nick') || '';
  var hostTimer = null, wakeLock = null;
  var histOpen = false, lastBannerKey = '', homeNotice = '', roleViewed = false;
  var seenRulebookBtn = localStorage.getItem('mafia-seen-rulebook-btn') === '1';
  var seenRoleBtn = localStorage.getItem('mafia-seen-role-btn') === '1';
  var nightCovered = false, nightCoverAutoKey = '', nightAckKey = '';
  var nightCoverMine = null, nightCoverRole = null;
  var attachedRefs = []; // every Firebase ref we .on() while in a room
  var ownListened = {}; // participant action paths already listened to
  var lastGameId = null; // detect game change on participant devices too
  // Device-local per-game state must never leak into the next game.
  // (Intentional device prefs stay: language, nickname, BGM mute,
  // seen-button glow flags in localStorage.)
  function resetLocalGameState() {
    roleViewed = false; roleFlyDone = false; roleCardHeld = false;
    histOpen = false; lastBannerKey = ''; lastWaitingJson = '';
    resolvedNightKey = '';
    nightCovered = false; nightCoverAutoKey = ''; nightAckKey = '';
    nightCoverMine = null; nightCoverRole = null;
    clearTimeout(hostTimer); hostTimer = null;
  }
  // BGM: host device only, starts after host taps Start (autoplay policy)
  var bgmAudio = null, bgmTrack = null, bgmUnlocked = false;
  var bgmMuted = localStorage.getItem('mafia-bgm-muted') === '1';
  function bgmTrackFor(phase) {
    if (phase === 'night' || phase === 'roleCheck') return 'night.mp3';
    if (phase === 'morning' || phase === 'discuss' || phase === 'result') return 'day.mp3';
    if (phase === 'vote' || phase === 'voteResult') return 'vote.mp3';
    if (phase === 'defense' || phase === 'yesno') return 'final.mp3';
    return null;
  }
  function stopBgm() {
    if (bgmAudio) { bgmAudio.pause(); bgmAudio.removeAttribute('src'); bgmAudio.load(); }
    bgmTrack = null;
  }
  function updateBgm() {
    if (mode !== 'host' || !bgmUnlocked || bgmMuted || !state.meta) { stopBgm(); return; }
    var track = bgmTrackFor(state.meta.phase);
    if (!track) { stopBgm(); return; }
    if (track === bgmTrack && bgmAudio && !bgmAudio.paused) return;
    if (!bgmAudio) { bgmAudio = new Audio(); bgmAudio.loop = true; bgmAudio.volume = 0.35; }
    if (track !== bgmTrack) { bgmTrack = track; bgmAudio.src = track; }
    var p = bgmAudio.play();
    if (p && p.catch) p.catch(function () {});
  }


  // Tap handling that survives Firebase re-renders: a click is swallowed
  // when render() replaces the element between pointerdown and pointerup,
  // so main-screen controls must not rely on click. tap() fires on
  // pointerdown (fixed banner / night buttons, same pattern as vote
  // targets). tapScroll() is for scrollable pages (lobby, ended, home):
  // it records pointerdown and fires on a document-level pointerup only
  // if the finger barely moved, so scrolling past a button does not
  // trigger it, yet a re-render in between cannot swallow the tap.
  // Sheet/menu internals keep onclick: render() is suppressed while any
  // .mk-menu is open, so their DOM is never replaced mid-tap.
  function tap(el, fn) {
    if (!el) return;
    el.onpointerdown = function (e) {
      if (el.disabled) return;
      e.preventDefault();
      fn(e);
    };
  }
  function tapScroll(el, fn) {
    if (!el) return;
    el.onpointerdown = function (e) {
      if (el.disabled) return;
      var x = e.clientX, y = e.clientY, pid = e.pointerId;
      var up = function (ev) {
        if (ev.pointerId !== pid) return;
        document.removeEventListener('pointerup', up);
        document.removeEventListener('pointercancel', cancel);
        if (Math.abs(ev.clientX - x) < 14 && Math.abs(ev.clientY - y) < 14) fn(ev);
      };
      var cancel = function (ev) {
        if (ev.pointerId !== pid) return;
        document.removeEventListener('pointerup', up);
        document.removeEventListener('pointercancel', cancel);
      };
      document.addEventListener('pointerup', up);
      document.addEventListener('pointercancel', cancel);
    };
  }

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function brand() { return '<div class="mk-brand" style="font-size:19px">MAFIA</div>'; }
  function langToggle() {
    return '<div class="mk-lang"><button data-lang="ko" class="' + (lang === 'ko' ? 'on' : '') + '">한글</button>' +
      '<button data-lang="en" class="' + (lang === 'en' ? 'on' : '') + '">English</button></div>';
  }
  function bindLang() {
    app.querySelectorAll('.mk-lang button').forEach(function (b) {
      tapScroll(b, function () {
        lang = b.dataset.lang; localStorage.setItem('mafia-lang', lang);
        t = window.MafiaI18n.makeT(lang);
        render();
      });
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
  function plist(list, waitingIds, kickable) {
    return '<div class="mk-players">' + list.map(function (p) {
      var wait = waitingIds && waitingIds.indexOf(p.id) >= 0;
      var kick = kickable && p.id !== uid;
      return '<span class="mk-p' + (p.alive ? '' : ' dead') + (wait ? ' wait' : '') + '"' +
        (kick ? ' data-kick="' + esc(p.id) + '" data-nick="' + esc(p.nick) + '" style="cursor:pointer" title="' + esc(t('kick')) + '"' : '') + '>' +
        esc(p.nick) + (kick ? ' \u00d7' : '') + (wait ? '<span class="mk-dot off"></span>' : '') + '</span>';
    }).join('') + '</div>';
  }
  function yesnoChips() {
    var yn = (state.pub || {}).yesno || {};
    return '<div class="mk-players" style="justify-content:center;margin:16px 0 4px">' +
      alivePlayers().map(function (p) {
        var mark = p.id === state.meta.defenseTarget ? '\u2696\uFE0F'
          : yn[p.id] === 'yes' ? '\uD83D\uDC4E'
          : yn[p.id] === 'no' ? '\uD83D\uDC4D' : '\u2753';
        return '<span class="mk-p">' + esc(p.nick) +
          '<span style="font-size:16px;line-height:1">' + mark + '</span></span>';
      }).join('') + '</div>';
  }
  function bindKick() {
    app.querySelectorAll('[data-kick]').forEach(function (el) {
      tapScroll(el, function () {
        var pid = el.dataset.kick, nick = el.dataset.nick;
        showSheet(t('kickAsk', { name: nick }), t('kickDesc'), [
          { label: t('kick'), cls: 'mk-btn danger', fn: function () {
              roomRef.child('players/' + pid).remove();
            } },
          { label: t('cancel'), cls: 'mk-btn ghost', fn: null }
        ]);
      });
    });
  }
  function phaseLabel() {
    var m = state.meta || {};
    var names = { lobby: t('roomOpen'), roleCheck: t('roleCheck'),
      night: t('night') + ' ' + m.day, morning: t('morning'),
      discuss: t('day') + ' ' + m.day + ' · ' + t('discussion'),
      vote: t('day') + ' ' + m.day + ' · ' + t('vote'),
      defense: t('finalDefense'), yesno: t('defenseOver'),
      voteResult: t('voteResults'), result: t('voteResults'), ended: t('voteResults') };
    return names[m.phase] || m.phase || '';
  }
  function requestWakeLock() {
    if (!('wakeLock' in navigator)) return;
    navigator.wakeLock.request('screen').then(function (wl) { wakeLock = wl; }).catch(function () {});
  }
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible' && mode) requestWakeLock();
  });

  // ---------- entry screens ----------
  function renderHome() {
    updateNightCover(null, null, true);
    app.innerHTML = brand() + langToggle() +
      '<div class="mk-h">' + t('joinGame') + '</div>' +
      '<p class="mk-sub">' + t('joinDesc') + '</p><div style="height:18px"></div>' +
      '<div class="mk-label" style="text-align:left;margin-bottom:8px">' + t('nickname') + '</div>' +
      '<input class="mk-input" id="in-nick" maxlength="10" value="' + esc(myNick) + '">' +
      '<div style="height:14px"></div><button class="mk-btn" id="btn-join">' + t('join') + '</button>' +
      '<div style="height:110px"></div><div class="mk-h" style="font-size:26px">' + t('hostRoom') + '</div>' +
      '<p class="mk-sub">' + t('hostDesc') + '</p>' +
      '<div style="height:14px"></div><button class="mk-btn teal" id="btn-host">' + t('createRoom') + '</button>' +
      '<p class="mk-note" id="home-err" style="color:#ff9a9a;margin-top:12px">' + esc(homeNotice) + '</p>' +
      '<div class="mk-spacer"></div>' + versionFooter();
    bindLang();
    tapScroll(document.getElementById('btn-host'), function () {
      var nick = document.getElementById('in-nick').value.trim();
      if (!nick) { document.getElementById('home-err').textContent = t('enterNick'); return; }
      askHostPassword(nick);
    });
    tapScroll(document.getElementById('btn-join'), function () {
      var nick = document.getElementById('in-nick').value.trim();
      var err = document.getElementById('home-err');
      if (!nick) { err.textContent = t('enterNick'); return; }
      joinRoom(FIXED_CODE, nick, err);
    });
  }

  function askHostPassword(nick) {
    var el = document.createElement('div'); el.className = 'mk-menu';
    el.innerHTML = '<div class="sheet"><button class="mk-close" data-close aria-label="' +
      esc(t('close')) + '">\u00d7</button>' +
      '<div style="font-weight:900;font-size:18px;margin-bottom:4px">' + t('hostPassTitle') + '</div>' +
      '<p class="mk-sub" style="margin-bottom:12px">' + t('hostPassDesc') + '</p>' +
      '<input class="mk-input" id="in-hostpass" type="password" inputmode="numeric" autocomplete="off">' +
      '<p class="mk-note" id="hostpass-err" style="color:#ff9a9a;margin-top:10px"></p>' +
      '<div style="height:12px"></div><button class="mk-btn teal" id="btn-hostpass">' + t('createRoom') + '</button>' +
      '<div style="height:10px"></div><button class="mk-btn ghost" data-close>' + t('cancel') + '</button></div>';
    document.body.appendChild(el);
    function close() { el.remove(); }
    el.querySelectorAll('[data-close]').forEach(function (b) { b.onclick = close; });
    el.onclick = function (e) { if (e.target === el) close(); };
    var inp = el.querySelector('#in-hostpass');
    inp.focus();
    function submit() {
      if (inp.value === HOST_PASS) { close(); createRoom(nick); }
      else { el.querySelector('#hostpass-err').textContent = t('hostPassWrong'); inp.value = ''; inp.focus(); }
    }
    el.querySelector('#btn-hostpass').onclick = submit;
    inp.onkeydown = function (e) { if (e.key === 'Enter') submit(); };
  }

  function homeProgress(msg) {
    var e = document.getElementById('home-err');
    if (e) { e.style.color = '#ffd97a'; e.textContent = msg; }
  }
  function createRoom(nick, retried) {
    mode = 'host'; code = FIXED_CODE; myNick = nick;
    homeProgress(t('creatingRoom'));
    localStorage.setItem('mafia-nick', nick);
    roomRef = db.ref('rooms/' + code);
    roomRef.child('meta').once('value').then(function (snap) {
      if (snap.exists()) {
        var old = snap.val() || {};
        var stale = ['ended', 'stopped', 'deleted'].indexOf(old.status) >= 0 ||
          (old.createdAt && Date.now() - old.createdAt > 24 * 3600 * 1000);
        if (old.hostUid === uid && !stale) {
          return null; // my room already: resume it as-is
        }
      }
      var players = {};
      players[uid] = { nick: nick, alive: true, joinedAt: Date.now(), connected: true };
      return roomRef.set({
        meta: { hostUid: uid, hostLang: lang, status: 'lobby', phase: 'lobby', day: 1, version: 2,
                hostProof: HOST_PASS,
                phaseEndsAt: null, announcement: null, defenseTarget: null, createdAt: Date.now() },
        players: players, pub: { waiting: [] }
      });
    }).then(function () {
      joinedOnce = true;
      localStorage.setItem('mafia-host-room', code);
      localStorage.setItem('mafia-session', JSON.stringify({ mode: 'host', code: code }));
      requestWakeLock(); listenRoom(); render();
      // proof was only for the rules check during takeover; don't leave it in meta
      setTimeout(function () { roomRef.child('meta/hostProof').remove(); }, 1500);
    }).catch(function (e) {
      if (!retried && /permission/i.test(e.message || '')) {
        // Existing host still connected: rules block direct overwrite.
        // Ask that host device (via claims) to reset the room, then retry.
        homeProgress(t('resettingRoom'));
        var sendClaim = function () {
          return roomRef.child('claims/' + uid).set({ nick: nick, at: Date.now(), takeover: true, pass: HOST_PASS });
        };
        sendClaim()
          .then(function () {
            var tries = 0;
            var iv = setInterval(function () {
              tries++;
              if (tries % 5 === 0) sendClaim().catch(function () {});
              roomRef.child('meta').once('value').then(function (snap) {
                var m = snap.val() || {};
                if (!snap.exists() || m.status === 'deleted' || m.hostUid === uid) {
                  clearInterval(iv); createRoom(nick, true);
                } else if (tries >= 20) {
                  clearInterval(iv); alert(t('takeoverFailed'));
                }
              });
            }, 1000);
          }).catch(function () { alert(t('takeoverFailed')); });
        return;
      }
      if (e.message !== 'room-in-use') alert(e.message);
    });
  }

  function joinRoom(c, nick, errEl) {
    var ref = db.ref('rooms/' + c);
    ref.child('meta').once('value').then(function (snap) {
      if (!snap.exists() || ['deleted'].indexOf(snap.val().status) >= 0) { waitForHost(nick); return null; }
      var meta = snap.val();
      return ref.child('players').once('value').then(function (ps) {
        var players = ps.val() || {};
        var existingId = Object.keys(players).find(function (id) { return players[id].nick === nick; });
        if (existingId && existingId !== uid && players[existingId].connected) {
          errEl.textContent = t('nickTaken'); return null;
        }
        if (!existingId && Object.keys(players).length >= 13) {
          errEl.textContent = t('roomFull'); return null;
        }
        if (meta.status !== 'lobby' && !existingId) {
          errEl.textContent = t('gameInProgress'); return null;
        }
        mode = 'player'; code = c; roomRef = ref; myNick = nick;
        localStorage.setItem('mafia-nick', nick);
        localStorage.setItem('mafia-room', c);
        localStorage.setItem('mafia-session', JSON.stringify({ mode: 'player', code: c }));
        if (existingId && existingId !== uid) {
          awaitingClaim = true;
          // nickname re-entry on a new device: ask host to rebind identity
          return ref.child('claims/' + uid).set({ nick: nick, at: Date.now() }).then(function () {
            requestWakeLock(); listenRoom(); render();
          });
        }
        var me = players[uid] || { nick: nick, alive: true, joinedAt: Date.now() };
        me.nick = nick; me.connected = true;
        return ref.child('players/' + uid).set(me).then(function () {
          joinedOnce = true;
          ref.child('players/' + uid + '/connected').onDisconnect().set(false);
          requestWakeLock(); listenRoom(); render();
        });
      });
    }).catch(function (e) { errEl.textContent = e.message; });
  }

  function waitForHost(nick) {
    myNick = nick;
    localStorage.setItem('mafia-nick', nick);
    app.innerHTML = brand() + langToggle() +
      '<div class="mk-h">' + t('waitingHost') + '</div>' +
      '<p class="mk-sub">' + t('waitingHostDesc') + '</p>' +
      '<div class="mk-spacer"></div>' +
      '<button class="mk-btn ghost" id="btn-cancel-wait">' + t('cancel') + '</button>';
    bindLang();
    var ref = db.ref('rooms/' + FIXED_CODE + '/meta');
    waitingHostRef = ref;
    tapScroll(document.getElementById('btn-cancel-wait'), function () {
      ref.off(); waitingHostRef = null; renderHome();
    });
    ref.on('value', function (snap) {
      if (snap.exists() && snap.val().status === 'lobby') {
        ref.off(); waitingHostRef = null;
        joinRoom(FIXED_CODE, nick, { textContent: '' });
      }
    });
  }

  function freshSecret(v) {
    if (!v) return null;
    if (state.meta && state.meta.gameId && v.gameId !== state.meta.gameId) return null;
    if (state.meta && state.meta.status === 'lobby') return null;
    return v;
  }
  function listen(ref, cb, errCb) {
    attachedRefs.push(ref);
    ref.on('value', cb, errCb);
  }
  function detachRoomListeners() {
    // roomRef.off() alone does NOT detach child-path listeners, so every
    // ref we attached is tracked and detached explicitly; otherwise
    // leave + rejoin stacks duplicate listeners on this device.
    attachedRefs.forEach(function (r) { r.off(); });
    attachedRefs = [];
    ownListened = {};
    if (waitingHostRef) { waitingHostRef.off(); waitingHostRef = null; }
  }
  function listenRoom() {
    listen(roomRef.child('meta'), function (s) { state.meta = s.val(); onState(); });
    listen(roomRef.child('players'), function (s) { state.players = s.val() || {}; onState(); });
    listen(roomRef.child('pub'), function (s) { state.pub = s.val() || {}; onState(); });
    if (mode === 'host') {
      listen(roomRef.child('secret'), function (s) { state.allSecret = s.val() || {}; onState(); });
      listen(roomRef.child('actions'), function (s) { state.allActions = s.val() || {}; onState(); });
      listen(roomRef.child('claims'), function (s) { handleClaims(s.val() || {}); });
      listen(roomRef.child('mafiaPicks'), function (s) { state.mafiaPicks = s.val() || {}; onState(); });
      listen(roomRef.child('secret/' + uid), function (s) { state.rawSecret = s.val(); state.secret = freshSecret(state.rawSecret); onState(); });
    } else {
      listen(roomRef.child('secret/' + uid), function (s) { state.rawSecret = s.val(); state.secret = freshSecret(state.rawSecret); onState(); });
      listenOwnActions();
      listen(roomRef.child('mafiaPicks'), function (s) { state.mafiaPicks = s.val() || {}; onState(); },
        function () { /* not mafia: no access, fine */ });
    }
    listen(db.ref('.info/connected'), function (s) {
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
  function listenOwnActions() {
    listen(roomRef.child('actions/ready/' + uid), function (s) {
      state.allActions = state.allActions || {};
      state.allActions.ready = state.allActions.ready || {};
      state.allActions.ready[uid] = s.val();
      onState();
    });
  }
  function ensureOwnNightListener() {
    if (mode === 'host' || !roomRef || !state.meta) return;
    var day = state.meta.day;
    // Attach once per path while in the room (paths repeat every game,
    // so day alone must not gate this across restarts).
    ['n' + day, 'sus' + day, 'ackV' + day, 'ackR' + day].forEach(function (k) {
      if (ownListened[k]) return;
      ownListened[k] = true;
      listen(roomRef.child('actions/' + k + '/' + uid), function (s) {
        state.allActions = state.allActions || {};
        state.allActions[k] = state.allActions[k] || {};
        state.allActions[k][uid] = s.val() || {};
        onState();
      });
    });
  }
  function onState() {
    if (state.meta) {
      var gid = state.meta.gameId || null;
      if (gid !== lastGameId) {
        // New game (or back to lobby): drop every per-game local guard.
        if (lastGameId !== null || gid !== null) resetLocalGameState();
        lastGameId = gid;
      }
      if (state.meta.status === 'lobby' || state.meta.status === 'ended' ||
          state.meta.status === 'stopped') {
        clearTimeout(hostTimer); hostTimer = null;
      }
    }
    if (state.rawSecret !== undefined) state.secret = freshSecret(state.rawSecret);
    ensureOwnNightListener();
    if (!state.meta) return;
    if (mode === 'host') hostDrive();
    updateBgm();
    render();
  }

  // ---------- host adjudication ----------
  function setMeta(patch) { return roomRef.child('meta').update(patch); }
  function aliveIds() { return alivePlayers().map(function (p) { return p.id; }); }
  function yesnoVoters() {
    return aliveIds().filter(function (id) { return id !== state.meta.defenseTarget; });
  }
  function rolesMap() {
    var r = {};
    Object.keys(state.allSecret || {}).forEach(function (id) {
      if (!state.players[id]) return; // stale secret from a previous game
      if (state.meta && state.meta.gameId && state.allSecret[id].gameId !== state.meta.gameId) return;
      r[id] = state.allSecret[id].role;
    });
    return r;
  }
  function nightKey() { return 'n' + state.meta.day; }
  function nightActions() { return (state.allActions || {})[nightKey()] || {}; }

  var CONFIG_ROLES = ['mafia', 'traitor', 'police', 'doctor', 'medium', 'politician', 'lovers', 'soldier'];
  function defaultCounts(n) {
    var counts = { mafia: 0, traitor: 0, police: 0, doctor: 0, medium: 0, politician: 0, lovers: 0, soldier: 0, citizen: 0 };
    (G.rolesForCount(n) || []).forEach(function (r) {
      if (r === 'loverA' || r === 'loverB') counts.lovers++;
      else counts[r]++;
    });
    return counts;
  }
  function currentCounts(n) {
    var cfg = (state.meta || {}).roleConfig;
    if (cfg && cfg.count === n && cfg.counts) {
      var c = defaultCounts(n), ok = true, total = 0;
      Object.keys(c).forEach(function (k) {
        var v = cfg.counts[k];
        if (typeof v !== 'number' || v < 0) ok = false; else { c[k] = v; total += v; }
      });
      if (ok && total === n && c.mafia >= 1 && c.traitor <= 1 &&
          c.mafia + c.traitor < n - c.mafia - c.traitor) return c;
    }
    return defaultCounts(n);
  }
  function countsToRoles(counts) {
    var roles = [];
    CONFIG_ROLES.forEach(function (r) {
      if (r === 'lovers') { if (counts.lovers >= 2) roles.push('loverA', 'loverB'); }
      else for (var i = 0; i < counts[r]; i++) roles.push(r);
    });
    for (var i = 0; i < counts.citizen; i++) roles.push('citizen');
    return roles;
  }
  function adjustRole(role, delta) {
    var n = playersList().length;
    var c = currentCounts(n);
    var step = role === 'lovers' ? 2 : 1;
    var next = c[role] + delta * step;
    if (role === 'mafia') { if (next < 1 || next + c.traitor >= n - next - c.traitor) return; }
    else if (role === 'traitor') {
      if (next < 0 || next > 1) return;
      if (c.mafia + next >= n - c.mafia - next) return;
    }
    else if (role === 'lovers') { if (next !== 0 && next !== 2) return; }
    else if (next < 0 || next > 2) return;
    if (delta > 0 && c.citizen < step) return;
    c[role] = next;
    c.citizen -= delta * step;
    roomRef.child('meta/roleConfig').set({ count: n, counts: c });
  }
  var MAFIA_SIDE_ROLES = ['mafia', 'traitor'];
  var CITIZEN_SIDE_ROLES = ['police', 'doctor', 'medium', 'politician', 'lovers', 'soldier', 'citizen'];
  function sideIcon(side) {
    return side === 'mafia'
      ? '<svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor"><path d="M12 1 L23 12 L12 23 L1 12 Z"/></svg>'
      : '<svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor"><path d="M12 1 L21 5 V11 C21 17 17 21 12 23 C7 21 3 17 3 11 V5 Z"/></svg>';
  }
  function sideLabel(side) { return t(side === 'mafia' ? 'mafiaSide' : 'citizenSideGroup'); }
  function sideHeadHtml(side, total) {
    return '<div class="mk-side-head ' + side + '">' + sideIcon(side) + '<span>' +
      esc(sideLabel(side)) + '</span>' +
      '<span class="mk-side-total">' + total + '</span></div>';
  }
  function roleDescKey(r) {
    var base = (r === 'lovers' || r === 'loverA' || r === 'loverB') ? 'lover' : r;
    return 'roleDesc' + base.charAt(0).toUpperCase() + base.slice(1);
  }
  function roleName(r) {
    if (r === 'lovers' || r === 'loverA' || r === 'loverB') return t('lovers');
    return G.ROLE_INFO[r][lang] || G.ROLE_INFO[r].en;
  }
  function helpBtn(r) {
    return '<button class="mk-qbtn" data-help="' + r + '" aria-label="' +
      esc(roleName(r)) + ' ?">?</button>';
  }
  function showRoleHelp(r) {
    var el = document.createElement('div'); el.className = 'mk-menu mk-help-menu';
    el.innerHTML = '<div class="sheet"><button class="mk-close" data-close aria-label="' +
      esc(t('close')) + '">\u00d7</button>' +
      '<div style="font-weight:900;font-size:18px;margin-bottom:6px">' + esc(roleName(r)) + '</div>' +
      '<p class="mk-sub" style="line-height:1.6">' + esc(t(roleDescKey(r))) + '</p>' +
      '<div style="height:16px"></div><button class="mk-btn ghost" data-close>' + t('close') + '</button></div>';
    document.body.appendChild(el);
    function close() { el.remove(); if (!document.querySelector('.mk-menu')) render(); }
    el.querySelectorAll('[data-close]').forEach(function (b) { b.onclick = close; });
    el.onclick = function (e) { if (e.target === el) close(); };
  }
  function bindRoleHelp(root) {
    (root || document).querySelectorAll('.mk-qbtn').forEach(function (b) {
      tapScroll(b, function (e) { e.stopPropagation(); showRoleHelp(b.dataset.help); });
    });
  }
  function roleConfigHtml(editable) {
    var n = playersList().length;
    if (n < 3) return '';
    var c = currentCounts(n);
    var rowHtml = function (r) {
      var btns = '';
      if (editable && r !== 'citizen') {
        btns = '<span class="mk-stepper">' +
          '<button class="mk-step" data-role="' + r + '" data-d="-1">\u2212</button>' +
          '<b>' + c[r] + '</b>' +
          '<button class="mk-step" data-role="' + r + '" data-d="1">+</button></span>';
      } else {
        btns = '<b class="mk-role-count">' + c[r] + '</b>';
      }
      return '<div class="mk-role-row"><span class="mk-role-name">' + esc(roleName(r)) +
        helpBtn(r) + '</span>' + btns + '</div>';
    };
    var sideTotal = function (roles) {
      return roles.reduce(function (sum, r) { return sum + c[r]; }, 0);
    };
    var col = function (side, roles) {
      return '<div class="mk-role-col ' + side + '">' + sideHeadHtml(side, sideTotal(roles)) +
        roles.map(rowHtml).join('') + '</div>';
    };
    return '<div style="height:16px"></div><div class="mk-label" style="text-align:left;margin-bottom:9px">' +
      t('roleConfig') + '</div><div class="mk-role-cols">' +
      col('mafia', MAFIA_SIDE_ROLES) + col('citizen', CITIZEN_SIDE_ROLES) + '</div>';
  }
  function bindRoleConfig() {
    document.querySelectorAll('.mk-step').forEach(function (b) {
      tapScroll(b, function () { adjustRole(b.dataset.role, parseInt(b.dataset.d, 10)); });
    });
    bindRoleHelp(document);
  }

  function startGame() {
    var list = playersList();
    if (list.length < 3) return;
    bgmUnlocked = true; // host tap = user gesture, unlocks audio
    var roles = G.shuffle(countsToRoles(currentCounts(list.length)));
    var setup = {};
    roles.forEach(function (r) { setup[r] = (setup[r] || 0) + 1; });
    var secret = {}, players = {};
    list.forEach(function (p, i) {
      secret[p.id] = { role: roles[i], policeHistory: {}, mediumHistory: [], soldierShieldUsed: false };
      if (roles[i] === 'mafia') {
        var mates = list.filter(function (q, j) { return roles[j] === 'mafia' && q.id !== p.id; });
        secret[p.id].teammates = mates.map(function (q) { return q.nick; });
        secret[p.id].teammateIds = mates.map(function (q) { return q.id; });
      }
      if (roles[i] === 'loverA' || roles[i] === 'loverB') {
        var other = list.find(function (q, j) {
          return (roles[j] === 'loverA' || roles[j] === 'loverB') && q.id !== p.id;
        });
        if (other) secret[p.id].loverName = other.nick;
      }
      players[p.id] = { nick: p.nick, alive: true, joinedAt: p.joinedAt || Date.now(), connected: !!p.connected };
    });
    resetLocalGameState();
    var gameId = Date.now();
    Object.keys(secret).forEach(function (id) { secret[id].gameId = gameId; });
    var upd = {
      secret: secret, players: players, actions: null, mafiaPicks: null, claims: null,
      pub: { waiting: list.map(function (p) { return p.id; }), votes: {}, yesno: {}, reveal: null, result: null, notices: {} },
      'meta/status': 'playing', 'meta/phase': 'roleCheck', 'meta/day': 1,
      'meta/phaseEndsAt': null, 'meta/announcement': null, 'meta/defenseTarget': null,
      'meta/lastExecuted': null, 'meta/setup': setup, 'meta/gameId': gameId
    };
    // explicitly erase stale entries from the previous game (deep-merge safe)
    Object.keys(state.allSecret || {}).forEach(function (id) {
      if (!secret[id]) upd['secret/' + id] = null;
    });
    Object.keys(state.players || {}).forEach(function (id) {
      if (!players[id]) upd['players/' + id] = null;
    });
    state.secret = null; state.allSecret = {}; state.mafiaPicks = {}; state.allActions = {};
    roomRef.update(upd);
  }
  function toLobby() {
    var players = {};
    playersList().forEach(function (p) {
      players[p.id] = { nick: p.nick, alive: true, joinedAt: p.joinedAt || Date.now(), connected: !!p.connected };
    });
    state.secret = null; state.allSecret = {}; state.mafiaPicks = {}; state.allActions = {};
    resetLocalGameState();
    roomRef.update({
      players: players, secret: null, actions: null, mafiaPicks: null, claims: null,
      pub: { waiting: [], notices: {} },
      'meta/status': 'lobby', 'meta/phase': 'lobby', 'meta/day': 1,
      'meta/phaseEndsAt': null, 'meta/announcement': null, 'meta/defenseTarget': null
    });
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
    var m = state.meta || {};
    var gid = m.gameId || null, phase = m.phase, day = m.day;
    hostTimer = setTimeout(function () {
      // A timer from a previous game must never fire into a restarted
      // game that happens to reach the same phase name.
      var cur = state.meta || {};
      if ((cur.gameId || null) !== gid || cur.phase !== phase || cur.day !== day) return;
      fn();
    }, Math.max(0, ms));
  }

  function hostDrive() {
    var m = state.meta;
    if (!m || m.status === 'lobby' || m.status === 'stopped' || m.status === 'ended') return;
    var plist0 = playersList();
    if (!plist0.length) return; // partial state after refresh: meta before players
    var roles0 = rolesMap();
    if (plist0.some(function (p) { return !roles0[p.id]; })) return; // secret not loaded yet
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
      syncSuspicionDots();
      var acts = nightActions();
      var alive = aliveIds();
      var roles = rolesMap();
      var aliveMafia = alive.filter(function (id) { return roles[id] === 'mafia'; });
      var picks = ((state.mafiaPicks || {})[nightKey()]) || {};
      var agreed = day > 1 ? G.mafiaKillDecided(picks, aliveMafia) : 'night1';
      if (agreed && agreed !== 'night1' && (roles[agreed] === 'mafia' || alive.indexOf(agreed) < 0)) agreed = null;
      var waitingN = alive.filter(function (id) {
        var r = roles[id];
        // Suspicion-pick-only roles never block the night.
        if (r === 'citizen' || r === 'politician' || r === 'traitor') return false;
        if (r === 'loverA' || r === 'loverB') return day === 1 && !(acts[id] && acts[id].done);
        if (day === 1 && (r === 'doctor' || r === 'medium' || r === 'soldier')) return false;
        if (r === 'mafia' && day > 1) return !agreed;
        return !(acts[id] && acts[id].done);
      });
      syncWaiting(waitingN);
      if (day > 1 && aliveMafia.length && !agreed) return;
      if (!waitingN.length) resolveNightPhase(agreed);
      return;
    }

    // Safety net: a decided game must never keep playing. Morning/result
    // screens still show first (handled in their own branches / advance).
    if (phase === 'discuss' || phase === 'vote' || phase === 'defense' ||
        phase === 'yesno' || (phase === 'night' && day > 1)) {
      if (checkWinAndEnd()) return;
    }

    if (phase === 'morning') {
      // If the night kill decided the game (e.g. mafia 1 vs citizen 1),
      // end after the morning announcement instead of going to discussion.
      // (Previously a separate endGame timer was clobbered by this
      // discussion timer via scheduleHost's clearTimeout.)
      var psM = playersList().map(function (p) {
        return { alive: !!p.alive, role: roles0[p.id] };
      });
      var winnerM = G.checkWin(psM);
      scheduleHost((m.phaseEndsAt || 0) - Date.now(), function () {
        if (state.meta.phase !== 'morning') return;
        if (winnerM) { endGame(winnerM); return; }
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
      if (!waitingV.length || G.voteDecided(votes, rolesMap(), aliveIds())) {
        var tally = G.tallyVotes(votes, rolesMap());
        if (!tally.topId) pushNotice(tally.tie ? 'tie' : 'noExecution', null);
        var voteUpd = {
          'pub/result': tally.topId ? { kind: 'defenseNext', name: nickOf(tally.topId) }
            : { kind: tally.tie ? 'tie' : 'noExecution' },
          'pub/waiting': aliveIds()
        };
        voteUpd['actions/ackV' + day] = null; // never inherit a stale ack
        roomRef.update(voteUpd);
        setMeta({ phase: 'voteResult', phaseEndsAt: Date.now() + RESULT_SEC * 1000,
                  defenseTarget: tally.topId || null });
      }
      return;
    }
    if (phase === 'defense') {
      scheduleHost((m.phaseEndsAt || 0) - Date.now(), function () {
        if (state.meta.phase !== 'defense') return;
        roomRef.update({ 'pub/yesno': {}, 'pub/waiting': yesnoVoters() });
        setMeta({ phase: 'yesno', phaseEndsAt: null });
      });
      return;
    }
    if (phase === 'yesno') {
      var yn = (state.pub || {}).yesno || {};
      var waitingY = yesnoVoters().filter(function (id) { return !yn[id]; });
      syncWaiting(waitingY);
      if (!waitingY.length || G.yesNoDecided(yn, rolesMap(), yesnoVoters())) resolveYesNo(yn);
      return;
    }
    if (phase === 'voteResult' || phase === 'result') {
      var ackKey = (phase === 'voteResult' ? 'ackV' : 'ackR') + day;
      var acks = (state.allActions || {})[ackKey] || {};
      var waitingA = playersList().filter(function (p) {
        return p.alive && !(acks[p.id] && acks[p.id].done); // dead players never gate result screens
      }).map(function (p) { return p.id; });
      syncWaiting(waitingA);
      var advance = function () {
        if (state.meta.phase !== phase) return;
        if (phase === 'voteResult') {
          if (state.meta.defenseTarget) {
            pushNotice('defense', nickOf(state.meta.defenseTarget));
            setMeta({ phase: 'defense',
                      phaseEndsAt: Date.now() + DEFENSE_SEC * 1000 });
          } else {
            if (checkWinAndEnd()) return;
            beginNight(state.meta.day + 1);
          }
        } else {
          if (checkWinAndEnd()) return;
          beginNight(state.meta.day + 1);
        }
      };
      if (!waitingA.length) { advance(); return; }
      scheduleHost((m.phaseEndsAt || 0) - Date.now(), advance);
      return;
    }
  }
  var lastWaitingJson = '';
  function syncWaiting(ids) {
    var m = state.meta || {};
    var j = (m.gameId || '') + ':' + m.phase + ':' + m.day + ':' +
      JSON.stringify(ids.slice().sort());
    if (j === lastWaitingJson) return;
    lastWaitingJson = j;
    roomRef.child('pub/waiting').set(ids);
  }

  function noticeList() {
    var raw = (state.pub || {}).notices || {};
    var list = Array.isArray(raw) ? raw.slice() : Object.keys(raw).map(function (k) { return raw[k]; });
    var seen = {};
    return list.filter(function (n) {
      if (!n || seen[n.key]) return false;
      seen[n.key] = true; return true;
    }).sort(function (a, b) { return (a.ts || 0) - (b.ts || 0); });
  }
  function pushNotice(kind, name) {
    var key = state.meta.day + ':' + kind + ':' + (name || '');
    var node = key.replace(/[.#$[\]/]/g, '_');
    roomRef.child('pub/notices/' + node).set({
      key: key, day: state.meta.day, phase: state.meta.phase,
      kind: kind, name: name || null, ts: Date.now()
    });
  }
  function beginNight(day) {
    // medium history entry for tonight
    var roles = rolesMap();
    var mediumIds = Object.keys(roles).filter(function (id) { return roles[id] === 'medium'; });
    var updates = {
      'meta/phase': 'night', 'meta/day': day, 'meta/phaseEndsAt': null,
      'meta/announcement': null, 'meta/defenseTarget': null,
      'pub/waiting': aliveIds(), 'pub/result': null
    };
    if (day > 1) {
      // Yesterday's per-day nodes are no longer read; delete them so the
      // single room does not grow day by day within a long game.
      updates['actions/n' + (day - 1)] = null;
      updates['actions/ackV' + (day - 1)] = null;
      updates['actions/ackR' + (day - 1)] = null;
      updates['mafiaPicks/n' + (day - 1)] = null;
      updates['pub/suspicion/n' + (day - 1)] = null;
      updates['actions/sus' + (day - 1)] = null;
    }
    mediumIds.forEach(function (mediumId) {
    if (state.players[mediumId] && state.players[mediumId].alive) {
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
    });
    roomRef.update(updates);
  }

  // Suspicion picks (every role, after its night action) are aggregated
  // by the host into anonymous
  // colored dots under pub/suspicion: target -> [colorIndex]. Who picked
  // whom never leaves the private actions node.
  var DOT_COLORS = ['#f0c268','#ff9a9a','#9fd8ff','#a9efc6','#d3a6ff','#ffb37a',
    '#7ae7d4','#ff8fd0','#c9f27a','#8fa8ff','#f27a7a','#7ad4f2','#e8e3a1'];
  function dotColorIndex(id) {
    var order = playersList().map(function (p) { return p.id; });
    return Math.max(0, order.indexOf(id)) % DOT_COLORS.length;
  }
  function syncSuspicionDots() {
    var roles = rolesMap(), acts = nightActions(), day = state.meta.day;
    var sus = (state.allActions || {})['sus' + day] || {};
    var dots = {};
    Object.keys(roles).forEach(function (id) {
      if (!state.players[id] || !state.players[id].alive) return;
      var target = (sus[id] && sus[id].pick) ||
        (roles[id] === 'citizen' && acts[id] && acts[id].pick);
      if (!target || target === id) return;
      if (!state.players[target] || !state.players[target].alive) return;
      (dots[target] = dots[target] || []).push(dotColorIndex(id));
    });
    Object.keys(dots).forEach(function (k) { dots[k].sort(function (a,b){return a-b;}); });
    var cur = ((state.pub || {}).suspicion || {})['n' + day] || {};
    if (JSON.stringify(cur) !== JSON.stringify(dots)) {
      roomRef.child('pub/suspicion/n' + day).set(dots);
    }
  }

  // police result + soldier intel + traitor detect, written by host on confirm
  function processNightSideEffects() {
    var rolesT = rolesMap(), actsT = nightActions();
    Object.keys(rolesT).filter(function (id) { return rolesT[id] === 'traitor'; })
    .forEach(function (tid) {
      var sec = state.allSecret[tid] || {};
      if (sec.traitorDetect) return; // once per game
      if (!actsT[tid] || !actsT[tid].pick || !actsT[tid].locked) return;
      var target = actsT[tid].pick;
      if (target === tid || !state.players[target] || !state.players[target].alive) return;
      roomRef.child('secret/' + tid + '/traitorDetect').set({
        target: target, name: nickOf(target),
        result: rolesT[target] === 'mafia' ? 'mafia' : 'citizen', night: state.meta.day
      });
    });
    var roles = rolesMap(), acts = nightActions(), day = state.meta.day;
    Object.keys(roles).filter(function (id) { return roles[id] === 'police'; })
    .forEach(function (policeId) {
      if (!acts[policeId] || !acts[policeId].pick || !acts[policeId].locked) return;
      var target = acts[policeId].pick;
      var hist = (state.allSecret[policeId] || {}).policeHistory || {};
      var alreadyTonight = Object.keys(hist).some(function (id) {
        return hist[id] && hist[id].night === day;
      });
      if (alreadyTonight && !(hist[target] && hist[target].night === day)) return;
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
    });
  }

  var resolvedNightKey = '';
  function resolveNightPhase(agreedTarget) {
    var m = state.meta, acts = nightActions(), roles = rolesMap();
    if (m.day > 1 && !agreedTarget) return; // never resolve a kill night without agreement
    var nightResolveKey = (m.gameId || '') + ':' + m.day;
    if (resolvedNightKey === nightResolveKey) return;
    resolvedNightKey = nightResolveKey;
    if (m.day === 1) { // no killing on night 1
      setMeta({ phase: 'discuss', phaseEndsAt: Date.now() + DISCUSS_SEC * 1000, announcement: null });
      roomRef.child('pub/waiting').set([]);
      return;
    }
    var doctorTargets = Object.keys(roles)
      .filter(function (id) { return roles[id] === 'doctor' && acts[id] && acts[id].pick; })
      .map(function (id) { return acts[id].pick; });
    var byId = {};
    playersList().forEach(function (p) { byId[p.id] = { role: roles[p.id], alive: !!p.alive }; });
    var soldierId = agreedTarget && roles[agreedTarget] === 'soldier' ? agreedTarget : null;
    var res = G.resolveNight({
      mafiaTarget: agreedTarget, doctorTarget: doctorTargets, playersById: byId,
      soldierShieldUsed: soldierId ? !!(state.allSecret[soldierId] || {}).soldierShieldUsed : false
    });
    if (agreedTarget && !res.killedId && !res.savedByDoctor && !res.shieldUsedNow &&
        state.players[agreedTarget] && state.players[agreedTarget].alive &&
        roles[agreedTarget] !== 'mafia') {
      res = { killedId: agreedTarget, shieldUsedNow: false, savedByDoctor: false };
    }
    pushNotice(res.killedId ? 'killed' : 'none', res.killedId ? nickOf(res.killedId) : null);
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
    // Win check for a decided night kill lives in hostDrive's morning
    // branch, so its timer cannot be clobbered by the discussion timer.
    roomRef.update(updates);
  }

  function resolveYesNo(yn) {
    var m = state.meta, target = m.defenseTarget, roles = rolesMap();
    var votes = Object.assign({}, yn); delete votes[target];
    var tally = G.tallyYesNo(votes, roles);
    var updates = { 'pub/waiting': aliveIds().filter(function (id) { return !(tally.execute && roles[target] !== 'politician' && id === target); }), 'meta/phase': 'result',
                    'meta/phaseEndsAt': Date.now() + RESULT_SEC * 1000 };
    updates['actions/ackR' + m.day] = null; // never inherit a stale ack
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
    pushNotice(updates['pub/result'].kind, updates['pub/result'].name || null);
    roomRef.update(updates);
  }

  function handleClaims(claims) {
    if (mode !== 'host') return;
    Object.keys(claims).forEach(function (newUid) {
      var claim = claims[newUid] || {};
      if (claim.takeover && claim.pass === HOST_PASS && newUid !== uid) {
        // Password-knower on another device is resetting the room: yield.
        var ref = roomRef;
        ref.child('meta').update({ status: 'deleted', phase: 'deleted' }).then(function () {
          setTimeout(function () { ref.remove(); }, 3000);
        });
        leaveRoom();
        alert(t('roomTakenOver'));
        return;
      }
      var nick = claim.nick;
      var oldId = Object.keys(state.players).find(function (id) {
        return state.players[id].nick === nick && id !== newUid;
      });
      if (!oldId) {
        if (state.players[newUid] && nick && nick.length <= 20 &&
            !Object.keys(state.players).some(function (id) { return state.players[id].nick === nick; })) {
          var up = {}; up['players/' + newUid + '/nick'] = nick; up['claims/' + newUid] = null;
          roomRef.update(up);
        } else {
          roomRef.child('claims/' + newUid).remove();
        }
        return;
      }
      var updates = {};
      updates['players/' + newUid] = Object.assign({}, state.players[oldId], { connected: true });
      updates['players/' + oldId] = null;
      if (state.allSecret && state.allSecret[oldId]) {
        updates['secret/' + newUid] = state.allSecret[oldId];
        updates['secret/' + oldId] = null;
      }
      var pub = state.pub || {};
      if (pub.votes && pub.votes[oldId]) { updates['pub/votes/' + newUid] = pub.votes[oldId]; updates['pub/votes/' + oldId] = null; }
      if (pub.yesno && pub.yesno[oldId]) { updates['pub/yesno/' + newUid] = pub.yesno[oldId]; updates['pub/yesno/' + oldId] = null; }
      Object.keys(state.allActions || {}).forEach(function (k) {
        var a = state.allActions[k];
        if (a && typeof a === 'object' && a[oldId] !== undefined) {
          updates['actions/' + k + '/' + newUid] = a[oldId];
          updates['actions/' + k + '/' + oldId] = null;
        }
      });
      Object.keys(state.mafiaPicks || {}).forEach(function (k) {
        var p = state.mafiaPicks[k];
        if (p && p[oldId]) { updates['mafiaPicks/' + k + '/' + newUid] = p[oldId]; updates['mafiaPicks/' + k + '/' + oldId] = null; }
      });
      if (state.meta && state.meta.defenseTarget === oldId) updates['meta/defenseTarget'] = newUid;
      Object.keys(state.allSecret || {}).forEach(function (pid) {
        var sec = state.allSecret[pid];
        if (sec && sec.teammateIds && sec.teammateIds.indexOf(oldId) >= 0) {
          var target = pid === oldId ? newUid : pid;
          updates['secret/' + target + '/teammateIds'] =
            sec.teammateIds.map(function (x) { return x === oldId ? newUid : x; });
        }
      });
      updates['claims/' + newUid] = null;
      roomRef.update(updates);
      roomRef.child('players/' + newUid + '/connected').onDisconnect().set(false);
    });
  }

  // ---------- rendering ----------
  var GEAR_SVG = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3.2"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>';
  function gearRow() {
    return '<div class="mk-gearow"><button class="mk-gear" id="btn-settings" aria-label="' +
      esc(t('settings')) + '">' + GEAR_SVG + '</button></div>';
  }
  function bindGear() {
    var b = document.getElementById('btn-settings');
    tap(b, function (e) { e.stopPropagation(); showSettings(); });
  }
  function showSettings() {
    var m = state.meta || {};
    var hostOpts = '';
    if (mode === 'host' && m.status === 'playing') {
      if (m.phase === 'discuss') {
        hostOpts += '<button class="mk-opt" data-act="vote">' + t('startVoteNow') +
          '<small>' + t('startVoteNowSub') + '</small></button>';
      }
      if (m.phase === 'defense') {
        hostOpts += '<button class="mk-opt" data-act="yesno">' + t('startYesNoNow') +
          '<small>' + t('startYesNoNowSub') + '</small></button>';
      }
      hostOpts += '<button class="mk-opt danger" data-act="stop">' + t('stopGame') +
        '<small>' + t('stopGameSub') + '</small></button>';
    }
    if (mode === 'host') {
      hostOpts += '<button class="mk-opt" data-act="bgm">' +
        t(bgmMuted ? 'bgmOff' : 'bgmOn') + '<small>' + t('bgmSub') + '</small></button>';
    }
    var who = mode === 'host' ? t('host') : t('participant');
    var el = document.createElement('div'); el.className = 'mk-menu';
    el.innerHTML = '<div class="sheet"><button class="mk-close" data-close aria-label="' +
      esc(t('close')) + '">\u00d7</button>' +
      '<div style="font-weight:900;font-size:18px;margin-bottom:4px">' + t('settings') + '</div>' +
      '<p class="mk-sub" style="margin-bottom:6px">' + who + '</p>' +
      (m.phase === 'lobby'
        ? '<div class="mk-seclabel">' + t('nickname') + '</div>' +
          '<div style="display:flex;gap:8px"><input id="in-rename" class="mk-input" style="flex:1" maxlength="20" value="' +
          esc((myPlayer() || {}).nick || myNick || '') + '">' +
          '<button class="mk-btn" id="btn-rename" style="width:auto;padding:0 18px">' + t('changeNick') + '</button></div>'
        : '') +
      '<div class="mk-seclabel">LANGUAGE</div>' +
      '<div class="mk-langrow"><button data-setlang="ko" class="' + (lang === 'ko' ? 'on' : '') +
      '">\ud55c\uae00</button><button data-setlang="en" class="' + (lang === 'en' ? 'on' : '') +
      '">English</button></div>' +
      (hostOpts ? '<div class="mk-seclabel">HOST</div>' + hostOpts : '') +
      '<div style="height:16px"></div><button class="mk-opt danger" data-act="leave">' +
        t('leaveRoom') + '<small>' + t(mode === 'host' ? 'hostLeaveSub' : 'leaveRoomSub') + '</small></button>' +
      '<div style="height:16px"></div><button class="mk-btn ghost" data-close>' + t('close') + '</button>' +
      '<p class="mk-note" style="opacity:.55;margin-top:14px">v' + APP_VERSION + '</p></div>';
    document.body.appendChild(el);
    function close() { el.remove(); render(); }
    el.querySelectorAll('[data-close]').forEach(function (b) { b.onclick = close; });
    el.onclick = function (e) { if (e.target === el) close(); };
    el.querySelectorAll('[data-setlang]').forEach(function (b) {
      b.onclick = function () {
        lang = b.dataset.setlang; localStorage.setItem('mafia-lang', lang);
        t = window.MafiaI18n.makeT(lang);
        el.remove(); showSettings();
      };
    });
    var rn = el.querySelector('#btn-rename');
    if (rn) rn.onclick = function () {
      var v = el.querySelector('#in-rename').value.trim();
      if (!v) return;
      myNick = v; localStorage.setItem('mafia-nick', v);
      if (mode === 'host') {
        roomRef.child('players/' + uid + '/nick').set(v);
      } else {
        roomRef.child('claims/' + uid).set({ nick: v, at: Date.now() });
      }
      close();
    };
    el.querySelectorAll('[data-act]').forEach(function (b) {
      b.onclick = function () {
        var act = b.dataset.act;
        el.remove();
        if (act === 'vote' && state.meta.phase === 'discuss') {
          roomRef.update({ 'pub/votes': {}, 'pub/waiting': aliveIds() });
          setMeta({ phase: 'vote', phaseEndsAt: null });
        } else if (act === 'yesno' && state.meta.phase === 'defense') {
          roomRef.update({ 'pub/yesno': {}, 'pub/waiting': yesnoVoters() });
          setMeta({ phase: 'yesno', phaseEndsAt: null });
        } else if (act === 'stop') {
          showSheet(t('stopAsk'), t('stopDesc2'), [
            { label: t('stopGame'), cls: 'mk-btn danger', fn: toLobby },
            { label: t('cancel'), cls: 'mk-btn ghost', fn: null }
          ]);
          return;
        } else if (act === 'bgm') {
          bgmMuted = !bgmMuted;
          localStorage.setItem('mafia-bgm-muted', bgmMuted ? '1' : '0');
          bgmUnlocked = true;
          updateBgm();
          showSettings();
          return;
        } else if (act === 'leave') {
          showSheet(t('leaveAsk'), t(mode === 'host' ? 'hostLeaveSub' : 'leaveDesc'), [
            { label: t('leaveRoom'), cls: 'mk-btn danger', fn: mode === 'host' ? deleteRoom : participantLeave },
            { label: t('cancel'), cls: 'mk-btn ghost', fn: null }
          ]);
          return;
        }
        render();
      };
    });
  }
  function participantLeave() {
    var ref = roomRef, m = state.meta || {};
    if (ref && m.phase === 'lobby') {
      ref.child('players/' + uid).remove();
    } else if (ref) {
      ref.child('players/' + uid + '/connected').set(false);
    }
    leaveRoom();
  }
  function deleteRoom() {
    var ref = roomRef;
    ref.child('meta').update({ status: 'deleted', phase: 'deleted' }).then(function () {
      setTimeout(function () { ref.remove(); }, 3000);
    });
    leaveRoom();
  }
  function showSheet(title, sub, buttons) {
    var m = document.createElement('div'); m.className = 'mk-menu';
    m.innerHTML = '<div class="sheet"><button class="mk-close" data-close aria-label="' +
      esc(t('close')) + '">\u00d7</button><div style="font-weight:900;font-size:18px;margin-bottom:4px">' +
      esc(title) + '</div><p class="mk-sub" style="margin-bottom:16px">' + esc(sub) + '</p>' +
      buttons.map(function (b, i) {
        return (i ? '<div style="height:10px"></div>' : '') +
          '<button class="' + b.cls + '" data-i="' + i + '">' + esc(b.label) + '</button>';
      }).join('') + '</div>';
    document.body.appendChild(m);
    var cb = m.querySelector('[data-close]');
    if (cb) cb.onclick = function () { m.remove(); render(); };
    m.querySelectorAll('button[data-i]').forEach(function (el) {
      el.onclick = function () { var fn = buttons[+el.dataset.i].fn; m.remove(); if (fn) fn(); render(); };
    });
    m.onclick = function (e) { if (e.target === m) { m.remove(); render(); } };
  }
  function confirmPick(name, fn) {
    showSheet(t('confirmAsk', { name: name }), t('confirmSub'), [
      { label: t('confirm'), cls: 'mk-btn glow-btn', fn: fn },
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
    var side = info.team === 'mafia' ? 'mafia' : 'citizen';
    return '<div class="rt ' + side + '">' + sideIcon(side) + '<span>' + esc(sideLabel(side)) + '</span></div>' +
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
    var hide = function () {
      var m = document.getElementById('peek-card');
      if (m) { m.remove(); render(); }
    };
    btn.addEventListener('pointerdown', function (e) { e.preventDefault(); if (!seenRoleBtn) { seenRoleBtn = true; localStorage.setItem('mafia-seen-role-btn', '1'); btn.classList.remove('mk-icon-glow'); } show(); });
    document.addEventListener('pointerup', hide);
    document.addEventListener('touchend', hide);
  }
  var CARD_SVG = '<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="2.5" width="14" height="19" rx="2.5"/><path d="M9.6 9.2a2.5 2.5 0 1 1 3.4 2.3c-.7.3-1 .8-1 1.7"/><circle cx="12" cy="16.6" r="1.15" fill="currentColor" stroke="none"/></svg>';
  function holdRoleBtn() { return ''; } // role peek lives in the top banner card icon
  function gotItBtn(id, disabled) {
    return '<div class="mk-fixed-pad"></div><div class="mk-fixed-bottom">' +
      '<button class="mk-btn' + (disabled ? '' : ' glow-btn') + '" id="' + id + '" ' +
      (disabled ? 'disabled style="opacity:.45"' : '') + '>' + t('gotIt') + '</button></div>';
  }
  function timerHtml() {
    var m = state.meta || {};
    if (!m.phaseEndsAt) return '';
    var remainMs = Math.max(0, m.phaseEndsAt - Date.now());
    var remain = remainMs / 1000;
    var mm = String(Math.floor(remain / 60)).padStart(2, '0');
    var ss = String(Math.floor(remain % 60)).padStart(2, '0') +
      (m.phase === 'defense'
        ? '.' + String(Math.floor((remainMs % 1000) / 10)).padStart(2, '0') : '');
    var total = m.phase === 'discuss' ? DISCUSS_SEC : DEFENSE_SEC;
    var pct = Math.min(100, Math.round(remain / total * 100));
    return '<div class="mk-timer' + (m.phase === 'defense' ? ' urgent' : ' calm') + '">' +
      mm + ':' + ss + '</div>' +
      '<div class="mk-bar"><i style="width:' + pct + '%"></i></div>';
  }
  // Timer ticks update only the timer DOM nodes, never a full render,
  // so CSS animations (status badge, glow) are not restarted every second.
  setInterval(function () {
    var m = state.meta;
    if (!mode || !m || !m.phaseEndsAt || (['discuss', 'defense', 'voteResult', 'result'].indexOf(m.phase) < 0)) return;
    var ackEl = document.querySelector('.mk-ack-sec');
    if (ackEl) {
      var ackMs = Math.max(0, m.phaseEndsAt - Date.now());
      ackEl.textContent = Math.ceil(ackMs / 1000);
      var ackBar = document.querySelector('.mk-ack-bar i');
      if (ackBar) ackBar.style.width = Math.min(100, ackMs / (RESULT_SEC * 1000) * 100) + '%';
      return;
    }
    var el = document.querySelector('.mk-timer');
    if (!el) return;
    var remainMs = Math.max(0, m.phaseEndsAt - Date.now());
    var remain = remainMs / 1000;
    if (m.phase === 'defense') {
      el.textContent = String(Math.floor(remain)).padStart(2, '0') + '.' +
        String(Math.floor((remainMs % 1000) / 10)).padStart(2, '0');
      var slot = document.querySelector('.mk-defslot');
      if (slot) slot.classList.toggle('low', remainMs < 10000);
    } else {
      el.textContent = String(Math.floor(remain / 60)).padStart(2, '0') + ':' +
        String(Math.floor(remain % 60)).padStart(2, '0');
    }
    var bar = document.querySelector('.mk-bar i');
    if (bar) {
      var total = m.phase === 'discuss' ? DISCUSS_SEC : DEFENSE_SEC;
      bar.style.width = Math.min(100, Math.round(remain / total * 100)) + '%';
    }
  }, 30);

  var roleCardHeld = false;
  function render() {
    if (document.querySelector('.mk-menu')) return;
    if (roleCardHeld && state.meta && state.meta.phase === 'roleCheck') return;
    if (!state.meta || state.meta.phase !== 'night') updateNightCover(null, null);
    if (!mode) { renderHome(); return; }
    if (!state.meta) { app.innerHTML = brand() + '<p class="mk-sub">…</p>'; return; }
    var m = state.meta;
    if (mode === 'player' && joinedOnce && !awaitingClaim &&
        state.players && Object.keys(state.players).length &&
        !state.players[uid] && m.phase === 'lobby') {
      homeNotice = t('kickedNotice');
      leaveRoom(true);
      return;
    }
    if (state.players && state.players[uid]) { joinedOnce = true; awaitingClaim = false; }
    if (m.status === 'deleted') {
      homeNotice = t('roomDeleted');
      leaveRoom(true);
      return;
    }
    if (m.status === 'stopped') {
      app.innerHTML = brand() + gearRow() + '<div class="mk-h">' + t('gameStopped') + '</div>' +
        '<div class="mk-spacer"></div>' +
        (mode === 'host' ? '<button class="mk-btn" id="btn-lobby">' + t('backLobby') + '</button>' : '');
      bindGear();
      var bl = document.getElementById('btn-lobby');
      tapScroll(bl, toLobby);
      return;
    }
    if (m.phase !== 'night') updateNightCover(null, null);
    if (m.phase === 'lobby') { roleViewed = false; roleFlyDone = false; return renderLobby(); }
    if (m.phase === 'ended') { roleViewed = false; roleFlyDone = false; return renderEnded(); }
    renderPlayerPhase(); bindCommon();
  }

  function leaveRoom(keepNotice) {
    stopBgm(); bgmUnlocked = false;
    if (!keepNotice) homeNotice = '';
    localStorage.removeItem('mafia-session');
    localStorage.removeItem('mafia-host-room');
    localStorage.removeItem('mafia-room');
    if (roomRef && uid) {
      try { roomRef.child('players/' + uid + '/connected').onDisconnect().cancel(); } catch (e) {}
    }
    detachRoomListeners();
    ['conn-banner', 'night-cover', 'btn-night-cover'].forEach(function (id) {
      var el = document.getElementById(id); if (el) el.remove();
    });
    document.body.classList.remove('mk-covered');
    if (wakeLock) { try { wakeLock.release(); } catch (e) {} wakeLock = null; }
    mode = null; code = null; roomRef = null;
    joinedOnce = false; awaitingClaim = false; lastGameId = null;
    resetLocalGameState();
    state = { meta: null, players: {}, pub: {}, secret: null, allSecret: {}, allActions: {}, mafiaPicks: {} };
    renderHome();
  }
  function leaveBtn() {
    return '<div style="height:10px"></div><button class="mk-btn ghost" id="btn-leave">' +
      t('leaveRoom') + '</button>';
  }
  function bindLeave() {
    var b = document.getElementById('btn-leave');
    tapScroll(b, leaveRoom);
  }

  function qrCardHtml() {
    return '<div style="height:16px"></div><div class="mk-card"><div id="qr" style="width:176px;height:176px;margin:6px auto;background:#fff;border-radius:18px;padding:14px"></div></div>';
  }
  function drawQr() {
    var joinUrl = location.origin + location.pathname;
    try { new QRCode(document.getElementById('qr'), { text: joinUrl, width: 148, height: 148 }); } catch (e) {}
  }
  function renderLobby() {
    var list = playersList();
    if (mode === 'host') {
      app.innerHTML = brand() + gearRow() +
        '<div class="mk-h">' + t('roomOpen') + '</div><p class="mk-sub">' + t('scanOrCode') + '</p>' +
        qrCardHtml() +
        '<div style="height:16px"></div><div class="mk-label" style="text-align:left;margin-bottom:9px">' +
        t('playersJoined') + ' · ' + list.length + ' · ' + t('kickHint') + '</div>' + plist(list, null, true) +
        roleConfigHtml(true) +
        '<div style="height:28px"></div><div class="mk-spacer"></div><button class="mk-btn' +
        (list.length >= 3 ? ' glow-btn' : '') + '" id="btn-start" ' +
        (list.length < 3 ? 'disabled style="opacity:.45"' : '') + '>' + t('startGame') + '</button>' +
        '<p class="mk-note" style="margin-top:11px">' + t('startHint') + '</p>' + leaveBtn() + versionFooter();
      bindGear();
      drawQr();
      tapScroll(document.getElementById('btn-start'), startGame);
      bindRoleConfig();
      bindKick();
      bindLeave();
      var blh = document.getElementById('btn-leave');
      tapScroll(blh, function () {
        showSheet(t('leaveAsk'), t('hostLeaveSub'), [
          { label: t('leaveRoom'), cls: 'mk-btn danger', fn: deleteRoom },
          { label: t('cancel'), cls: 'mk-btn ghost', fn: null }
        ]);
      });
    } else {
      app.innerHTML = brand() + gearRow() +
        '<div class="mk-h">' + t('roomOpen') + '</div>' +
        '<p class="mk-sub">' + esc(myNick) + ' · ' + t('scanOrCode') + '</p>' +
        qrCardHtml() +
        '<div style="height:20px"></div><div class="mk-label" style="text-align:left;margin-bottom:9px">' +
        t('playersJoined') + ' · ' + list.length + '</div>' + plist(list) + roleConfigHtml(false) +
        '<div class="mk-spacer"></div><p class="mk-note">' + t('waitingStart') + '</p>' + leaveBtn() + versionFooter();
      bindGear(); bindLeave(); drawQr(); bindRoleHelp(document);
    }
  }

  function revealColsHtml(reveal) {
    var order = { mafia: 0, traitor: 1, police: 2, doctor: 3, medium: 4, politician: 5,
      loverA: 6, loverB: 6, soldier: 7, citizen: 8 };
    var sorted = reveal.slice().sort(function (a, b) {
      return (order[a.role] || 9) - (order[b.role] || 9);
    });
    var row = function (r) {
      var info = G.ROLE_INFO[r.role] || G.ROLE_INFO.citizen;
      var cls = info.team === 'mafia' ? 'mk-tag m' : (r.role === 'citizen' ? 'mk-tag' : 'mk-tag s');
      return '<div class="mk-reveal-row' + (r.alive ? '' : ' dim') + '"><span class="mk-reveal-nick">' +
        esc(r.nick) + '</span><span class="' + cls + '">' +
        esc(info[lang] || info.en) + '</span>' +
        (r.alive ? '' : '<span class="mk-reveal-dead">' + t('dead') + '</span>') + '</div>';
    };
    var col = function (side) {
      var list = sorted.filter(function (r) {
        return ((G.ROLE_INFO[r.role] || {}).team === 'mafia') === (side === 'mafia');
      });
      return '<div class="mk-role-col ' + side + '">' + sideHeadHtml(side, list.length) +
        list.map(row).join('') + '</div>';
    };
    var maxCol = Math.max(
      sorted.filter(function (r) { return (G.ROLE_INFO[r.role] || {}).team === 'mafia'; }).length,
      sorted.filter(function (r) { return (G.ROLE_INFO[r.role] || {}).team !== 'mafia'; }).length);
    var fs = maxCol <= 6 ? 14 : maxCol <= 8 ? 13 : maxCol <= 10 ? 12 : 11;
    return '<div class="mk-role-cols" style="--reveal-fs:' + fs + 'px">' +
      col('mafia') + col('citizen') + '</div>';
  }
  function renderEnded() {
    var reveal = (state.pub || {}).reveal || [];
    var winner = ((state.pub || {}).result || {}).winner;
    app.innerHTML = brand() + gearRow() +
      '<div class="mk-h" style="text-align:center;margin-top:8px">' +
      t(winner === 'mafia' ? 'mafiaWin' : 'citizensWin') + '</div>' +
      '<p class="mk-sub" style="text-align:center">' + t(winner === 'mafia' ? 'mafiaTookOver' : 'allMafiaGone') + '</p>' +
      '<div style="height:10px"></div>' + revealColsHtml(reveal) +
      '<div class="mk-spacer"></div>' +
      (mode === 'host'
        ? '<button class="mk-btn" id="btn-again">' + t('playAgain') + '</button>' +
          '<div style="height:10px"></div><button class="mk-btn ghost" id="btn-lobby">' + t('backLobby') + '</button>'
        : '<p class="mk-note">' + t('waitingStart') + '</p>') + leaveBtn();
    bindGear(); bindLeave();
    if (mode === 'host') {
      var blv = document.getElementById('btn-leave');
      tapScroll(blv, function () {
        showSheet(t('leaveAsk'), t('hostLeaveSub'), [
          { label: t('leaveRoom'), cls: 'mk-btn danger', fn: deleteRoom },
          { label: t('cancel'), cls: 'mk-btn ghost', fn: null }
        ]);
      });
    }
    var ba = document.getElementById('btn-again'); tapScroll(ba, startGame);
    var bl = document.getElementById('btn-lobby'); tapScroll(bl, toLobby);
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
    if (r.kind === 'defenseNext') return t('defenseNext', { name: r.name });
    if (r.kind === 'tie') return t('tieNoExecution');
    return t('noExecution');
  }
  function voteRowsHtml() {
    var votes = (state.pub || {}).votes || {};
    var byTarget = {};
    Object.keys(votes).forEach(function (voter) {
      if (!state.players[voter]) return;
      var target = votes[voter];
      (byTarget[target] = byTarget[target] || []).push(nickOf(voter));
    });
    var rows = Object.keys(byTarget).sort(function (a, b) {
      return byTarget[b].length - byTarget[a].length;
    }).map(function (target) {
      var name = target === 'skip' ? t('skip') : nickOf(target);
      var top = target === state.meta.defenseTarget;
      return '<div class="mk-vrow' + (top ? ' top' : '') + '"><div class="mk-vtop"><span>' +
        (top ? '\u2696\uFE0F ' : '') + esc(name) + '</span><span>' +
        byTarget[target].length + ' ' + t('votes') + '</span></div>' +
        '<div class="mk-vwho">' + byTarget[target].map(esc).join(' \u00B7 ') + '</div></div>';
    }).join('');
    var notVoted = alivePlayers().filter(function (p) { return !votes[p.id]; });
    if (notVoted.length) {
      rows += '<div class="mk-vrow dim"><div class="mk-vtop"><span>\u2753 ' + t('notVoted') +
        '</span><span>' + notVoted.length + '</span></div><div class="mk-vwho">' +
        notVoted.map(function (p) { return esc(p.nick); }).join(' \u00B7 ') + '</div></div>';
    }
    return '<div class="mk-vote">' + rows + '</div>';
  }
  function yesnoRowsHtml() {
    var yn = (state.pub || {}).yesno || {};
    var target = state.meta.defenseTarget;
    var sides = [
      { mark: '\uD83D\uDC4E', label: t('yesExecute'), cls: ' top',
        names: alivePlayers().filter(function (p) { return yn[p.id] === 'yes'; }) },
      { mark: '\uD83D\uDC4D', label: t('noSpare'), cls: '',
        names: alivePlayers().filter(function (p) { return yn[p.id] === 'no'; }) },
      { mark: '\u2753', label: t('notVoted'), cls: ' dim',
        names: alivePlayers().filter(function (p) {
          return p.id !== target && !yn[p.id];
        }) }
    ];
    return '<div class="mk-vote">' + sides.filter(function (sd) {
      return sd.names.length || sd.cls !== ' dim';
    }).map(function (sd) {
      return '<div class="mk-vrow' + sd.cls + '"><div class="mk-vtop"><span>' + sd.mark + ' ' +
        esc(sd.label) + '</span><span>' + sd.names.length + ' ' + t('votes') + '</span></div>' +
        '<div class="mk-vwho">' +
        (sd.names.length ? sd.names.map(function (p) { return esc(p.nick); }).join(' \u00B7 ') : '-') +
        '</div></div>';
    }).join('') + '</div>';
  }
  function ackKeyFor(phase) {
    return (phase === 'voteResult' ? 'ackV' : 'ackR') + state.meta.day;
  }
  function ackTimerHtml() {
    var m = state.meta;
    var remainMs = Math.max(0, (m.phaseEndsAt || 0) - Date.now());
    var pct = Math.min(100, remainMs / (RESULT_SEC * 1000) * 100);
    return '<p class="mk-note" style="margin-top:14px">' + t('autoNextIn') +
      ' <b class="mk-ack-sec">' + Math.ceil(remainMs / 1000) + '</b>s</p>' +
      '<div class="mk-bar mk-ack-bar" style="margin-top:6px"><i style="width:' + pct + '%"></i></div>';
  }

  // Nickname labels never truncate: widen the label slot when there is
  // room (few players) and shrink only the font to fit the full name.
  function nameWeight(s) {
    var w = 0;
    for (var i = 0; i < s.length; i++) w += s.charCodeAt(i) > 0x1100 ? 1 : 0.58;
    return Math.max(w, 1);
  }
  function fitNameFont(label, widthUnits, base) {
    return Math.min(base, widthUnits / nameWeight(label) * 0.96);
  }
  function voteArenaHtml(head, spectating) {
    var m = state.meta, isResult = m.phase === 'voteResult';
    var isDiscuss = m.phase === 'discuss';
    // Discussion shares the vote arena; stale votes from yesterday are
    // hidden and voting stays disabled until the timer ends.
    var votes = isDiscuss ? {} : ((state.pub || {}).votes || {});
    var alive = alivePlayers();
    var counts = {};
    Object.keys(votes).forEach(function (v) { if (state.players[v]) counts[votes[v]] = (counts[votes[v]] || 0) + 1; });
    var cx = 181, cy = 196, R = alive.length <= 3 ? 128 : alive.length <= 5 ? 134 : 148;
    var chord = alive.length > 1 ? 2 * R * Math.sin(Math.PI / alive.length) : 300;
    var labelW = Math.min(chord * 0.98, 190); // arena units (362 wide)
    var avSize = alive.length <= 4 ? 17 : alive.length <= 6 ? 15 : alive.length <= 9 ? 13.2 : 12.2; // cqw
    var nameBase = alive.length <= 5 ? 4.7 : alive.length <= 8 ? 3.9 : 3.15; // cqw
    var pos = {};
    alive.forEach(function (pl, i) {
      var a = -Math.PI / 2 + i * 2 * Math.PI / alive.length;
      pos[pl.id] = [cx + R * Math.cos(a), cy + R * Math.sin(a)];
    });
    var myVote = votes[uid];
    var canVote = !isDiscuss && !isResult && !spectating && myPlayer().alive;
    var arrows = Object.keys(votes).filter(function (v) { return pos[v] && pos[votes[v]]; }).map(function (v) {
      var from = pos[v], to = pos[votes[v]], cls = 'mk-arrow' + (v === uid ? ' me' : '');
      if (v === votes[v]) {
        return '<circle class="' + cls + '" cx="' + from[0] + '" cy="' + (from[1] - 30) +
          '" r="13" fill="none"/>';
      }
      var dx = to[0] - from[0], dy = to[1] - from[1], d = Math.hypot(dx, dy) || 1;
      var s0 = 30 / d, e0 = 36 / d;
      return '<line class="' + cls + '" x1="' + (from[0] + dx * s0) + '" y1="' + (from[1] + dy * s0) +
        '" x2="' + (to[0] - dx * e0) + '" y2="' + (to[1] - dy * e0) +
        '" marker-end="url(#mk-ah' + (v === uid ? '-me' : '') + ')"/>';
    }).join('');
    var node = function (id, label, emoji, extra) {
      var xy = pos[id], c = counts[id] || 0;
      var cls = 'mk-vp' + (extra || '') +
        (id === uid ? ' me' : '') + (myVote === id ? ' mine' : '') +
        (isResult && m.defenseTarget === id ? ' lead' : '') +
        (canVote && !myVote ? ' glow' : '');
      return '<button class="' + cls + '" data-id="' + id + '" style="left:' +
        (xy[0] / 362 * 100) + '%;top:' + (xy[1] / 392 * 100) + '%">' +
        '<div class="av">' + emoji +
        (votes[id] === 'skip' ? '<span class="skipmark">\uD83D\uDEAB</span>' : '') +
        (c ? '<span class="cnt">' + c + '</span>' : '') + '</div>' +
        '<div class="nm" style="font-size:' +
        fitNameFont(label + (id === uid ? ' (' + t('me') + ')' : ''), labelW / 362 * 100, nameBase).toFixed(2) +
        'cqw">' + esc(label) + (id === uid ? ' (' + t('me') + ')' : '') + '</div></button>';
    };
    var leadId = null, leadN = 0;
    alive.forEach(function (pl) { if ((counts[pl.id] || 0) > leadN) { leadN = counts[pl.id]; leadId = pl.id; } });
    var votedN = alive.filter(function (pl) { return votes[pl.id]; }).length;
    var box;
    if (isResult) {
      var acks = (state.allActions || {})[ackKeyFor(m.phase)] || {};
      var acked = !!(acks[uid] && acks[uid].done);
      var waiting = (state.pub || {}).waiting || [];
      var remainMs = Math.max(0, (m.phaseEndsAt || 0) - Date.now());
      var pct = Math.min(100, remainMs / (RESULT_SEC * 1000) * 100);
      box = '<div class="r">' + esc(resultHtml()) + '</div>' +
        '<div class="s">' + t('autoNextIn') + ' <b class="mk-ack-sec">' +
        Math.ceil(remainMs / 1000) + '</b>s' +
        '</div><div class="mk-bar mk-ack-bar" style="margin-top:8px"><i style="width:' + pct + '%"></i></div>' +
        (myPlayer().alive ? '<button class="mk-btn' + (acked ? '' : ' glow-btn') + '" id="btn-ack" style="margin-top:10px;padding:12px' + (acked ? ';opacity:.45' : '') + '"' + (acked ? ' disabled' : '') + '>' + t('gotIt') + '</button>' : '');
    } else if (isDiscuss) {
      var dRemainMs = Math.max(0, (m.phaseEndsAt || 0) - Date.now());
      var dRemain = dRemainMs / 1000;
      var dPct = Math.min(100, Math.round(dRemain / DISCUSS_SEC * 100));
      box = '<div class="mk-timer calm mk-discuss-timer">' +
        String(Math.floor(dRemain / 60)).padStart(2, '0') + ':' +
        String(Math.floor(dRemain % 60)).padStart(2, '0') + '</div>' +
        '<div class="mk-bar" style="margin-top:6px"><i style="width:' + dPct + '%"></i></div>' +
        '<div class="s">' + t('discussDesc') + ' ' + t('voteAutoStart') + '</div>';
    } else {
      box = '<div class="r">' + (leadId
          ? esc(t('topVotes', { name: nickOf(leadId), n: leadN })) : t('votingNow')) + '</div>' +
        '<div class="s">' + esc(t('votedProgress', { n: votedN, total: alive.length })) +
        (canVote && !myVote ? ' · ' + t('tapToVote') : '') + '</div>';
    }
    return head +
      '<div class="mk-arena' + (isDiscuss ? ' discuss' : isResult ? ' result' : '') +
      '" style="--vpw:' + (labelW / 362 * 100).toFixed(1) + 'cqw;--av:' + avSize + 'cqw">' +
      (isDiscuss || isResult ? '' :
        '<button class="mk-skipbtn' +
        (myVote === 'skip' ? ' mine' : '') + (canVote && !myVote ? ' glow' : '') +
        '" id="btn-vote-skip" data-id="skip">\uD83D\uDEAB ' + t('skip') + '</button>') +
      '<svg viewBox="0 0 362 392" preserveAspectRatio="none">' +
      '<defs><marker id="mk-ah" markerWidth="7" markerHeight="7" refX="5" refY="3.5" orient="auto">' +
      '<path d="M0,0 L7,3.5 L0,7 z" fill="#e8b34b"/></marker>' +
      '<marker id="mk-ah-me" markerWidth="7" markerHeight="7" refX="5" refY="3.5" orient="auto">' +
      '<path d="M0,0 L7,3.5 L0,7 z" fill="#ff5a5a"/></marker></defs>' + arrows + '</svg>' +
      alive.map(function (pl) { return node(pl.id, pl.nick, '\uD83D\uDC64', ''); }).join('') +
      '</div>' +
      '<div class="mk-vbox"><div class="t">' +
      (isDiscuss ? t('discussion') : t('voteStatusBox')) + '</div>' + box + '</div>';
  }
  function bindVoteArena(spectating) {
    if (state.meta.phase === 'voteResult') { bindAck(); return; }
    if (state.meta.phase === 'discuss') return; // arena is view-only while discussing
    if (spectating || !myPlayer().alive) return;
    app.querySelectorAll('.mk-vp, .mk-skipbtn').forEach(function (b) {
      b.onpointerdown = function (e) {
        e.preventDefault();
        roomRef.child('pub/votes/' + uid).set(b.dataset.id);
      };
    });
  }
  function ackScreenHtml(head, bodyHtml) {
    var m = state.meta;
    var acks = (state.allActions || {})[ackKeyFor(m.phase)] || {};
    var acked = !!(acks[uid] && acks[uid].done);
    var waiting = (state.pub || {}).waiting || [];
    return head + '<div class="mk-h" style="text-align:center">' + t('voteResults') + '</div>' +
      '<div style="height:14px"></div><div class="mk-card" style="text-align:center">' +
      '<p style="font-size:18px;line-height:1.65;margin:6px 0">' + esc(resultHtml()) + '</p></div>' +
      '<div style="height:12px"></div>' + bodyHtml + ackTimerHtml() +
      '<div class="mk-spacer"></div>' + (myPlayer().alive ? gotItBtn('btn-ack', acked) : '');
  }
  function bindAck() {
    var b = document.getElementById('btn-ack');
    if (!b) return;
    // pointerdown, not click: Firebase updates re-render the arena
    // between pointerdown and click, swallowing the tap (same fix as
    // vote targets / yes-no buttons).
    var ackFire = function (e) {
      e.preventDefault();
      if (b.disabled) return;
      var k = ackKeyFor(state.meta.phase);
      var cur = (state.allActions || {})[k] || {};
      if (cur[uid] && cur[uid].done) return; // pointerdown+click both fired
      state.allActions = state.allActions || {};
      state.allActions[k] = state.allActions[k] || {};
      state.allActions[k][uid] = { done: true };
      render();
      roomRef.child('actions/' + k + '/' + uid).set({ done: true });
    };
    b.onpointerdown = ackFire;
    b.onclick = ackFire; // fallback if pointerdown is ever swallowed
  }

  function myPlayer() { return state.players[uid] || {}; }
  function targetGrid(list, opts) {
    opts = opts || {};
    return '<div class="mk-grid' + (opts.selected ? '' : ' glow') + '" id="target-grid">' +
      list.map(function (p) {
      var tags = (opts.tags && opts.tags[p.id]) || '';
      var dis = opts.disabled && opts.disabled[p.id];
      return '<button class="mk-sel' + (opts.selected === p.id ? ' on' : '') + '" data-id="' + p.id + '"' +
        (dis ? ' disabled' : '') + '>' + esc(p.nick) +
        (p.id === uid ? '<small>' + t('me') + '</small>' : '') + tags + '</button>';
    }).join('') + '</div>';
  }
  function bindTargets(fn) {
    app.querySelectorAll('#target-grid .mk-sel').forEach(function (b) {
      b.onpointerdown = function (e) { e.preventDefault(); if (!b.disabled) fn(b.dataset.id); };
    });
  }
  function setNightAction(patch) {
    var key = 'actions/n' + state.meta.day + '/' + uid;
    state.allActions = state.allActions || {};
    var k = 'n' + state.meta.day;
    state.allActions[k] = state.allActions[k] || {};
    state.allActions[k][uid] = Object.assign({}, state.allActions[k][uid] || {}, patch);
    render();
    return roomRef.child(key).update(patch);
  }
  var CAP_COLORS = ['c1', 'c2', 'c3'];

  function noticeText(n) {
    if (!n) return '';
    if (n.kind === 'killed') return t('killedByMafia', { name: n.name });
    if (n.kind === 'none') return t('nobodyDied');
    if (n.kind === 'defense') return t('defenseNotice', { name: n.name });
    if (n.kind === 'executed') return t('executed', { name: n.name });
    if (n.kind === 'politician') return t('politicianSurvived', { name: n.name });
    if (n.kind === 'tie') return t('tieNoExecution');
    if (n.kind === 'noExecution') return t('noExecution');
    return '';
  }
  function phaseName() {
    var m = state.meta || {};
    var names = { roleCheck: t('roleCheck'), night: t('night'), morning: t('morningShort'),
      discuss: t('discussion'), vote: t('vote'), defense: t('finalDefense'),
      yesno: t('yesNoVote'), voteResult: t('voteResults'), result: t('voteResults'), ended: t('gameOver') };
    return names[m.phase] || m.phase || '';
  }
  function myStatus() {
    var m = state.meta, me = myPlayer();
    if (!me.alive && m.phase !== 'roleCheck') return null;
    var waiting = (state.pub || {}).waiting || [];
    var iWait = waiting.indexOf(uid) >= 0;
    if (['roleCheck', 'night', 'vote', 'yesno', 'voteResult', 'result'].indexOf(m.phase) >= 0) {
      if (m.phase === 'yesno' && uid === m.defenseTarget) return ['done', t('onTrialShort')];
      return iWait ? ['need', t('myTurnNeed')] : ['done', t('myTurnDone')];
    }
    if (m.phase === 'discuss') return ['done', t('discussing')];
    if (m.phase === 'defense') {
      return ['done', uid === m.defenseTarget ? t('defending') : t('listeningDefense')];
    }
    return ['done', t('checking')];
  }
  function commonSection() {
    var m = state.meta;
    var waiting = (state.pub || {}).waiting || [];
    var showWaiting = waiting.length &&
      ['roleCheck', 'night', 'vote', 'yesno', 'voteResult', 'result'].indexOf(m.phase) >= 0;
    var notices = noticeList();
    var latest = notices.length ? notices[notices.length - 1] : null;
    var noticeLine = latest ? noticeText(latest) : t('gameStartedNotice');
    var hist = notices.slice().reverse().map(function (n) {
      return '<div><b>' + esc(t('dayN', { n: n.day })) + '</b>' + esc(noticeText(n)) + '</div>';
    }).join('');
    var mine = myStatus();
    var selecting = ['roleCheck', 'discuss', 'night', 'vote', 'defense', 'yesno', 'voteResult', 'result'].indexOf(m.phase) >= 0;
    return '<div class="mk-statuswrap"><div class="mk-statusbar" id="statusbar">' +
      '<div class="mk-sb-row1"><span class="mk-phase">' + esc(phaseName()) + '</span>' +
      '<span class="mk-sb-day">' + esc(t('dayN', { n: m.day })) + '</span>' +
      '<button class="mk-gear inbar' + (seenRulebookBtn ? '' : ' mk-icon-glow') + '" id="btn-rulebook" aria-label="' + esc(t('rulebook')) + '">' +
      BOOK_SVG + '</button>' +
      (state.secret ? '<button class="mk-gear inbar' + (seenRoleBtn ? '' : ' mk-icon-glow') + '" id="btn-hold-role" aria-label="' +
        esc(t('holdRole')) + '">' + CARD_SVG + '</button>' : '') +
      '<button class="mk-gear inbar" id="btn-settings" aria-label="' + esc(t('settings')) + '">' +
      GEAR_SVG + '</button></div>' +
      '<div class="mk-sb-row2"><span class="mk-sb-wait">' +
      (showWaiting
        ? esc(m.phase === 'roleCheck'
          ? t('checkingNames', { names: waiting.map(nickOf).join(', ') })
          : (m.phase === 'vote' || m.phase === 'yesno')
          ? t('waitingNames', { names: waiting.map(nickOf).join(', ') })
          : (m.phase === 'voteResult' || m.phase === 'result')
          ? ''
          : (m.phase === 'night' && waiting.length === 1 && mode === 'host'
            ? t('waitingOne', { name: nickOf(waiting[0]) })
            : t('waitingCount', { n: waiting.length })))
        : '') + '</span>' +
      (mine ? '<span class="mk-mine ' + mine[0] + '">' + esc(mine[1]) + '</span>' : '') + '</div>' +
      '<div class="mk-sb-notice" id="sb-notice"><b>' + t('notice') + '</b><span>' + esc(noticeLine) + '</span>' +
      '<span class="mk-sb-chev">' + (histOpen ? '\u25b4' : '\u25be') + '</span></div>' +
      (histOpen && hist ? '<div class="mk-sb-hist">' + hist + '</div>' : '') +
      '</div></div><div class="mk-status-pad' + (histOpen && hist ? ' tall' : '') + '"></div>' +
      (selecting ? '' : plist(playersList(), null) + '<div style="height:14px"></div>');
  }
  var BOOK_SVG = '<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>';
  function showRulebook() {
    var setup = (state.meta && state.meta.setup) || null;
    var counts = {};
    if (setup) { counts = setup; }
    else {
      G.rolesForCount(playersList().length).forEach(function (r) { counts[r] = (counts[r] || 0) + 1; });
    }
    var bookRow = function (r) {
      var info = G.ROLE_INFO[r];
      var label = r === 'loverA' ? t('lovers') : (info[lang] || info.en);
      var n = r === 'loverA' ? (counts.loverA || 0) + (counts.loverB || 0) : counts[r];
      return '<div class="mk-role-row"><span class="mk-role-name">' + esc(label) + helpBtn(r) +
        '</span><b class="mk-role-count">' + n + '</b></div>';
    };
    var bookGroup = function (side, roles) {
      var present = roles.filter(function (r) { return counts[r]; });
      if (!present.length) return '';
      var total = present.reduce(function (sum, r) {
        return sum + (r === 'loverA' ? (counts.loverA || 0) + (counts.loverB || 0) : counts[r]);
      }, 0);
      return '<div class="mk-role-col ' + side + '">' + sideHeadHtml(side, total) +
        present.map(bookRow).join('') + '</div>';
    };
    var rows = bookGroup('mafia', ['mafia', 'traitor']) +
      bookGroup('citizen', ['police', 'doctor', 'medium', 'politician', 'loverA', 'soldier', 'citizen']);
    var el = document.createElement('div'); el.className = 'mk-menu';
    el.innerHTML = '<div class="sheet"><button class="mk-close" data-close aria-label="' +
      esc(t('close')) + '">\u00d7</button>' +
      '<div style="font-weight:900;font-size:18px;margin-bottom:4px">' + t('rulebook') + '</div>' +
      '<p class="mk-sub" style="margin-bottom:12px">' + t('setupDesc', { n: playersList().length }) + '</p>' +
      '<div class="mk-role-cols">' + rows + '</div>' +
      '<div style="height:16px"></div><button class="mk-btn ghost" data-close>' + t('close') + '</button></div>';
    document.body.appendChild(el);
    function close() { el.remove(); render(); }
    el.querySelectorAll('[data-close]').forEach(function (b) { b.onclick = close; });
    el.onclick = function (e) { if (e.target === el) close(); };
    bindRoleHelp(el);
  }
  function bindCommon() {
    bindGear(); bindHoldRole();
    var rb = document.getElementById('btn-rulebook');
    tap(rb, function (e) { e.stopPropagation(); if (!seenRulebookBtn) { seenRulebookBtn = true; localStorage.setItem('mafia-seen-rulebook-btn', '1'); rb.classList.remove('mk-icon-glow'); } showRulebook(); });
    var noticeEl = document.getElementById('sb-notice');
    tap(noticeEl, function () { histOpen = !histOpen; render(); });
    maybeBanner();
  }
  function maybeBanner() {
    var m = state.meta;
    if (!m || m.status !== 'playing') return;
    var key = (m.gameId || '') + ':' + m.phase + ':' + m.day;
    if (key === lastBannerKey) return;
    var first = !lastBannerKey;
    lastBannerKey = key;
    if (first) return;
    if (navigator.vibrate) navigator.vibrate(80);
    var prev = document.querySelector('.mk-banner');
    if (prev) prev.remove();
    var el = document.createElement('div'); el.className = 'mk-banner';
    el.innerHTML = '<span class="mk-banner-sub">' +
      esc(t('dayN', { n: m.day })) + '</span>' +
      '<span class="mk-banner-title">' + esc(t('bannerPhase', { phase: phaseName() })) + '</span>';
    document.body.appendChild(el);
    setTimeout(function () { el.classList.add('out'); }, 1000);
    setTimeout(function () { el.remove(); }, 1300);
  }


  // Unified final-defense page: defense countdown -> 찬반 vote -> result,
  // one layout throughout (timer slot swaps to status box, same height).
  function defensePageHtml(head, spectating) {
    var m = state.meta, phase = m.phase;
    var yn = (state.pub || {}).yesno || {};
    var target = m.defenseTarget;
    var alive = alivePlayers();
    var voters = alive.filter(function (p) { return p.id !== target; });
    var yesN = voters.filter(function (p) { return yn[p.id] === 'yes'; }).length;
    var noN = voters.filter(function (p) { return yn[p.id] === 'no'; }).length;
    var waitN = voters.length - yesN - noN;
    var slot;
    if (phase === 'defense') {
      var remainMs = Math.max(0, (m.phaseEndsAt || 0) - Date.now());
      var pct = Math.min(100, remainMs / (DEFENSE_SEC * 1000) * 100);
      slot = '<div class="mk-defslot' + (remainMs < 10000 ? ' low' : '') + '">' +
        '<div class="mk-timer urgent mk-deftimer">' +
        String(Math.floor(remainMs / 1000)).padStart(2, '0') + '.' +
        String(Math.floor((remainMs % 1000) / 10)).padStart(2, '0') + '</div>' +
        '<div class="mk-bar mk-defbar"><i style="width:' + pct + '%"></i></div></div>';
    } else {
      var statusLine = '\uD83D\uDC4E ' + yesN + ' &nbsp;\u00B7&nbsp; \uD83D\uDC4D ' + noN +
        (phase === 'yesno' ? ' &nbsp;\u00B7&nbsp; \u2753 ' + waitN : '');
      var sub;
      if (phase === 'result') {
        var waiting = (state.pub || {}).waiting || [];
        var ackMs = Math.max(0, (m.phaseEndsAt || 0) - Date.now());
        var ackPct = Math.min(100, ackMs / (RESULT_SEC * 1000) * 100);
        sub = '<div class="r">' + esc(resultHtml()) + '</div>' +
          '<div class="s">' + t('autoNextIn') + ' <b class="mk-ack-sec">' +
          Math.ceil(ackMs / 1000) + '</b>s' +
          '</div><div class="mk-bar mk-ack-bar" style="margin-top:6px"><i style="width:' + ackPct + '%"></i></div>';
      } else {
        sub = '<div class="r">' + statusLine + '</div>' +
          '<div class="s">' + esc(t('votedProgress', { n: yesN + noN, total: voters.length })) + '</div>';
      }
      slot = '<div class="mk-defslot mk-defstatus"><div class="t">' + t('voteStatusBox') + '</div>' + sub + '</div>';
    }
    // Defender shows only in the top highlight, not in the lower grid.
    var defW = voters.length <= 4 ? 118 : voters.length <= 8 ? 88 : 64;
    var defBase = voters.length <= 4 ? 16 : voters.length <= 8 ? 14 : 11.5;
    var grid = '<div class="mk-defgrid">' + voters.map(function (p) {
      var mark = phase === 'defense' ? ''
        : yn[p.id] === 'yes' ? '\uD83D\uDC4E'
        : yn[p.id] === 'no' ? '\uD83D\uDC4D' : '\u2753';
      var fullName = p.nick + (p.id === uid ? ' (' + t('me') + ')' : '');
      return '<div class="mk-defp' +
        (p.id === uid ? ' me' : '') + '" style="width:' + defW + 'px"><div class="av">\uD83D\uDC64' +
        (mark ? '<span class="mk-defmark">' + mark + '</span>' : '') + '</div>' +
        '<div class="nm" style="font-size:' +
        fitNameFont(fullName, defW, defBase).toFixed(1) + 'px">' + esc(fullName) + '</div></div>';
    }).join('') + '</div>';
    var mine = yn[uid];
    var canVote = phase === 'yesno' && !spectating && myPlayer().alive && uid !== target;
    var bottom;
    if (phase === 'result') {
      var acks = (state.allActions || {})[ackKeyFor(m.phase)] || {};
      var acked = !!(acks[uid] && acks[uid].done);
      bottom = myPlayer().alive
        ? '<button class="mk-btn' + (acked ? '' : ' glow-btn') + '" id="btn-ack"' +
          (acked ? ' disabled style="opacity:.45"' : '') + '>' + t('gotIt') + '</button>'
        : '<p class="mk-note" style="text-align:center">' + t('spectateDesc') + '</p>';
    } else {
      var dis = canVote ? '' : ' disabled';
      bottom = '<div class="mk-defbtns">' +
        '<button class="mk-btn danger' + (canVote && !mine ? ' glow-btn' : '') + '" id="btn-yes"' + dis +
        (mine === 'yes' ? ' style="outline:3px solid #fff"' : '') + '>\uD83D\uDC4E ' + t('yesExecute') + '</button>' +
        '<button class="mk-btn ghost' + (canVote && !mine ? ' glow-btn' : '') + '" id="btn-no"' + dis +
        (mine === 'no' ? ' style="outline:3px solid #fff"' : '') + '>\uD83D\uDC4D ' + t('noSpare') + '</button></div>';
    }
    return head +
      '<div class="mk-defender"><div class="mk-defender-av">\uD83D\uDC64</div>' +
      '<div class="mk-defender-label">\u2696\uFE0F ' + t('defending') + '</div>' +
      '<div class="mk-defender-name">' + esc(nickOf(target)) + '</div></div>' +
      slot + grid +
      '<div class="mk-fixed-pad"></div><div class="mk-fixed-bottom">' + bottom + '</div>';
  }
  function bindDefensePage(spectating) {
    var m = state.meta;
    if (m.phase === 'result') { bindAck(); return; }
    if (m.phase !== 'yesno' || spectating || !myPlayer().alive || uid === m.defenseTarget) return;
    var by = document.getElementById('btn-yes'), bn = document.getElementById('btn-no');
    if (by) by.onpointerdown = function (e) { e.preventDefault(); roomRef.child('pub/yesno/' + uid).set('yes'); };
    if (bn) bn.onpointerdown = function (e) { e.preventDefault(); roomRef.child('pub/yesno/' + uid).set('no'); };
  }

  var roleFlyDone = false;
  function flyCardToRoleIcon(cardEl) {
    var icon = document.getElementById('btn-hold-role');
    if (!cardEl || !icon) return;
    var r = cardEl.getBoundingClientRect(), ir = icon.getBoundingClientRect();
    var clone = cardEl.cloneNode(true);
    clone.removeAttribute('id');
    clone.className = 'mk-rolecard mk-fly-card';
    clone.style.cssText = 'position:fixed;left:' + r.left + 'px;top:' + r.top +
      'px;width:' + r.width + 'px;height:' + r.height +
      'px;margin:0;z-index:60;pointer-events:none;transform-origin:center center;' +
      'transition:transform 1.45s cubic-bezier(.45,-0.05,.25,1),opacity 1.45s ease';
    document.body.appendChild(clone);
    var dx = (ir.left + ir.width / 2) - (r.left + r.width / 2);
    var dy = (ir.top + ir.height / 2) - (r.top + r.height / 2);
    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        clone.style.transform = 'translate(' + dx + 'px,' + dy + 'px) scale(0.07) rotate(8deg)';
        clone.style.opacity = '0.92';
      });
    });
    setTimeout(function () {
      clone.remove();
      var ic = document.getElementById('btn-hold-role');
      if (ic) {
        ic.classList.add('mk-icon-pulse');
        setTimeout(function () { ic.classList.remove('mk-icon-pulse'); }, 1200);
      }
    }, 1480);
  }
  function renderPlayerPhase() {
    var m = state.meta, me = myPlayer();
    var head = commonSection();

    var spectating = !me.alive && m.phase !== 'roleCheck';
    if (spectating) {
      head += '<p class="mk-note" style="text-align:center">' + t('spectateDesc') + '</p>';
      if (m.phase === 'night') {
        app.innerHTML = head +
          '<div class="mk-h" style="text-align:center;margin-top:26px">' + t('youDied') + '</div>' +
          '<div class="mk-spacer"></div><p class="mk-note">' + t('rolesRevealedEnd') + '</p>';
        updateNightCover(null, null);
        bindHoldRole(); return;
      }
    }
    if (m.phase === 'roleCheck') {
      var ready = ((state.allActions || {}).ready || {})[uid];
      app.innerHTML = head +
        '<div class="mk-rolecard' + (roleViewed || ready ? '' : ' glow-card') +
        '" id="rolecard"><div id="role-inner"><div class="q">?</div>' +
        '<p class="rd" style="margin-top:14px">' + t('holdCard') + '</p></div></div>' +
        '<p class="mk-note">' + t('keepSecret') + '</p>' +
        '<p class="mk-note" style="margin-top:11px">' +
        t(ready ? 'readyWaiting' : 'night1Starts') + '</p>' +
        '<div class="mk-spacer"></div>';
      var card = document.getElementById('rolecard'), inner = document.getElementById('role-inner');
      var orig = inner.innerHTML;
      var show = function () {
        roleCardHeld = true;
        if (!state.secret) {
          inner.innerHTML = '<div class="q">?</div><p class="rd" style="margin-top:14px">' + t('loadingRole') + '</p>';
          roomRef.child('secret/' + uid).once('value').then(function (s) { state.rawSecret = s.val(); state.secret = freshSecret(state.rawSecret); if (state.secret) show(); });
            var iv = setInterval(function () {
            if (!roleCardHeld) { clearInterval(iv); return; }
            if (state.secret) { clearInterval(iv); show(); }
          }, 200);
          return;
        }
        inner.innerHTML = roleCardHtml(state.secret.role);
        if (!roleViewed) {
          roleViewed = true;
          card.classList.remove('glow-card');
          if (!ready) roomRef.child('actions/ready/' + uid).set(true);
        }
      };
      var hide = function () {
        var wasHeld = roleCardHeld;
        roleCardHeld = false;
        inner.innerHTML = orig;
        var fly = wasHeld && roleViewed && !roleFlyDone;
        if (fly) roleFlyDone = true;
        render();
        if (fly) flyCardToRoleIcon(document.getElementById('rolecard'));
      };
      card.addEventListener('pointerdown', show);
      ['pointerup', 'pointerleave', 'pointercancel'].forEach(function (e) { card.addEventListener(e, hide); });
      return;
    }
    if (m.phase === 'night') return renderPlayerNight(head);
    if (m.phase === 'morning') {
      app.innerHTML = head + '<div class="mk-h" style="text-align:center">' + t('morning') + '</div>' +
        '<div style="height:14px"></div><div class="mk-card" style="text-align:center">' +
        '<div class="mk-label">' + t('lastNight') + '</div>' +
        '<p style="font-size:18px;line-height:1.65;margin:12px 0 4px">' + esc(announcementHtml()) + '</p></div>' +
        '<div class="mk-spacer"></div>' + holdRoleBtn();
      bindHoldRole(); return;
    }
    if (m.phase === 'discuss' || m.phase === 'vote' || m.phase === 'voteResult') {
      app.innerHTML = voteArenaHtml(head, spectating);
      bindVoteArena(spectating); bindHoldRole(); return;
    }
    if (m.phase === 'defense' || m.phase === 'yesno' || m.phase === 'result') {
      app.innerHTML = defensePageHtml(head, spectating);
      bindDefensePage(spectating); bindHoldRole(); return;
    }
    app.innerHTML = head + '<p class="mk-sub">…</p>';
  }

  // Night privacy cover: manual only. Everyone ends the night on the
  // same suspicion screen, so no auto-cover is needed to hide differing
  // screens; the button covers anytime, tap reveals.
  function nightCoverKeyNow() {
    var m = state.meta || {};
    return (m.gameId || '') + ':' + m.day;
  }
  function updateNightCover(mine, role, forceRemove) {
    nightCoverMine = mine; nightCoverRole = role;
    var m = state.meta;
    if (forceRemove || !m || m.phase !== 'night') {
      nightCovered = false;
      var old = document.getElementById('night-cover');
      if (old) old.remove();
      var oldBtn = document.getElementById('btn-night-cover');
      if (oldBtn) oldBtn.remove();
      document.body.classList.remove('mk-covered');
      return;
    }
    // No auto-cover: every role ends the night on the same suspicion
    // screen, so screens look alike. Covering is manual (button) for all.
    nightCoverAutoKey = '';
    var cover = document.getElementById('night-cover');
    if (nightCovered) {
      if (!cover) {
        cover = document.createElement('div');
        cover.id = 'night-cover';
        cover.className = 'mk-night-cover';
        cover.innerHTML =
          '<svg class="mk-eyes" viewBox="0 0 240 130" aria-hidden="true">' +
          '<path d="M196 18a26 26 0 1 0 14 34 32 32 0 0 1-14-34z" fill="#e8b34b" opacity=".9"/>' +
          '<circle cx="34" cy="26" r="2.4" fill="#eef0ff" opacity=".8"/>' +
          '<circle cx="66" cy="14" r="1.8" fill="#eef0ff" opacity=".6"/>' +
          '<circle cx="150" cy="20" r="2" fill="#eef0ff" opacity=".7"/>' +
          '<path d="M28 78q32 26 64 0" fill="none" stroke="#e8b34b" stroke-width="5" stroke-linecap="round"/>' +
          '<path d="M148 78q32 26 64 0" fill="none" stroke="#e8b34b" stroke-width="5" stroke-linecap="round"/>' +
          '<path d="M44 92l-6 10M60 98l-3 11M76 92l6 10M164 92l-6 10M180 98l-3 11M196 92l6 10" stroke="#e8b34b" stroke-width="4" stroke-linecap="round"/>' +
          '</svg>' +
          '<div class="mk-night-cover-title">' + esc(t('nightCoverTitle')) + '</div>' +
          '<div class="mk-night-cover-tap">' + esc(t('nightCoverTap')) + '</div>';
        cover.addEventListener('pointerdown', function () {
          nightCovered = false;
          updateNightCover(nightCoverMine, nightCoverRole);
        });
        document.body.appendChild(cover);
      }
      var ct = cover.querySelector('.mk-night-cover-title');
      var cp = cover.querySelector('.mk-night-cover-tap');
      if (ct) ct.textContent = t('nightCoverTitle');
      if (cp) cp.textContent = t('nightCoverTap');
      document.body.classList.add('mk-covered');
    } else {
      if (cover) cover.remove();
      document.body.classList.remove('mk-covered');
    }
    var btn = document.getElementById('btn-night-cover');
    if (!nightCovered && !btn) {
      btn = document.createElement('button');
      btn.id = 'btn-night-cover';
      btn.className = 'mk-cover-btn';
      btn.textContent = '\uD83D\uDE48 ' + t('coverScreen');
      tap(btn, function () {
        nightCovered = true;
        updateNightCover(nightCoverMine, nightCoverRole);
      });
      document.body.appendChild(btn);
    } else if (nightCovered && btn) {
      btn.remove();
    } else if (btn) {
      btn.textContent = '\uD83D\uDE48 ' + t('coverScreen');
    }
  }

  // True once this player's real night action is complete; from then on
  // every role sits on the same suspicion-pick screen so nobody's screen
  // (or idle time) gives their role away. Suspicion never blocks night.
  function suspicionReady(mine, role) {
    var m = state.meta;
    if (role === 'citizen' || role === 'politician') return true;
    if (role === 'loverA' || role === 'loverB') return m.day > 1 || !!mine.done;
    if (m.day === 1 && (role === 'doctor' || role === 'medium' || role === 'soldier')) return true;
    if (role === 'police') return !!mine.done && nightAckKey === nightCoverKeyNow();
    if (role === 'traitor') {
      if (!mine.done) return false;
      var det = state.secret && state.secret.traitorDetect;
      if (mine.pick && !det) return false; // result not arrived yet
      if (det) return nightAckKey === nightCoverKeyNow();
      return true; // skipped detection
    }
    if (role === 'mafia' && m.day > 1) {
      var picks = (state.mafiaPicks || {})['n' + m.day] || {};
      var mateIds = (state.secret && state.secret.teammateIds) || [];
      var aliveMafia = [uid].concat(mateIds).filter(function (id) {
        return state.players[id] && state.players[id].alive;
      });
      return !!G.mafiaKillDecided(picks, aliveMafia);
    }
    return !!mine.done; // doctor, medium, soldier, night-1 mafia
  }

  function renderPlayerNight(head) {
    var m = state.meta, role = state.secret ? state.secret.role : 'citizen';
    var acts = ((state.allActions || {})['n' + m.day]) || {};
    var mine = acts[uid] || {};
    var alive = alivePlayers();
    updateNightCover(mine, role);
    if (suspicionReady(mine, role)) return renderSuspicion(head, mine, alive);

    // --- first night ---
    if (m.day === 1) {
      if (role === 'police') return renderPolice(head, mine, alive);
      if (role === 'traitor') return renderTraitor(head, mine, alive);
      if (role === 'mafia' || role === 'loverA' || role === 'loverB') {
        var names = role === 'mafia'
          ? (state.secret.teammates || [])
          : [state.secret.loverName].filter(Boolean);
        app.innerHTML = head + '<div class="mk-h" style="font-size:26px">' +
          t(role === 'mafia' ? 'meetTeammates' : 'yourLover') + '</div>' +
          '<p class="mk-sub">' + t('night1NoKill') + '</p><div style="height:20px"></div>' +
          '<div class="mk-card" style="text-align:center"><div class="mk-label">' +
          t(role === 'mafia' ? 'teammates' : 'yourLover') + '</div>' +
          (names.length
            ? '<div class="mk-caps" style="justify-content:center;margin-top:12px">' +
              names.map(function (n, i) {
                return '<span class="mk-cap ' + CAP_COLORS[i % 3] + '"><i></i>' + esc(n) + '</span>';
              }).join('') + '</div>'
            : '<p style="font-size:17px;font-weight:800;margin:14px 0 4px">' + t('soloMafia') + '</p>') +
          '</div><div class="mk-spacer"></div>' +
          gotItBtn('btn-done', mine.done);
        tap(document.getElementById('btn-done'), function () { setNightAction({ done: true }); });
        return;
      }
      return renderSuspicion(head, mine, alive);
    }

    // --- regular nights ---
    if (role === 'mafia') {
      var picks = (state.mafiaPicks || {})['n' + m.day] || {};
      var mafiaIds = Object.keys(picks).filter(function (mid) {
        return state.players[mid] && state.players[mid].alive;
      });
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
      var mateNames = state.secret.teammates || [];
      var mateIds = state.secret.teammateIds || [];
      var disabled = {};
      alive.forEach(function (p) {
        if (p.id === uid || mateIds.indexOf(p.id) >= 0) {
          disabled[p.id] = true;
        }
      });
      var aliveMafiaCount = 1 + mateIds.filter(function (mid) {
        return state.players[mid] && state.players[mid].alive;
      }).length;
      var aliveMafiaIds = [uid].concat(mateIds).filter(function (mid) {
        return state.players[mid] && state.players[mid].alive;
      });
      var agreed = !!G.mafiaKillDecided(picks, aliveMafiaIds);
      var byTarget = {};
      mafiaIds.forEach(function (mid) {
        (byTarget[picks[mid]] = byTarget[picks[mid]] || []).push(mid);
      });
      var leadId = null, leadIds = [];
      Object.keys(byTarget).forEach(function (tid) {
        if (byTarget[tid].length > leadIds.length) { leadId = tid; leadIds = byTarget[tid]; }
      });
      var agreeLine = aliveMafiaCount === 1
        ? t(mine.locked ? 'agreed' : 'mafiaSoloPick')
        : (leadId
          ? t('mafiaAgreeStatus', { n: leadIds.length, total: aliveMafiaCount,
              names: leadIds.map(nickOf).join(', '), target: nickOf(leadId) }) +
            (agreed ? ' · ' + t('agreed') : '')
          : t('mafiaAgreeStatus', { n: 0, total: aliveMafiaCount, names: '-', target: '-' }));
      if (aliveMafiaCount === 1 && mine.locked) {
        alive.forEach(function (p) { disabled[p.id] = true; });
      }
      var targets = alive.filter(function (p) {
        return p.id !== uid && mateIds.indexOf(p.id) < 0;
      });
      app.innerHTML = head + '<div class="mk-h" style="font-size:26px">' + t('whoEliminate') + '</div>' +
        '<p class="mk-sub">' + t(aliveMafiaCount === 1 ? 'mafiaPickDescSolo' : 'mafiaPickDesc') +
        '</p><div style="height:16px"></div>' +
        targetGrid(targets, { selected: picks[uid], tags: tags,
          disabled: (aliveMafiaCount === 1 && mine.locked)
            ? targets.reduce(function (o, p) { o[p.id] = true; return o; }, {}) : {} }) +
        '<div class="mk-fixed-pad"></div>' + holdRoleBtn() +
        '<div class="mk-vbox" style="font-size:14px;font-weight:800;' +
        (agreed ? 'border-color:rgba(94,214,141,.65);color:#8fe6ae' : '') + '">' +
        esc(agreeLine) + '</div>';
      bindTargets(function (id) {
        if (disabled[id]) return;
        if (aliveMafiaCount === 1 && mine.locked) return;
        if (aliveMafiaCount === 1) {
          confirmPick(nickOf(id), function () {
            roomRef.child('mafiaPicks/n' + m.day + '/' + uid).set(id);
            setNightAction({ locked: true, done: true });
          });
        } else {
          state.mafiaPicks = state.mafiaPicks || {};
          state.mafiaPicks['n' + m.day] = state.mafiaPicks['n' + m.day] || {};
          state.mafiaPicks['n' + m.day][uid] = id;
          render();
          roomRef.child('mafiaPicks/n' + m.day + '/' + uid).set(id).catch(function () {
            roomRef.child('mafiaPicks/n' + m.day + '/' + uid).set(id);
          });
          setNightAction({ touched: true });
        }
      });
      bindHoldRole(); return;
    }
    if (role === 'police') return renderPolice(head, mine, alive);
    if (role === 'traitor') return renderTraitor(head, mine, alive);
    if (role === 'doctor') {
      app.innerHTML = head + '<div class="mk-h" style="font-size:26px">' + t('whoSave') + '</div>' +
        '<p class="mk-sub">' + t('doctorDesc') + '</p><div style="height:16px"></div>' +
        targetGrid(alive, { selected: mine.pick, disabled: mine.locked
          ? alive.reduce(function (o, p) { o[p.id] = true; return o; }, {}) : {} }) +
        '<div class="mk-spacer"></div><p class="mk-note">' + t(mine.done ? 'doneWaitMorning' : 'pickToContinue') + '</p>' + holdRoleBtn();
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
        '<div class="mk-spacer"></div>' + gotItBtn('btn-done', mine.done);
      tap(document.getElementById('btn-done'), function () { setNightAction({ done: true }); });
      return;
    }
    if (role === 'soldier') {
      var inv = state.secret.investigatedBy;
      app.innerHTML = head + '<div class="mk-h" style="font-size:26px">' + t('soldierTitle') + '</div>' +
        '<div style="height:18px"></div><div class="mk-result info">' +
        esc(inv ? t('policeInvestigatedYouNight', { name: inv.name, n: inv.night })
          : t('nobodyInvestigatedYou')) + '</div>' +
        '<div style="height:12px"></div><div class="mk-card" style="text-align:center">' +
        '<div class="mk-label">' + t('shield') + '</div><p style="margin:8px 0 2px;font-weight:800">' +
        t(state.secret.soldierShieldUsed ? 'shieldUsed' : 'shieldReady') + '</p></div>' +
        '<div class="mk-spacer"></div>' + gotItBtn('btn-done', mine.done);
      tap(document.getElementById('btn-done'), function () { setNightAction({ done: true }); });
      return;
    }
    return renderSuspicion(head, mine, alive);
  }

  function renderTraitor(head, mine, alive) {
    var det = state.secret && state.secret.traitorDetect;
    if (det) {
      app.innerHTML = head + '<div class="mk-h" style="font-size:26px">' + t('traitorTitle') + '</div>' +
        '<div style="height:18px"></div><div class="mk-result ' +
        (det.result === 'mafia' ? 'bad' : 'good') + '">' +
        esc(t(det.result === 'mafia' ? 'traitorIsMafia' : 'traitorNotMafia', { name: det.name })) +
        '</div><p class="mk-note" style="margin-top:12px">' + t('traitorUsed') + '</p>' +
        '<div class="mk-spacer"></div>' + gotItBtn('btn-done', nightAckKey === nightCoverKeyNow());
      tap(document.getElementById('btn-done'), function () {
        nightAckKey = nightCoverKeyNow();
        setNightAction({ done: true });
      });
      bindHoldRole(); return;
    }
    var disabled = {};
    alive.forEach(function (p) { if (p.id === uid || mine.locked) disabled[p.id] = true; });
    app.innerHTML = head + '<div class="mk-h" style="font-size:26px">' + t('traitorTitle') + '</div>' +
      '<p class="mk-sub">' + t('traitorDesc') + '</p><div style="height:16px"></div>' +
      targetGrid(alive, { selected: mine.pick, disabled: disabled }) +
      '<div style="height:14px"></div><button class="mk-btn ghost" id="btn-skip">' +
      t('traitorSkip') + '</button>' +
      '<div class="mk-spacer"></div><p class="mk-note">' +
      t(mine.done ? 'doneWaitMorning' : 'pickToContinue') + '</p>' + holdRoleBtn();
    bindTargets(function (id) {
      if (mine.locked || id === uid) return;
      confirmPick(nickOf(id), function () {
        setNightAction({ pick: id, locked: true, done: true });
      });
    });
    tapScroll(document.getElementById('btn-skip'), function () { setNightAction({ done: true }); });
    bindHoldRole();
  }

  function renderSuspicion(head, mine, alive) {
    var m = state.meta;
    var mySus = (((state.allActions || {})['sus' + m.day] || {})[uid] || {}).pick ||
      (state.secret && state.secret.role === 'citizen' ? mine.pick : null);
    var dots = ((state.pub || {}).suspicion || {})['n' + m.day] || {};
    var myColor = dotColorIndex(uid);
    var total = 0;
    var tags = {};
    alive.forEach(function (p) {
      var list = dots[p.id] || [];
      total += list.length;
      tags[p.id] = '<div class="mk-dots">' + list.map(function (ci) {
        var own = mySus === p.id && ci === myColor;
        return '<span class="mk-dot' + (own ? ' own' : '') + '" style="background:' +
          DOT_COLORS[ci % DOT_COLORS.length] + '"></span>';
      }).join('') + '</div>';
    });
    var targets = alive.filter(function (p) { return p.id !== uid; });
    app.innerHTML = head + '<div class="mk-h" style="font-size:26px">' + t('suspicionTitle') + '</div>' +
      '<p class="mk-sub">' + t('suspicionDesc') + '</p><div style="height:16px"></div>' +
      targetGrid(targets, { selected: mySus, tags: tags }) +
      '<div class="mk-fixed-pad"></div>' + holdRoleBtn() +
      '<div class="mk-vbox" style="font-size:14px;font-weight:800">' +
      esc(t('suspicionStatus', { n: total })) + '</div>';
    bindTargets(function (id) {
      // Changeable, never blocks the night, no auto-cover: watching the
      // anonymous dots move is the point. Cover button is manual.
      // Stored apart from the role action so it cannot overwrite it.
      var k = 'sus' + m.day;
      state.allActions = state.allActions || {};
      state.allActions[k] = state.allActions[k] || {};
      state.allActions[k][uid] = { pick: id };
      render();
      roomRef.child('actions/' + k + '/' + uid).set({ pick: id });
    });
    bindHoldRole();
  }

  function renderDummy(head, mine, alive, role) {
    var desc = role === 'citizen' ? t('citizenPickDesc') : t('dummyPickDesc');
    app.innerHTML = head + '<div class="mk-h" style="font-size:26px">' + t('pickOne') + '</div>' +
      '<p class="mk-sub">' + desc + '</p><div style="height:16px"></div>' +
      targetGrid(alive, { selected: mine.pick }) +
      '<div class="mk-spacer"></div><p class="mk-note">' + t(mine.done ? 'doneWaitMorning' : 'pickToContinue') + '</p>' + holdRoleBtn();
    bindTargets(function (id) { setNightAction({ pick: id, done: true }); });
    bindHoldRole();
  }

  function renderPolice(head, mine, alive) {
    var hist = (state.secret && state.secret.policeHistory) || {};
    var tags = {}, disabled = {};
    var lockedTonight = !!mine.locked || Object.keys(hist).some(function (id) {
      return hist[id] && hist[id].night === state.meta.day;
    });
    if (lockedTonight) alive.forEach(function (p) { disabled[p.id] = true; });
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
      (mine.pick && hist[mine.pick] && nightAckKey !== nightCoverKeyNow()
        ? gotItBtn('btn-done', false)
        : '<p class="mk-note">' + t(mine.done ? 'onlyYouSee' : 'pickToContinue') + '</p>' + holdRoleBtn());
    bindTargets(function (id) {
      if (lockedTonight || mine.locked) return;
      confirmPick(nickOf(id), function () {
        var cur = (nightActions()[uid] || {});
        if (cur.locked) return;
        setNightAction({ pick: id, locked: true, done: true });
      });
    });
    var bd = document.getElementById('btn-done');
    tap(bd, function () {
      nightAckKey = nightCoverKeyNow();
      setNightAction({ done: true });
    });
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
    if (!sess || sess.code !== FIXED_CODE) { renderHome(); return; }
    var ref = db.ref('rooms/' + sess.code);
    ref.child('meta').once('value').then(function (snap) {
      if (!snap.exists()) { leaveRoom(); return null; }
      var meta = snap.val();
      if (sess.mode === 'host') {
        if (meta.hostUid !== uid) { leaveRoom(); return null; }
        mode = 'host'; code = sess.code; roomRef = ref; joinedOnce = true;
        ref.child('players/' + uid).once('value').then(function (ps) {
          if (ps.exists()) myNick = ps.val().nick || myNick;
        });
        requestWakeLock(); listenRoom(); render();
        return null;
      }
      return ref.child('players/' + uid).once('value').then(function (ps) {
        if (!ps.exists()) { leaveRoom(); return; }
        mode = 'player'; code = sess.code; roomRef = ref; joinedOnce = true;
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
