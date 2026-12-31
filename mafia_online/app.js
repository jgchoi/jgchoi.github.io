// Mafia - main app. Host phone adjudicates; players act on their own phones.
(function () {
  'use strict';
  var G = window.MafiaGame;
  var app = document.getElementById('app');
  var lang = localStorage.getItem('mafia-lang') || 'en';
  var t = window.MafiaI18n.makeT(lang);
  var APP_VERSION = '1.3.91';
  var HOST_PASS = '0078'; // bump patch on every release
  // Clean gold-line sunrise for the role-check (dawn) phase.
  var DAWN_SVG = '<svg class="mk-dawn-icon" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4.6V2.4"/><path d="M5.9 7.9 4.3 6.3"/><path d="M18.1 7.9l1.6-1.6"/><path d="M7 18a5 5 0 0 1 10 0"/><path d="M3 18h18"/><path d="M6.5 21.4h11"/></svg>';
  function versionFooter() {
    return '<p class="mk-note" style="opacity:.55;margin-top:14px">v' + APP_VERSION + '</p>';
  }
  var DISCUSS_SEC = 120, DEFENSE_SEC = 30;
  // Every auto-advance pause is the same 5s (v1.3.75; was 10s in v1.3.70): role check done,
  // night actions done, morning announcement, vote result, yes/no result.
  // No Got it fast-skip anywhere; the centered ring is the only indicator.
  var AUTO_SEC = 5, MORNING_SEC = AUTO_SEC, RESULT_SEC = AUTO_SEC, NIGHT_END_SEC = AUTO_SEC;
  // Store both ends of every auto-advance countdown. The ring fraction
  // is (endsAt-now)/(endsAt-startedAt), so it always starts at 100%
  // and reaches 0% exactly 5s later on every device, instead of
  // depending on each client's local AUTO_SEC matching the host's.
  function autoCountdown(extra) {
    var now = Date.now(), patch = extra || {};
    patch.phaseStartedAt = now;
    patch.phaseEndsAt = now + AUTO_SEC * 1000;
    return patch;
  }
  function autoRingFraction(m, now) {
    if (!m || !m.phaseEndsAt) return 0;
    var total = (typeof m.phaseStartedAt === 'number' && m.phaseEndsAt > m.phaseStartedAt)
      ? m.phaseEndsAt - m.phaseStartedAt : AUTO_SEC * 1000;
    return Math.max(0, Math.min(1, (m.phaseEndsAt - (now || Date.now())) / total));
  }

  firebase.initializeApp(window.firebaseConfig);
  var auth = firebase.auth(), db = firebase.database();
  var uid = null, mode = null; // 'host' | 'player'
  var FIXED_CODE = '0000'; // single room for everyone
  var code = null, roomRef = null;
  var awaitingClaim = false, joinedOnce = false;
  var state = { meta: null, players: {}, pub: {}, secret: null, actions: {}, mafiaPicks: {} };
  // Role-check and day phases get their own backgrounds; night and
  // lobby/home keep the rainy-alley background.
  // Day/night sky (v1.3.64, from approved mockup): sun/moon 180deg
  // opposite, always clockwise +180 per transition over 6s (slowest
  // mockup speed), rest top-left aligned to banner padding, fully
  // invisible off-screen, stars at night, bg crossfade alley<->square,
  // UI always dark (v1.3.65: light mode removed). Overlay is pointer-events:none
  // and lives outside #app, so re-renders never restart it and it
  // never blocks gameplay taps.
  var DAY_PHASES = ['morning', 'discuss', 'vote', 'voteResult', 'defense', 'yesno', 'result'];
  var skyTheta = 45, skyTarget = null, skyRaf = null, skyEl = null, skyOrbEl = null;
  var skyRole = 0, skyPrevPhase = '', skyRoleRaf = null; // lobby<->roleCheck<->night/day crossfade (v1.3.74)
  // v1.3.83: a transition animation that ran behind a sheet, a held
  // role card, or a backgrounded tab was simply missed - the player
  // who did the last action (skill sheet open, card held) arrived at
  // discussion with the sun already settled and no animation seen.
  // Track whether this device actually saw the orbit; if it was
  // covered for most of it, replay it once the screen is uncovered.
  var skyAnimKey = '', skyAnimUnseen = false, skyAnimReplays = 0, skyAnimAt = 0;
  function skyCovered() {
    return document.visibilityState === 'hidden' ||
      !!document.querySelector('.mk-menu') ||
      (typeof roleCardHeld !== 'undefined' && roleCardHeld) ||
      (typeof rolePeekHeld !== 'undefined' && rolePeekHeld);
  }
  function skyKeyFor(target) {
    var m = state.meta || {};
    return (m.gameId || '') + ':' + (m.day || 0) + ':' + target;
  }
  function ensureSky() {
    if (skyEl) return skyEl;
    skyEl = document.createElement('div');
    skyEl.className = 'mk-sky';
    skyEl.setAttribute('aria-hidden', 'true');
    var stars = '';
    for (var i = 0; i < 70; i++) {
      stars += '<i style="left:' + (Math.random() * 100).toFixed(1) + '%;top:' +
        (Math.random() * 55).toFixed(1) + '%;animation-delay:' + (Math.random() * 2.6).toFixed(2) + 's"></i>';
    }
    skyEl.innerHTML = '<div class="mk-sky-night"></div><div class="mk-sky-day"></div>' +
      '<div class="mk-sky-dusk"></div><div class="mk-sky-stars">' + stars + '</div>' +
      '<div class="mk-sky-role"></div><div class="mk-sky-shade"></div>';
    app.parentElement.insertBefore(skyEl, app);
    // Orbs live in their own layer above the status banner (z46) so the
    // resting sun/moon can sit exactly on the Day/Night label icon.
    skyOrbEl = document.createElement('div');
    skyOrbEl.className = 'mk-orbs';
    skyOrbEl.setAttribute('aria-hidden', 'true');
    skyOrbEl.innerHTML = '<div class="mk-orb mk-moon">\uD83C\uDF19</div><div class="mk-orb mk-sun"></div>';
    app.parentElement.appendChild(skyOrbEl);
    window.addEventListener('resize', function () { renderSky(); });
    return skyEl;
  }
  function renderSky() {
    if (!skyEl) return;
    var W = window.innerWidth, H = window.innerHeight;
    var rad = skyTheta * Math.PI / 180;
    var p = 0.5 - 0.5 * Math.sin(rad + Math.PI / 4);
    skyEl.querySelector('.mk-sky-day').style.opacity = p * (1 - skyRole);
    skyEl.querySelector('.mk-sky-role').style.opacity = skyRole;
    skyEl.querySelector('.mk-sky-dusk').style.opacity = Math.sin(p * Math.PI) * 0.95;
    skyEl.querySelector('.mk-sky-stars').style.opacity = 1 - p;
    skyEl.querySelector('.mk-sky-shade').style.opacity = 1 - p * 0.3; // dark UI stays readable on day bg
    // Rest exactly on the Day/Night label icon in the top banner.
    var ico = document.querySelector('.mk-phase-ico');
    var screenW = Math.min(520, W), screenX = (W - screenW) / 2;
    var restX = screenX + 35, restY = 40;
    if (ico) { var r = ico.getBoundingClientRect(); restX = r.left + r.width / 2; restY = r.top + r.height / 2; }
    var oppX = W + 110, oppY = H + 110;
    var cx = (restX + oppX) / 2, cy = (restY + oppY) / 2;
    var rx = Math.abs(restX - cx) / Math.SQRT1_2, ry = Math.abs(restY - cy) / Math.SQRT1_2;
    function orb(el, deg) {
      var a = deg * Math.PI / 180;
      var x = cx + Math.cos(a) * rx, y = cy + Math.sin(a) * ry;
      // Shrink to label-icon size as the orb settles onto the label.
      var d = Math.abs(((deg - 225) % 360 + 540) % 360 - 180);
      var sc = 0.52 + 0.48 * Math.min(1, d / 60);
      el.style.transform = 'translate(' + x + 'px,' + y + 'px) scale(' + sc + ')';
      var out = Math.max(-x, x - W, -y, y - H, 0);
      el.style.opacity = Math.max(0, Math.min(1, 1 - out / 23));
    }
    var orbsOn = skyPrevPhase !== 'lobby' && skyPrevPhase !== 'roleCheck' && skyPrevPhase !== '';
    skyOrbEl.querySelector('.mk-sun').style.display = orbsOn ? '' : 'none';
    skyOrbEl.querySelector('.mk-moon').style.display = orbsOn ? '' : 'none';
    if (orbsOn) { orb(skyOrbEl.querySelector('.mk-sun'), skyTheta); orb(skyOrbEl.querySelector('.mk-moon'), skyTheta + 180); }
  }
  var skyAnimating = false;
  function skyRestTheta(toDay) { return toDay ? 225 : 45; } // sun rest / moon rest
  function animateSky(toDay, elapsedMs) {
    cancelAnimationFrame(skyRaf);
    // Absolute destination, not a blind +180 (v1.3.81): a participant
    // phone that misses or doubles a transition (screen off, sheet
    // open, backgrounded tab) used to end up 180deg off - moon and
    // night bg during the day - while the host stayed correct.
    // Clockwise delta to the rest angle is 180 in the normal flow.
    // elapsedMs (v1.3.83): a device that only observes the phase a
    // moment after the host wrote it (meta/skyAt) joins the orbit at
    // the matching point instead of restarting or snapping.
    var from = skyTheta, base = skyRestTheta(toDay);
    var delta = ((base - from) % 360 + 360) % 360;
    var t0 = performance.now(), dur = 6000 * Math.max(delta, 1) / 180;
    var offset = Math.max(0, Math.min(1, (elapsedMs || 0) / 6000));
    skyAnimating = true;
    skyAnimUnseen = false;
    var lastStep = t0, coveredMs = 0;
    function step(now) {
      var dt = now - lastStep; lastStep = now;
      // rAF pauses while hidden, so a long gap means the orbit ran
      // unseen; a sheet / held card over the screen counts the same.
      if (dt > 1000 || skyCovered()) coveredMs += Math.min(dt, 6000);
      if (coveredMs > 1500) skyAnimUnseen = true;
      var t = Math.min(1, offset + (now - t0) / dur);
      var e = t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
      skyTheta = from + delta * e;
      renderSky();
      if (t < 1) skyRaf = requestAnimationFrame(step);
      else {
        skyTheta = from + delta; skyAnimating = false; renderSky();
        if (skyCovered() && coveredMs > 500) skyAnimUnseen = true;
        maybeReplaySky();
      }
    }
    skyRaf = requestAnimationFrame(step);
  }
  // Replay an orbit this device never saw (covered/backgrounded),
  // once the screen is uncovered and still in the same day/night.
  function maybeReplaySky() {
    if (!skyAnimUnseen || skyAnimating || skyTarget === null) return;
    if (skyCovered() || skyAnimReplays >= 2) return;
    var m = state.meta || {};
    var phase = mode && m ? m.phase : '';
    var isDay = DAY_PHASES.indexOf(phase) >= 0;
    if (!isDay && phase !== 'night') return;
    if ((isDay ? 1 : 0) !== skyTarget) return;
    if (skyKeyFor(skyTarget) !== skyAnimKey) return;
    // Only while the transition is still fresh; a sheet closed
    // minutes into discussion must not restart a sunrise.
    if (skyAnimAt && Date.now() - skyAnimAt > 45000) { skyAnimUnseen = false; return; }
    skyAnimReplays++;
    skyTheta = skyTarget ? 45 : -135; // opposite rest, orbit in again
    animateSky(skyTarget);
  }
  function animateSkyRole(to, dur) {
    cancelAnimationFrame(skyRoleRaf);
    var from = skyRole, t0 = performance.now();
    function step(now) {
      var t = Math.min(1, (now - t0) / dur);
      var e = t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
      skyRole = from + (to - from) * e;
      renderSky();
      if (t < 1) skyRoleRaf = requestAnimationFrame(step);
    }
    skyRoleRaf = requestAnimationFrame(step);
  }
  function phaseEnterFx() {
    app.classList.remove('mk-phase-enter');
    void app.offsetWidth; // restart animation
    app.classList.add('mk-phase-enter');
    setTimeout(function () { app.classList.remove('mk-phase-enter'); }, 1000);
  }
  function updateScreenBg() {
    var s = app.parentElement;
    if (!s) return;
    var phase = mode && state.meta ? state.meta.phase : "";
    s.classList.toggle('rolecheck-bg', phase === 'roleCheck');
    var isDay = DAY_PHASES.indexOf(phase) >= 0;
    var isNight = phase === 'night';
    s.classList.toggle('day-bg', isDay);
    ensureSky();
    var active = isDay || isNight;
    var inRoom = active || phase === 'lobby' || phase === 'roleCheck';
    skyEl.style.display = inRoom ? '' : 'none';
    if (skyOrbEl) skyOrbEl.style.display = inRoom ? '' : 'none';
    s.classList.toggle('dn-active', active);
    var prev = skyPrevPhase;
    // Host-stamped transition time (meta/skyAt, v1.3.83): every
    // device can tell a just-started orbit from a mid-phase refresh,
    // even when it never observed the intermediate phase (night 1
    // with no actors used to coalesce roleCheck -> discuss on
    // participant phones, and who acted last decided who saw what).
    var skyAt = (state.meta && typeof state.meta.skyAt === 'number')
      ? state.meta.skyAt : null;
    var skyElapsed = skyAt === null ? null : Date.now() - skyAt;
    var skyFresh = skyElapsed !== null && skyElapsed > -2000 && skyElapsed < 6000;
    if (phase !== prev) {
      skyPrevPhase = phase;
      if (prev === 'lobby' && phase === 'roleCheck') {
        skyTheta = -135; skyTarget = null; // moon waits opposite; rises into night
        skyAnimKey = ''; skyAnimUnseen = false;
        animateSkyRole(1, 1400); phaseEnterFx();
      } else if (prev === 'roleCheck' && active) {
        // Card bg melts away while sun/moon orbit in (6s, like day/night).
        // Both first-night cases: night = moonrise from opposite,
        // day (night 1 already resolved) = sunrise from night rest.
        skyTheta = isDay ? 45 : -135;
        skyTarget = isDay ? 1 : 0;
        skyAnimKey = skyKeyFor(skyTarget); skyAnimReplays = 0;
        skyAnimAt = skyAt || Date.now();
        animateSkyRole(0, 2200); phaseEnterFx();
        animateSky(skyTarget, skyFresh ? Math.max(0, skyElapsed) : 0);
        return;
      } else if (phase === 'roleCheck') {
        skyTheta = -135; skyTarget = null; skyRole = 1;
        skyAnimKey = ''; skyAnimUnseen = false;
      } else if (phase === 'lobby') {
        skyTarget = null; cancelAnimationFrame(skyRaf); skyAnimating = false; skyTheta = 45;
        skyAnimKey = ''; skyAnimUnseen = false;
        if (prev) animateSkyRole(0, 900); else skyRole = 0;
      }
    }
    if (!active) { renderSky(); return; }
    var target = isDay ? 1 : 0;
    var key = skyKeyFor(target);
    if (skyTarget === null) {
      skyTarget = target; skyRole = 0;
      if (skyFresh || prev === 'roleCheck') {
        // Joined/reconnected right at the transition: orbit in from
        // the opposite rest at the shared progress point.
        skyTheta = target ? 45 : -135;
        skyAnimKey = key; skyAnimReplays = 0; skyAnimAt = skyAt || Date.now();
        animateSky(target, skyFresh ? Math.max(0, skyElapsed) : 0);
      } else {
        // Refresh mid-game: snap to current day/night.
        skyTheta = target ? 225 : 45;
        skyAnimKey = key; skyAnimAt = skyAt || 0;
        renderSky();
      }
    } else if (skyTarget !== target) {
      skyTarget = target;
      skyAnimKey = key; skyAnimReplays = 0; skyAnimAt = skyAt || Date.now();
      animateSky(target, skyFresh ? Math.max(0, skyElapsed) : 0);
    } else if (key !== skyAnimKey && skyFresh && !skyAnimating) {
      // Same day/night side as before but a new game/day transition
      // this device never observed (missed lobby/roleCheck/night):
      // still orbit in naturally instead of showing it settled.
      skyTheta = target ? 45 : -135;
      skyAnimKey = key; skyAnimReplays = 0; skyAnimAt = skyAt;
      animateSky(target, Math.max(0, skyElapsed));
    } else if (!skyAnimating &&
        ((skyTheta - skyRestTheta(target)) % 360 + 360) % 360 !== 0) {
      // Self-heal (v1.3.81): sky settled on the wrong side (missed
      // transition while backgrounded) - orbit to the correct rest.
      animateSky(target);
    } else {
      renderSky();
      maybeReplaySky(); // sheet closed / tab visible again
    }
  }
  var myNick = localStorage.getItem('mafia-nick') || '';
  var hostTimer = null, wakeLock = null;
  var histOpen = false, homeNotice = '', roleViewed = false;
  var seenRoleBtn = localStorage.getItem('mafia-seen-role-btn') === '1';
  var seenHistoryBtn = localStorage.getItem('mafia-seen-history-btn') === '1';
  var nightAckKey = '';
  var skillAutoOpenedKey = '', skillFlyDone = false;
  var nightViewSpecial = '', nightViewKey = '', lastNightMode = ''; // latched per night; only manual segment taps switch it
  // Central subscription registry (v1.3.87): the ONLY place Firebase
  // listeners are attached/detached. syncSubscriptions() recomputes the
  // desired set from current state (in room? host? secret role?) and
  // reconciles; a PERMISSION_DENIED cancels that one sub and schedules
  // a backoff retry here, so no call site can attach a listener before
  // its preconditions (e.g. mafia role) hold and lose it forever.
  var subs = {};        // key -> { ref } currently attached
  var subRetries = {};  // key -> { timer, attempts }
  var inRoom = false;   // listenRoom()..detachRoomListeners()
  var waitingForHost = null; // nick while on the waiting-for-host screen
  var lastGameId = null; // detect game change on participant devices too
  // Device-local per-game state must never leak into the next game.
  // (Intentional device prefs stay: language, nickname, BGM mute,
  // seen-button glow flags in localStorage.)
  function resetLocalGameState() {
    roleViewed = false; roleFlyDone = false; roleCardHeld = false;
    histOpen = false; lastWaitingJson = '';
    resolvedNightKey = ''; begunNightKey = '';
    nightAckKey = ''; nightViewSpecial = ''; nightViewKey = ''; lastNightMode = '';
    skillAutoOpenedKey = ''; skillFlyDone = false;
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
        if (Math.abs(ev.clientX - x) < 14 && Math.abs(ev.clientY - y) < 14) {
          // Suppress the trailing click (v1.3.80 audit): fn may open a
          // bottom sheet under the finger (kick/leave/photo-delete/
          // role-help), and that click would land on its backdrop --
          // or worse, on a confirm/cancel button at the same spot.
          ev.preventDefault();
          fn(ev);
        }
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
  function topBar(right) { return '<div class="mk-topbar">' + brand() + right + '</div>'; }
  function langToggle() {
    return '<div class="mk-lang"><button data-lang="ko" class="' + (lang === 'ko' ? 'on' : '') + '">\uD83C\uDDF0\uD83C\uDDF7 한글</button>' +
      '<button data-lang="en" class="' + (lang === 'en' ? 'on' : '') + '">\uD83C\uDDE8\uD83C\uDDE6 English</button></div>';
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
  // Photo avatar: ~200x200 jpeg data URL stored inline in the player
  // record (RTDB). Strict shape check so a stored value can never
  // break out of the src attribute; anything else falls back to emoji.
  function validPhoto(pl) {
    return !!(pl && typeof pl.photo === 'string' && pl.photo.length <= 120000 &&
      /^data:image\/(jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(pl.photo));
  }
  function avatarFace(pl) {
    return validPhoto(pl) ? '<img class="mk-avimg" alt="" src="' + pl.photo + '">' : '\uD83D\uDC64';
  }
  function plist(list, waitingIds, kickable) {
    return '<div class="mk-avgrid">' + list.map(function (p) {
      var wait = waitingIds && waitingIds.indexOf(p.id) >= 0;
      var kick = kickable && p.id !== uid;
      return '<div class="mk-avp' + (p.id === uid ? ' me' : '') + (p.alive ? '' : ' dead') + (wait ? ' wait' : '') + '">' +
        '<div class="av">' + avatarFace(p) +
        (kick ? '<button class="mk-kickbtn" data-kick="' + esc(p.id) + '" data-nick="' + esc(p.nick) + '" aria-label="' + esc(t('kick')) + '" title="' + esc(t('kick')) + '">\u00d7</button>' : '') +
        (wait ? '<span class="mk-waitdot"></span>' : '') + '</div>' +
        '<div class="nm">' + esc(p.nick) + (p.id === uid ? ' (' + t('me') + ')' : '') + '</div></div>';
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
          { label: '\uD83D\uDC62 ' + t('kick'), cls: 'mk-btn danger', fn: function () {
              roomRef.child('players/' + pid).remove();
            } },
          { label: '\u21A9\uFE0F ' + t('cancel'), cls: 'mk-btn ghost', fn: null }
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
    var emoji = m.phase === 'roleCheck' ? CARD_SVG : m.phase === 'night' ? '\uD83C\uDF19'
      : ['morning','discuss','vote','defense','yesno','voteResult','result'].indexOf(m.phase) >= 0 ? '\u2600\uFE0F' : '';
    return (emoji ? '<span class="mk-phase-ico">' + emoji + '</span>' : '') + esc(names[m.phase] || m.phase || '');
  }
  function requestWakeLock() {
    if (!('wakeLock' in navigator)) return;
    navigator.wakeLock.request('screen').then(function (wl) { wakeLock = wl; }).catch(function () {});
  }
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible' && mode) { requestWakeLock(); updateScreenBg(); }
  });

  // ---------- entry screens ----------
  function renderHome() {
    updateScreenBg();
    app.innerHTML = topBar(langToggle()) +
      '<div class="mk-h">' + t('joinGame') + '</div>' +
      '<p class="mk-sub">' + t('joinDesc') + '</p><div style="height:18px"></div>' +
      '<div class="mk-label" style="text-align:left;margin-bottom:8px">' + t('nickname') + '</div>' +
      '<input class="mk-input" id="in-nick" maxlength="10" value="' + esc(myNick) + '">' +
      '<div style="height:14px"></div><button class="mk-btn" id="btn-join">\uD83D\uDEAA ' + t('join') + '</button>' +
      '<div style="height:110px"></div><div class="mk-h" style="font-size:26px">' + t('hostRoom') + '</div>' +
      '<p class="mk-sub">' + t('hostDesc') + '</p>' +
      '<div style="height:14px"></div><button class="mk-btn" id="btn-host">\uD83C\uDFE0 ' + t('createRoom') + '</button>' +
      '<p class="mk-note" id="home-err" style="color:#ff9a9a;margin-top:12px">' + esc(homeNotice) + '</p>' +
      '<div class="mk-spacer"></div>' + versionFooter();
    bindLang();
    // Home buttons: tapScroll plus a plain click fallback (deduped).
    // A tap whose pointerup is cancelled/moved (scrolling home page,
    // iOS Safari) must never read as a dead button (v1.3.72).
    function homeBtn(id, fn) {
      // Plain native click only (v1.3.73): pointerup/click double-path
      // could open the password sheet and have the trailing click land
      // on its backdrop, closing it instantly = dead button.
      var el = document.getElementById(id);
      el.onclick = function () { fn(); };
    }
    function nickOrWarn() {
      var inp = document.getElementById('in-nick');
      var nick = inp.value.trim();
      if (nick) return nick;
      // Error line sits below the create button, often off-screen:
      // bring the nickname field itself into view and flag it.
      document.getElementById('home-err').textContent = t('enterNick');
      inp.style.borderColor = '#e35d5d';
      inp.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setTimeout(function () { inp.focus(); }, 350);
      return '';
    }
    homeBtn('btn-host', function () {
      var nick = nickOrWarn();
      if (nick) askHostPassword(nick);
    });
    homeBtn('btn-join', function () {
      var nick = nickOrWarn();
      if (nick) joinRoom(FIXED_CODE, nick, document.getElementById('home-err'));
    });
  }

  function askHostPassword(nick) {
    document.querySelectorAll('.mk-menu').forEach(function (m) { m.remove(); });
    var el = document.createElement('div'); el.className = 'mk-menu';
    el.style.zIndex = '200'; el.style.justifyContent = 'center';
    el.innerHTML = '<div class="sheet"><button class="mk-close" data-close aria-label="' +
      esc(t('close')) + '">\u00d7</button>' +
      '<div style="font-weight:900;font-size:18px;margin-bottom:4px">' + t('hostPassTitle') + '</div>' +
      '<p class="mk-sub" style="margin-bottom:12px">' + t('hostPassDesc') + '</p>' +
      '<input class="mk-input" id="in-hostpass" type="password" inputmode="numeric" autocomplete="off">' +
      '<p class="mk-note" id="hostpass-err" style="color:#ff9a9a;margin-top:10px"></p>' +
      '<div style="height:12px"></div><div class="mk-sheet-btns"><button class="mk-btn" id="btn-hostpass">\uD83C\uDFE0 ' + t('createRoom') + '</button>' +
      '<button class="mk-btn ghost" data-close>\u21A9\uFE0F ' + t('cancel') + '</button></div></div>';
    document.body.appendChild(el);
    function close() { el.remove(); }
    el.querySelectorAll('[data-close]').forEach(function (b) { b.onclick = close; });
    var openedAt = Date.now();
    el.onclick = function (e) { if (e.target === el && Date.now() - openedAt > 600) close(); };
    var inp = el.querySelector('#in-hostpass');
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
    var toast = document.getElementById('home-toast');
    if (!toast) {
      toast = document.createElement('div'); toast.id = 'home-toast';
      toast.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);bottom:calc(24px + env(safe-area-inset-bottom));z-index:210;background:rgba(20,24,48,.96);border:1px solid rgba(232,179,75,.5);color:#ffd97a;font-weight:800;font-size:14px;padding:12px 18px;border-radius:999px;box-shadow:0 14px 36px rgba(0,0,0,.5)';
      document.body.appendChild(toast);
    }
    toast.textContent = msg;
  }
  function homeToastClear() { var toast = document.getElementById('home-toast'); if (toast) toast.remove(); }
  function createRoom(nick, retried) {
    mode = 'host'; code = FIXED_CODE; myNick = nick;
    homeProgress(t('creatingRoom'));
    var errEl = document.getElementById('home-err');
    if (errEl) errEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
    if (!uid) { // auth still connecting: wait for it instead of writing as null
      var waited = 0;
      var ivAuth = setInterval(function () {
        waited++;
        if (uid) { clearInterval(ivAuth); createRoom(nick, retried); }
        else if (waited >= 20) { clearInterval(ivAuth); mode = null; alert(t('takeoverFailed')); }
      }, 500);
      return;
    }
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
                phaseStartedAt: null, phaseEndsAt: null, announcement: null, defenseTarget: null, createdAt: Date.now() },
        players: players, pub: { waiting: [] }
      });
    }).then(function () {
      homeToastClear();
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
      homeToastClear(); alert(e.message || t('takeoverFailed'));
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
    app.innerHTML = topBar(langToggle()) +
      '<div class="mk-h">' + t('waitingHost') + '</div>' +
      '<p class="mk-sub">' + t('waitingHostDesc') + '</p>' +
      '<div class="mk-spacer"></div>' +
      '<button class="mk-btn ghost" id="btn-cancel-wait">\u21A9\uFE0F ' + t('cancel') + '</button>';
    bindLang();
    waitingForHost = nick;
    tapScroll(document.getElementById('btn-cancel-wait'), function () {
      waitingForHost = null; syncSubscriptions(); renderHome();
    });
    syncSubscriptions();
  }

  function freshSecret(v) {
    if (!v) return null;
    if (state.meta && state.meta.gameId && v.gameId !== state.meta.gameId) return null;
    if (state.meta && state.meta.status === 'lobby') return null;
    return v;
  }
  function desiredSubs() {
    var want = {};
    if (waitingForHost) {
      want.waiting = { ref: db.ref('rooms/' + FIXED_CODE + '/meta'), cb: function (snap) {
        if (snap.exists() && snap.val().status === 'lobby') {
          var nick = waitingForHost; waitingForHost = null; syncSubscriptions();
          joinRoom(FIXED_CODE, nick, { textContent: '' });
        }
      } };
    }
    if (!inRoom || !roomRef) return want;
    want.meta = { ref: roomRef.child('meta'), cb: function (s) { state.meta = s.val(); onState(); } };
    want.players = { ref: roomRef.child('players'), cb: function (s) { state.players = s.val() || {}; onState(); } };
    want.pub = { ref: roomRef.child('pub'), cb: function (s) { state.pub = s.val() || {}; onState(); } };
    want.connected = { ref: db.ref('.info/connected'), cb: function (s) {
      state.connected = !!s.val(); renderConnBanner();
    } };
    want.ownSecret = { ref: roomRef.child('secret/' + uid), cb: function (s) {
      state.rawSecret = s.val(); state.secret = freshSecret(state.rawSecret); onState();
    } };
    if (mode === 'host') {
      want.allSecret = { ref: roomRef.child('secret'), cb: function (s) { state.allSecret = s.val() || {}; onState(); } };
      want.allActions = { ref: roomRef.child('actions'), cb: function (s) { state.allActions = s.val() || {}; onState(); } };
      want.claims = { ref: roomRef.child('claims'), cb: function (s) { handleClaims(s.val() || {}); } };
      want.mafiaPicks = { ref: roomRef.child('mafiaPicks'), cb: function (s) { state.mafiaPicks = s.val() || {}; onState(); } };
    } else {
      // Own action paths: ready + every night so far (paths repeat each
      // game; the registry keeps one listener per key across restarts).
      var ownKeys = ['ready'];
      var day = (state.meta && state.meta.day) || 1;
      for (var d = 1; d <= day; d++) ownKeys.push('n' + d, 'sus' + d, 'ackV' + d, 'ackR' + d);
      ownKeys.forEach(function (k) {
        want['own:' + k] = { ref: roomRef.child('actions/' + k + '/' + uid), cb: function (s) {
          state.allActions = state.allActions || {};
          state.allActions[k] = state.allActions[k] || {};
          // ready is a boolean: storing {} for null made local ready
          // truthy before the card was ever opened, so show() skipped
          // the ready write and roleCheck stalled (v1.3.88).
          state.allActions[k][uid] = k === 'ready' ? s.val() : (s.val() || {});
          onState();
        } };
      });
      // mafiaPicks only once this device's secret confirms mafia:
      // attaching earlier gets PERMISSION_DENIED in the lobby and the
      // listener never recovers (v1.3.85). Role loss detaches it too.
      if (state.secret && state.secret.role === 'mafia') {
        want.mafiaPicks = { ref: roomRef.child('mafiaPicks'), cb: function (s) { state.mafiaPicks = s.val() || {}; onState(); } };
      }
    }
    return want;
  }
  function syncSubscriptions() {
    var want = desiredSubs();
    Object.keys(subs).forEach(function (key) {
      if (!want[key]) { subs[key].ref.off(); delete subs[key]; }
    });
    Object.keys(subRetries).forEach(function (key) {
      if (!want[key]) { clearTimeout(subRetries[key].timer); delete subRetries[key]; }
    });
    Object.keys(want).forEach(function (key) {
      if (!subs[key] && !subRetries[key]) attachSub(key, want[key]);
    });
  }
  function attachSub(key, spec) {
    subs[key] = spec;
    spec.ref.on('value', spec.cb, function () {
      // Denied/cancelled: forget and retry with backoff while the
      // subscription is still desired (preconditions may lag rules).
      if (subs[key] !== spec) return;
      delete subs[key];
      var attempts = (spec.attempts || 0) + 1;
      var delay = Math.min(5000, 500 * Math.pow(2, attempts - 1));
      subRetries[key] = { attempts: attempts, timer: setTimeout(function () {
        delete subRetries[key];
        var again = desiredSubs()[key];
        if (again) { again.attempts = attempts; attachSub(key, again); }
        syncSubscriptions();
      }, delay) };
    });
  }
  function detachRoomListeners() {
    inRoom = false; waitingForHost = null;
    syncSubscriptions(); // desired set is now empty: everything detaches
  }
  function listenRoom() {
    inRoom = true;
    syncSubscriptions();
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
    // Once the game has moved past night, a later return to the same
    // night (e.g. a delayed duplicate phase write) must be resolvable
    // again; the guard only blocks duplicates while still in night.
    if (state.meta && state.meta.phase !== 'night') resolvedNightKey = '';
    if (state.rawSecret !== undefined) state.secret = freshSecret(state.rawSecret);
    syncSubscriptions(); // role/day may have changed the desired set
    if (!state.meta) return;
    if (mode === 'host') hostDrive();
    updateBgm();
    render();
  }

  // ---------- host adjudication ----------
  function setMeta(patch) {
    if ('phaseEndsAt' in patch && !('phaseStartedAt' in patch)) {
      patch.phaseStartedAt = patch.phaseEndsAt ? Date.now() : null;
    }
    return roomRef.child('meta').update(patch);
  }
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
      '<p class="mk-sub" style="line-height:1.6">' + esc(t(roleDescKey(r))) + '</p>' + '</div>';
    document.body.appendChild(el);
    function close() { el.remove(); if (!document.querySelector('.mk-menu')) render(); }
    el.querySelectorAll('[data-close]').forEach(function (b) { b.onclick = close; });
    var openedAt = Date.now();
    el.onclick = function (e) { if (e.target === el && Date.now() - openedAt > 600) close(); };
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
      // Participants only see roles actually in the game; the host
      // keeps every row so counts can be raised from zero.
      var shown = editable ? roles : roles.filter(function (r) { return c[r] > 0; });
      return '<div class="mk-role-col ' + side + '">' + sideHeadHtml(side, sideTotal(roles)) +
        shown.map(rowHtml).join('') + '</div>';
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
        if (other) { secret[p.id].loverName = other.nick; secret[p.id].loverId = other.id; }
      }
      players[p.id] = { nick: p.nick, alive: true, joinedAt: p.joinedAt || Date.now(), connected: !!p.connected };
      if (validPhoto(p)) players[p.id].photo = p.photo;
    });
    resetLocalGameState();
    var gameId = Date.now();
    Object.keys(secret).forEach(function (id) { secret[id].gameId = gameId; });
    var upd = {
      secret: secret, players: players, actions: null, mafiaPicks: null, claims: null,
      pub: { waiting: list.map(function (p) { return p.id; }), votes: {}, yesno: {}, reveal: null, result: null, notices: {} },
      'meta/status': 'playing', 'meta/phase': 'roleCheck', 'meta/day': 1,
      'meta/phaseStartedAt': null, 'meta/phaseEndsAt': null, 'meta/skyAt': null, 'meta/announcement': null, 'meta/defenseTarget': null,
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
      if (validPhoto(p)) players[p.id].photo = p.photo;
    });
    state.secret = null; state.allSecret = {}; state.mafiaPicks = {}; state.allActions = {};
    resetLocalGameState();
    roomRef.update({
      players: players, secret: null, actions: null, mafiaPicks: null, claims: null,
      pub: { waiting: [], notices: {} },
      'meta/status': 'lobby', 'meta/phase': 'lobby', 'meta/day': 1,
      'meta/phaseStartedAt': null, 'meta/phaseEndsAt': null, 'meta/skyAt': null, 'meta/announcement': null, 'meta/defenseTarget': null
    });
  }
  function endGame(winner) {
    var reveal = playersList().map(function (p) {
      return { nick: p.nick, role: (state.allSecret[p.id] || {}).role || 'citizen', alive: !!p.alive };
    });
    roomRef.update({
      'meta/status': 'ended', 'meta/phase': 'ended', 'meta/phaseStartedAt': null, 'meta/phaseEndsAt': null, 'meta/skyAt': null,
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
    // Self-heal partner info (v1.3.90): a lover/mafia secret missing
    // or stale on loverName/loverId/teammates made the role card
    // bottom line silently disappear. Host has every secret, so
    // rewrite the correct partner fields whenever they drift.
    var heal = {};
    plist0.forEach(function (p) {
      var sec = state.allSecret[p.id] || {}, r = roles0[p.id];
      if (r === 'loverA' || r === 'loverB') {
        var other = plist0.find(function (q) {
          return q.id !== p.id && (roles0[q.id] === 'loverA' || roles0[q.id] === 'loverB');
        });
        if (other && (sec.loverName !== other.nick || sec.loverId !== other.id)) {
          heal['secret/' + p.id + '/loverName'] = other.nick;
          heal['secret/' + p.id + '/loverId'] = other.id;
        }
      } else if (r === 'mafia') {
        var mates = plist0.filter(function (q) { return q.id !== p.id && roles0[q.id] === 'mafia'; });
        var mateNames = mates.map(function (q) { return q.nick; });
        var mateIds = mates.map(function (q) { return q.id; });
        // Only when real teammates exist: debug role-switch gives a
        // solo host fake teammates for preview; never erase those.
        if (mates.length &&
            (JSON.stringify(sec.teammates || []) !== JSON.stringify(mateNames) ||
             JSON.stringify(sec.teammateIds || []) !== JSON.stringify(mateIds))) {
          heal['secret/' + p.id + '/teammates'] = mateNames;
          heal['secret/' + p.id + '/teammateIds'] = mateIds;
        }
      }
    });
    if (Object.keys(heal).length) roomRef.update(heal);
    var phase = m.phase, day = m.day;

    if (phase === 'roleCheck') {
      var ready = (state.allActions || {}).ready || {};
      var waiting = playersList().filter(function (p) { return !ready[p.id]; }).map(function (p) { return p.id; });
      syncWaiting(waiting);
      if (waiting.length || playersList().length < 3) {
        if (m.phaseEndsAt) setMeta({ phaseEndsAt: null }); // not all ready: cancel countdown
        return;
      }
      // All roles checked: same 5s countdown as night end before
      // night 1 begins, so the last checker can actually read the card.
      if (!m.phaseEndsAt) {
        setMeta(autoCountdown());
        return;
      }
      scheduleHost(m.phaseEndsAt - Date.now(), function () {
        if (state.meta.phase === 'roleCheck') beginNight(1);
      });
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
      var policeHistory = {};
      alive.forEach(function (id) {
        if (roles[id] === 'police') {
          policeHistory[id] = (state.allSecret[id] || {}).policeHistory || {};
        }
      });
      var skillCheck = {};
      alive.forEach(function (id) {
        var sec = Object.assign({}, state.allSecret[id] || {});
        // Police locked onto the soldier tonight: the soldier must
        // check, even before the investigatedBy write echoes back.
        if (roles[id] === 'soldier' && alive.some(function (pid) {
          return roles[pid] === 'police' && acts[pid] && acts[pid].locked &&
            acts[pid].pick === id;
        })) sec.investigatedBy = { night: day };
        skillCheck[id] = G.skillCheckNeeded(roles[id], day, sec,
          state.meta.lastExecuted ? state.meta.lastExecuted.day : null);
      });
      var waitingN = G.nightWaitingIds({ day: day, aliveIds: alive, roles: roles,
        acts: acts, agreed: agreed, policeHistory: policeHistory,
        skillCheck: skillCheck });
      syncWaiting(waitingN);
      if (day > 1 && aliveMafia.length && !agreed) {
        if (m.phaseEndsAt) setMeta({ phaseEndsAt: null }); // kill un-decided: cancel countdown
        return;
      }
      if (waitingN.length) {
        if (m.phaseEndsAt) setMeta({ phaseEndsAt: null }); // someone still acting: cancel countdown
        return;
      }
      // All night actions complete: 5s countdown before advancing so
      // police/traitor/etc. can actually see their result. A night
      // where nobody had anything to do still advances immediately.
      var anyNightAct = Object.keys(acts).some(function (id) {
        return acts[id] && (acts[id].done || acts[id].locked);
      }) || (agreed && agreed !== 'night1');
      // Night 1 always dwells for the countdown (v1.3.83), even with
      // no night actors (3-4 players): resolving instantly coalesced
      // roleCheck -> night -> discuss into one update on participant
      // phones, so the moonrise/sunrise was never seen there. Later
      // no-actor nights still advance immediately.
      if (!anyNightAct && day > 1) { resolveNightPhase(agreed); return; }
      if (!m.phaseEndsAt) {
        setMeta(autoCountdown());
        return;
      }
      scheduleHost(m.phaseEndsAt - Date.now(), function () {
        if (state.meta.phase === 'night') resolveNightPhase(agreed);
      });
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
        setMeta(autoCountdown({ phase: 'voteResult',
                  defenseTarget: tally.topId || null }));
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
      syncWaiting([]); // nobody gates result screens any more (no Got it)
      if (!m.phaseEndsAt) { setMeta(autoCountdown()); return; }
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
  var begunNightKey = '';
  function beginNight(day) {
    // hostDrive can run several times before the phase write echoes
    // back; duplicate beginNight writes landing after the night has
    // already resolved would revert the game to night and stall it
    // (resolvedNightKey then blocks re-resolving). Once per game/day.
    var beginKey = ((state.meta && state.meta.gameId) || '') + ':' + day;
    if (begunNightKey === beginKey) return;
    begunNightKey = beginKey;
    // medium history entry for tonight
    var roles = rolesMap();
    var mediumIds = Object.keys(roles).filter(function (id) { return roles[id] === 'medium'; });
    var updates = {
      'meta/phase': 'night', 'meta/day': day, 'meta/phaseStartedAt': null, 'meta/phaseEndsAt': null, 'meta/skyAt': Date.now(),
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
    var anyAliveMafia = aliveIds().some(function (id) { return roles[id] === 'mafia'; });
    // Never resolve a kill night without agreement -- unless no mafia is
    // alive (traitor alone): then there is no kill and the night must end.
    if (m.day > 1 && !agreedTarget && anyAliveMafia) return;
    var nightResolveKey = (m.gameId || '') + ':' + m.day;
    if (resolvedNightKey === nightResolveKey) return;
    resolvedNightKey = nightResolveKey;
    if (m.day === 1) { // no killing on night 1
      setMeta({ phase: 'discuss', phaseEndsAt: Date.now() + DISCUSS_SEC * 1000, announcement: null, skyAt: Date.now() });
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
    var morningNow = Date.now();
    var updates = {
      'meta/phase': 'morning',
      'meta/skyAt': morningNow,
      'meta/phaseStartedAt': morningNow,
      'meta/phaseEndsAt': morningNow + MORNING_SEC * 1000,
      'meta/announcement': res.killedId
        ? { kind: 'killed', name: nickOf(res.killedId) }
        : { kind: 'none' },
      'pub/waiting': []
    };
    if (res.killedId) updates['players/' + res.killedId + '/alive'] = false;
    if (res.shieldUsedNow && soldierId) {
      updates['secret/' + soldierId + '/soldierShieldUsed'] = true;
      updates['secret/' + soldierId + '/shieldUsedNight'] = m.day;
    }
    // Win check for a decided night kill lives in hostDrive's morning
    // branch, so its timer cannot be clobbered by the discussion timer.
    roomRef.update(updates);
  }

  function resolveYesNo(yn) {
    var m = state.meta, target = m.defenseTarget, roles = rolesMap();
    var votes = Object.assign({}, yn); delete votes[target];
    var tally = G.tallyYesNo(votes, roles);
    var resultNow = Date.now();
    var updates = { 'pub/waiting': aliveIds().filter(function (id) { return !(tally.execute && roles[target] !== 'politician' && id === target); }), 'meta/phase': 'result',
                    'meta/phaseStartedAt': resultNow,
                    'meta/phaseEndsAt': resultNow + RESULT_SEC * 1000 };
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
    return '<button class="mk-gear" id="btn-settings" aria-label="' +
      esc(t('settings')) + '">' + GEAR_SVG + '</button>';
  }
  function bindGear() {
    var b = document.getElementById('btn-settings');
    tap(b, function (e) { e.stopPropagation(); showSettings(); });
  }

  var debugMode = localStorage.getItem('mafia-debug') === '1';
  function debugSetRole(role) {
    if (mode !== 'host' || !roomRef) return;
    var others = playersList().filter(function (q) { return q.id !== uid; });
    var day = (state.meta && state.meta.day) || 1;
    var sec = { role: role, policeHistory: {}, mediumHistory: [], soldierShieldUsed: false,
      gameId: state.meta && state.meta.gameId };
    function roleOf(q) { return (state.allSecret[q.id] || {}).role; }
    if (role === 'mafia') {
      var mates = others.filter(function (q) { return roleOf(q) === 'mafia'; }).slice(0, 2);
      if (!mates.length) mates = others.slice(0, 2);
      sec.teammates = mates.map(function (q) { return q.nick; });
      sec.teammateIds = mates.map(function (q) { return q.id; });
    }
    if (role === 'loverA' || role === 'loverB') {
      if (others[0]) { sec.loverName = others[0].nick; sec.loverId = others[0].id; }
    }
    if (role === 'police') {
      others.slice(0, 4).forEach(function (q, i) {
        sec.policeHistory[q.id] = { result: roleOf(q) === 'mafia' ? 'mafia' : 'citizen', night: Math.max(1, day - 1) };
      });
    }
    if (role === 'medium') {
      sec.mediumHistory = others.slice(0, 3).map(function (q, i) {
        return { night: i + 2, kind: 'executed', name: q.nick, result: roleOf(q) === 'mafia' ? 'mafia' : 'citizen' };
      });
    }
    if (role === 'soldier') {
      var cop = others.filter(function (q) { return roleOf(q) === 'police'; })[0] || others[0];
      if (cop) sec.investigatedBy = { name: cop.nick, night: Math.max(1, day - 1) };
    }
    roomRef.child('secret/' + uid).set(sec);
    // Clear leftover night state from the previous role, or a stale
    // done/ack makes the new role jump straight to the suspicion
    // screen (dots visible on what should be the special screen).
    nightAckKey = ''; nightViewSpecial = 'special'; lastNightMode = 'special';
    if (state.meta && state.meta.phase === 'night') {
      roomRef.child('actions/n' + day + '/' + uid).remove();
      roomRef.child('actions/sus' + day + '/' + uid).remove();
      roomRef.child('mafiaPicks/n' + day + '/' + uid).remove();
    }
  }
  function showSettings() {
    var m = state.meta || {};
    var hostOpts = '';
    if (mode === 'host' && m.status === 'playing') {
      if (m.phase === 'discuss') {
        hostOpts += '<button class="mk-opt gold" data-act="vote">\uD83D\uDDF3\uFE0F ' + t('startVoteNow') + '</button>';
      }
      if (m.phase === 'defense') {
        hostOpts += '<button class="mk-opt gold" data-act="yesno">\u2696\uFE0F ' + t('startYesNoNow') + '</button>';
      }
      hostOpts += '<button class="mk-opt danger" data-act="stop">\uD83D\uDED1 ' + t('stopGame') + '</button>';
    }
    if (mode === 'host') {
      hostOpts += '<button class="mk-opt" data-act="bgm">' +
        (bgmMuted ? '\uD83D\uDD07 ' : '\uD83D\uDD0A ') + t(bgmMuted ? 'bgmOff' : 'bgmOn') + '</button>';
    }
    if (mode === 'host') {
      hostOpts += '<button class="mk-opt" data-act="debug">' +
        '\uD83D\uDC1E ' + t(debugMode ? 'debugOn' : 'debugOff') + '</button>';
      if (debugMode) {
        hostOpts += '</div><div class="mk-optgrid cols3">' +
          ['mafia','traitor','police','doctor','medium','soldier','politician','loverA','citizen'].map(function (r) {
            var on = state.secret && state.secret.role === r;
            return '<button class="mk-opt" data-debug-role="' + r + '" style="padding:10px 4px;text-align:center' +
              (on ? ';border-color:#e8c15a;color:#e8c15a' : '') + '">' +
              ({ mafia: '\uD83D\uDD74\uFE0F', traitor: '\uD83C\uDFAD', police: '\uD83D\uDC6E', doctor: '\uD83E\uDE7A', medium: '\uD83D\uDD2E', soldier: '\uD83E\uDE96', politician: '\uD83D\uDCE3', loverA: '\uD83D\uDC95', citizen: '\uD83D\uDC64' }[r] || '') + ' ' +
              esc(G.ROLE_INFO[r][lang] || G.ROLE_INFO[r].en) + '</button>';
          }).join('') + '</div>';
      }
    }
    var blocking = '';
    if (mode === 'host' && m.status === 'playing') {
      var waitIds = (state.pub || {}).waiting || [];
      blocking = '<div class="mk-seclabel">' + t('blockingTitle') + '</div>' +
        '<p class="mk-sub" style="margin:6px 0 2px">' +
        (waitIds.length ? esc(waitIds.map(nickOf).join(', ')) : t('blockingNone')) + '</p>';
    }
    var el = document.createElement('div'); el.className = 'mk-menu';
    el.innerHTML = '<div class="sheet"><button class="mk-close" data-close aria-label="' +
      esc(t('close')) + '">\u00d7</button>' +
      '<div style="font-weight:900;font-size:18px;margin-bottom:4px">' + t('settings') + '</div>' +
      blocking +
      '<div class="mk-seclabel">LANGUAGE</div>' +
      '<div class="mk-lang inline"><button data-setlang="ko" class="' + (lang === 'ko' ? 'on' : '') +
      '">\uD83C\uDDF0\uD83C\uDDF7 \ud55c\uae00</button><button data-setlang="en" class="' + (lang === 'en' ? 'on' : '') +
      '">\uD83C\uDDE8\uD83C\uDDE6 English</button></div>' +
      (hostOpts ? '<div class="mk-seclabel">HOST</div><div class="mk-optgrid">' + hostOpts + (debugMode && mode === 'host' ? '' : '</div>') : '') +
      '<div style="height:16px"></div><button class="mk-btn danger" data-act="leave" style="padding:18px">\uD83D\uDEAA ' +
        t('leaveRoom') + '</button>' +
      '<p class="mk-note" style="opacity:.55;margin-top:14px">v' + APP_VERSION + '</p></div>';
    document.body.appendChild(el);
    function close() { el.remove(); render(); }
    el.querySelectorAll('[data-close]').forEach(function (b) { b.onclick = close; });
    var openedAt = Date.now();
    el.onclick = function (e) { if (e.target === el && Date.now() - openedAt > 600) close(); };
    el.querySelectorAll('[data-setlang]').forEach(function (b) {
      b.onclick = function () {
        lang = b.dataset.setlang; localStorage.setItem('mafia-lang', lang);
        t = window.MafiaI18n.makeT(lang);
        el.remove(); showSettings();
      };
    });
    el.querySelectorAll('[data-debug-role]').forEach(function (b) {
      b.onclick = function () { debugSetRole(b.dataset.debugRole); el.remove(); render(); };
    });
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
            { label: '\uD83D\uDED1 ' + t('stopGame'), cls: 'mk-btn danger', fn: toLobby },
            { label: '\u21A9\uFE0F ' + t('cancel'), cls: 'mk-btn ghost', fn: null }
          ]);
          return;
        } else if (act === 'debug') {
          debugMode = !debugMode;
          localStorage.setItem('mafia-debug', debugMode ? '1' : '0');
          showSettings();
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
            { label: '\uD83D\uDEAA ' + t('leaveRoom'), cls: 'mk-btn danger', fn: mode === 'host' ? deleteRoom : participantLeave },
            { label: '\u21A9\uFE0F ' + t('cancel'), cls: 'mk-btn ghost', fn: null }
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
      '<div class="mk-sheet-btns">' + buttons.map(function (b, i) {
        return '<button class="' + b.cls + '" data-i="' + i + '">' + esc(b.label) + '</button>';
      }).join('') + '</div></div>';
    document.body.appendChild(m);
    var sheetOpenedAt = Date.now();
    var cb = m.querySelector('[data-close]');
    if (cb) cb.onclick = function () { if (Date.now() - sheetOpenedAt > 400) { m.remove(); render(); } };
    m.querySelectorAll('button[data-i]').forEach(function (el) {
      el.onclick = function () {
        if (Date.now() - sheetOpenedAt <= 400) return; // trailing click of the opening tap
        var fn = buttons[+el.dataset.i].fn; m.remove(); if (fn) fn(); render();
      };
    });
    // Same guard as every other sheet (v1.3.79): kick/photo-delete/
    // leave open this sheet on pointerup (tapScroll), and the trailing
    // click lands on the backdrop, closing it instantly = dead button.
    var openedAt = Date.now();
    m.onclick = function (e) { if (e.target === m && Date.now() - openedAt > 600) { m.remove(); render(); } };
  }
  function confirmPick(name, fn) {
    showSheet(t('confirmAsk', { name: name }), t('confirmSub'), [
      { label: '\u2705 ' + t('confirm'), cls: 'mk-btn glow-btn', fn: fn },
      { label: '\u21A9\uFE0F ' + t('cancel'), cls: 'mk-btn ghost', fn: null }
    ]);
  }
  // Lover display name: resolve via loverId against the live roster
  // (rename/rejoin-proof), falling back to the stored loverName.
  function loverDisplayName(sec) {
    if (sec.loverId && state.players[sec.loverId]) return state.players[sec.loverId].nick;
    return sec.loverName || '';
  }
  function roleCardHtml(role) {
    var info = G.ROLE_INFO[role] || G.ROLE_INFO.citizen;
    var descKey = 'roleDesc' + role.charAt(0).toUpperCase() + role.slice(1).replace(/[AB]$/, '');
    var sec = state.secret || {};
    var extra = '';
    if (role === 'mafia' && (sec.teammates || []).length)
      extra = '<div class="rinfo bad">' + esc(t('teammates')) + ': ' + esc(sec.teammates.join(', ')) + '</div>';
    else if ((role === 'loverA' || role === 'loverB') && loverDisplayName(sec))
      extra = '<div class="rinfo good">' + esc(t('yourLover')) + ': ' + esc(loverDisplayName(sec)) + '</div>';
    var side = info.team === 'mafia' ? 'mafia' : 'citizen';
    return '<div class="rt ' + side + '">' + sideIcon(side) + '<span>' + esc(sideLabel(side)) + '</span></div>' +
      '<div class="rn">' + esc(info[lang] || info.en) + '</div>' +
      '<p class="rd">' + esc(t(descKey)) + '</p>' + extra;
  }
  // Role card: ? icon beside settings in the banner; shown only
  // while held, hides on release.
  var rolePeekEl = null;
  function hideRolePeek() { if (rolePeekEl) { rolePeekEl.remove(); rolePeekEl = null; } }
  function showRolePeek() {
    hideRolePeek();
    if (!state.secret) {
      if (roomRef) roomRef.child('secret/' + uid).once('value').then(function (sv) {
        state.rawSecret = sv.val(); state.secret = freshSecret(state.rawSecret);
        if (state.secret && rolePeekHeld) showRolePeek();
      });
      return;
    }
    var el = document.createElement('div');
    el.className = 'mk-peekwrap mk-rolewrap';
    el.innerHTML = '<div class="mk-rolecard mk-peekcard">' + roleCardHtml(state.secret.role) + '</div>';
    document.body.appendChild(el);
    rolePeekEl = el;
  }
  var rolePeekHeld = false;
  // Desktop mouse hold (v1.3.82): unlike touch, a mouse has no implicit
  // pointer capture, so pointerleave fired the moment the cursor drifted
  // off the small ? button (or a re-render replaced it) and the card
  // flickered away while still held. Capture the pointer on press and
  // hide only on release/cancel; render() is also suppressed while held
  // (below) so the button is never replaced mid-hold.
  function endRolePeek() {
    if (!rolePeekHeld) return;
    rolePeekHeld = false; hideRolePeek(); render();
  }
  window.addEventListener('pointerup', endRolePeek);
  window.addEventListener('pointercancel', endRolePeek);
  window.addEventListener('blur', endRolePeek);
  var CARD_SVG = '<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="2.5" width="14" height="19" rx="2.5"/><path d="M9.6 9.2a2.5 2.5 0 1 1 3.4 2.3c-.7.3-1 .8-1 1.7"/><circle cx="12" cy="16.6" r="1.15" fill="currentColor" stroke="none"/></svg>';
  function bindRolePeek() {
    var b = document.getElementById('btn-rolecard');
    if (!b) return;
    b.addEventListener('pointerdown', function (e) { e.preventDefault(); e.stopPropagation(); try { b.setPointerCapture(e.pointerId); } catch (err) {} if (!seenHistoryBtn) { seenHistoryBtn = true; localStorage.setItem('mafia-seen-history-btn', '1'); b.classList.remove('mk-icon-glow'); } rolePeekHeld = true; showRolePeek(); });
    ['pointerup','pointercancel'].forEach(function (ev) {
      b.addEventListener(ev, endRolePeek);
    });
    b.addEventListener('contextmenu', function (e) { e.preventDefault(); });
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
    if (!mode || !m || !m.phaseEndsAt || (['morning', 'discuss', 'defense', 'voteResult', 'result', 'night', 'roleCheck'].indexOf(m.phase) < 0)) return;
    if (['night', 'roleCheck', 'morning', 'voteResult', 'result'].indexOf(m.phase) >= 0) {
      var ncMs2 = Math.max(0, m.phaseEndsAt - Date.now());
      var ncNum = document.querySelector('.mk-auto-num');
      if (ncNum) ncNum.textContent = Math.min(AUTO_SEC, Math.ceil(ncMs2 / 1000));
      var ncRing = document.querySelector('.mk-auto-ring-fg');
      if (ncRing) ncRing.style.strokeDashoffset =
        (125.6 * (1 - autoRingFraction(m))).toFixed(1);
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
    updateScreenBg();
    refreshSkillSheet(); // open skill sheet follows late-arriving secret data
    if (document.querySelector('.mk-menu')) return;
    if (rolePeekHeld) return; // catch-up render runs on release (endRolePeek)
    if (roleCardHeld && state.meta && state.meta.phase === 'roleCheck') return;
    if (!state.meta || state.meta.phase !== 'night')    if (!mode) { renderHome(); return; }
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
      app.innerHTML = topBar(gearRow()) + '<div class="mk-h">' + t('gameStopped') + '</div>' +
        '<div class="mk-spacer"></div>' +
        (mode === 'host' ? '<button class="mk-btn" id="btn-lobby">\uD83C\uDFE0 ' + t('backLobby') + '</button>' : '');
      bindGear();
      var bl = document.getElementById('btn-lobby');
      tapScroll(bl, toLobby);
      return;
    }
    if (m.phase !== 'night')    if (m.phase === 'lobby') { roleViewed = false; roleFlyDone = false; skillFlyDone = false; skillAutoOpenedKey = ''; return renderLobby(); }
    if (m.phase === 'ended') { roleViewed = false; roleFlyDone = false; skillFlyDone = false; skillAutoOpenedKey = ''; return renderEnded(); }
    renderPlayerPhase(); bindCommon(); maybeAutoOpenSkill();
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
    ['conn-banner'].forEach(function (id) {
      var el = document.getElementById(id); if (el) el.remove();
    });
    if (wakeLock) { try { wakeLock.release(); } catch (e) {} wakeLock = null; }
    mode = null; code = null; roomRef = null;
    joinedOnce = false; awaitingClaim = false; lastGameId = null;
    resetLocalGameState();
    state = { meta: null, players: {}, pub: {}, secret: null, allSecret: {}, allActions: {}, mafiaPicks: {} };
    renderHome();
  }
  function leaveBtn() {
    return '<div style="height:10px"></div><button class="mk-btn danger" id="btn-leave">\uD83D\uDEAA ' +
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
  // Lobby Players Joined: vertical sections. Top = me (big avatar
  // centered, pencil badge expands name/photo edit). Avatar itself
  // is a photo-picker entry point too (camera face when no photo);
  // the edit panel's photo button is the second entry point.
  // Below = everyone else, avatars wrapping horizontally.
  var lobbyNickDraft = null;
  var lobbyEditOpen = false;
  function lobbyPlayersHtml(list, kickable) {
    var me = list.filter(function (pl) { return pl.id === uid; })[0] || { nick: myNick || '' };
    var others = list.filter(function (pl) { return pl.id !== uid; });
    var hasPhoto = validPhoto(me);
    var face = hasPhoto ? avatarFace(me) : '<span class="mk-camface">\uD83D\uDCF7\uFE0E</span>';
    return '<div class="mk-label" style="text-align:left;margin-bottom:9px">' +
      t('playersJoined') + ' \u00B7 ' + list.length + '</div>' +
      '<div class="mk-lobby-me">' +
      '<div class="mk-lobby-avwrap">' +
      (hasPhoto
        ? '<button class="mk-lobby-bigav" id="btn-lobby-photo-del" aria-label="' +
          esc(t('photoDelete')) + '" title="' + esc(t('photoDelete')) + '">' + face + '</button>'
        : '<label class="mk-lobby-bigav" for="in-photo" aria-label="' +
          esc(t('photoUpload')) + '">' + face + '</label>') +
      '<button class="mk-lobby-pencil" id="btn-lobby-edit" aria-label="' +
      esc(t('editProfile')) + '" title="' + esc(t('editProfile')) + '">\u270F\uFE0F</button>' +
      '</div>' +
      '<div class="mk-lobby-myname">' + esc(me.nick) + ' (' + t('me') + ')</div>' +
      (lobbyEditOpen ?
        '<div class="mk-lobby-edit">' +
        '<input id="in-lobby-nick" class="mk-input" maxlength="20" value="' +
        esc(lobbyNickDraft !== null ? lobbyNickDraft : me.nick) + '">' +
        '<div class="mk-lobby-editrow">' +
        '<label class="mk-btn ghost mk-photo-btn" for="in-photo">\uD83D\uDCF7 ' +
        t(hasPhoto ? 'photoChange' : 'photoUpload') + '</label>' +
        '<button class="mk-btn" id="btn-lobby-rename">\uD83D\uDCBE ' + t('saveNick') + '</button>' +
        '</div>' +
        (hasPhoto ? '<button class="mk-btn ghost mk-photo-del" id="btn-lobby-photo-delete">\uD83D\uDDD1\uFE0F ' +
          t('photoDelete') + '</button>' : '') +
        '</div>' : '') +
      '<input type="file" id="in-photo" accept="image/*" style="display:none">' +
      '</div>' +
      '<div class="mk-lobby-others">' +
      (others.length ? plist(others, null, kickable)
        : '<p class="mk-sub" style="text-align:center">' + t('noOthers') + '</p>') +
      '</div>';
  }
  function bindLobbyMe() {
    tapScroll(document.getElementById('btn-lobby-edit'), function () {
      lobbyEditOpen = !lobbyEditOpen;
      render();
    });
    var inp = document.getElementById('in-lobby-nick');
    if (inp) inp.oninput = function () { lobbyNickDraft = inp.value; };
    tapScroll(document.getElementById('btn-lobby-rename'), function () {
      var v = (inp ? inp.value : '').trim();
      var cur = (playersList().filter(function (pl) { return pl.id === uid; })[0] || {}).nick || myNick;
      if (!v || v === cur) { lobbyNickDraft = null; lobbyEditOpen = false; render(); return; }
      var taken = playersList().some(function (pl) { return pl.id !== uid && pl.nick === v; });
      if (taken) { alert(t('nickTaken')); return; }
      myNick = v; localStorage.setItem('mafia-nick', v);
      lobbyNickDraft = null; lobbyEditOpen = false;
      if (mode === 'host') roomRef.child('players/' + uid + '/nick').set(v);
      else roomRef.child('claims/' + uid).set({ nick: v, at: Date.now() });
    });
    var askDeletePhoto = function () {
      showSheet(t('photoDeleteAsk'), t('photoDeleteDesc'), [
        { label: '\uD83D\uDDD1\uFE0F ' + t('photoDelete'), cls: 'mk-btn danger', fn: function () {
            roomRef.child('players/' + uid + '/photo').remove();
          } },
        { label: '\u21A9\uFE0F ' + t('cancel'), cls: 'mk-btn ghost', fn: null }
      ]);
    };
    tapScroll(document.getElementById('btn-lobby-photo-del'), askDeletePhoto);
    tapScroll(document.getElementById('btn-lobby-photo-delete'), askDeletePhoto);
    var file = document.getElementById('in-photo');
    if (file) file.onchange = function () {
      if (file.files && file.files[0]) uploadPhoto(file.files[0]);
      file.value = '';
    };
  }
  // Downscale on the phone to a 200x200 jpeg and store the data URL
  // inline in the player record. Leaving/kicked/room-delete removes
  // the whole record, so the photo goes with it.
  function uploadPhoto(f) {
    var url = URL.createObjectURL(f);
    var img = new Image();
    img.onload = function () {
      URL.revokeObjectURL(url);
      var side = Math.min(img.naturalWidth, img.naturalHeight);
      if (!side) { alert(t('photoFail')); return; }
      var cv = document.createElement('canvas');
      cv.width = 200; cv.height = 200;
      cv.getContext('2d').drawImage(img,
        (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side,
        0, 0, 200, 200);
      var data = '', q = 0.85;
      do { data = cv.toDataURL('image/jpeg', q); q -= 0.12; }
      while (data.length > 90000 && q > 0.3);
      if (data.length > 120000) { alert(t('photoFail')); return; }
      roomRef.child('players/' + uid + '/photo').set(data);
    };
    img.onerror = function () { URL.revokeObjectURL(url); alert(t('photoFail')); };
    img.src = url;
  }
  function renderLobby() {
    var list = playersList();
    if (mode === 'host') {
      app.innerHTML = topBar(gearRow()) +
        qrCardHtml() +
        '<div style="height:16px"></div>' + lobbyPlayersHtml(list, true) +
        roleConfigHtml(true) +
        '<div style="height:28px"></div><div class="mk-spacer"></div><button class="mk-btn' +
        (list.length >= 3 ? ' glow-btn' : '') + '" id="btn-start" ' +
        (list.length < 3 ? 'disabled style="opacity:.45"' : '') + '>\u25B6\uFE0F ' + t('startGame') + '</button>' +
        '<p class="mk-note" style="margin-top:11px">' + t('startHint') + '</p>' + leaveBtn();
      bindGear();
      drawQr();
      tapScroll(document.getElementById('btn-start'), startGame);
      bindRoleConfig();
      bindLobbyMe();
      bindKick();
      bindLeave();
      var blh = document.getElementById('btn-leave');
      tapScroll(blh, function () {
        showSheet(t('leaveAsk'), t('hostLeaveSub'), [
          { label: '\uD83D\uDEAA ' + t('leaveRoom'), cls: 'mk-btn danger', fn: deleteRoom },
          { label: '\u21A9\uFE0F ' + t('cancel'), cls: 'mk-btn ghost', fn: null }
        ]);
      });
    } else {
      app.innerHTML = topBar(gearRow()) +
        '<div style="height:16px"></div>' + lobbyPlayersHtml(list, false) + roleConfigHtml(false) +
        '<div class="mk-spacer"></div>' + leaveBtn();
      bindGear(); bindLeave(); bindLobbyMe(); bindRoleHelp(document);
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
    app.innerHTML = topBar(gearRow()) +
      '<div class="mk-h" style="text-align:center;margin-top:8px">' +
      t(winner === 'mafia' ? 'mafiaWin' : 'citizensWin') + '</div>' +
      '<p class="mk-sub" style="text-align:center">' + t(winner === 'mafia' ? 'mafiaTookOver' : 'allMafiaGone') + '</p>' +
      '<div style="height:10px"></div>' + revealColsHtml(reveal) +
      '<div class="mk-spacer"></div>' +
      (mode === 'host'
        ? '<button class="mk-btn" id="btn-again">\uD83D\uDD01 ' + t('playAgain') + '</button>' +
          '<div style="height:10px"></div><button class="mk-btn ghost" id="btn-lobby">\uD83C\uDFE0 ' + t('backLobby') + '</button>'
        : '<p class="mk-note">' + t('waitingStart') + '</p>') + leaveBtn();
    bindGear(); bindLeave();
    if (mode === 'host') {
      var blv = document.getElementById('btn-leave');
      tapScroll(blv, function () {
        showSheet(t('leaveAsk'), t('hostLeaveSub'), [
          { label: '\uD83D\uDEAA ' + t('leaveRoom'), cls: 'mk-btn danger', fn: deleteRoom },
          { label: '\u21A9\uFE0F ' + t('cancel'), cls: 'mk-btn ghost', fn: null }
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
  // Unified day screen: morning -> discuss -> vote -> voteResult ->
  // defense -> yesno -> result all share one circle-avatar arena;
  // only the bottom fixed box changes per phase. Dead players stay on
  // the circle, dimmed with a skull mark.
  // Long one-line summary (morning announcement etc.) shrinks its
  // font to fit the pill instead of truncating.
  function summaryFont(html) {
    var text = String(html).replace(/<[^>]*>/g, '').replace(/&[a-z]+;/g, 'x');
    var w = 0;
    for (var i = 0; i < text.length; i++) w += text.charCodeAt(i) > 0x1100 ? 1 : 0.58;
    return Math.max(10, Math.min(15, 330 / Math.max(w, 1))).toFixed(1);
  }
  function voteArenaHtml(head, spectating) {
    var m = state.meta, phase = m.phase;
    var isResult = phase === 'voteResult' || phase === 'result';
    var isDiscuss = phase === 'discuss';
    var isMorning = phase === 'morning';
    var isDefense = phase === 'defense';
    var isYesNo = phase === 'yesno';
    var showVotes = phase === 'vote' || phase === 'voteResult';
    var votes = showVotes ? ((state.pub || {}).votes || {}) : {};
    var yn = (state.pub || {}).yesno || {};
    var all = playersList();
    var alive = alivePlayers();
    var counts = {};
    Object.keys(votes).forEach(function (v) { if (state.players[v]) counts[votes[v]] = (counts[votes[v]] || 0) + 1; });
    var cx = 181, cy = 196, R = all.length <= 3 ? 128 : all.length <= 5 ? 134 : 148;
    var chord = all.length > 1 ? 2 * R * Math.sin(Math.PI / all.length) : 300;
    var labelW = Math.min(chord * 0.98, 190);
    var avSize = all.length <= 4 ? 17 : all.length <= 6 ? 15 : all.length <= 9 ? 13.2 : 12.2;
    var nameBase = all.length <= 5 ? 4.7 : all.length <= 8 ? 3.9 : 3.15;
    var pos = {};
    all.forEach(function (pl, i) {
      var a = -Math.PI / 2 + i * 2 * Math.PI / all.length;
      pos[pl.id] = [cx + R * Math.cos(a), cy + R * Math.sin(a)];
    });
    var myVote = votes[uid];
    var canVote = phase === 'vote' && !spectating && myPlayer().alive;
    var ann = m.announcement || {};
    var killedId = null;
    if (ann.kind === 'killed') {
      var kp = all.filter(function (p) { return p.nick === ann.name && !p.alive; })[0];
      if (kp) killedId = kp.id;
    }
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
    var node = function (pl) {
      var id = pl.id, label = pl.nick, xy = pos[id], c = counts[id] || 0;
      var mark = '';
      if (!pl.alive) mark = '<span class="deadmark">\uD83D\uDC80</span>';
      else if ((isDefense || isYesNo || phase === 'voteResult') && id === m.defenseTarget)
        mark = '<span class="execmark">\u2696\uFE0F</span>';
      else if ((isYesNo || phase === 'result') && id !== m.defenseTarget) {
        mark = '<span class="skipmark">' +
          (yn[id] === 'yes' ? '\uD83D\uDC4E' : yn[id] === 'no' ? '\uD83D\uDC4D' : '\u2753') + '</span>';
      }
      var cls = 'mk-vp' +
        (id === uid ? ' me' : '') + (myVote === id ? ' mine' : '') +
        (!pl.alive ? ' dead' : '') +
        (isMorning && id === killedId ? ' killed' : '') +
        ((isDefense || isYesNo || phase === 'result') && id === m.defenseTarget ? ' defender' : '') +
        (phase === 'voteResult' && m.defenseTarget === id ? ' lead' : '') +
        (canVote && pl.alive && !myVote ? ' glow' : '');
      return '<button class="' + cls + '" data-id="' + id + '" style="left:' +
        (xy[0] / 362 * 100) + '%;top:' + (xy[1] / 392 * 100) + '%">' +
        '<div class="av">' + avatarFace(pl) + mark +
        (votes[id] === 'skip' ? '<span class="skipmark">\uD83D\uDEAB</span>' : '') +
        (c ? '<span class="cnt">' + c + '</span>' : '') + '</div>' +
        '<div class="nm" style="font-size:' +
        fitNameFont(label + (id === uid ? ' (' + t('me') + ')' : ''), labelW / 362 * 100, nameBase).toFixed(2) +
        'cqw">' + esc(label) + (id === uid ? ' (' + t('me') + ')' : '') + '</div></button>';
    };
    var leadId = null, leadN = 0;
    alive.forEach(function (pl) { if ((counts[pl.id] || 0) > leadN) { leadN = counts[pl.id]; leadId = pl.id; } });
    var votedN = alive.filter(function (pl) { return votes[pl.id]; }).length;
    var voters = alive.filter(function (p) { return p.id !== m.defenseTarget; });
    var yesN = voters.filter(function (p) { return yn[p.id] === 'yes'; }).length;
    var noN = voters.filter(function (p) { return yn[p.id] === 'no'; }).length;
    var timerBox = '', summary = '';
    if (isMorning) {
      summary = esc(announcementHtml());
    } else if (isDiscuss) {
      var dRemainMs = Math.max(0, (m.phaseEndsAt || 0) - Date.now());
      var dRemain = dRemainMs / 1000;
      var dPct = Math.min(100, Math.round(dRemain / DISCUSS_SEC * 100));
      summary = ann.kind === 'killed' ? esc(announcementHtml())
        : esc(t('alive')) + ' ' + alive.length;
      timerBox = '<div class="mk-day-timerbox"><div class="mk-timer calm mk-discuss-timer">' +
        String(Math.floor(dRemain / 60)).padStart(2, '0') + ':' +
        String(Math.floor(dRemain % 60)).padStart(2, '0') + '</div>' +
        '<div class="mk-bar"><i style="width:' + dPct + '%"></i></div></div>';
    } else if (phase === 'vote') {
      summary = esc(t('votedProgress', { n: votedN, total: alive.length }));
    } else if (isDefense) {
      summary = '\u2696\uFE0F ' + esc(nickOf(m.defenseTarget));
      var fRemainMs = Math.max(0, (m.phaseEndsAt || 0) - Date.now());
      var fPct = Math.min(100, fRemainMs / (DEFENSE_SEC * 1000) * 100);
      timerBox = '<div class="mk-day-timerbox"><div class="mk-defslot' + (fRemainMs < 10000 ? ' low' : '') + '">' +
        '<div class="mk-timer urgent mk-deftimer">' +
        String(Math.floor(fRemainMs / 1000)).padStart(2, '0') + '.' +
        String(Math.floor((fRemainMs % 1000) / 10)).padStart(2, '0') + '</div>' +
        '<div class="mk-bar mk-defbar"><i style="width:' + fPct + '%"></i></div></div></div>';
    } else if (isYesNo) {
      var mine = yn[uid];
      var canYn = !spectating && myPlayer().alive && uid !== m.defenseTarget;
      var dis = canYn ? '' : ' disabled';
      summary = '\uD83D\uDC4E ' + yesN + ' \u00B7 \uD83D\uDC4D ' + noN +
        ' \u00B7 \u2753 ' + (voters.length - yesN - noN);
      timerBox = '<div class="mk-day-timerbox"><div class="mk-defbtns">' +
        '<button class="mk-btn danger' + (canYn && !mine ? ' glow-btn' : '') + '" id="btn-yes"' + dis +
        (mine === 'yes' ? ' style="outline:3px solid #fff"' : '') + '>\uD83D\uDC4E ' + t('yesExecute') + '</button>' +
        '<button class="mk-btn ghost' + (canYn && !mine ? ' glow-btn' : '') + '" id="btn-no"' + dis +
        (mine === 'no' ? ' style="outline:3px solid #fff"' : '') + '>\uD83D\uDC4D ' + t('noSpare') + '</button></div></div>';
    } else { // voteResult / result: ring counts down, no Got it
      summary = esc(resultHtml());
    }
    var tall = isMorning || isDiscuss || isResult || isDefense || isYesNo;
    return head +
      '<div class="mk-arena' + (tall ? ' discuss' : '') + (isResult ? ' result' : '') +
      '" style="--vpw:' + (labelW / 362 * 100).toFixed(1) + 'cqw;--av:' + avSize + 'cqw">' +
      (phase === 'vote' ?
        '<button class="mk-skipbtn' +
        (myVote === 'skip' ? ' mine' : '') + (canVote && !myVote ? ' glow' : '') +
        '" id="btn-vote-skip" data-id="skip">\uD83D\uDEAB ' + t('skip') + '</button>' : '') +
      '<svg viewBox="0 0 362 392" preserveAspectRatio="none">' +
      '<defs><marker id="mk-ah" markerWidth="7" markerHeight="7" refX="5" refY="3.5" orient="auto">' +
      '<path d="M0,0 L7,3.5 L0,7 z" fill="#e8b34b"/></marker>' +
      '<marker id="mk-ah-me" markerWidth="7" markerHeight="7" refX="5" refY="3.5" orient="auto">' +
      '<path d="M0,0 L7,3.5 L0,7 z" fill="#ff5a5a"/></marker></defs>' + arrows + '</svg>' +
      all.map(node).join('') +
      '</div>' +
      ((isMorning || isResult) ? autoRingHtml() : '') +
      '<div class="mk-day-bottombar">' + timerBox +
      '<div class="mk-day-row"><div class="mk-day-summary' +
      '" style="font-size:' + summaryFont(summary) + 'px"><span>' + summary + '</span></div>' +
      '<button class="mk-menu-btn' + (seenHistoryBtn ? '' : ' mk-icon-glow') + (skillFabGlow() ? ' glow-fab' : '') +
      '" id="btn-menu" aria-label="' + esc(t('menuBtn')) + '"><span class="mk-menu-glyph">\u2630</span></button></div></div>';
  }
  function bindVoteArena(spectating) {
    var phase = state.meta.phase;
    if (phase === 'voteResult' || phase === 'result') return; // ring only, nothing to tap
    if (phase === 'yesno') {
      if (spectating || !myPlayer().alive || uid === state.meta.defenseTarget) return;
      var by = document.getElementById('btn-yes'), bn = document.getElementById('btn-no');
      if (by) by.onpointerdown = function (e) { e.preventDefault(); roomRef.child('pub/yesno/' + uid).set('yes'); };
      if (bn) bn.onpointerdown = function (e) { e.preventDefault(); roomRef.child('pub/yesno/' + uid).set('no'); };
      return;
    }
    if (phase !== 'vote' || spectating || !myPlayer().alive) return;
    app.querySelectorAll('.mk-vp:not(.dead), .mk-skipbtn').forEach(function (b) {
      b.onpointerdown = function (e) {
        e.preventDefault();
        roomRef.child('pub/votes/' + uid).set(b.dataset.id);
      };
    });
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
    var emoji = m.phase === 'roleCheck' ? CARD_SVG : m.phase === 'night' ? '\uD83C\uDF19'
      : ['morning','discuss','vote','defense','yesno','voteResult','result'].indexOf(m.phase) >= 0 ? '\u2600\uFE0F' : '';
    return (emoji ? '<span class="mk-phase-ico">' + emoji + '</span>' : '') + esc(names[m.phase] || m.phase || '');
  }
  function commonSection() {
    var m = state.meta;
    var selecting = ['roleCheck', 'morning', 'discuss', 'night', 'vote', 'defense', 'yesno', 'voteResult', 'result'].indexOf(m.phase) >= 0;
    return '<div class="mk-statuswrap"><div class="mk-statusbar" id="statusbar">' +
      '<div class="mk-sb-row1"><span class="mk-phase">' + phaseName() + '</span>' +
      (m.phase === 'roleCheck' ? '' : '<span class="mk-sb-day">' + esc(t('dayN', { n: m.day })) + '</span>') +
      '<button class="mk-gear inbar' + (seenHistoryBtn ? '' : ' mk-icon-glow') + '" id="btn-rolecard" aria-label="' +
        esc(t('historyBtn')) + '">' + CARD_SVG + '</button>' +
      '<button class="mk-gear inbar" id="btn-settings" aria-label="' + esc(t('settings')) + '">' +
      GEAR_SVG + '</button></div>' +
      '</div></div><div class="mk-status-pad"></div>' +
      (['night','morning','discuss','vote','voteResult','defense','yesno','result'].indexOf(m.phase) >= 0 ? '' :
      '<button class="mk-menu-fab' + (seenHistoryBtn ? '' : ' mk-icon-glow') + (skillFabGlow() ? ' glow-fab' : '') + '" id="btn-menu" aria-label="' + esc(t('menuBtn')) + '"><span class="mk-menu-glyph">\u2630</span></button>') +
      (selecting ? '' : plist(playersList(), null) + '<div style="height:14px"></div>');
  }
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
      '<div class="mk-role-cols">' + rows + '</div>' + '</div>';
    document.body.appendChild(el);
    function close() { el.remove(); render(); }
    el.querySelectorAll('[data-close]').forEach(function (b) { b.onclick = close; });
    var openedAt = Date.now();
    el.onclick = function (e) { if (e.target === el && Date.now() - openedAt > 600) close(); };
    bindRoleHelp(el);
  }

  function showNotice() {
    var notices = noticeList();
    var rows = notices.slice().reverse().map(function (n) {
      return '<div class="mk-notice-row"><b>' + esc(t('dayN', { n: n.day })) + '</b><span>' +
        esc(noticeText(n)) + '</span></div>';
    }).join('') || '<div class="mk-notice-row"><span>' + esc(t('gameStartedNotice')) + '</span></div>';
    var el = document.createElement('div'); el.className = 'mk-menu';
    el.innerHTML = '<div class="sheet mk-notice-sheet"><button class="mk-close" data-close aria-label="' +
      esc(t('close')) + '">\u00d7</button>' +
      '<div style="font-weight:900;font-size:18px;margin-bottom:6px">\uD83D\uDCDC ' + esc(t('notice')) + '</div>' +
      rows +
      '</div>';
    document.body.appendChild(el);
    function close() { el.remove(); render(); }
    el.querySelectorAll('[data-close]').forEach(function (b) { b.onclick = close; });
    var openedAt = Date.now();
    el.onclick = function (e) { if (e.target === el && Date.now() - openedAt > 600) close(); };
  }
  // Menu: role card / initial role setup / notices. Replaces the
  // three old top-banner buttons; settings gear stays in the banner.
  function showGameMenu() {
    if (!seenHistoryBtn) { seenHistoryBtn = true; localStorage.setItem('mafia-seen-history-btn', '1'); }
    var el = document.createElement('div'); el.className = 'mk-menu';
    el.innerHTML = '<div class="sheet"><button class="mk-close" data-close aria-label="' +
      esc(t('close')) + '">\u00d7</button>' +
      '<div style="font-weight:900;font-size:18px;margin-bottom:6px">\u2630 ' + esc(t('menuBtn')) + '</div>' +
      '<button class="mk-opt" data-menu="setup">\uD83D\uDCD6 ' + esc(t('menuSetup')) + '</button>' +
      '<button class="mk-opt" data-menu="notice">\uD83D\uDCDC ' + esc(t('menuNotice')) + '</button>' +
      '<button class="mk-opt' + (skillFabGlow() ? ' glow-opt' : '') + '" data-menu="skill">\u26A1 ' + esc(t('skillResultBtn')) + '</button>' +
      '</div>';
    document.body.appendChild(el);
    function close() { el.remove(); render(); }
    el.querySelectorAll('[data-close]').forEach(function (b) { b.onclick = close; });
    var openedAt = Date.now();
    el.onclick = function (e) { if (e.target === el && Date.now() - openedAt > 600) close(); };
    el.querySelectorAll('[data-menu]').forEach(function (b) {
      b.onclick = function () {
        var k = b.dataset.menu; el.remove();
        if (k === 'setup') showRulebook();
        else if (k === 'skill') { markSkillSeen(); recordSkillCheck(); showSkillResult(); }
        else showNotice();
      };
    });
  }
  function bindCommon() {
    bindGear();
    bindRolePeek();
    var menuEl = document.getElementById('btn-menu');
    tap(menuEl, function (e) { e.stopPropagation(); showGameMenu(); });
    var sr = document.getElementById('btn-skillresult');
    tap(sr, function (e) { e.stopPropagation(); markSkillSeen(); recordSkillCheck(); showSkillResult(); });
  }


  var roleFlyDone = false;
  // Same fly-to-button animation as the role card: shrink into the
  // button that reopens it, then pulse that button.
  function flyCloneToButton(clone, r, icon, scale) {
    if (!clone || !icon) return;
    var ir = icon.getBoundingClientRect();
    clone.removeAttribute('id');
    clone.style.cssText = 'position:fixed;left:' + r.left + 'px;top:' + r.top +
      'px;width:' + r.width + 'px;height:' + r.height +
      'px;margin:0;z-index:60;pointer-events:none;transform-origin:center center;animation:none;' +
      'transition:transform 1.45s cubic-bezier(.45,-0.05,.25,1),opacity 1.45s ease';
    document.body.appendChild(clone);
    var dx = (ir.left + ir.width / 2) - (r.left + r.width / 2);
    var dy = (ir.top + ir.height / 2) - (r.top + r.height / 2);
    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        clone.style.transform = 'translate(' + dx + 'px,' + dy + 'px) scale(' + scale + ') rotate(8deg)';
        clone.style.opacity = '0.92';
      });
    });
    var targetId = icon.id;
    setTimeout(function () {
      clone.remove();
      var ic = document.getElementById(targetId);
      if (ic) {
        ic.classList.add('mk-icon-pulse');
        setTimeout(function () { ic.classList.remove('mk-icon-pulse'); }, 1200);
      }
    }, 1480);
  }
  function flyCardToRoleIcon(cardEl) {
    var icon = document.getElementById('btn-rolecard') || document.getElementById('btn-menu');
    if (!cardEl || !icon) return;
    var clone = cardEl.cloneNode(true);
    clone.className = 'mk-rolecard mk-fly-card';
    flyCloneToButton(clone, cardEl.getBoundingClientRect(), icon, 0.07);
  }
  function renderPlayerPhase() {
    var m = state.meta, me = myPlayer();
    var head = commonSection();

    var spectating = !me.alive && m.phase !== 'roleCheck';
    if (spectating && m.phase === 'night') return renderPlayerNight(head);
    if (m.phase === 'roleCheck') {
      var ready = ((state.allActions || {}).ready || {})[uid];
      app.innerHTML = head +
        '<div class="mk-rolecard' + (roleViewed || ready ? '' : ' glow-card') +
        '" id="rolecard"><div id="role-inner"><div class="q">?</div>' +
        '<p class="rd" style="margin-top:14px">' + t('holdCard') + '</p></div></div>' +
        '<div class="mk-spacer"></div>' +
        (m.phaseEndsAt ? autoRingHtml() : ''); // role check -> night
      var card = document.getElementById('rolecard'), inner = document.getElementById('role-inner');
      var orig = inner.innerHTML;
      var show = function (e) {
        if (e) { e.preventDefault(); try { card.setPointerCapture(e.pointerId); } catch (err) {} }
        roleCardHeld = true;
        if (!state.secret) {
          inner.innerHTML = '<div class="q">?</div><p class="rd" style="margin-top:14px">' + t('loadingRole') + '</p>';
          roomRef.child('secret/' + uid).once('value').then(function (s) { state.rawSecret = s.val(); state.secret = freshSecret(state.rawSecret); if (state.secret && roleCardHeld) show(); });
          return;
        }
        inner.innerHTML = roleCardHtml(state.secret.role);
        if (!roleViewed) { roleViewed = true; card.classList.remove('glow-card'); }
        // Always (re)write ready on card open: self-heals a lost or
        // skipped write from an earlier open (v1.3.88).
        if (ready !== true) roomRef.child('actions/ready/' + uid).set(true);
      };
      var hide = function () {
        if (!roleCardHeld) return;
        var wasHeld = roleCardHeld;
        roleCardHeld = false;
        inner.innerHTML = orig;
        var fly = wasHeld && roleViewed && !roleFlyDone;
        if (fly) roleFlyDone = true;
        render();
        if (fly) flyCardToRoleIcon(document.getElementById('rolecard'));
      };
      // No pointerleave (v1.3.82): mouse has no implicit capture, so
      // drifting off the card hid it mid-hold; capture + release only.
      card.addEventListener('pointerdown', show);
      ['pointerup', 'pointercancel'].forEach(function (e) { card.addEventListener(e, hide); });
      card.addEventListener('contextmenu', function (e) { e.preventDefault(); });
      card.addEventListener('dragstart', function (e) { e.preventDefault(); });
      return;
    }
    if (m.phase === 'night') return renderPlayerNight(head);
    if (['morning', 'discuss', 'vote', 'voteResult', 'defense', 'yesno', 'result'].indexOf(m.phase) >= 0) {
      app.innerHTML = voteArenaHtml(head, spectating);
      bindVoteArena(spectating); return;
    }
    app.innerHTML = head + '<p class="mk-sub">…</p>';
  }

  function nightAckKeyNow() {
    var m = state.meta || {};
    return (m.gameId || '') + ':' + m.day;
  }

  // True once this player's real night action is complete (or the role
  // has none). Used only to pick the starting tab when a night begins;
  // completing an action no longer auto-switches to the Citizen tab.
  function suspicionReady(mine, role) {
    var m = state.meta;
    if (role === 'citizen' || role === 'politician' || role === 'medium' || role === 'soldier') return true;
    if (role === 'loverA' || role === 'loverB') return true;
    if (role === 'mafia' && m.day === 1) return true;
    if (m.day === 1 && (role === 'doctor' || role === 'medium' || role === 'soldier')) return true;
    if (role === 'police') return !!mine.done;
    if (role === 'traitor') return !!mine.done;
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

  // ---- Unified night screen: every role sees the same circle of
  // avatars, the same anonymous suspicion dots and
  // the same history button. Only the instruction line and what a tap
  // means differ by role, so a neighbour's screen gives nothing away.
  function nightTags(role) {
    var tags = {}, sec = state.secret || {};
    if (role === 'police') {
      var hist = sec.policeHistory || {};
      Object.keys(hist).forEach(function (id) {
        tags[id] = { cls: hist[id].result === 'mafia' ? 'bad' : 'good',
          label: t(hist[id].result === 'mafia' ? 'mafia' : 'citizen') };
      });
    } else if (role === 'medium') {
      (sec.mediumHistory || []).forEach(function (e) {
        if (e.kind !== 'executed') return;
        var p = playersList().find(function (x) { return x.nick === e.name; });
        if (p) tags[p.id] = { cls: e.result === 'mafia' ? 'bad' : 'good',
          label: t(e.result === 'mafia' ? 'mafia' : 'citizen') };
      });
    } else if (role === 'loverA' || role === 'loverB') {
      var lp = playersList().find(function (x) { return x.id === sec.loverId || x.nick === sec.loverName; });
      if (lp) tags[lp.id] = { cls: 'good', label: t('yourLover') };
    } else if (role === 'traitor' && sec.traitorDetect) {
      var tp = playersList().find(function (x) { return x.nick === sec.traitorDetect.name; });
      if (tp) tags[tp.id] = { cls: sec.traitorDetect.result === 'mafia' ? 'bad' : 'good',
        label: t(sec.traitorDetect.result === 'mafia' ? 'mafia' : 'citizen') };
    }
    // Mafia teammates get NO tag on the night circle (over-shoulder
    // privacy); they are listed only in the role card / skill result.
    return tags;
  }
  function historyRowsHtml() {
    var sec = state.secret || {}, role = sec.role || 'citizen', rows = [];
    var row = function (left, right, cls) {
      return '<div class="mk-histrow"><span>' + left + '</span>' +
        '<span class="mk-histres ' + (cls || '') + '">' + right + '</span></div>';
    };
    if (role === 'police') {
      var hist = sec.policeHistory || {};
      Object.keys(hist).sort(function (a, b) { return hist[a].night - hist[b].night; })
        .forEach(function (id) {
          rows.push(row(esc(nickOf(id)) + ' <small>' + esc(t('checkedNight', { n: hist[id].night })) + '</small>',
            esc(t(hist[id].result === 'mafia' ? 'mafia' : 'citizen')),
            hist[id].result === 'mafia' ? 'bad' : 'good'));
        });
    } else if (role === 'medium') {
      (sec.mediumHistory || []).forEach(function (e) {
        if (e.kind === 'none') {
          rows.push(row(esc(t('night') + ' ' + e.night), esc(t('nobodyDiedTag')), ''));
        } else {
          rows.push(row(esc(t('day') + ' ' + (e.night - 1) + ' ' + t('executedTag') + ' · ' + e.name),
            esc(t(e.result === 'mafia' ? 'mafia' : 'citizen')),
            e.result === 'mafia' ? 'bad' : 'good'));
        }
      });
    } else if (role === 'soldier') {
      var inv = sec.investigatedBy;
      rows.push(row(esc(inv ? t('policeInvestigatedYouNight', { name: inv.name, n: inv.night })
        : t('nobodyInvestigatedYou')), '', inv ? 'good' : ''));
      rows.push(row(esc(t('shield')), esc(t(sec.soldierShieldUsed ? 'shieldUsed' : 'shieldReady')), ''));
    } else if (role === 'traitor' && sec.traitorDetect) {
      rows.push(row(esc(sec.traitorDetect.name),
        esc(t(sec.traitorDetect.result === 'mafia' ? 'mafia' : 'citizen')),
        sec.traitorDetect.result === 'mafia' ? 'bad' : 'good'));
    } else if (role === 'mafia' && (sec.teammates || []).length) {
      rows.push(row(esc(t('teammates')), esc(sec.teammates.join(', ')), 'bad'));
    } else if ((role === 'loverA' || role === 'loverB') && loverDisplayName(sec)) {
      rows.push(row(esc(t('yourLover')), esc(loverDisplayName(sec)), 'good'));
    }
    return rows.join('');
  }
  function nightModeNow(mine, role) {
    if (nightViewSpecial === 'special' || nightViewSpecial === 'suspect') return nightViewSpecial;
    return suspicionReady(mine, role) ? 'suspect' : 'special';
  }
  // Segmented control in the night bottom bar, shown to everyone, with
  // the menu button beside it. Players with no special pick can
  // switch too; both sides render the identical suspicion screen.
  // True while my special pick still needs doing tonight. Drives the
  // glow on the ⚡ segment and on the selectable people, so a pending
  // action is visible even from the suspicion side.
  function specialPickPending() {
    var m = state.meta, role = state.secret && state.secret.role;
    if (!m || m.phase !== 'night' || !role || !myPlayer() || !myPlayer().alive) return false;
    var mine = (((state.allActions || {})['n' + m.day] || {})[uid]) || {};
    if (role === 'mafia') return m.day > 1 && !suspicionReady(mine, role);
    if (role === 'doctor') return m.day > 1 && !mine.done;
    if (role === 'traitor') return !mine.done;
    if (role === 'police') {
      if (mine.done) return false;
      var hist = (state.secret && state.secret.policeHistory) || {};
      // No one left to investigate: nothing to do, no glow.
      return alivePlayers().some(function (p) { return p.id !== uid && !hist[p.id]; });
    }
    return false;
  }
  // Centered circular-ring 5s auto-advance indicator (approved mockup
  // candidate 2): ring depletes, \u23ED\uFE0F in the middle, seconds badge
  // at the corner. Same design at every auto-advance pause.
  function autoRingHtml() {
    var m = state.meta || {};
    if (!m.phaseEndsAt) return '';
    var ms = Math.max(0, m.phaseEndsAt - Date.now());
    var off = (125.6 * (1 - autoRingFraction(m))).toFixed(1);
    return '<div class="mk-auto-ring" aria-hidden="true">' +
      '<svg width="46" height="46"><circle cx="23" cy="23" r="20" fill="rgba(10,14,22,.85)" stroke="#39465e" stroke-width="3"/>' +
      '<circle class="mk-auto-ring-fg" cx="23" cy="23" r="20" fill="none" stroke="#c9a227" stroke-width="3" stroke-linecap="round" stroke-dasharray="125.6" stroke-dashoffset="' + off + '"/></svg>' +
      '<div class="mk-auto-ico">\u23ED\uFE0F</div>' +
      '<div class="mk-auto-num">' + Math.min(AUTO_SEC, Math.ceil(ms / 1000)) + '</div></div>';
  }
  function nightSegmentHtml(mode) {
    // Glow chain: a pending pick OR unseen skill info lights the
    // special segment (and the menu button on the citizen side, and
    // the skill item inside the menu), so the reason is findable.
    var pending = specialPickPending() || skillFabGlow();
    var btn = function (view, label) {
      return '<button class="mk-seg' + (mode === view ? ' now' : '') +
        (view === 'special' && pending ? ' glow-seg' : '') +
        '" data-night-view="' + view + '">' + label + '</button>';
    };
    // Special side: skill button only, no menu. Citizen side: menu only.
    var sideBtn = mode === 'special'
      ? '<button class="mk-menu-btn mk-skill-side' + (skillFabGlow() ? ' glow-fab' : '') +
        '" id="btn-skillresult" aria-label="' + esc(t('skillResultBtn')) + '" title="' + esc(t('skillResultBtn')) + '">\u26A1</button>'
      : '<button class="mk-menu-btn' + (seenHistoryBtn ? '' : ' mk-icon-glow') + (skillFabGlow() ? ' glow-fab' : '') +
        '" id="btn-menu" aria-label="' + esc(t('menuBtn')) + '"><span class="mk-menu-glyph">\u2630</span></button>';
    var nc = autoRingHtml(); // night -> day
    return nc + '<div class="mk-night-bottombar"><div class="mk-segment">' +
      btn('special', '\u26A1 ' + esc(t('segSpecial'))) +
      btn('suspect', '\uD83D\uDD0D ' + esc(t('segSuspect'))) + '</div>' + sideBtn + '</div>';
  }
  // Unseen new Skill-result info for me, as a stable key (or null).
  // Drives the floating button sparkle; tapping the button marks it seen.
  function unseenSkillKey() {
    var m = state.meta, sec = state.secret || {}, role = sec.role;
    if (!m || !role || !myPlayer() || !myPlayer().alive) return null;
    var key = null;
    if (role === 'police') {
      var hist = sec.policeHistory || {};
      if (Object.keys(hist).some(function (id) { return hist[id] && hist[id].night === m.day; }))
        key = 'police:' + m.day;
    } else if (role === 'traitor' && sec.traitorDetect && sec.traitorDetect.night === m.day) {
      key = 'traitor:' + m.day;
    } else if (role === 'medium' && (sec.mediumHistory || []).some(function (e) {
      return e && e.night === m.day && e.kind === 'executed';
    })) key = 'medium:' + m.day;
    else if (role === 'soldier' && sec.investigatedBy && sec.investigatedBy.night === m.day)
      key = 'soldier-inv:' + m.day;
    else if (role === 'soldier' && sec.shieldUsedNight &&
      (sec.shieldUsedNight === m.day || sec.shieldUsedNight === m.day - 1))
      key = 'soldier-shield:' + sec.shieldUsedNight;
    else if ((role === 'loverA' || role === 'loverB') && m.day === 1 && sec.loverName)
      key = 'lover:1';
    else if (role === 'mafia' && m.day === 1 && (sec.teammates || []).length)
      key = 'mafia-mates:1';
    if (!key) return null;
    key = (m.gameId || '') + ':' + key;
    var seen = [];
    try { seen = JSON.parse(localStorage.getItem('mafia-skill-seen') || '[]'); } catch (e) {}
    return seen.indexOf(key) >= 0 ? null : key;
  }
  function markSkillSeen() {
    var key = unseenSkillKey();
    if (!key) return;
    var seen = [];
    try { seen = JSON.parse(localStorage.getItem('mafia-skill-seen') || '[]'); } catch (e) {}
    seen.push(key);
    localStorage.setItem('mafia-skill-seen', JSON.stringify(seen.slice(-40)));
  }
  function skillFabGlow() {
    var m = state.meta, sec = state.secret || {}, role = sec.role;
    if (!m || !role) return false;
    // Night gating: sparkle until the required check is recorded,
    // even if the same info was already peeked at during the day.
    if (m.phase === 'night' && myPlayer() && myPlayer().alive &&
        G.skillCheckNeeded(role, m.day, sec,
          m.lastExecuted ? m.lastExecuted.day : null)) {
      var mine = (((state.allActions || {})['n' + m.day] || {})[uid]) || {};
      if (!mine.done) return true;
    }
    return !!unseenSkillKey();
  }
  function recordSkillCheck() {
    var m = state.meta, role = state.secret && state.secret.role;
    if (!m || m.phase !== 'night' || !roomRef) return;
    if (!G.skillCheckNeeded(role, m.day, state.secret || {},
        m.lastExecuted ? m.lastExecuted.day : null)) return;
    var k = 'n' + m.day;
    state.allActions = state.allActions || {};
    state.allActions[k] = state.allActions[k] || {};
    if (state.allActions[k][uid] && state.allActions[k][uid].done) return;
    state.allActions[k][uid] = { done: true };
    roomRef.child('actions/' + k + '/' + uid).set({ done: true });
  }
  // The skill sheet is static HTML; secret data (medium history,
  // police/traitor result, soldier info) can land after it opens
  // because meta and secret arrive on separate listeners. Refresh
  // the rows in place so an early-opened sheet never shows stale info.
  function refreshSkillSheet() {
    var box = document.querySelector('.mk-skill-rows');
    if (!box) return;
    var rows = historyRowsHtml();
    var html = rows || '<p class="mk-sub">' + esc(t('noSkillInfo')) + '</p>';
    if (box.innerHTML !== html) box.innerHTML = html;
  }
  function showSkillResult(auto) {
    var rows = historyRowsHtml();
    var el = document.createElement('div'); el.className = 'mk-menu mk-drawerwrap';
    el.innerHTML = '<div class="sheet mk-drawer"><button class="mk-close" data-close aria-label="' +
      esc(t('close')) + '">\u00d7</button>' +
      '<div style="font-weight:900;font-size:18px;margin-bottom:10px">\u26A1 ' +
      esc(t('skillResultBtn')) + '</div>' +
      '<div class="mk-skill-rows">' +
      (rows || '<p class="mk-sub">' + esc(t('noSkillInfo')) + '</p>') + '</div></div>';
    document.body.appendChild(el);
    var closed = false;
    function close() {
      if (closed) return; closed = true;
      var sheet = el.querySelector('.sheet');
      var fly = auto && !skillFlyDone && sheet;
      var clone = fly ? sheet.cloneNode(true) : null;
      var rect = fly ? sheet.getBoundingClientRect() : null;
      if (fly) { skillFlyDone = true; clone.classList.add('mk-fly-card'); }
      el.remove();
      if (auto) { markSkillSeen(); recordSkillCheck(); }
      render();
      if (fly) {
        var icon = document.getElementById('btn-skillresult') ||
          document.getElementById('btn-menu');
        if (icon) flyCloneToButton(clone, rect, icon,
          Math.max(0.07, icon.getBoundingClientRect().width / rect.width));
      }
    }
    el.querySelectorAll('[data-close]').forEach(function (b) { b.onclick = close; });
    var openedAt = Date.now();
    el.onclick = function (e) { if (e.target === el && Date.now() - openedAt > 600) close(); };
  }
  // Check-only roles (medium / soldier / lovers, and night-1 mafia
  // with teammates) have nothing to pick:
  // when there is something to check tonight, open the skill result
  // by default. Once per night per new info; closing it records the
  // check (the old Got it), so the night waits until they close it.
  function maybeAutoOpenSkill() {
    var m = state.meta, sec = state.secret || {}, role = sec.role;
    if (!m || m.phase !== 'night' || !role || !myPlayer() || !myPlayer().alive) return;
    if (['medium', 'soldier', 'loverA', 'loverB', 'mafia'].indexOf(role) < 0) return;
    if (!G.skillCheckNeeded(role, m.day, sec,
        m.lastExecuted ? m.lastExecuted.day : null)) return;
    // Medium: lastExecuted (meta) can arrive before tonight's
    // mediumHistory entry (secret). Wait for the entry itself so the
    // auto-opened sheet shows tonight's result, not yesterday's.
    // (Soldier/lovers triggers already read the secret fields that
    // carry the info, so they cannot open ahead of their data.)
    if (role === 'medium' && !(sec.mediumHistory || []).some(function (e) {
      return e && e.night === m.day;
    })) return;
    var mine = (((state.allActions || {})['n' + m.day] || {})[uid]) || {};
    if (mine.done) return;
    var key = (m.gameId || '') + ':' + m.day + ':' + role + ':' +
      (unseenSkillKey() || 'check');
    if (skillAutoOpenedKey === key) return;
    skillAutoOpenedKey = key;
    nightViewSpecial = 'special'; // result-window roles land on Special
    showSkillResult(true);
  }
  function suspicionPick(id) {
    var m = state.meta, k = 'sus' + m.day;
    state.allActions = state.allActions || {};
    state.allActions[k] = state.allActions[k] || {};
    state.allActions[k][uid] = { pick: id };
    render();
    roomRef.child('actions/' + k + '/' + uid).set({ pick: id });
  }
  function mySuspicion(mine) {
    var m = state.meta;
    return (((state.allActions || {})['sus' + m.day] || {})[uid] || {}).pick ||
      (state.secret && state.secret.role === 'citizen' ? mine.pick : null);
  }
  // cfg: title, desc, list, selected, disabled{}, tags{}, bottom (html), glow
  function nightArenaHtml(head, cfg) {
    // Same headcount on the circle from game start to end, like the
    // day arena: dead players stay, greyed out with a skull, and are
    // never selectable.
    var m = state.meta, list = playersList();
    var dots = cfg.showDots ? (((state.pub || {}).suspicion || {})['n' + m.day] || {}) : {};
    var mySus = cfg.mySus, myColor = dotColorIndex(uid);
    var cx = 181, cy = 196, R = list.length <= 3 ? 128 : list.length <= 5 ? 134 : 148;
    var chord = list.length > 1 ? 2 * R * Math.sin(Math.PI / list.length) : 300;
    var labelW = Math.min(chord * 0.98, 190);
    var avSize = list.length <= 4 ? 17 : list.length <= 6 ? 15 : list.length <= 9 ? 13.2 : 12.2;
    var nameBase = list.length <= 5 ? 4.7 : list.length <= 8 ? 3.9 : 3.15;
    var nodes = list.map(function (pl, i) {
      var a = -Math.PI / 2 + i * 2 * Math.PI / list.length;
      var x = cx + R * Math.cos(a), y = cy + R * Math.sin(a);
      var dis = (cfg.disabled && cfg.disabled[pl.id]) || !pl.alive;
      var tag = pl.alive && cfg.tags && cfg.tags[pl.id];
      var dotHtml = (pl.alive ? (dots[pl.id] || []) : []).map(function (ci) {
        var own = mySus === pl.id && ci === myColor;
        return '<i class="mk-ndot' + (own ? ' own' : '') + '" style="background:' +
          DOT_COLORS[ci % DOT_COLORS.length] + '"></i>';
      }).join('');
      var label = pl.nick + (pl.id === uid ? ' (' + t('me') + ')' : '');
      return '<button class="mk-vp' + (pl.id === uid ? ' me' : '') +
        (cfg.selected === pl.id && pl.alive ? ' mine' : '') + (dis ? ' ndis' : '') +
        (!pl.alive ? ' dead' : '') +
        (cfg.glow && !dis ? ' glow' : '') + '" data-id="' + pl.id + '" style="left:' +
        (x / 362 * 100) + '%;top:' + (y / 392 * 100) + '%">' +
        '<div class="av">' + avatarFace(pl) +
        (!pl.alive ? '<span class="deadmark">\uD83D\uDC80</span>' : '') +
        (dotHtml ? '<span class="mk-ndots">' + dotHtml + '</span>' : '') +
        (tag ? '<span class="mk-ntag ' + tag.cls + '">' + esc(tag.label) + '</span>' : '') +
        '</div><div class="nm" style="font-size:' +
        fitNameFont(label, labelW / 362 * 100, nameBase).toFixed(2) + 'cqw">' +
        esc(label) + '</div></button>';
    }).join('');
    // No bottom fixed box at night: status (incl. mafia consensus) and
    // any Got it / skip button live in the guidance area under the title.
    // No title/subtitle on the night main screen: every role's screen
    // looks identical. Explanations live in the role card / skill result instead.
    return head +
      '<div class="mk-night-sub">' + esc(cfg.sub || t('nightSubSuspect')) + '</div>' +
      (cfg.bottom ? '<div class="mk-night-head"><div class="mk-night-status">' +
        cfg.bottom + '</div></div>' : '') +
      '<div class="mk-arena night" style="--vpw:' + (labelW / 362 * 100).toFixed(1) +
      'cqw;--av:' + avSize + 'cqw">' + (cfg.skipBtn || '') + nodes + '</div>' +
      nightSegmentHtml(cfg.mode || 'suspect');
  }
  function bindNightArena(fn) {
    app.querySelectorAll('[data-night-view]').forEach(function (b) {
      b.onpointerdown = function (e) {
        e.preventDefault();
        nightViewSpecial = b.dataset.nightView;
        lastNightMode = nightViewSpecial;
        render();
      };
    });
    app.querySelectorAll('.mk-arena.night .mk-vp').forEach(function (b) {
      b.onpointerdown = function (e) {
        e.preventDefault();
        if (!b.classList.contains('ndis')) fn(b.dataset.id);
      };
    });
  }
  function nightBottom(status, sub, btnHtml) {
    // No status/additional labels under the night subtitle for any role:
    // subtitle only, plus necessary buttons (Got it / skip). Details live
    // in the role card / skill result.
    return btnHtml || '';
  }

  function renderPlayerNight(head) {
    var m = state.meta, role = state.secret ? state.secret.role : 'citizen';
    var acts = ((state.allActions || {})['n' + m.day]) || {};
    var mine = acts[uid] || {};
    var alive = alivePlayers();
    var tags = nightTags(role);
    var mySus = mySuspicion(mine);

    if (!myPlayer().alive) { // dead: same circle, view only
      var allDis = {}; alive.forEach(function (p) { allDis[p.id] = true; });
      app.innerHTML = nightArenaHtml(head, { title: t('suspicionTitle'),
        list: alive, disabled: allDis, tags: {},
        mySus: null, showDots: true, mode: nightViewSpecial === 'special' ? 'special' : 'suspect', sub: t('nightSubDead'), bottom: nightBottom(t('youDied'), t('rolesRevealedEnd')) });
      bindNightArena(function () {}); return;
    }
    var viewKey = (state.meta.gameId || '') + ':' + m.day;
    if (nightViewKey !== viewKey && state.secret) {
      // Latch the starting tab for this night: finishing the special
      // action must NOT auto-switch to the Citizen tab. Only tapping
      // the segment switches sides.
      nightViewKey = viewKey;
      // Roles whose skill-result window opens tonight start on the
      // Special tab (medium/soldier/lovers), like pick roles do.
      nightViewSpecial = G.skillCheckNeeded(role, m.day, state.secret || {},
        m.lastExecuted ? m.lastExecuted.day : null)
        ? 'special'
        : (suspicionReady(mine, role) ? 'suspect' : 'special');
      lastNightMode = nightViewSpecial;
    }
    var modeNow = nightModeNow(mine, role);
    lastNightMode = modeNow;
    if (modeNow === 'suspect') return renderSuspicion(head, mine, alive);

    if (role === 'mafia' && m.day > 1) return renderMafiaNight(head, mine, alive, tags, mySus);
    if (role === 'police') return renderPolice(head, mine, alive, tags, mySus);
    if (role === 'traitor') return renderTraitor(head, mine, alive, tags, mySus);
    if (role === 'doctor') {
      var disD = {};
      if (mine.locked) alive.forEach(function (p) { disD[p.id] = true; });
      app.innerHTML = nightArenaHtml(head, { title: t('whoSave'), desc: t('doctorDesc'),
        list: alive, selected: mine.pick, disabled: disD, tags: tags, mySus: mySus,
        glow: !mine.done, mode: 'special', sub: t('nightSubDoctor'),
        bottom: nightBottom(t(mine.done ? 'doneWaitMorning' : 'pickToContinue'), '') });
      bindNightArena(function (id) {
        if (mine.locked) return;
        confirmPick(nickOf(id), function () { setNightAction({ pick: id, locked: true, done: true }); });
      });
      return;
    }
    return renderSuspicion(head, mine, alive);
  }

  function renderMafiaNight(head, mine, alive, tags, mySus) {
    var m = state.meta;
    var picks = (state.mafiaPicks || {})['n' + m.day] || {};
    var mateIds = state.secret.teammateIds || [];
    var aliveMafiaIds = [uid].concat(mateIds).filter(function (mid) {
      return state.players[mid] && state.players[mid].alive;
    });
    var agreed = !!G.mafiaKillDecided(picks, aliveMafiaIds);
    var byTarget = {};
    Object.keys(picks).forEach(function (mid) {
      if (state.players[mid] && state.players[mid].alive) {
        (byTarget[picks[mid]] = byTarget[picks[mid]] || []).push(mid);
      }
    });
    var leadId = null, leadIds = [];
    Object.keys(byTarget).forEach(function (tid) {
      if (byTarget[tid].length > leadIds.length) { leadId = tid; leadIds = byTarget[tid]; }
    });
    var agreeLine = aliveMafiaIds.length === 1
      ? t(mine.locked ? 'agreed' : 'mafiaSoloPick')
      : (leadId
        ? t('mafiaAgreeStatus', { n: leadIds.length, total: aliveMafiaIds.length,
            names: leadIds.length, target: nickOf(leadId) }) +
          (agreed ? ' · ' + t('agreed') : '')
        : t('mafiaAgreeStatus', { n: 0, total: aliveMafiaIds.length, names: 0, target: '-' }));
    // Teammate picks as nickname labels: who is targeting whom.
    var mtags = {};
    Object.keys(byTarget).forEach(function (tid) {
      mtags[tid] = { cls: 'bad', label: byTarget[tid].map(nickOf).join(', ') };
    });
    // Show everyone (self + fellow mafia included) so the headcount matches
    // other players' screens; self/mates are simply unselectable.
    var dis = {};
    alive.forEach(function (p) {
      if (p.id === uid || mateIds.indexOf(p.id) >= 0) dis[p.id] = true;
    });
    if (aliveMafiaIds.length === 1 && mine.locked) {
      alive.forEach(function (p) { dis[p.id] = true; });
    }
    app.innerHTML = nightArenaHtml(head, { title: t('whoEliminate'),
      desc: t(aliveMafiaIds.length === 1 ? 'mafiaPickDescSolo' : 'mafiaPickDesc'),
      list: alive, selected: picks[uid], disabled: dis, tags: mtags, mySus: mySus, mode: 'special', sub: t('nightSubMafia'),
      glow: !agreed && !picks[uid],
      bottom: '' });
    bindNightArena(function (id) {
      if (aliveMafiaIds.length === 1 && mine.locked) return;
      if (aliveMafiaIds.length === 1) {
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
   
  }

  function renderTraitor(head, mine, alive, tags, mySus) {
    var det = state.secret && state.secret.traitorDetect;
    var disabled = {};
    alive.forEach(function (p) { if (p.id === uid || mine.locked) disabled[p.id] = true; });
    app.innerHTML = nightArenaHtml(head, { title: t('traitorTitle'),
      desc: t('traitorDesc'), list: alive, selected: mine.pick, disabled: disabled,
      tags: tags, mySus: mySus, glow: !mine.done, mode: 'special', sub: t('nightSubCheck'),
      // Same design/position as the execution-vote Skip: dashed pill,
      // top-right outside the circle. Hidden once detection is locked.
      skipBtn: mine.locked ? '' :
        '<button class="mk-skipbtn' + (mine.done && !mine.pick ? ' mine' : !mine.done ? ' glow' : '') +
        '" id="btn-skip">\uD83D\uDEAB ' + t('traitorSkip') + '</button>',
      bottom: '' });
    bindNightArena(function (id) {
      if (mine.locked || id === uid) return;
      confirmPick(nickOf(id), function () {
        setNightAction({ pick: id, locked: true, done: true });
      });
    });
    var skipB = document.getElementById('btn-skip');
    if (skipB) skipB.onpointerdown = function (e) {
      e.preventDefault();
      if (!mine.locked) setNightAction({ done: true });
    };
   
  }

  function renderSuspicion(head, mine, alive) {
    var m = state.meta;
    var mySus = mySuspicion(mine);
    var dots = ((state.pub || {}).suspicion || {})['n' + m.day] || {};
    var total = 0;
    alive.forEach(function (p) { total += (dots[p.id] || []).length; });
    var dis = {}; dis[uid] = true;
    app.innerHTML = nightArenaHtml(head, { title: t('suspicionTitle'),
      desc: t('suspicionDesc'), list: alive, selected: mySus, disabled: dis,
      tags: {}, mySus: mySus,
      glow: !mySus, showDots: true, mode: nightViewSpecial === 'special' ? 'special' : 'suspect',
      bottom: '' });
    bindNightArena(function (id) {
      // Changeable, never blocks the night, no auto-cover: watching the
      // anonymous dots move is the point.
      if (id !== uid) suspicionPick(id);
    });
   
  }

  function renderPolice(head, mine, alive, tags, mySus) {
    var hist = (state.secret && state.secret.policeHistory) || {};
    var disabled = {};
    var lockedTonight = !!mine.locked || Object.keys(hist).some(function (id) {
      return hist[id] && hist[id].night === state.meta.day;
    });
    if (lockedTonight) alive.forEach(function (p) { disabled[p.id] = true; });
    alive.forEach(function (p) { if (hist[p.id] || p.id === uid) disabled[p.id] = true; });
    app.innerHTML = nightArenaHtml(head, { title: t('whoInvestigate'),
      desc: t('policeDesc'), list: alive, selected: mine.pick, disabled: disabled,
      tags: tags, mySus: mySus, glow: !lockedTonight, mode: 'special', sub: t('nightSubCheck'), bottom: '' });
    bindNightArena(function (id) {
      if (lockedTonight || mine.locked) return;
      confirmPick(nickOf(id), function () {
        var cur = (nightActions()[uid] || {});
        if (cur.locked) return;
        setNightAction({ pick: id, locked: true, done: true });
      });
    });
   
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
