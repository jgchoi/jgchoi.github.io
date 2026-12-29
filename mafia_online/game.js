// Mafia - pure game logic (no Firebase, no DOM). Tested with node.
(function (global) {
  'use strict';

  var ROLE_INFO = {
    mafia:      { team: 'mafia',    ko: '마피아',  en: 'Mafia' },
    police:     { team: 'citizens', ko: '경찰',    en: 'Police' },
    doctor:     { team: 'citizens', ko: '의사',    en: 'Doctor' },
    citizen:    { team: 'citizens', ko: '시민',    en: 'Citizen' },
    medium:     { team: 'citizens', ko: '영매',    en: 'Medium' },
    politician: { team: 'citizens', ko: '정치인',  en: 'Politician' },
    loverA:     { team: 'citizens', ko: '연인',  en: 'Lover' },
    loverB:     { team: 'citizens', ko: '연인',  en: 'Lover' },
    soldier:    { team: 'citizens', ko: '군인',    en: 'Soldier' },
    traitor:    { team: 'mafia',    ko: '배신자',  en: 'Traitor' }
  };

  // Role composition by player count (3-13), per PRD 2.1
  function rolesForCount(n) {
    if (n < 3 || n > 13) return null;
    var base = {
      3:  ['mafia', 'citizen', 'citizen'],
      4:  ['mafia', 'citizen', 'citizen', 'citizen'],
      5:  ['mafia', 'police', 'doctor', 'citizen', 'citizen'],
      6:  ['mafia', 'police', 'doctor', 'citizen', 'citizen', 'citizen'],
      7:  ['mafia', 'mafia', 'police', 'doctor', 'citizen', 'citizen', 'citizen'],
      8:  ['mafia', 'mafia', 'police', 'doctor', 'medium', 'citizen', 'citizen', 'citizen'],
      9:  ['mafia', 'mafia', 'police', 'doctor', 'medium', 'politician', 'citizen', 'citizen', 'citizen'],
      10: ['mafia', 'mafia', 'mafia', 'police', 'doctor', 'medium', 'politician', 'citizen', 'citizen', 'citizen'],
      11: ['mafia', 'mafia', 'mafia', 'police', 'doctor', 'medium', 'politician', 'citizen', 'citizen', 'citizen', 'citizen'],
      12: ['mafia', 'mafia', 'mafia', 'police', 'doctor', 'medium', 'politician', 'citizen', 'citizen', 'citizen', 'loverA', 'loverB'],
      13: ['mafia', 'mafia', 'mafia', 'police', 'doctor', 'medium', 'politician', 'citizen', 'citizen', 'citizen', 'loverA', 'loverB', 'soldier']
    };
    return base[n].slice();
  }

  function shuffle(arr, rand) {
    rand = rand || Math.random;
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(rand() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  // players: [{id, alive, role}] -> 'citizens' | 'mafia' | null
  function checkWin(players) {
    var alive = players.filter(function (p) { return p.alive; });
    var mafiaTeam = alive.filter(function (p) {
      return p.role === 'mafia' || p.role === 'traitor';
    }).length;
    var citizens = alive.length - mafiaTeam;
    if (mafiaTeam === 0) return 'citizens';
    if (mafiaTeam >= citizens) return 'mafia';
    return null;
  }

  // Night resolution. input: {mafiaTarget, doctorTarget, soldierShieldUsed,
  //   playersById: {id: {role, alive}}}
  // returns {killedId|null, shieldUsedNow:bool, savedByDoctor:bool}
  function resolveNight(input) {
    var target = input.mafiaTarget || null;
    if (!target) return { killedId: null, shieldUsedNow: false, savedByDoctor: false };
    var doctorTargets = Array.isArray(input.doctorTarget) ? input.doctorTarget : [input.doctorTarget];
    if (doctorTargets.indexOf(target) >= 0) {
      return { killedId: null, shieldUsedNow: false, savedByDoctor: true };
    }
    var victim = input.playersById[target];
    if (victim && victim.role === 'soldier' && !input.soldierShieldUsed) {
      return { killedId: null, shieldUsedNow: true, savedByDoctor: false };
    }
    return { killedId: target, shieldUsedNow: false, savedByDoctor: false };
  }

  // Vote tally. votes: {voterId: targetId|'skip'}, roles: {id: role}
  // Politician vote counts 2. Returns {counts:{targetId:n}, topId|null, tie:bool}
  function tallyVotes(votes, roles) {
    var counts = {};
    Object.keys(votes || {}).forEach(function (voter) {
      var target = votes[voter];
      if (!target || target === 'skip') return;
      var w = roles[voter] === 'politician' ? 2 : 1;
      counts[target] = (counts[target] || 0) + w;
    });
    var topId = null, topN = 0, tie = false;
    Object.keys(counts).forEach(function (id) {
      if (counts[id] > topN) { topN = counts[id]; topId = id; tie = false; }
      else if (counts[id] === topN) { tie = true; }
    });
    if (tie) topId = null;
    return { counts: counts, topId: topId, tie: tie, topCount: topN };
  }

  // Yes/no execution vote. votes: {voterId:'yes'|'no'}, roles for politician x2.
  function tallyYesNo(votes, roles) {
    var yes = 0, no = 0;
    Object.keys(votes || {}).forEach(function (voter) {
      var w = roles[voter] === 'politician' ? 2 : 1;
      if (votes[voter] === 'yes') yes += w;
      else if (votes[voter] === 'no') no += w;
    });
    return { yes: yes, no: no, execute: yes > no };
  }

  function voteWeight(roles, id) { return roles[id] === 'politician' ? 2 : 1; }
  function remainingWeight(votes, roles, voterIds) {
    var r = 0;
    (voterIds || []).forEach(function (id) {
      if (!votes || !votes[id]) r += voteWeight(roles, id);
    });
    return r;
  }

  // Early close, execution vote: true when uncast votes cannot change the
  // outcome. Unique top must stay strictly ahead even if every remaining
  // vote (politician = 2) goes to the runner-up (tie = no execution).
  // A guaranteed tie is impossible while anyone can still vote or skip
  // differently, so that case only closes when nobody remains.
  function voteDecided(votes, roles, voterIds) {
    if (!voterIds || !voterIds.length) return false;
    var tally = tallyVotes(votes, roles);
    if (!tally.topId) return remainingWeight(votes, roles, voterIds) === 0;
    var runnerUp = 0;
    Object.keys(tally.counts).forEach(function (id) {
      if (id !== tally.topId && tally.counts[id] > runnerUp) runnerUp = tally.counts[id];
    });
    return tally.topCount > runnerUp + remainingWeight(votes, roles, voterIds);
  }

  // Early close, yes/no: execution certain when yes beats no plus every
  // remaining vote; rejection certain when no already matches or beats
  // yes plus every remaining vote (tie = rejected).
  function yesNoDecided(votes, roles, voterIds) {
    if (!voterIds || !voterIds.length) return false;
    var t = tallyYesNo(votes, roles);
    var r = remainingWeight(votes, roles, voterIds);
    return t.yes > t.no + r || t.no >= t.yes + r;
  }

  // Are all alive mafia agreed on one target? picks: {mafiaId: targetId}
  function mafiaAgreement(picks, aliveMafiaIds) {
    if (!aliveMafiaIds.length) return null;
    var target = null;
    for (var i = 0; i < aliveMafiaIds.length; i++) {
      var pick = (picks || {})[aliveMafiaIds[i]];
      if (!pick) return null;
      if (target === null) target = pick;
      else if (pick !== target) return null;
    }
    return target;
  }

  // Early close, mafia kill: targetId when the plurality outcome is
  // mathematically locked, same rule as the execution vote. Cast picks
  // count as fixed; unpicked mafia are the remaining votes. Unique top
  // must stay strictly ahead even if every remaining pick goes to the
  // runner-up (a tie would not be a decision). E.g. 2 of 3 on one
  // target locks it; 2 of 4 does not (2-2 tie still possible).
  function mafiaKillDecided(picks, aliveMafiaIds) {
    if (!aliveMafiaIds || !aliveMafiaIds.length) return null;
    var counts = {}, remaining = 0;
    aliveMafiaIds.forEach(function (id) {
      var pick = (picks || {})[id];
      if (pick) counts[pick] = (counts[pick] || 0) + 1;
      else remaining++;
    });
    var topId = null, topN = 0, runnerUp = 0;
    Object.keys(counts).forEach(function (id) {
      if (counts[id] > topN) { runnerUp = topN; topN = counts[id]; topId = id; }
      else if (counts[id] > runnerUp) runnerUp = counts[id];
    });
    if (!topId) return null;
    return topN > runnerUp + remaining ? topId : null;
  }

  // Does this role have something new in Skill result tonight that
  // must be checked before the night can end? sec = own secret record,
  // lastExecutedDay = meta.lastExecuted.day (or null).
  // - medium: only when yesterday's execution result arrived tonight
  //   (night 1 / no execution yesterday = nothing, never blocks)
  // - soldier: only the night police investigated him, or the night
  //   after his shield was consumed
  // - lovers: only night 1 (learning who the lover is)
  // - mafia: only night 1 WITH teammates (learning who they are);
  //   a solo mafia has nothing to check and never blocks
  function skillCheckNeeded(role, day, sec, lastExecutedDay) {
    sec = sec || {};
    if (role === 'medium') {
      if (day <= 1) return false;
      var entry = (sec.mediumHistory || []).some(function (e) {
        return e && e.night === day && e.kind === 'executed';
      });
      return entry || lastExecutedDay === day - 1;
    }
    if (role === 'soldier') {
      return !!((sec.investigatedBy && sec.investigatedBy.night === day) ||
        sec.shieldUsedNight === day - 1);
    }
    if (role === 'loverA' || role === 'loverB') {
      return day === 1 && !!sec.loverName;
    }
    if (role === 'mafia') {
      return day === 1 && !!((sec.teammates || []).length);
    }
    return false;
  }

  // Who blocks the night from ending. input: {day, aliveIds, roles,
  // acts (id -> {done}), agreed (kill target or 'night1'/null),
  // policeHistory (policeId -> {targetId: {...}})}.
  // Empty result = nobody has anything to select/confirm, so the host
  // advances to day immediately. Rules:
  // - citizen/politician/traitor: suspicion/optional detect, never block
  // - medium/soldier/lovers: block until Skill-result check (done),
  //   but ONLY on nights they actually have something new to check
  //   (input.skillCheck[id]); nothing to check = never block
  // - night 1: mafia and doctor have no pick; police still investigates.
  //   Mafia WITH teammates still block night 1 until the auto-opened
  //   Skill-result (teammate list) is closed (skillCheck); solo mafia
  //   never blocks
  // - mafia (day>1): block until the kill is decided; no alive mafia
  //   (traitor alone) means no kill and no block
  // - police with no uninvestigated alive target left: nothing to pick
  function nightWaitingIds(input) {
    var day = input.day, alive = input.aliveIds || [], roles = input.roles || {};
    var acts = input.acts || {}, hist = input.policeHistory || {};
    return alive.filter(function (id) {
      var r = roles[id];
      if (r === 'citizen' || r === 'politician' || r === 'traitor') return false;
      if (r === 'medium' || r === 'soldier' || r === 'loverA' || r === 'loverB') {
        return !!(input.skillCheck && input.skillCheck[id]) &&
          !(acts[id] && acts[id].done);
      }
      if (day === 1 && r === 'mafia') {
        return !!(input.skillCheck && input.skillCheck[id]) &&
          !(acts[id] && acts[id].done);
      }
      if (day === 1 && r === 'doctor') return false;
      if (r === 'mafia') return !input.agreed;
      if (r === 'police') {
        if (acts[id] && acts[id].done) return false;
        var h = hist[id] || {};
        return alive.some(function (t) { return t !== id && !h[t]; });
      }
      return !(acts[id] && acts[id].done); // doctor (day>1)
    });
  }

  var api = {
    ROLE_INFO: ROLE_INFO,
    rolesForCount: rolesForCount,
    shuffle: shuffle,
    checkWin: checkWin,
    resolveNight: resolveNight,
    tallyVotes: tallyVotes,
    tallyYesNo: tallyYesNo,
    voteDecided: voteDecided,
    yesNoDecided: yesNoDecided,
    mafiaAgreement: mafiaAgreement,
    mafiaKillDecided: mafiaKillDecided,
    nightWaitingIds: nightWaitingIds,
    skillCheckNeeded: skillCheckNeeded
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.MafiaGame = api;
})(typeof window !== 'undefined' ? window : globalThis);
