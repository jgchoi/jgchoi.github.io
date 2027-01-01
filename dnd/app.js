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

  var RACES = ['dwarf', 'elf', 'halfling', 'human', 'dragonborn', 'gnome', 'halfelf', 'halforc', 'tiefling'];
  var CLASSES = ['barbarian', 'bard', 'cleric', 'druid', 'fighter', 'monk', 'paladin', 'ranger', 'rogue', 'sorcerer', 'warlock', 'wizard'];
  // 5e level-1 basics: hit die, base AC (starting armor), ability priority
  var CLASS_INFO = {
    fighter: { hitDie: 10, ac: 16, prio: ['str', 'con', 'dex', 'wis', 'cha', 'int'] },
    wizard:  { hitDie: 6,  ac: 12, prio: ['int', 'dex', 'con', 'wis', 'cha', 'str'] },
    cleric:  { hitDie: 8,  ac: 16, prio: ['wis', 'con', 'str', 'cha', 'dex', 'int'] },
    rogue:   { hitDie: 8,  ac: 14, prio: ['dex', 'con', 'int', 'cha', 'wis', 'str'] },
    ranger:  { hitDie: 10, ac: 14, prio: ['dex', 'wis', 'con', 'str', 'int', 'cha'] },
    bard:    { hitDie: 8,  ac: 13, prio: ['cha', 'dex', 'con', 'wis', 'int', 'str'] },
    barbarian:{ hitDie: 12, ac: 14, prio: ['str', 'con', 'dex', 'wis', 'cha', 'int'] },
    druid:   { hitDie: 8,  ac: 14, prio: ['wis', 'con', 'dex', 'int', 'cha', 'str'] },
    monk:    { hitDie: 8,  ac: 14, prio: ['dex', 'wis', 'con', 'str', 'int', 'cha'] },
    paladin: { hitDie: 10, ac: 16, prio: ['str', 'cha', 'con', 'wis', 'dex', 'int'] },
    sorcerer:{ hitDie: 6,  ac: 12, prio: ['cha', 'dex', 'con', 'wis', 'int', 'str'] },
    warlock: { hitDie: 8,  ac: 13, prio: ['cha', 'dex', 'con', 'wis', 'int', 'str'] }
  };
  var RACE_BONUS = {
    human:    { str: 1, dex: 1, con: 1, int: 1, wis: 1, cha: 1 },
    elf:      { dex: 2, int: 1 },
    dwarf:    { con: 2, wis: 1 },
    halfling: { dex: 2, cha: 1 },
    dragonborn: { str: 2, cha: 1 },
    gnome: { int: 2, con: 1 },
    halfelf: { cha: 2 },
    halforc: { str: 2, con: 1 },
    tiefling: { int: 1, cha: 2 }
  };

  var RACE_TRAITS = {
    human: { icon:'🧑', en:'All abilities +1. Adaptable and balanced.', ko:'모든 능력치 +1. 적응력이 좋고 균형 잡혔어요.' },
    elf: { icon:'🧝', en:'DEX +2, INT +1. Keen senses, darkvision, hard to charm or put to sleep.', ko:'민첩 +2, 지능 +1. 감각이 예민하고 어둠 속을 보며, 매혹·수면에 강해요.' },
    dwarf: { icon:'⛏️', en:'CON +2, WIS +1. Tough, darkvision, resistant to poison.', ko:'건강 +2, 지혜 +1. 튼튼하고 어둠 속을 보며, 독에 강해요.' },
    halfling: { icon:'🍀', en:'DEX +2, CHA +1. Lucky rerolls on 1s, brave, nimble.', ko:'민첩 +2, 매력 +1. 1이 나오면 다시 굴리는 행운, 용감하고 날렵해요.' },
    dragonborn: { icon:'🐲', en:'STR +2, CHA +1. Breath weapon and resistance from your draconic ancestry.', ko:'근력 +2, 매력 +1. 용의 혈통으로 숨결 무기와 피해 저항을 가져요.' },
    gnome: { icon:'🔧', en:'INT +2, CON +1. Darkvision and advantage on INT/WIS/CHA saves against magic.', ko:'지능 +2, 건강 +1. 어둠 속을 보고, 마법에 대한 지능·지혜·매력 내성에 유리해요.' },
    halfelf: { icon:'🌗', en:'CHA +2, and +1 to two other abilities (auto: your class priorities). Darkvision, hard to charm or put to sleep.', ko:'매력 +2, 다른 능력치 2개 +1 (클래스 우선순위로 자동). 어둠 속을 보고 매혹·수면에 강해요.' },
    halforc: { icon:'🪓', en:'STR +2, CON +1. Darkvision, Relentless Endurance, Savage Attacks.', ko:'근력 +2, 건강 +1. 어둠 속을 보고, 쓰러질 때 한 번 버티며 치명타가 강해요.' },
    tiefling: { icon:'😈', en:'INT +1, CHA +2. Darkvision, fire resistance, infernal magic.', ko:'지능 +1, 매력 +2. 어둠 속을 보고 불에 강하며 지옥의 마법을 써요.' }
  };
  var CLASS_TRAITS = {
    fighter: { icon:'⚔️', en:'Front-line warrior. Strong weapons and armor, extra attacks as you level.', ko:'전선의 전사예요. 무기와 갑옷이 강하고, 레벨이 오르면 공격 횟수가 늘어요.' },
    wizard: { icon:'🧙', en:'Arcane spellcaster. Fragile, but learns the widest range of spells.', ko:'비전 마법사예요. 몸은 약하지만 가장 다양한 마법을 배워요.' },
    cleric: { icon:'✨', en:'Divine spellcaster. Heals allies and turns undead.', ko:'신성 마법사예요. 아군을 치료하고 언데드를 물리쳐요.' },
    rogue: { icon:'🗡️', en:'Sneaky striker. Sneak Attack damage, stealth and traps.', ko:'은밀한 공격수예요. 기습 피해, 은신과 함정에 강해요.' },
    ranger: { icon:'🏹', en:'Wilderness hunter. Tracking, favored enemies, some nature magic.', ko:'야생의 사냥꾼이에요. 추적과 주적에 강하고 자연 마법도 써요.' },
    bard: { icon:'🎵', en:'Performer and supporter. Inspires allies, versatile magic.', ko:'공연자이자 지원가예요. 아군을 고무하고 다재다능한 마법을 써요.' },
    barbarian: { icon:'🪓', en:'Raging front-liner. Huge HP, resists damage while raging.', ko:'분노하는 전선 전사예요. 체력이 많고 분노 중 피해에 강해요.' },
    druid: { icon:'🌿', en:'Nature spellcaster. Heals, controls nature, turns into animals.', ko:'자연 마법사예요. 치료와 자연 조종, 동물 변신을 해요.' },
    monk: { icon:'🥋', en:'Martial artist. Fast unarmed strikes and ki powers.', ko:'무술가예요. 빠른 맨손 공격과 기(ki) 능력을 써요.' },
    paladin: { icon:'🛡️', en:'Holy knight. Strong melee, healing touch, divine smites.', ko:'성기사예요. 근접 전투와 치유의 손길, 신성한 강타를 써요.' },
    sorcerer: { icon:'🔥', en:'Born with magic. Fewer spells, but bends them with metamagic.', ko:'타고난 마법사예요. 마법 수는 적지만 메타매직으로 변형해요.' },
    warlock: { icon:'👁️', en:'Pact spellcaster. Eldritch Blast and invocations from a patron.', ko:'계약 마법사예요. 후원자에게서 엘드리치 블라스트와 기원을 받아요.' }
  };
  var STANDARD_ARRAY = [15, 14, 13, 12, 10, 8];
  var ABILITIES = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
  // 5e XP thresholds by level (index = level-1)
  var XP_TABLE = [0,300,900,2700,6500,14000,23000,34000,48000,64000,85000,100000,120000,140000,165000,195000,225000,265000,305000,355000];
  var ASI_LEVELS = [4,8,12,16,19];
  // Feats offered instead of an ability score increase. ability: +1 to a
  // fixed ability (or 'choice'); tough: +2 max HP per level.
  var FEATS = [
    { id:'tough', icon:'🛡️', nameEn:'Tough', nameKo:'강인함', descEn:'Max HP +2 per level', descKo:'최대 체력 레벨당 +2', tough:true },
    { id:'alert', icon:'👀', nameEn:'Alert', nameKo:'경계심', descEn:'+5 initiative, cannot be surprised', descKo:'행동 순서 +5, 기습당하지 않음' },
    { id:'lucky', icon:'🍀', nameEn:'Lucky', nameKo:'행운', descEn:'Reroll a d20, 3 times per day', descKo:'하루 3번 d20 다시 굴리기' },
    { id:'mobile', icon:'🏃', nameEn:'Mobile', nameKo:'기동성', descEn:'Speed +10 ft, no opportunity attacks after attacking', descKo:'이동 속도 증가, 공격 후 기회공격 안 받음' },
    { id:'observant', icon:'🔍', nameEn:'Observant', nameKo:'관찰력', descEn:'WIS +1, notice hidden things easily', descKo:'지혜 +1, 숨은 것을 잘 알아챔', ability:'wis' },
    { id:'athlete', icon:'💪', nameEn:'Athlete', nameKo:'운동선수', descEn:'STR +1, climb and jump better', descKo:'근력 +1, 등반·점프 향상', ability:'str' },
    { id:'actor', icon:'🎭', nameEn:'Actor', nameKo:'연기자', descEn:'CHA +1, mimic voices and disguise', descKo:'매력 +1, 목소리 흉내·변장', ability:'cha' },
    { id:'resilient', icon:'🧱', nameEn:'Resilient', nameKo:'회복탄력성', descEn:'CON +1, stronger saving throws', descKo:'건강 +1, 내성 굴림 강화', ability:'con' },
    { id:'skilled', icon:'🛠️', nameEn:'Skilled', nameKo:'숙련자', descEn:'Proficiency in 3 more skills', descKo:'기술 3개 추가 숙련' },
    { id:'healer', icon:'🩹', nameEn:'Healer', nameKo:'치료사', descEn:'Heal allies with a healer kit', descKo:'치료 키트로 아군 회복' },
    { id:'sharpshooter', icon:'🏹', nameEn:'Sharpshooter', nameKo:'명사수', descEn:'-5 to hit for +10 ranged damage', descKo:'명중 -5, 원거리 피해 +10' },
    { id:'warcaster', icon:'🔮', nameEn:'War Caster', nameKo:'전투 시전자', descEn:'Keep concentration, cast with hands full', descKo:'집중 유지, 손이 차 있어도 시전' }
  ];
  function featById(id){ for (var i=0;i<FEATS.length;i++) if (FEATS[i].id===id) return FEATS[i]; return null; }
  // Predefined 5e skills (기술): name + governing ability.
  var SKILLS_5E = [
    ['Acrobatics','곡예','dex'],['Animal Handling','동물 다루기','wis'],['Arcana','비전학','int'],
    ['Athletics','운동','str'],['Deception','속임수','cha'],['History','역사','int'],
    ['Insight','통찰','wis'],['Intimidation','협박','cha'],['Investigation','조사','int'],
    ['Medicine','의술','wis'],['Nature','자연','int'],['Perception','지각','wis'],
    ['Performance','공연','cha'],['Persuasion','설득','cha'],['Religion','종교','int'],
    ['Sleight of Hand','손재주','dex'],['Stealth','은신','dex'],['Survival','생존','wis']
  ];
  var rulebookOpen = false;
  function rulebookHtml(ch) {
    var ko = lang === 'ko';
    var rules = ko ? [
      ['🎲 판정','d20 + 능력 보너스 (+ 숙련 보너스) ≥ 목표값(DC)이면 성공. DC 10 쉬움 · 13 보통 · 15 어려움 · 18 매우 어려움. 공격은 상대 방어도(AC)가 목표예요.'],
      ['📊 능력 보너스','능력치 10=+0, 12=+1, 14=+2, 16=+3, 18=+4, 20=+5. 숙련된 기술은 숙련 보너스(+2에서 레벨 따라 증가)를 더해요.'],
      ['⭐ 경험치·레벨업','DM이 전투·퀘스트·역할연기 뒤 XP를 줘요. 기준을 넘으면 레벨업 버튼이 뜨고 체력이 늘어요.'],
      ['🌟 능력치 상승 / 재주','4·8·12·16·19레벨에 능력치 +2 또는 재주 1개를 골라요. 재주는 특별한 능력 하나예요.'],
      ['❤️ 체력·방어도','체력이 0이 되면 쓰러져요. 방어도(AC)가 높을수록 공격이 맞기 어려워요.'],
      ['💬 행동','공격·마법·아이템 사용은 전부 채팅으로 선언해요. 판정이 필요하면 DM이 주사위를 요청해요.'],
      ['✨ 스토리 스킬','DM이 스토리에 맞춰 새 스킬을 만들어 줄 수 있어요. D&D 룰 안에서 사용 횟수·판정 DC 같은 제한이 붙고, 아이콘이 자동 생성돼 캐릭터 스킬 목록에 바로 나타나요.']
    ] : [
      ['🎲 Checks','d20 + ability bonus (+ proficiency) ≥ DC succeeds. DC 10 easy · 13 medium · 15 hard · 18 very hard. Attacks target AC.'],
      ['📊 Ability bonus','Score 10=+0, 12=+1, 14=+2, 16=+3, 18=+4, 20=+5. Proficient skills add the proficiency bonus (+2, grows with level).'],
      ['⭐ XP & level up','The DM awards XP after combat, quests and roleplay. Pass the threshold and the level-up button appears; HP grows.'],
      ['🌟 Ability increase / feat','At levels 4/8/12/16/19 choose ability +2 or one feat. A feat is one special ability.'],
      ['❤️ HP & AC','At 0 HP you fall. Higher AC makes attacks miss more often.'],
      ['💬 Actions','Attack, cast and use items by declaring in chat. The DM requests dice when a check is needed.'],
      ['✨ Story skills','The DM can create new skills to fit the story, balanced within D&D rules (uses, DC limits). An icon is auto-generated and it appears in your skills right away.']
    ];
    var owned = {};
    (ch.feats || []).forEach(function (f) { if (f && f.id) owned[f.id] = true; });
    var dyn = asList(ch.skills || ch.skillList, false);
    return '<div class="dd-rulebook">' +
      '<h3 class="dd-subhead">📖 ' + t('rulebook') + '</h3>' +
      rules.map(function (r) { return '<div class="dd-feat"><b>' + esc(r[0]) + '</b><span>' + esc(r[1]) + '</span></div>'; }).join('') +
      '<h3 class="dd-subhead">🛠️ ' + t('skills') + ' (5e)</h3>' +
      SKILLS_5E.map(function (sk) {
        return '<div class="dd-feat"><b>' + esc(ko ? sk[1] : sk[0]) + ' <span class="dd-tag">(' + t(sk[2]) + ')</span></b></div>';
      }).join('') +
      '<h3 class="dd-subhead">🌟 ' + t('feats') + '</h3>' +
      FEATS.map(function (f) {
        return '<div class="dd-feat"><b>' + f.icon + ' ' + esc(ko ? f.nameKo : f.nameEn) +
          (owned[f.id] ? ' ✅' : '') + '</b><span>' + esc(ko ? f.descKo : f.descEn) + '</span></div>';
      }).join('') +
      '<h3 class="dd-subhead">✨ ' + t('storySkills') + '</h3>' +
      (dyn.length ? dyn.map(function (sk) { return itemRowHtml(sk, '✨'); }).join('')
                  : '<p class="dd-empty">' + t('noStorySkills') + '</p>') +
      '</div>';
  }
  function levelOf(ch){ var l=Number(ch&&ch.level); return isFinite(l)&&l>=1?Math.min(20,Math.floor(l)):1; }
  function xpOf(ch){ var x=Number(ch&&ch.xp); return isFinite(x)&&x>0?Math.floor(x):0; }
  function canLevelUp(ch){
    var l=levelOf(ch); if (l>=20) return false;
    if (xpOf(ch) >= XP_TABLE[l]) return true;
    var ms=Number(ch&&ch.milestoneLevel);
    return isFinite(ms) && ms > l;
  }
  function hpGainFor(ch){
    var info=CLASS_INFO[ch.class]||{hitDie:8};
    var con=(ch.abilities||{}).con||10;
    var gain=Math.floor(info.hitDie/2)+1+Math.floor((con-10)/2);
    var feats=ch.feats||[];
    for (var i=0;i<feats.length;i++) if (feats[i]&&(feats[i].id==='tough')) gain+=2;
    return Math.max(1,gain);
  }
  var levelUpOpen=false, asiPicks=[], featPick=null;

  // ---- Items & skills -------------------------------------------------
  // DM stores character.equipment / character.inventory items and
  // character.skills as {name, nameKo?, slot?, image?, desc?, qty?}.
  // Accept defensively: arrays or Firebase object maps, string items,
  // image/imageUrl/photo/img/icon fields, slot synonyms, desc variants.
  var SLOTS = [['weapon','⚔️'],['shield','🛡️'],['head','🪖'],['body','🦺'],
    ['hands','🧤'],['feet','🥾'],['ring','💍'],['neck','📿'],['misc','🎒']];
  var SLOT_ICON = {};
  SLOTS.forEach(function (s) { SLOT_ICON[s[0]] = s[1]; });
  var SLOT_ALIAS = { mainhand:'weapon', main_hand:'weapon', weapon:'weapon',
    offhand:'shield', off_hand:'shield', shield:'shield',
    helmet:'head', hat:'head', head:'head', helm:'head',
    armor:'body', armour:'body', chest:'body', torso:'body', body:'body', robe:'body',
    glove:'hands', gloves:'hands', hand:'hands', hands:'hands', gauntlets:'hands',
    boot:'feet', boots:'feet', shoes:'feet', foot:'feet', feet:'feet',
    ring:'ring', necklace:'neck', amulet:'neck', neck:'neck', pendant:'neck',
    misc:'misc', other:'misc', bag:'misc', backpack:'misc', consumable:'misc' };
  function asList(v, keyIsSlot) {
    if (!v) return [];
    if (Array.isArray(v)) return v.filter(function (x) { return x != null; });
    if (typeof v === 'object') return Object.keys(v).map(function (k) {
      var it = v[k];
      if (keyIsSlot && it && typeof it === 'object' && !it.slot && SLOT_ALIAS[k.toLowerCase()])
        return Object.assign({ slot: k }, it);
      return it;
    }).filter(function (x) { return x != null; });
    return [v];
  }
  function itemName(it) {
    if (typeof it === 'string') return it;
    if (!it) return '';
    return (lang === 'ko'
      ? (it.nameKo || it.name || it.nameEn)
      : (it.nameEn || it.name || it.nameKo)) || it.item || it.title || it.label || '';
  }
  function itemDesc(it) {
    if (!it || typeof it !== 'object') return '';
    return (lang === 'ko'
      ? (it.descKo || it.desc || it.descEn)
      : (it.descEn || it.desc || it.descKo)) || it.description || it.detail || '';
  }
  function itemQty(it) {
    if (!it || typeof it !== 'object') return 1;
    var q = Number(it.qty != null ? it.qty
      : it.count != null ? it.count
      : it.quantity != null ? it.quantity : it.amount);
    return isFinite(q) && q > 0 ? q : 1;
  }
  function itemImage(it) {
    if (!it || typeof it !== 'object') return '';
    var fields = [it.image, it.imageUrl, it.photo, it.img, it.icon];
    for (var i = 0; i < fields.length; i++) {
      var s = fields[i];
      if (typeof s !== 'string' || s.length > 600000) continue;
      if (/^data:image\/(jpeg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(s)) return s;
      if (/^https?:\/\/[^\s"'<>]+$/.test(s)) return s;
    }
    return '';
  }
  function itemEmoji(it, fallback) {
    var icon = it && typeof it === 'object' ? it.icon : '';
    if (typeof icon === 'string' && icon && icon.length <= 8 &&
        !/^(data:|https?:)/.test(icon) && icon.indexOf('<') < 0) return icon;
    return fallback;
  }
  function slotOf(it) {
    var raw = it && typeof it === 'object'
      ? String(it.slot || it.type || it.category || '').toLowerCase().replace(/[\s-]/g, '_')
      : '';
    if (SLOT_ALIAS[raw]) return SLOT_ALIAS[raw];
    var n = itemName(it).toLowerCase();
    var guess = [
      ['shield', /shield|방패/], ['head', /helmet|helm|hat|투구|모자|헬멧/],
      ['hands', /glove|gauntlet|장갑/], ['feet', /boot|shoe|신발|장화/],
      ['ring', /\bring\b|반지/], ['neck', /necklace|amulet|pendant|목걸이/],
      ['body', /armor|armour|robe|갑옷|로브|흉갑/],
      ['weapon', /sword|blade|dagger|bow|staff|wand|axe|spear|mace|검|활|지팡이|도끼|창|단검/]
    ];
    for (var i = 0; i < guess.length; i++) if (guess[i][1].test(n)) return guess[i][0];
    return 'misc';
  }
  function thumbHtml(it, fallbackIcon) {
    var img = itemImage(it), qty = itemQty(it);
    var pending = !img && it && typeof it === 'object' &&
      (it.imagePending || it.pending || it.generating ||
       it.imageStatus === 'pending' || it.imageStatus === 'generating');
    return '<div class="dd-thumb' + (pending ? ' pending' : '') + '">' +
      '<span>' + esc(itemEmoji(it, fallbackIcon)) + '</span>' +
      (img ? '<img alt="" loading="lazy" src="' + esc(img) + '" onerror="this.remove()">' : '') +
      (qty > 1 ? '<b class="dd-qty">×' + qty + '</b>' : '') + '</div>';
  }
  function itemRowHtml(it, fallbackIcon) {
    var desc = itemDesc(it);
    return '<div class="dd-itemrow">' + thumbHtml(it, fallbackIcon) +
      '<div class="dd-itemmain"><b>' + esc(itemName(it)) + '</b>' +
      (desc ? '<span>' + esc(desc) + '</span>' : '') + '</div></div>';
  }
  function splitItems(ch) {
    var equipped = asList(ch.equipment, true), bag = [];
    asList(ch.inventory, false).forEach(function (it) {
      if (it && typeof it === 'object' && it.equipped) equipped.push(it);
      else bag.push(it);
    });
    var bySlot = {}, extra = [];
    equipped.forEach(function (it) {
      var slot = slotOf(it);
      if (!bySlot[slot]) bySlot[slot] = it; else extra.push(it);
    });
    return { equipped: equipped, bag: bag, bySlot: bySlot, extra: extra };
  }
  function equipmentHtml(ch) {
    var parts = splitItems(ch), bySlot = parts.bySlot;
    var grid = SLOTS.map(function (s) {
      var slot = s[0], it = bySlot[slot];
      var label = '<div class="dd-slotlabel">' + esc(t('slot' +
        slot.charAt(0).toUpperCase() + slot.slice(1))) + '</div>';
      if (!it) return '<div class="dd-slot empty">' + label +
        '<div class="dd-thumb"><span>' + s[1] + '</span></div>' +
        '<div class="dd-slotname dim">—</div></div>';
      var desc = itemDesc(it);
      return '<div class="dd-slot">' + label + thumbHtml(it, s[1]) +
        '<div class="dd-slotname">' + esc(itemName(it)) + '</div>' +
        (desc ? '<div class="dd-slotdesc">' + esc(desc) + '</div>' : '') + '</div>';
    }).join('');
    return '<div class="dd-card"><h3>🛡️ ' + t('equipment') + '</h3>' +
      '<div class="dd-slotgrid">' + grid + '</div>' +
      (parts.extra.length
        ? '<div class="dd-itemlist" style="margin-top:10px">' +
          parts.extra.map(function (it) { return itemRowHtml(it, SLOT_ICON[slotOf(it)]); }).join('') + '</div>'
        : '') +
      '</div>';
  }
  function inventoryHtml(ch) {
    var bag = splitItems(ch).bag;
    return '<div class="dd-card"><h3>🎒 ' + t('inventory') + '</h3>' +
      (bag.length
        ? '<div class="dd-itemlist">' +
          bag.map(function (it) { return itemRowHtml(it, SLOT_ICON[slotOf(it)]); }).join('') + '</div>'
        : '<p class="dd-empty">' + t('invEmpty') + '</p>') +
      '</div>';
  }
  function skillsHtml(ch) {
    var skills = asList(ch.skills || ch.skillList, false);
    return '<h3>✨ ' + t('skills') + '</h3>' +
      (skills.length
        ? '<div class="dd-itemlist">' + skills.map(function (sk) {
            var tags = (sk && typeof sk === 'object')
              ? [sk.kind, sk.uses].filter(Boolean).join(' · ') : '';
            return itemRowHtml(sk, '✨') +
              (tags ? '<div class="dd-skilltags">🏷️ ' + esc(tags) + '</div>' : '');
          }).join('') + '</div>'
        : '<p class="dd-empty">' + t('noSkills') + '</p>');
  }
  // Test hook: lets a local harness render equipment/skills without a room.
  window.DD_TEST = { equipmentHtml: equipmentHtml, inventoryHtml: inventoryHtml, skillsHtml: skillsHtml, rulebookHtml: rulebookHtml, demoCharacter: demoCharacter, mergedLogEntries: mergedLogEntries };
  // ---- High-level simulation (local only) ------------------------------
  // Renders a level-14 character with full equipment/skills so the sheet
  // can be reviewed at high level. Never writes to Firebase; the real
  // character is untouched. Toggle in Settings or ?demo=high.
  var demoHigh = localStorage.getItem('dnd-demo-high') === '1' ||
    /[?&]demo=high\b/.test(location.search);
  function demoItem(slot, icon, nameEn, nameKo, descEn, descKo, qty) {
    return { slot: slot, icon: icon, name: nameEn, nameKo: nameKo,
      desc: descEn, descKo: descKo, qty: qty || 1, equipped: !!slot, notable: true };
  }
  function demoCharacter(ch) {
    var inv = [
      demoItem('weapon','🗡️','Dragonslayer +3','용살해자 +3','Legendary blade, +3 to hit and damage, extra 2d6 vs dragons','전설의 검, 명중·피해 +3, 용에게 추가 2d6'),
      demoItem('shield','🛡️','Aegis of Dawn','새벽의 방패','AC +2, advantage on saves vs fear','방어도 +2, 공포 내성에 유리함'),
      demoItem('head','👑','Crown of Insight','통찰의 왕관','WIS +2 while worn, read surface thoughts 1/day','착용 중 지혜 +2, 하루 1번 표면 생각 읽기'),
      demoItem('body','🥋','Dragonscale Armor','용비늘 갑옷','AC 18, resistance to fire','방어도 18, 화염 저항'),
      demoItem('hands','🧤','Gauntlets of Ogre Power','오거 힘의 건틀릿','STR becomes 19','근력이 19가 됨'),
      demoItem('feet','🥾','Boots of the Wind','바람의 장화','Speed +10 ft, levitate 1/day','이동 속도 증가, 하루 1번 공중부양'),
      demoItem('ring','💍','Ring of Protection +2','보호의 반지 +2','AC and saves +2','방어도·내성 +2'),
      demoItem('neck','📿','Amulet of Health','건강의 목걸이','CON becomes 19','건강이 19가 됨'),
      demoItem('misc','🎒','Bag of Holding','휴대용 구멍 가방','Holds 500 lb inside','안에 500파운드까지 보관'),
      demoItem(null,'🧪','Potion of Superior Healing','상급 치유 물약','Restore 8d4+8 HP','체력 8d4+8 회복',4),
      demoItem(null,'🧪','Potion of Invisibility','투명화 물약','Invisible for 1 hour','1시간 투명화',2),
      demoItem(null,'📜','Scroll of Fireball','화염구 스크롤','Cast fireball once (8d6)','화염구 1회 시전 (8d6)',3),
      demoItem(null,'📜','Scroll of Teleport','순간이동 스크롤','Teleport to a known place','아는 장소로 순간이동'),
      demoItem(null,'🗝️','Skeleton Key of the Vault','금고의 만능 열쇠','Opens any mundane lock','일반 자물쇠를 모두 엶'),
      demoItem(null,'💎','Star Sapphire','별 사파이어','Worth 5,000 gp','5,000골드 가치',3),
      demoItem(null,'🪙','Gold pieces','금화','Coin of the realm','왕국의 금화',12480),
      demoItem(null,'🏹','+2 Arrows','+2 화살','Magical arrows','마법 화살',20),
      demoItem(null,'🔮','Crystal of Scrying','점술 수정구','Scry once per day','하루 1번 점술'),
      demoItem(null,'🧭','Compass of True North','진북 나침반','Always points to your goal','언제나 목표를 가리킴'),
      demoItem(null,'🍖','Heroes\u2019 Feast rations','영웅의 만찬 식량','Immune to poison and fear for a day','하루 동안 독·공포 면역',2)
    ];
    var skills = [
      { icon:'🔥', name:'Dragon\u2019s Breath', nameKo:'용의 숨결', desc:'Exhale fire in a 30 ft cone, 8d6, DEX save DC 17', descKo:'30피트 원뿔 화염, 8d6, 민첩 내성 DC 17', kind:'active', uses:'1/long rest' },
      { icon:'🌀', name:'Whirlwind Attack', nameKo:'회오리 공격', desc:'Attack every enemy within reach once', descKo:'닿는 모든 적을 한 번씩 공격', kind:'active', uses:'1/short rest' },
      { icon:'🛡️', name:'Indomitable', nameKo:'불굴', desc:'Reroll a failed saving throw', descKo:'실패한 내성 굴림 다시 굴리기', kind:'reaction', uses:'2/long rest' },
      { icon:'👁️', name:'Truesight Glimpse', nameKo:'진실의 눈', desc:'See through illusions for 1 minute', descKo:'1분간 환영을 꿰뚫어 봄', kind:'active', uses:'1/long rest' },
      { icon:'🌑', name:'Shadow Step', nameKo:'그림자 발걸음', desc:'Teleport between shadows up to 60 ft', descKo:'그림자 사이 최대 60피트 순간이동', kind:'active', uses:'3/long rest' },
      { icon:'💚', name:'Second Wind', nameKo:'재기', desc:'Regain 1d10 + level HP as a bonus action', descKo:'보너스 행동으로 체력 1d10+레벨 회복', kind:'active', uses:'1/short rest' },
      { icon:'🎯', name:'Deadeye', nameKo:'명중의 눈', desc:'First ranged attack each turn has advantage', descKo:'매 턴 첫 원거리 공격에 유리함', kind:'passive', uses:null },
      { icon:'🧠', name:'Battlefield Memory', nameKo:'전장의 기억', desc:'Recall any place or foe you have seen', descKo:'본 적 있는 장소·적을 모두 기억', kind:'passive', uses:null },
      { icon:'⚡', name:'Action Surge', nameKo:'행동 쇄도', desc:'Take one extra action this turn', descKo:'이번 턴 행동 1회 추가', kind:'active', uses:'1/short rest' },
      { icon:'🕊️', name:'Blessing of the Dawn', nameKo:'새벽의 축복', desc:'Allies within 10 ft add +2 to saves', descKo:'10피트 내 아군 내성 +2', kind:'passive', uses:null }
    ];
    return Object.assign({}, ch, {
      level: 14, xp: 152000, hp: 186, maxHp: 214, ac: 21,
      abilities: { str: 20, dex: 16, con: 18, int: 12, wis: 15, cha: 14 },
      conditions: [], inventory: inv, skills: skills,
      feats: ['tough','alert','lucky'].map(function (id, i) {
        var f = featById(id);
        return { id: f.id, nameEn: f.nameEn, nameKo: f.nameKo,
          descEn: f.descEn, descKo: f.descKo, level: [4, 8, 12][i] };
      })
    });
  }


  function buildCharacter(name, race, klass) {
    var info = CLASS_INFO[klass];
    var abilities = {};
    info.prio.forEach(function (ab, i) { abilities[ab] = STANDARD_ARRAY[i]; });
    var bonus = RACE_BONUS[race] || {};
    ABILITIES.forEach(function (ab) { abilities[ab] += (bonus[ab] || 0); });
    if (race === 'halfelf') {
      var extra = info.prio.filter(function (ab) { return ab !== 'cha'; }).slice(0, 2);
      extra.forEach(function (ab) { abilities[ab] += 1; });
    }
    var maxHp = 10; // starting HP is 10 for everyone
    return {
      name: name, race: race, class: klass, level: 1,
      hp: maxHp, maxHp: maxHp, ac: info.ac,
      abilities: abilities, inventory: [], conditions: [], xp: 0, feats: []
    };
  }

  firebase.initializeApp(window.firebaseConfig);
  var auth = firebase.auth();
  var db = firebase.database();
  var uid = null, roomCode = '5144', roomRef = null, myName = '', accountId = '', kicked = false, joined = false;
  var FIXED_ROOM = '5144';
  var state = { meta: null, players: {}, dice: {}, declarations: {}, log: {}, narration: null };
  var draft = { race: 'human', class: 'fighter', name: null };
  var tab = 'character', lastTab = 'character', charSeg = 'stats';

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
    app.innerHTML = langBtn() + '<div class="dd-lobby">' +
      '<div class="dd-brand">' + t('title') + '</div>' +
      '<div class="dd-sub">' + t('subtitle') + '</div>' +
      '<div class="dd-card">' +
      '<input class="dd-input" id="loginId" autocomplete="username" maxlength="30" placeholder="' + t('loginId') + '">' +
      '<input class="dd-input" id="loginPw" type="password" autocomplete="current-password" maxlength="64" placeholder="' + t('password') + '">' +
      (err ? '<p style="color:#ff9c8a;margin-bottom:10px">' + esc(err) + '</p>' : '') +
      '<button class="dd-btn" id="loginBtn">' + t('login') + '</button>' +
      '<button class="dd-btn ghost" id="signupBtn" style="margin-top:8px">' + t('signup') + '</button></div></div>';
    bindLang();
    function creds() {
      var id = document.getElementById('loginId').value.trim().toLowerCase();
      var pw = document.getElementById('loginPw').value;
      if (!/^[a-z0-9._-]{3,30}$/.test(id)) { renderHome(t('badId')); return null; }
      if (pw.length < 6) { renderHome(t('badPw')); return null; }
      return { id: id, email: id + '@emma-dm.local', pw: pw };
    }
    function fail(e) {
      var c = (e && e.code) || '';
      if (c.indexOf('operation-not-allowed') >= 0) return renderHome(t('loginDisabled'));
      if (c.indexOf('email-already-in-use') >= 0) return renderHome(t('idTaken'));
      if (c.indexOf('wrong-password') >= 0 || c.indexOf('user-not-found') >= 0 || c.indexOf('invalid-credential') >= 0 || c.indexOf('invalid-login-credentials') >= 0) return renderHome(t('badLogin'));
      renderHome(t('loginFail'));
    }
    document.getElementById('loginBtn').onclick = function () {
      var c = creds(); if (!c) return;
      auth.signInWithEmailAndPassword(c.email, c.pw).catch(fail);
    };
    document.getElementById('signupBtn').onclick = function () {
      var c = creds(); if (!c) return;
      auth.createUserWithEmailAndPassword(c.email, c.pw).catch(fail);
    };
  }
  function renderKicked() {
    app.innerHTML = langBtn() + '<div class="dd-lobby"><div class="dd-brand">' + t('title') + '</div>' +
      '<div class="dd-card"><p style="text-align:center;margin-bottom:14px">' + t('kicked') + '</p>' +
      '<button class="dd-btn" id="logoutBtn">' + t('logout') + '</button></div></div>';
    bindLang();
    document.getElementById('logoutBtn').onclick = function () { auth.signOut(); };
  }

  function enterRoom() {
    roomCode = FIXED_ROOM;
    roomRef = db.ref('dndRooms/' + roomCode);
    roomRef.child('meta').once('value').then(function (snap) {
      if (!snap.exists()) { renderHome(t('roomNotFound')); return; }
      var meta = snap.val() || {};
      if (meta.kicked && meta.kicked[uid]) { kicked = true; renderKicked(); return; }
      joined = true;
      var meRef = roomRef.child('players/' + uid);
      meRef.child('accountId').set(accountId);
      meRef.child('online').set(true);
      meRef.child('lastSeen').set(Date.now());
      meRef.child('online').onDisconnect().set(false);
      meRef.child('lastSeen').onDisconnect().set(firebase.database.ServerValue.TIMESTAMP);
      listen();
    }).catch(function () { renderHome(t('roomNotFound')); });
  }

  function listen() {
    ['meta', 'players', 'dice', 'declarations', 'log', 'narration'].forEach(function (key) {
      roomRef.child(key).on('value', function (snap) {
        state[key] = snap.val() || (key === 'meta' || key === 'narration' ? null : {});
        if (key === 'meta' && state.meta && state.meta.kicked && state.meta.kicked[uid]) kicked = true;
        render();
      });
    });
  }

  function me() { return (state.players || {})[uid] || null; }

  function renderCreate() {
    function choices(list, sel, kind, traits) {
      // Description lives inside every button, always visible — no
      // separate trait line below that can scroll out of sight.
      return '<div class="dd-choices">' + list.map(function (x) {
        return '<button class="dd-choice' + (sel === x ? ' sel' : '') + '" data-' + kind + '="' + x + '" aria-pressed="' + (sel === x) + '">' +
          '<span class="dd-choice-name">' + traits[x].icon + ' ' + t(x) + '</span>' +
          '<span class="dd-choice-desc">' + esc(lang === 'ko' ? traits[x].ko : traits[x].en) + '</span></button>';
      }).join('') + '</div>';
    }
    function keepName() {
      var el = document.getElementById('charName');
      if (el) draft.name = el.value;
    }
    // Preserve scroll position across re-renders (race/class taps and
    // realtime updates) so the list doesn't jump back to the top.
    var prevLobby = app.querySelector('.dd-lobby');
    var prevScroll = prevLobby ? prevLobby.scrollTop : 0;
    app.innerHTML = langBtn() + '<div class="dd-lobby">' +
      '<div class="dd-brand">' + t('title') + '</div>' +
      '<div class="dd-card"><h3>' + t('createChar') + '</h3>' +
      '<input class="dd-input" id="charName" maxlength="20" placeholder="' + t('nickname') + '" value="' + esc(draft.name != null ? draft.name : ((me() && me().nick) || myName)) + '">' +
      '<div class="dd-label">' + t('race') + '</div>' + choices(RACES, draft.race, 'race', RACE_TRAITS) +
      '<div class="dd-label">' + t('klass') + '</div>' + choices(CLASSES, draft.class, 'class', CLASS_TRAITS) +
      '<button class="dd-btn" id="startBtn">' + t('start') + '</button></div></div>';
    if (prevScroll) app.querySelector('.dd-lobby').scrollTop = prevScroll;
    bindLang();
    document.getElementById('charName').oninput = keepName;
    app.querySelectorAll('[data-race]').forEach(function (b) {
      b.onclick = function () { keepName(); draft.race = b.getAttribute('data-race'); renderCreate(); };
    });
    app.querySelectorAll('[data-class]').forEach(function (b) {
      b.onclick = function () { keepName(); draft.class = b.getAttribute('data-class'); renderCreate(); };
    });
    document.getElementById('startBtn').onclick = function () {
      var name = document.getElementById('charName').value.trim();
      if (!name) return;
      myName = name;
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

  // Chat/DM text shows ONLY the player's chosen language, even if the
  // player typed in the other one. Falls back to the other language
  // only when the chosen-language text is missing entirely.
  function biHtml(en, ko, bold) {
    var txt = lang === 'ko' ? (ko || en) : (en || ko);
    if (!txt) return '';
    var inner = esc(txt);
    if (bold) inner = '<b>' + inner + '</b>';
    return '<div class="dd-bi-en">' + inner + '</div>';
  }
  // Other players' messages auto-translate into the chosen language
  // (my own stay original). Translations cache on this device, so a
  // message is fetched once; until it arrives the original shows.
  var trCache = {};
  try { trCache = JSON.parse(localStorage.getItem('dnd-tr-cache-v1') || '{}') || {}; } catch (e) {}
  var trPending = {}, trFailedAt = {};
  function msgSrcLang(text) {
    var ko = (String(text).match(/[가-힣]/g) || []).length;
    var en = (String(text).match(/[A-Za-z]/g) || []).length;
    if (!ko && !en) return lang;
    return ko * 2 >= en ? 'ko' : 'en';
  }
  function fetchTranslation(text, src, key) {
    if (trPending[key]) return;
    if (trFailedAt[key] && Date.now() - trFailedAt[key] < 60000) return;
    trPending[key] = true;
    var url = 'https://translate.googleapis.com/translate_a/single?client=gtx&sl=' +
      src + '&tl=' + lang + '&dt=t&q=' + encodeURIComponent(String(text).slice(0, 1000));
    function save(out) {
      delete trPending[key];
      if (!out) { trFailedAt[key] = Date.now(); return; }
      trCache[key] = out;
      var keys = Object.keys(trCache);
      while (keys.length > 400) delete trCache[keys.shift()];
      try { localStorage.setItem('dnd-tr-cache-v1', JSON.stringify(trCache)); } catch (e) {}
      render();
    }
    function fallback() {
      var mm = 'https://api.mymemory.translated.net/get?q=' +
        encodeURIComponent(String(text).slice(0, 500)) + '&langpair=' + src + '%7C' + lang;
      fetch(mm).then(function (r) { return r.json(); }).then(function (data) {
        var out = data && data.responseData && data.responseData.translatedText || '';
        if (Number(data && data.responseStatus) !== 200 || /MYMEMORY WARNING/.test(out)) out = '';
        save(out.trim());
      }).catch(function () { save(''); });
    }
    fetch(url).then(function (r) { return r.json(); }).then(function (data) {
      var out = ((data && data[0]) || []).map(function (seg) { return seg && seg[0] || ''; }).join('').trim();
      if (out) save(out); else fallback();
    }).catch(fallback);
  }
  function msgTextHtml(it, mine) {
    var text = String(it.text || '');
    if (mine) return esc(text);
    var src = msgSrcLang(text);
    if (src === lang) return esc(text);
    var key = src + '>' + lang + ':' + text;
    if (trCache[key]) return esc(trCache[key]);
    fetchTranslation(text, src, key);
    return esc(text);
  }
  // Dice only when Emma asks: meta.diceRequest {pid|'all', die, reasonEn,
  // reasonKo, at, dc?, ability?, proficient?, skillEn?, skillKo?}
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
  function signed(n) { return (n >= 0 ? '+' : '') + n; }
  // Modifier from the character sheet: ability modifier, plus the
  // proficiency bonus (2 + floor((level-1)/4)) when proficient.
  // No ability on the request means no modifier.
  function diceCalc(req) {
    var ch = (me() && me().character) || {};
    var ability = ABILITIES.indexOf(req.ability) >= 0 ? req.ability : null;
    var dc = (req.dc != null && isFinite(Number(req.dc))) ? Number(req.dc) : null;
    var proficient = !!req.proficient;
    var abilityMod = 0, profBonus = 0;
    if (ability) {
      var score = (ch.abilities || {})[ability];
      if (!isFinite(Number(score))) score = 10;
      abilityMod = Math.floor((Number(score) - 10) / 2);
      if (proficient) {
        var level = isFinite(Number(ch.level)) && Number(ch.level) >= 1 ? Number(ch.level) : 1;
        profBonus = 2 + Math.floor((level - 1) / 4);
      }
    }
    return { ability: ability, dc: dc, proficient: proficient,
      abilityMod: abilityMod, profBonus: profBonus,
      modifier: ability ? abilityMod + profBonus : 0 };
  }
  // Dice card in three clear sections — Dice | Bonus | Target — so the
  // die type, the total bonus and the DC (with the minimum die face
  // needed) read at a glance. Same section layout as the dashboard.
  var ABILITY_TAG = { str: 'Str', dex: 'Dex', con: 'Con', int: 'Int', wis: 'Wis', cha: 'Cha' };
  function diceNeedText(die, dc, modifier) {
    if (dc == null) return t('totalOnly');
    var need = dc - modifier;
    if (need <= 1) return t('anyRoll');
    if (need > die) return t('maxNotEnough');
    return t('needRoll').replace('{n}', need);
  }
  // o: {die, dc, ability, modifier, proficient, abilityMod?, profBonus?,
  //     result?} — result set once rolled (value becomes the face shown).
  function diceSectionsHtml(o) {
    var modifier = o.modifier || 0;
    var bonusSub;
    if (o.ability && ABILITY_TAG[o.ability]) {
      bonusSub = esc(t(o.ability) + (o.abilityMod != null ? ' ' + signed(o.abilityMod) : ''));
      if (o.proficient) {
        bonusSub += '<br>' + esc(t('proficiency') + ' ⭐' +
          (o.profBonus != null ? ' ' + signed(o.profBonus) : ''));
      }
    } else {
      bonusSub = esc(t('noBonus'));
    }
    var dieValue = o.result != null ? o.result : 'd' + o.die;
    var dieSub = o.result != null ? 'd' + o.die : '1–' + o.die;
    var targetValue = o.dc != null ? 'DC ' + o.dc : t('noDc');
    return '<div class="dd-dice-sections">' +
      '<div class="dd-dice-sec dd-dice-sec-die"><div class="dd-dice-sec-label">🎲 ' + t('diceType') + '</div>' +
      '<div class="dd-dice-sec-value">' + dieValue + '</div>' +
      '<div class="dd-dice-sec-sub">' + dieSub + '</div></div>' +
      '<div class="dd-dice-sec dd-dice-sec-bonus"><div class="dd-dice-sec-label">✨ ' + t('bonus') + '</div>' +
      '<div class="dd-dice-sec-value">' + signed(modifier) + '</div>' +
      '<div class="dd-dice-sec-sub">' + bonusSub + '</div></div>' +
      '<div class="dd-dice-sec dd-dice-sec-target"><div class="dd-dice-sec-label">🎯 ' + t('target') + '</div>' +
      '<div class="dd-dice-sec-value">' + targetValue + '</div>' +
      '<div class="dd-dice-sec-sub need">' + esc(diceNeedText(o.die, o.dc, modifier)) + '</div></div>' +
      '</div>';
  }
  function diceMetaHtml(req, calc) {
    return diceSectionsHtml({ die: req.die, dc: calc.dc, ability: calc.ability,
      modifier: calc.modifier, proficient: calc.proficient,
      abilityMod: calc.ability ? calc.abilityMod : null,
      profBonus: calc.proficient ? calc.profBonus : null });
  }

  // ---- 3D dice: grab, drag and flick-throw (approved mockup
  // dice-3d-mockup.html), for every die type. d4/d6/d8/d10/d12/d20 are
  // real polyhedra; d100 is a percentile pair (tens + ones d10s) thrown
  // together. The result is decided the moment the throw starts and the
  // die settles with that face front; the dice entry is pushed only
  // after it lands, so the dashboard cannot spoil the result early.
  // Full-screen overlay on document.body: realtime re-renders of the
  // game screen cannot wipe it while it is open.
  var DV = {
    add: function (a, b) { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; },
    sub: function (a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; },
    mul: function (a, s) { return [a[0] * s, a[1] * s, a[2] * s]; },
    dot: function (a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; },
    cross: function (a, b) {
      return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    },
    norm: function (a) {
      var l = Math.hypot(a[0], a[1], a[2]) || 1;
      return [a[0] / l, a[1] / l, a[2] / l];
    }
  };
  function dqMul(a, b) {
    return [
      a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
      a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
      a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
      a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
  }
  function dqNorm(q) {
    var l = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
    return q.map(function (x) { return x / l; });
  }
  function dqAxis(axis, ang) {
    var s = Math.sin(ang / 2);
    return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(ang / 2)];
  }
  function dqRot(q, v) {
    var u = [q[0], q[1], q[2]], t = DV.mul(DV.cross(u, v), 2);
    return DV.add(v, DV.add(DV.mul(t, q[3]), DV.cross(u, t)));
  }
  function dqSlerp(a, b, t) {
    var d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3], i;
    if (d < 0) { b = b.map(function (x) { return -x; }); d = -d; }
    if (d > 0.9995) return dqNorm(a.map(function (x, j) { return x + (b[j] - x) * t; }));
    var th = Math.acos(Math.min(1, d)), s = Math.sin(th), out = [];
    for (i = 0; i < 4; i++) out.push((Math.sin((1 - t) * th) * a[i] + Math.sin(t * th) * b[i]) / s);
    return out;
  }
  // Quaternion rotating the face basis (right, up, normal) to identity,
  // so that face ends up front with its number upright.
  function dqFromBasis(right, up, normal) {
    var m00 = right[0], m01 = right[1], m02 = right[2],
        m10 = up[0], m11 = up[1], m12 = up[2],
        m20 = normal[0], m21 = normal[1], m22 = normal[2],
        tr = m00 + m11 + m22, q, s;
    if (tr > 0) { s = Math.sqrt(tr + 1) * 2; q = [(m21 - m12) / s, (m02 - m20) / s, (m10 - m01) / s, s / 4]; }
    else if (m00 > m11 && m00 > m22) { s = Math.sqrt(1 + m00 - m11 - m22) * 2; q = [s / 4, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s]; }
    else if (m11 > m22) { s = Math.sqrt(1 + m11 - m00 - m22) * 2; q = [(m01 + m10) / s, s / 4, (m12 + m21) / s, (m02 - m20) / s]; }
    else { s = Math.sqrt(1 + m22 - m00 - m11) * 2; q = [(m02 + m20) / s, (m12 + m21) / s, s / 4, (m10 - m01) / s]; }
    return dqNorm(q);
  }

  // Polyhedron for a die type. values/labels are the face values in
  // pairing order: opposite faces get values[i] and values[last-i], so
  // a normal die's opposite faces sum to sides+1 like a real one.
  function diceGeometry(sides, values, labels) {
    var PHI = (1 + Math.sqrt(5)) / 2, verts = [], faceIdx = [], i, k;
    if (sides === 4) {
      verts = [[1, 1, 1], [1, -1, -1], [-1, 1, -1], [-1, -1, 1]];
      faceIdx = [[0, 1, 2], [0, 3, 1], [0, 2, 3], [1, 3, 2]];
    } else if (sides === 6) {
      verts = [[-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1],
               [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]];
      faceIdx = [[4, 5, 6, 7], [1, 0, 3, 2], [5, 1, 2, 6],
                 [0, 4, 7, 3], [7, 6, 2, 3], [0, 1, 5, 4]];
    } else if (sides === 8) {
      verts = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
      [1, -1].forEach(function (sx) { [1, -1].forEach(function (sy) { [1, -1].forEach(function (sz) {
        faceIdx.push([sx > 0 ? 0 : 1, sy > 0 ? 2 : 3, sz > 0 ? 4 : 5]);
      }); }); });
    } else if (sides === 10) {
      // Pentagonal trapezohedron: two apexes + two offset pentagons.
      verts = [[0, 1.18, 0], [0, -1.18, 0]];
      for (k = 0; k < 5; k++) {
        var a = k * Math.PI * 2 / 5, b = a + Math.PI / 5;
        verts.push([Math.sin(a) * 0.8, 0.27, Math.cos(a) * 0.8]);
        verts.push([Math.sin(b) * 0.8, -0.27, Math.cos(b) * 0.8]);
      }
      // verts: 0 top, 1 bottom, 2,4,6,8,10 upper ring, 3,5,7,9,11 lower
      for (k = 0; k < 5; k++) {
        var u0 = 2 + k * 2, u1 = 2 + ((k + 1) % 5) * 2,
            l0 = 3 + k * 2, l1 = 3 + ((k + 1) % 5) * 2;
        faceIdx.push([0, u0, l0, u1]);
        faceIdx.push([1, l1, u1, l0]);
      }
    } else if (sides === 12) {
      var s1 = 1 / PHI;
      verts = [[1, 1, 1], [1, 1, -1], [1, -1, 1], [1, -1, -1],
               [-1, 1, 1], [-1, 1, -1], [-1, -1, 1], [-1, -1, -1],
               [0, PHI, s1], [0, PHI, -s1], [0, -PHI, s1], [0, -PHI, -s1],
               [s1, 0, PHI], [s1, 0, -PHI], [-s1, 0, PHI], [-s1, 0, -PHI],
               [PHI, s1, 0], [PHI, -s1, 0], [-PHI, s1, 0], [-PHI, -s1, 0]];
      // Each face is the 5 vertices nearest an icosahedron vertex.
      var ico = [[-1, PHI, 0], [1, PHI, 0], [-1, -PHI, 0], [1, -PHI, 0],
                 [0, -1, PHI], [0, 1, PHI], [0, -1, -PHI], [0, 1, -PHI],
                 [PHI, 0, -1], [PHI, 0, 1], [-PHI, 0, -1], [-PHI, 0, 1]];
      var unit = verts.map(DV.norm);
      ico.forEach(function (n0) {
        var n = DV.norm(n0);
        var order = unit.map(function (v, j) { return { j: j, d: DV.dot(v, n) }; })
          .sort(function (x, y) { return y.d - x.d; }).slice(0, 5)
          .map(function (o) { return o.j; });
        var ref = Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [0, 0, 1];
        var right = DV.norm(DV.cross(ref, n)), up = DV.cross(n, right);
        order.sort(function (x, y) {
          return Math.atan2(DV.dot(unit[x], up), DV.dot(unit[x], right)) -
                 Math.atan2(DV.dot(unit[y], up), DV.dot(unit[y], right));
        });
        faceIdx.push(order);
      });
    } else { // 20
      verts = [[-1, PHI, 0], [1, PHI, 0], [-1, -PHI, 0], [1, -PHI, 0],
               [0, -1, PHI], [0, 1, PHI], [0, -1, -PHI], [0, 1, -PHI],
               [PHI, 0, -1], [PHI, 0, 1], [-PHI, 0, -1], [-PHI, 0, 1]];
      faceIdx = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11],
                 [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
                 [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9],
                 [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
    }
    verts = verts.map(DV.norm);
    var faces = faceIdx.map(function (idx) {
      var cen = [0, 0, 0];
      idx.forEach(function (j) { cen = DV.add(cen, verts[j]); });
      cen = DV.mul(cen, 1 / idx.length);
      var n = DV.norm(DV.cross(DV.sub(verts[idx[1]], verts[idx[0]]),
                               DV.sub(verts[idx[2]], verts[idx[0]])));
      if (DV.dot(n, cen) < 0) n = DV.mul(n, -1);
      var ref = Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [0, 0, 1];
      var up = DV.norm(DV.sub(ref, DV.mul(n, DV.dot(ref, n))));
      return { idx: idx, cen: DV.norm(cen), normal: n, up: up, value: 0, label: '' };
    });
    var used = {}, pair = 0;
    faces.forEach(function (f, fi) {
      if (used[fi]) return;
      var opp = -1, best = 2;
      faces.forEach(function (g, gi) {
        if (gi !== fi && !used[gi]) {
          var d = DV.dot(f.normal, g.normal);
          if (d < best) { best = d; opp = gi; }
        }
      });
      f.value = values[pair]; f.label = labels[pair];
      if (opp >= 0) {
        faces[opp].value = values[values.length - 1 - pair];
        faces[opp].label = labels[values.length - 1 - pair];
        used[opp] = true;
      }
      used[fi] = true; pair++;
    });
    return { verts: verts, faces: faces };
  }
  function diceTargetQuat(geom, value) {
    var f = geom.faces.filter(function (x) { return x.value === value; })[0] || geom.faces[0];
    var right = DV.norm(DV.cross(f.up, f.normal));
    var up = DV.norm(DV.cross(f.normal, right));
    return dqFromBasis(right, up, f.normal);
  }

  // hooks.onThrow() -> result (marks the request rolled; called once,
  // when the throw actually starts). hooks.onFinish(result,total,success)
  // pushes the dice entry after the die lands.
  function showDiceOverlay(req, calc, hooks) {
    var old = document.getElementById('diceOverlay');
    if (old) old.remove();
    var sides = req.die;
    var back = document.createElement('div');
    back.className = 'dd-dice-back';
    back.id = 'diceOverlay';
    back.innerHTML = '<div class="dd-dice-stage" id="diceStage">' +
      '<div class="dd-dice-reason">' + biHtml(req.reasonEn || t('rollNow'), req.reasonKo || '') +
      diceMetaHtml(req, calc) + '</div>' +
      '<button class="dd-dice-close" id="diceClose" aria-label="Close">✕</button>' +
      '<div class="dd-dice-table"></div>' +
      '<canvas class="dd-dice-canvas" id="diceCanvas"></canvas>' +
      '<div class="dd-dice-hint3d" id="diceHint3d">👆 ' + t('throwHint') + '</div>' +
      '<button class="dd-dice-throw" id="diceThrow">' + t('throwBtn') + '</button>' +
      '<div class="dd-dice-result" id="diceResult"><div class="dd-dice-big" id="diceBig"></div>' +
      '<div class="dd-dice-sub" id="diceSub"></div>' +
      '<div class="dd-dice-verdict" id="diceVerdict"></div>' +
      '<div class="dd-dice-hint" id="diceHint"></div></div></div>';
    document.body.appendChild(back);
    var stage = document.getElementById('diceStage');
    var cv = document.getElementById('diceCanvas');
    var ctx = cv.getContext('2d');
    var hintEl = document.getElementById('diceHint3d');
    var throwBtn = document.getElementById('diceThrow');
    var closeBtn = document.getElementById('diceClose');

    // One die, or the percentile pair for d100.
    var specs;
    if (sides === 100) {
      specs = [
        { geom: diceGeometry(10, [0, 10, 20, 30, 40, 50, 60, 70, 80, 90],
                             ['00', '10', '20', '30', '40', '50', '60', '70', '80', '90']),
          idle: 0, off: -1 },
        { geom: diceGeometry(10, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
                             ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9']),
          idle: 0, off: 1 }
      ];
    } else {
      var vals = [], labs = [], vi;
      for (vi = 1; vi <= sides; vi++) { vals.push(vi); labs.push(String(vi)); }
      specs = [{ geom: diceGeometry(sides, vals, labs), idle: sides, off: 0 }];
    }
    var VISUAL = { 4: 1.12, 6: 1.16, 8: 1.04, 10: 1.04, 12: 1, 20: 1, 100: 0.74 };
    var W = 0, H = 0, DPR = 1;
    var mode = 'idle'; // idle | drag | fly | settle | done
    var result = null, faceValues = [], flyT = 0, settleT = 0;
    var finished = false, dismissTimer = null, particles = [];
    var dice = specs.map(function (sp) {
      return { geom: sp.geom, idle: sp.idle, off: sp.off, value: sp.idle,
               x: 0, y: 0, vx: 0, vy: 0, scale: 1, targetScale: 1,
               q: diceTargetQuat(sp.geom, sp.idle), axis: [1, 0.35, 0.2],
               angVel: 0, bounces: 0, fromX: 0, fromY: 0, fromQ: null, toQ: null };
    });
    function baseRadius() { return Math.min(W, H) * 0.225; }
    function dieRadius(d) { return baseRadius() * (VISUAL[sides] || 1) * d.scale; }
    function home(d) {
      return { x: W / 2 + d.off * baseRadius() * 0.82, y: H - 232 };
    }
    function resize() {
      var r = stage.getBoundingClientRect();
      DPR = Math.min(2, window.devicePixelRatio || 1);
      W = r.width; H = r.height;
      cv.width = Math.round(W * DPR); cv.height = Math.round(H * DPR);
      if (mode === 'idle' || mode === 'done') {
        dice.forEach(function (d) { var h = home(d); d.x = h.x; d.y = h.y; });
      }
    }
    window.addEventListener('resize', resize);
    resize();
    dice.forEach(function (d) { var h = home(d); d.x = h.x; d.y = h.y; });

    function dismiss() {
      if (!finished) return;
      if (dismissTimer) clearTimeout(dismissTimer);
      window.removeEventListener('resize', resize);
      back.remove();
    }
    back.onclick = dismiss;
    closeBtn.onclick = function (e) {
      e.stopPropagation();
      if (mode === 'fly' || mode === 'settle' || finished) return;
      window.removeEventListener('resize', resize);
      back.remove(); // not thrown yet: the request stays unrolled
    };
    function setResult(big, sub) {
      document.getElementById('diceBig').textContent = big;
      document.getElementById('diceSub').innerHTML = sub;
      var r = document.getElementById('diceResult');
      r.classList.remove('pop'); void r.offsetWidth; r.classList.add('pop');
    }
    function burst(color, n) {
      dice.forEach(function (d) {
        for (var i = 0; i < n; i++) {
          var a = Math.random() * Math.PI * 2, sp = 90 + Math.random() * 260;
          particles.push({ x: d.x, y: d.y, vx: Math.cos(a) * sp,
                           vy: Math.sin(a) * sp - 120, life: 0,
                           max: 0.7 + Math.random() * 0.6, color: color,
                           r: 2 + Math.random() * 3.5 });
        }
      });
    }
    function finish() {
      finished = true; mode = 'done';
      var total = result + calc.modifier;
      var success = calc.dc != null ? total >= calc.dc : null;
      hooks.onFinish(result, total, success);
      var crit = sides === 20 && result === 20;
      var fumble = sides === 20 && result === 1;
      // The Dice section now shows the face that came up.
      var dieSec = stage.querySelector('.dd-dice-sec-die');
      if (dieSec) {
        dieSec.querySelector('.dd-dice-sec-value').textContent = result;
        dieSec.querySelector('.dd-dice-sec-sub').textContent = 'd' + sides;
      }
      var sub;
      if (sides === 100) {
        sub = '🎲 ' + faceValues[0] + ' + ' + faceValues[1] +
          (calc.modifier ? ' ' + signed(calc.modifier) : '') + ' = ' + total;
      } else {
        sub = '🎲 ' + result + ' ' + signed(calc.modifier) + ' = ' + total;
      }
      setResult(total, sub);
      var verdictHtml = '';
      if (calc.dc != null) {
        verdictHtml += '<span class="' + (success ? 'ok' : 'bad') + '">🎯 DC ' + calc.dc +
          ' · ' + (success ? '✅ ' + t('success') : '❌ ' + t('fail')) + '</span>';
      }
      if (crit) verdictHtml += (verdictHtml ? ' · ' : '') + '<span class="crit">✨ ' + t('crit') + '</span>';
      if (fumble) verdictHtml += (verdictHtml ? ' · ' : '') + '<span class="bad">💀 ' + t('fumble') + '</span>';
      document.getElementById('diceVerdict').innerHTML = verdictHtml;
      document.getElementById('diceHint').textContent = t('tapDismiss');
      if (crit) {
        burst('#ffd75e', 46);
        stage.classList.add('shake');
        setTimeout(function () { stage.classList.remove('shake'); }, 500);
      } else if (fumble) {
        burst('#e74c3c', 26);
      } else {
        burst(success === false ? '#e74c3c' : '#e8b64c', 22);
      }
      dismissTimer = setTimeout(dismiss, 4500);
    }
    function startThrow(vx, vy) {
      if (mode === 'fly' || mode === 'settle' || finished) return;
      result = hooks.onThrow();
      if (result == null) return;
      if (sides === 100) {
        faceValues = [Math.floor(result / 10) * 10 % 100, result % 10];
        if (result === 100) faceValues = [0, 0];
      } else {
        faceValues = [result];
      }
      mode = 'fly'; flyT = 0;
      dice.forEach(function (d, i) {
        d.value = faceValues[i];
        d.bounces = 0;
        d.vx = Math.max(-950, Math.min(950, vx + (Math.random() - 0.5) * 130));
        d.vy = Math.max(-1750, Math.min(500, vy + (Math.random() - 0.5) * 90));
        var tilt = (Math.random() - 0.5) * 1.1;
        d.axis = DV.norm([Math.cos(tilt), Math.sin(tilt) * 0.6, (Math.random() - 0.5) * 0.9]);
        d.angVel = 9 + Math.min(16, Math.hypot(d.vx, d.vy) / 90);
        d.targetScale = 0.74; // flies away from the camera
      });
      hintEl.style.opacity = 0;
      throwBtn.style.display = 'none';
      closeBtn.style.display = 'none';
      setResult('…', t('rolling'));
      document.getElementById('diceVerdict').innerHTML = '';
    }
    function beginSettle() {
      mode = 'settle'; settleT = 0;
      dice.forEach(function (d) {
        d.fromX = d.x; d.fromY = d.y; d.fromQ = d.q.slice();
        d.toQ = diceTargetQuat(d.geom, d.value);
        d.targetScale = 1.04;
      });
    }
    var drag = { on: false, id: null, tx: 0, ty: 0, vx: 0, vy: 0, samples: [] };
    function step(dt, tNow) {
      var floorY = H - 216, ceilY = 118;
      if (mode === 'idle' || mode === 'done') {
        dice.forEach(function (d) {
          var h = home(d), k = Math.min(1, dt * 7);
          d.x += (h.x - d.x) * k;
          d.y += (h.y + Math.sin(tNow / 620 + d.off) * 5 - d.y) * k;
          var sway = dqMul(dqAxis([0, 1, 0], Math.sin(tNow / 1400 + d.off) * 0.16),
                           diceTargetQuat(d.geom, mode === 'done' ? d.value : d.idle));
          d.q = dqSlerp(d.q, sway, 0.08);
          d.scale += (1 - d.scale) * Math.min(1, dt * 8);
        });
      } else if (mode === 'drag') {
        dice.forEach(function (d) {
          var k = 1 - Math.exp(-dt * 22); // trails the finger, springy
          d.x += (drag.tx + d.off * baseRadius() * 0.82 - d.x) * k;
          d.y += (drag.ty - d.y) * k;
          d.scale += (1.13 - d.scale) * Math.min(1, dt * 10);
          var spin = Math.min(2.6, Math.hypot(drag.vx, drag.vy) / 420);
          if (spin > 0.02) {
            d.q = dqNorm(dqMul(dqAxis(DV.norm([-drag.vy, drag.vx, 140]), spin * dt * 3.2), d.q));
          }
        });
      } else if (mode === 'fly') {
        flyT += dt;
        dice.forEach(function (d) {
          var R = dieRadius(d);
          d.vy += 2050 * dt; // gravity
          d.vx *= Math.exp(-dt * 0.35);
          d.x += d.vx * dt; d.y += d.vy * dt;
          d.scale += (d.targetScale - d.scale) * Math.min(1, dt * 3.2);
          d.q = dqNorm(dqMul(dqAxis(d.axis, d.angVel * dt), d.q));
          d.angVel *= Math.exp(-dt * 0.55);
          if (d.x < R * 0.82) { d.x = R * 0.82; d.vx = Math.abs(d.vx) * 0.62; d.angVel *= 0.8; }
          if (d.x > W - R * 0.82) { d.x = W - R * 0.82; d.vx = -Math.abs(d.vx) * 0.62; d.angVel *= 0.8; }
          if (d.y < ceilY) { d.y = ceilY; d.vy = Math.abs(d.vy) * 0.45; }
          if (d.y > floorY && d.vy > 0) {
            d.y = floorY; d.bounces++;
            d.vy = -d.vy * 0.52; d.vx *= 0.72; d.angVel *= 0.62;
            d.axis = DV.norm([d.axis[0] + (Math.random() - 0.5) * 0.7,
                              d.axis[1] + (Math.random() - 0.5) * 0.5,
                              d.axis[2] + (Math.random() - 0.5) * 0.7]);
            d.targetScale = Math.min(1, d.targetScale + 0.13); // back toward camera
            if (Math.abs(d.vy) < 240) d.vy = -240 - Math.random() * 120;
          }
        });
        var settled = flyT > 2.6 || dice.every(function (d) {
          return d.bounces >= 2 && Math.abs(d.vy) < 430 && d.y > floorY - 90;
        });
        if (settled) beginSettle();
      } else if (mode === 'settle') {
        settleT += dt;
        var p = Math.min(1, settleT / 0.68), e = 1 - Math.pow(1 - p, 3);
        dice.forEach(function (d) {
          var h = home(d);
          d.x = d.fromX + (h.x - d.fromX) * e;
          d.y = d.fromY + (h.y - d.fromY) * e - Math.sin(p * Math.PI) * 26;
          d.q = dqSlerp(d.fromQ, d.toQ, e);
          d.scale += (1.04 - d.scale) * Math.min(1, dt * 7);
        });
        if (p >= 1) {
          dice.forEach(function (d) { d.q = d.toQ; });
          finish();
        }
      }
      particles = particles.filter(function (pt) {
        pt.life += dt; pt.vy += 620 * dt; pt.x += pt.vx * dt; pt.y += pt.vy * dt;
        return pt.life < pt.max;
      });
    }
    var LIGHT = DV.norm([-0.45, 0.75, 0.85]);
    function drawDie3d(d) {
      var R = dieRadius(d), floorY = H - 216;
      var heightK = Math.max(0, Math.min(1, (floorY - d.y) / 340));
      ctx.save();
      ctx.translate(d.x, floorY + R * 0.62);
      ctx.scale(1, 0.30);
      var sh = ctx.createRadialGradient(0, 0, 0, 0, 0, R * (1.02 - heightK * 0.35));
      sh.addColorStop(0, 'rgba(0,0,0,' + (0.58 - heightK * 0.34) + ')');
      sh.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = sh;
      ctx.beginPath(); ctx.arc(0, 0, R * (1.02 - heightK * 0.35), 0, 7); ctx.fill();
      ctx.restore();
      var rv = d.geom.verts.map(function (v) { return dqRot(d.q, v); });
      var pv = rv.map(function (v) {
        var persp = 1 / (1 - v[2] * 0.16);
        return [d.x + v[0] * R * persp, d.y - v[1] * R * persp, v[2]];
      });
      var drawn = d.geom.faces.map(function (f) {
        var n = dqRot(d.q, f.normal), cen = dqRot(d.q, f.cen);
        return { f: f, n: n, depth: cen[2] };
      }).filter(function (x) { return x.n[2] > 0.02; })
        .sort(function (a, b) { return a.depth - b.depth; });
      drawn.forEach(function (x) {
        var pts = x.f.idx.map(function (j) { return pv[j]; });
        var diff = Math.max(0, DV.dot(x.n, LIGHT));
        var rim = Math.pow(1 - Math.abs(x.n[2]), 2);
        var base = [74, 42, 16], hi = [196, 128, 52], mix = 0.18 + diff * 0.82;
        var col = base.map(function (c, i) { return Math.round(c + (hi[i] - c) * mix); });
        var cx = 0, cy = 0;
        pts.forEach(function (pt) { cx += pt[0]; cy += pt[1]; });
        cx /= pts.length; cy /= pts.length;
        var g = ctx.createRadialGradient(cx - R * 0.25, cy - R * 0.3, R * 0.05, cx, cy, R * 1.15);
        g.addColorStop(0, 'rgb(' + Math.min(255, col[0] + 52) + ',' +
          Math.min(255, col[1] + 34) + ',' + (col[2] + 12) + ')');
        g.addColorStop(1, 'rgb(' + Math.max(0, col[0] - 26) + ',' +
          Math.max(0, col[1] - 16) + ',' + Math.max(0, col[2] - 6) + ')');
        ctx.beginPath();
        ctx.moveTo(pts[0][0], pts[0][1]);
        for (var i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
        ctx.closePath();
        ctx.fillStyle = g; ctx.fill();
        ctx.strokeStyle = 'rgba(244,201,93,' + (0.45 + rim * 0.5) + ')';
        ctx.lineWidth = Math.max(1, R * 0.022); ctx.lineJoin = 'round'; ctx.stroke();
        var up = dqRot(d.q, x.f.up);
        var ang = Math.atan2(-up[1], up[0]) + Math.PI / 2;
        var faceK = Math.max(0, x.n[2]);
        var label = x.f.label;
        var fs = R * (label.length >= 2 ? 0.30 : 0.38) * (0.45 + 0.55 * faceK);
        if (sides === 4 || sides === 6) fs *= 1.05;
        ctx.save();
        ctx.translate(cx, cy); ctx.rotate(ang);
        ctx.font = '900 ' + fs + 'px Georgia,serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.globalAlpha = 0.25 + 0.75 * faceK;
        ctx.lineWidth = fs * 0.14; ctx.strokeStyle = 'rgba(43,24,4,.85)';
        ctx.strokeText(label, 0, fs * 0.04);
        ctx.fillStyle = (sides === 20 && x.f.value === 20) ? '#ffd75e' : '#fff3d0';
        ctx.fillText(label, 0, fs * 0.04);
        if (label === '6' || label === '9') { // underline tells 6 from 9
          ctx.fillRect(-fs * 0.26, fs * 0.42, fs * 0.52, Math.max(2, fs * 0.07));
        }
        ctx.restore();
      });
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      var sg = ctx.createRadialGradient(d.x - R * 0.38, d.y - R * 0.48, 0,
                                        d.x - R * 0.38, d.y - R * 0.48, R * 0.75);
      sg.addColorStop(0, 'rgba(255,240,200,.30)');
      sg.addColorStop(1, 'rgba(255,240,200,0)');
      ctx.fillStyle = sg;
      ctx.beginPath(); ctx.arc(d.x, d.y, R, 0, 7); ctx.fill();
      ctx.restore();
    }
    function draw() {
      ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
      ctx.clearRect(0, 0, W, H);
      dice.forEach(drawDie3d);
      particles.forEach(function (pt) {
        ctx.save();
        ctx.globalAlpha = 1 - pt.life / pt.max;
        ctx.fillStyle = pt.color;
        ctx.shadowColor = pt.color; ctx.shadowBlur = 10;
        ctx.beginPath(); ctx.arc(pt.x, pt.y, pt.r, 0, 7); ctx.fill();
        ctx.restore();
      });
    }
    var last = performance.now();
    (function frame(now) {
      if (!back.isConnected) return;
      var dt = Math.min(0.033, (now - last) / 1000); last = now;
      step(dt, now); draw();
      requestAnimationFrame(frame);
    })(last);
    function stagePos(e) {
      var r = stage.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    }
    stage.addEventListener('pointerdown', function (e) {
      if (mode === 'fly' || mode === 'settle' || finished) return;
      if (e.target === throwBtn || e.target === closeBtn) return;
      var p = stagePos(e);
      var grabbed = dice.some(function (d) {
        return Math.hypot(p.x - d.x, p.y - d.y) <= dieRadius(d) * 1.5;
      });
      if (!grabbed) return;
      drag.on = true; drag.id = e.pointerId;
      drag.tx = p.x; drag.ty = p.y; drag.vx = drag.vy = 0;
      drag.samples = [{ x: p.x, y: p.y, t: performance.now() }];
      mode = 'drag';
      try { stage.setPointerCapture(e.pointerId); } catch (err) {}
      hintEl.style.opacity = 0;
      e.preventDefault();
    });
    stage.addEventListener('pointermove', function (e) {
      if (!drag.on || e.pointerId !== drag.id) return;
      var p = stagePos(e), now = performance.now();
      drag.tx = Math.max(40, Math.min(W - 40, p.x));
      drag.ty = Math.max(105, Math.min(H - 70, p.y));
      drag.samples.push({ x: p.x, y: p.y, t: now });
      drag.samples = drag.samples.filter(function (s) { return now - s.t < 110; });
      var a = drag.samples[0], b = drag.samples[drag.samples.length - 1];
      if (b.t > a.t) {
        drag.vx = (b.x - a.x) / (b.t - a.t) * 1000;
        drag.vy = (b.y - a.y) / (b.t - a.t) * 1000;
      }
      e.preventDefault();
    });
    function release(e) {
      if (!drag.on || e.pointerId !== drag.id) return;
      drag.on = false;
      // Recompute velocity at release: holding still before letting go
      // must not throw with the stale speed of an earlier movement.
      var p = stagePos(e), now = performance.now();
      drag.samples.push({ x: p.x, y: p.y, t: now });
      drag.samples = drag.samples.filter(function (sm) { return now - sm.t < 110; });
      var a = drag.samples[0], b = drag.samples[drag.samples.length - 1];
      if (b.t - a.t >= 30) {
        drag.vx = (b.x - a.x) / (b.t - a.t) * 1000;
        drag.vy = (b.y - a.y) / (b.t - a.t) * 1000;
      } else { drag.vx = 0; drag.vy = 0; }
      var speed = Math.hypot(drag.vx, drag.vy);
      if (speed > 260 || drag.vy < -180) {
        startThrow(drag.vx * 0.92, drag.vy * 1.02 - 160); // flick: keep finger velocity
      } else {
        mode = 'idle'; // weak release: settles back home, not consumed
        hintEl.style.opacity = 1;
      }
    }
    stage.addEventListener('pointerup', release);
    stage.addEventListener('pointercancel', release);
    throwBtn.addEventListener('click', function () {
      startThrow((Math.random() - 0.5) * 520, -1180 - Math.random() * 320);
    });
  }

  function rollRequested(req) {
    if (document.getElementById('diceOverlay')) return;
    var calc = diceCalc(req);
    var result = null;
    render();
    showDiceOverlay(req, calc, {
      onThrow: function () {
        // Mark rolled when the throw starts, so a double-throw (or a
        // realtime re-render mid-flight) cannot roll twice; closing
        // the overlay before throwing leaves the request unrolled.
        var key = 'dnd-rolled-' + roomCode, done = [];
        try { done = JSON.parse(localStorage.getItem(key) || '[]'); } catch (e) {}
        if (done.indexOf(req.at) >= 0) return null;
        done.push(req.at);
        localStorage.setItem(key, JSON.stringify(done.slice(-20)));
        result = 1 + Math.floor(Math.random() * req.die);
        return result;
      },
      onFinish: function (res, total, success) {
        roomRef.child('dice').push({
          pid: uid, die: req.die, result: res, modifier: calc.modifier,
          ability: calc.ability || null, proficient: !!calc.proficient,
          abilityMod: calc.ability ? calc.abilityMod : null,
          profBonus: calc.proficient ? calc.profBonus : null,
          dc: calc.dc != null ? calc.dc : null, total: total, success: success,
          skillEn: req.skillEn || null, skillKo: req.skillKo || null,
          requestAt: req.at, at: Date.now()
        });
      }
    });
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
      if (roomRef && uid) { roomRef.child('players/' + uid + '/online').set(false); roomRef.child('players/' + uid + '/lastSeen').set(Date.now()); }
      auth.signOut();
    };
  }


  // DM status: meta.dmStatus {state, pid, nick, since, detailEn, detailKo}
  // written by the master when available; otherwise derived from
  // meta.diceRequest / meta.turn / meta.status so older rooms still show
  // an accurate chip. States: waiting_input, waiting_dice, waiting_action,
  // processing, speaking (plus ended, display-only).
  var DM_STATES = ['waiting_input', 'waiting_dice', 'waiting_action', 'processing', 'speaking', 'ended'];
  var dmStatus = null;
  function statusSince(v) {
    var n = typeof v === 'number' ? v : Date.parse(v);
    return isFinite(n) && n > 0 ? n : null;
  }
  function deriveDmStatus() {
    var meta = state.meta || {};
    var ds = meta.dmStatus;
    if (ds && DM_STATES.indexOf(ds.state) >= 0) {
      return { state: ds.state, pid: ds.pid || null, nick: ds.nick || null,
        since: statusSince(ds.since), detailEn: ds.detailEn || '', detailKo: ds.detailKo || '' };
    }
    var req = meta.diceRequest;
    if (req && req.die) {
      var detail = { detailEn: req.reasonEn || '', detailKo: req.reasonKo || '' };
      var rolls = Object.keys(state.dice || {}).map(function (id) { return state.dice[id]; })
        .filter(function (d) { return d && d.requestAt === req.at; });
      if (req.pid && req.pid !== 'all') {
        var mine = rolls.filter(function (d) { return d.pid === req.pid; })[0];
        // Roll is in: Emma is processing it, not still waiting for dice.
        if (mine) return { state: 'processing', pid: req.pid, nick: null,
          since: statusSince(mine.at) || statusSince(req.at),
          detailEn: detail.detailEn, detailKo: detail.detailKo };
        return { state: 'waiting_dice', pid: req.pid, nick: null, since: statusSince(req.at),
          detailEn: detail.detailEn, detailKo: detail.detailKo };
      }
      // Request to everyone: name whoever has not rolled yet.
      var pending = Object.keys(state.players || {}).filter(function (pid) {
        var p = state.players[pid];
        return p && p.character && p.online &&
          !rolls.some(function (d) { return d.pid === pid; });
      });
      if (!pending.length && rolls.length) {
        var last = Math.max.apply(null, rolls.map(function (d) { return d.at || 0; }));
        return { state: 'processing', pid: null, nick: null, since: statusSince(last) || statusSince(req.at),
          detailEn: detail.detailEn, detailKo: detail.detailKo };
      }
      return { state: 'waiting_dice', pid: pending.length === 1 ? pending[0] : null,
        nick: pending.length > 1 ? pending.map(nameOf).join(', ') : null,
        since: statusSince(req.at), detailEn: detail.detailEn, detailKo: detail.detailKo };
    }
    var st = String(meta.status || '');
    if (st === 'processing' || st === 'thinking') return { state: 'processing', since: statusSince(meta.statusSince || meta.updatedAt) };
    if (st === 'speaking') return { state: 'speaking', since: statusSince(meta.statusSince || meta.updatedAt) };
    if (DM_STATES.indexOf(st) >= 0) return { state: st, pid: meta.turn || null, since: statusSince(meta.statusSince || meta.updatedAt) };
    if (st === 'ended' || st === 'stopped' || st === 'deleted') return { state: 'ended' };
    if (meta.turn) return { state: 'waiting_action', pid: meta.turn, since: statusSince(meta.turnSince) };
    return { state: 'waiting_input', since: null };
  }
  function dmStatusLabel(st) {
    var name = st.nick || (st.pid && st.pid !== 'all' ? nameOf(st.pid) : '');
    var base = t({ waiting_input: 'stWaitingInput', waiting_dice: 'stWaitingDice',
      waiting_action: 'stWaitingAction', processing: 'stThinking',
      speaking: 'stSpeaking', ended: 'stEnded' }[st.state] || 'stWaitingInput');
    return (st.state === 'waiting_dice' || st.state === 'waiting_action') && name && name !== '?'
      ? base + ' (' + name + ')' : base;
  }
  function dmElapsedText(st) {
    if (!st || !st.since || (st.state !== 'processing' && st.state !== 'speaking')) return '';
    var sec = Math.max(0, Math.floor((Date.now() - st.since) / 1000));
    if (sec < 60) return sec + (lang === 'ko' ? '초' : 's');
    return Math.floor(sec / 60) + (lang === 'ko' ? '분 ' : 'm ') +
      ('0' + (sec % 60)).slice(-2) + (lang === 'ko' ? '초' : 's');
  }
  function dmStatusHtml() {
    dmStatus = deriveDmStatus();
    return '<div class="dd-statuschip ' + dmStatus.state + '" role="status">' +
      '<i class="dd-statusdot"></i><span>' + esc(dmStatusLabel(dmStatus)) + '</span>' +
      '<span class="dd-statuselapsed" id="dmStatusElapsed">' + esc(dmElapsedText(dmStatus)) + '</span></div>';
  }
  // Tick only the elapsed text so typing/focus in the declare box survives.
  setInterval(function () {
    var el = document.getElementById('dmStatusElapsed');
    if (el && dmStatus) el.textContent = dmElapsedText(dmStatus);
  }, 1000);


  function validPhoto(pl) {
    return !!(pl && typeof pl.photo === 'string' && pl.photo.length <= 120000 &&
      /^data:image\/(jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(pl.photo));
  }
  // tappable=true only for the top summary avatar: tapping it changes the
  // photo, but there is no visible button. Change/delete buttons live in
  // Settings; other avatars are display-only.
  function avatarHtml(cls, tappable) {
    var m = me();
    var inner = validPhoto(m) ? '<img alt="" src="' + m.photo + '">' : '<span>📷</span>';
    if (tappable) {
      return '<label class="dd-avatar ' + (cls||'') + '" for="photoInput" aria-label="' + t('photoUpload') + '">' +
        inner + '</label>';
    }
    return '<span class="dd-avatar ' + (cls||'') + '">' + inner + '</span>';
  }
  function bindPhoto() {
    var f = document.getElementById('photoInput');
    if (!f) return;
    f.onchange = function () {
      var file = f.files && f.files[0]; if (!file) return;
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () {
        URL.revokeObjectURL(url);
        var side = Math.min(img.width, img.height);
        if (!side) { alert(t('photoFail')); return; }
        var c = document.createElement('canvas'); c.width = c.height = 200;
        c.getContext('2d').drawImage(img, (img.width-side)/2, (img.height-side)/2, side, side, 0, 0, 200, 200);
        var data = c.toDataURL('image/jpeg', 0.85);
        if (data.length > 120000) data = c.toDataURL('image/jpeg', 0.6);
        if (data.length > 120000) { alert(t('photoFail')); return; }
        roomRef.child('players/' + uid + '/photo').set(data);
      };
      img.onerror = function () { URL.revokeObjectURL(url); alert(t('photoFail')); };
      img.src = url;
    };
    var del = document.getElementById('photoDeleteBtn');
    if (del) del.onclick = function () {
      if (confirm(t('photoDeleteAsk'))) roomRef.child('players/' + uid + '/photo').remove();
    };
  }


  // Long DM lines are stored as several log entries: Firebase rules cap
  // log text at 300 chars, so the server chunks English and Korean at
  // ~290 chars (sentence/word boundary). Current chunks share a grp id,
  // order by seq, and step timestamps forward from the head (the head
  // shares the narration node's at). Legacy chunks written before grp
  // existed put the full Korean on the first chunk only and stamped
  // chunk i at base - i ms, which left the English tail as its own
  // message sorted BEFORE the Korean head. Merge both shapes back into
  // one entry: grp groups by seq; legacy chains are same kind (and same
  // pid/itemId/skillId for grant lines), timestamps stepping back
  // exactly 1ms per chunk, continuation chunks carrying no textKo, and
  // every chunk but the last a full chunk (the server only splits text
  // longer than 145 chars, so a short line never absorbs a neighbour).
  // The merged entry keeps the head's at/id; chunks join back with a
  // space (no space after a 290-char hard cut, which split mid-token).
  // A tail whose head is missing still shows on its own.
  function mergedLogEntries(log) {
    var entries = [];
    Object.keys(log || {}).forEach(function (id) {
      var l = log[id];
      if (!l || !(l.text || l.textKo)) return;
      entries.push({
        id: id, kind: l.kind || '', text: l.text || '',
        textKo: l.textKo || '', at: l.at || 0,
        pid: l.pid || '', itemId: l.itemId || '', skillId: l.skillId || '',
        grp: l.grp || '', seq: l.seq || 0
      });
    });
    function joinChunks(group) {
      var text = '', textKo = '';
      group.forEach(function (e, i) {
        if (e.text) {
          text += (text && group[i - 1].text.length < 290 ? ' ' : '') + e.text;
        }
        if (e.textKo) {
          textKo += (textKo && group[i - 1].textKo.length < 290 ? ' ' : '') + e.textKo;
        }
      });
      var head = group[0];
      return {
        id: head.id, kind: head.kind, text: text, textKo: textKo,
        at: head.at, ats: group.map(function (e) { return e.at; }),
        pid: head.pid, itemId: head.itemId, skillId: head.skillId
      };
    }
    var merged = [], byGrp = {}, legacy = [];
    entries.forEach(function (e) {
      if (e.grp) (byGrp[e.grp] = byGrp[e.grp] || []).push(e);
      else legacy.push(e);
    });
    Object.keys(byGrp).forEach(function (grp) {
      var group = byGrp[grp].sort(function (a, b) {
        return a.seq - b.seq || a.at - b.at;
      });
      merged.push(joinChunks(group));
    });
    var byAt = {};
    legacy.forEach(function (e) {
      (byAt[e.at] = byAt[e.at] || []).push(e);
    });
    var used = {};
    // Heads first (highest at): a head claims its tail chunks before a
    // tail can be rendered as a message of its own.
    legacy.sort(function (a, b) {
      return b.at - a.at || (a.id < b.id ? 1 : -1);
    });
    legacy.forEach(function (head) {
      if (used[head.id]) return;
      used[head.id] = true;
      var group = [head], prev = head, chunks = 1;
      while (prev.text.length >= 140) {
        var cands = byAt[head.at - chunks] || [], next = null;
        for (var i = 0; i < cands.length; i++) {
          var c = cands[i];
          if (!used[c.id] && !c.textKo && c.kind === head.kind &&
              c.pid === head.pid && c.itemId === head.itemId &&
              c.skillId === head.skillId) { next = c; break; }
        }
        if (!next) break;
        used[next.id] = true;
        group.push(next);
        prev = next;
        chunks++;
      }
      merged.push(joinChunks(group));
    });
    return merged;
  }

  // Chat feed: declarations + Emma narration + dice + system log, one
  // chronological stream. Narration node dedupes against its log copy
  // (same at); shown only in the Log tab.
  function chatItems() {
    var items = [];
    Object.keys(state.declarations || {}).forEach(function (id) {
      var d = state.declarations[id];
      if (d && d.text) items.push({ kind: 'msg', pid: d.pid, text: d.text, at: d.at || 0, id: 'd' + id });
    });
    Object.keys(state.dice || {}).forEach(function (id) {
      var d = state.dice[id];
      if (d && d.die) items.push({ kind: 'dice', pid: d.pid, dice: d, at: d.at || 0, id: 'r' + id });
    });
    var narrAt = {};
    mergedLogEntries(state.log).forEach(function (l) {
      if (l.kind === 'narration') {
        // Every chunk's at dedupes the narration node: its at matches
        // the head chunk, or the next chunk when the log mirror was
        // stamped 1ms after the narration node.
        l.ats.forEach(function (at) { narrAt[at] = true; });
        items.push({ kind: 'emma', en: l.text, ko: l.textKo, at: l.at, id: 'l' + l.id });
      } else {
        items.push({ kind: 'sys', text: lang === 'ko' ? (l.textKo || l.text) : (l.text || l.textKo), at: l.at, id: 'l' + l.id });
      }
    });
    var n = state.narration;
    if (n && (n.en || n.ko || n.text) && !narrAt[n.at]) {
      items.push({ kind: 'emma', en: n.en || n.text || '', ko: n.ko || '', at: n.at || 0, id: 'narr' });
    }
    items.sort(function (a, b) { return a.at - b.at || (a.id < b.id ? -1 : 1); });
    return items;
  }
  function chatTime(at) {
    if (!at) return '';
    var d = new Date(at);
    return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2);
  }
  function diceBubbleHtml(d) {
    var total = d.total != null ? d.total : d.result + (d.modifier || 0);
    var skill = lang === 'ko' ? (d.skillKo || d.skillEn) : (d.skillEn || d.skillKo);
    var line = '<div class="dd-dice-total-line">' + t('total') + ' <b>' + total + '</b>';
    if (d.dc != null && d.success != null) {
      line += ' <span class="' + (d.success ? 'ok' : 'bad') + '">' +
        (d.success ? '✅ ' + t('success') : '❌ ' + t('fail')) + '</span>';
    }
    if (d.die === 20 && d.result === 20) line += ' ✨ ' + t('crit');
    if (d.die === 20 && d.result === 1) line += ' 💀 ' + t('fumble');
    line += '</div>';
    return (skill ? '<div class="dd-chat-skill">' + esc(skill) + '</div>' : '') + line +
      diceSectionsHtml({ die: d.die, dc: d.dc != null ? d.dc : null,
        ability: d.ability, modifier: d.modifier || 0, proficient: d.proficient,
        abilityMod: d.abilityMod != null ? d.abilityMod : null,
        profBonus: d.profBonus != null ? d.profBonus : null,
        result: d.result });
  }
  function chatAvatarHtml(it) {
    if (it.kind === 'emma') return '<span class="dd-chat-ava dm">🧙</span>';
    var p = (state.players || {})[it.pid];
    if (validPhoto(p)) {
      return '<span class="dd-chat-ava"><img alt="" src="' + p.photo + '"></span>';
    }
    return '<span class="dd-chat-ava">👤</span>';
  }
  function chatItemHtml(it, showDate, prevAt) {
    var html = '';
    if (showDate && it.at) {
      var day = new Date(it.at).toDateString();
      if (!prevAt || new Date(prevAt).toDateString() !== day) {
        html += '<div class="dd-chat-date">' + esc(new Date(it.at).toLocaleDateString(
          lang === 'ko' ? 'ko-KR' : 'en-CA', { month: 'short', day: 'numeric', weekday: 'short' })) + '</div>';
      }
    }
    if (it.kind === 'sys') {
      return html + '<div class="dd-chat-sys">' + esc(it.text) +
        ' <span class="dd-chat-time">' + chatTime(it.at) + '</span></div>';
    }
    // Dice results are a centered notice, whoever rolled them.
    if (it.kind === 'dice') {
      var d = it.dice || {};
      var cls = d.success === true ? ' ok' : d.success === false ? ' fail' : '';
      return html + '<div class="dd-chat-dice' + cls + '">' +
        '<div class="dd-dice-who">' + esc(nameOf(it.pid)) +
        ' <span class="dd-chat-time">' + chatTime(it.at) + '</span></div>' +
        diceBubbleHtml(d) + '</div>';
    }
    // Group-chat layout: DM and other players on the left, my own
    // messages on the right; avatar + nickname above the bubble.
    var mine = it.pid && it.pid === uid;
    var name = it.kind === 'emma' ? t('narration') : esc(nameOf(it.pid));
    var body = it.kind === 'emma' ? biHtml(it.en, it.ko) : msgTextHtml(it, mine);
    return html + '<div class="dd-chat-row' + (mine ? ' mine' : '') + '">' +
      '<div class="dd-chat-col">' +
      '<div class="dd-chat-head">' + chatAvatarHtml(it) +
      '<span class="dd-chat-name">' + name + '</span></div>' +
      '<div class="dd-bubblewrap"><div class="dd-bubble">' + body + '</div>' +
      '<span class="dd-chat-time">' + chatTime(it.at) + '</span></div>' +
      '</div></div>';
  }
  function chatFeedHtml(items, showDate) {
    if (!items.length) return '<p class="dd-empty">' + t('chatEmpty') + '</p>';
    return items.map(function (it, i) {
      return chatItemHtml(it, showDate, i ? items[i - 1].at : 0);
    }).join('');
  }

  function levelUpPanelHtml(ch) {
    var lvl = levelOf(ch), to = lvl + 1;
    var html = '<div class="dd-levelup"><h3>⬆️ ' + t('level') + ' ' + lvl + ' → ' + to + '</h3>' +
      '<p>❤️ ' + t('hp') + ' +' + hpGainFor(ch) + '</p>';
    if (ASI_LEVELS.indexOf(to) >= 0) {
      html += '<p>' + t('asiOrFeat') + '</p><div class="dd-label">' + t('asiPick') +
        ' (' + asiPicks.length + '/2)</div><div class="dd-choices">' +
        ABILITIES.map(function (ab) {
          var v = (ch.abilities || {})[ab] || 10;
          var picked = asiPicks.filter(function (x) { return x === ab; }).length;
          return '<button class="dd-choice' + (picked ? ' sel' : '') + '" data-asi="' + ab + '"' +
            (v + picked >= 20 ? ' disabled' : '') + '>' + t(ab) + ' ' + v +
            (picked ? ' +' + picked : '') + '</button>';
        }).join('') + '</div><div class="dd-label">🌟 ' + t('feats') + '</div>' +
        FEATS.filter(function (f) {
          return !(ch.feats || []).some(function (x) { return x.id === f.id; });
        }).map(function (f) {
          return '<button class="dd-featpick' + (featPick === f.id ? ' sel' : '') +
            '" data-feat="' + f.id + '"><b>' + f.icon + ' ' +
            esc(lang === 'ko' ? f.nameKo : f.nameEn) + '</b><span>' +
            esc(lang === 'ko' ? f.descKo : f.descEn) + '</span></button>';
        }).join('');
    }
    var ready = ASI_LEVELS.indexOf(to) < 0 || asiPicks.length === 2 || !!featPick;
    html += '<button class="dd-btn" id="levelUpConfirm"' + (ready ? '' : ' disabled') + '>✅ ' +
      t('levelUpConfirm') + '</button>' +
      '<button class="dd-btn ghost" id="levelUpCancel" style="margin-top:8px">' + t('cancel') + '</button></div>';
    return html;
  }
  function applyLevelUp() {
    var ch = me().character, to = levelOf(ch) + 1;
    var gain = hpGainFor(ch);
    var abilities = Object.assign({}, ch.abilities || {});
    var feats = (ch.feats || []).slice();
    if (featPick) {
      var f = featById(featPick);
      if (f) {
        feats.push({ id: f.id, nameEn: f.nameEn, nameKo: f.nameKo,
          descEn: f.descEn, descKo: f.descKo, level: to });
        if (f.ability) abilities[f.ability] = Math.min(20, (abilities[f.ability] || 10) + 1);
        if (f.tough) gain += 2 * to;
      }
    } else {
      asiPicks.forEach(function (ab) {
        abilities[ab] = Math.min(20, (abilities[ab] || 10) + 1);
      });
    }
    var update = { level: to, abilities: abilities, feats: feats,
      maxHp: (ch.maxHp || 10) + gain, hp: Math.min((ch.maxHp || 10) + gain, (ch.hp || 0) + gain) };
    if (Number(ch.milestoneLevel) <= to) update.milestoneLevel = null;
    levelUpOpen = false; asiPicks = []; featPick = null;
    roomRef.child('players/' + uid + '/character').update(update);
    roomRef.child('log').push({ text: '⬆️ ' + ch.name + ' → ' + t('level') + ' ' + to, at: Date.now() });
  }
  function renderGame() {
    var m = me(), ch = demoHigh ? demoCharacter(m.character) : m.character, meta = state.meta || {};
    var prev = document.getElementById('declareInput');
    var prevVal = prev ? prev.value : '';
    var prevFocus = !!(prev && document.activeElement === prev);
    function scrollState(id) {
      var el = document.getElementById(id);
      if (!el) return null;
      return { top: el.scrollTop,
        nearBottom: el.scrollHeight - el.scrollTop - el.clientHeight < 60 };
    }
    var prevPage = scrollState('tabPage');
    var cond = (ch.conditions || []).join(', ');
    var sLvl = levelOf(ch), sXp = xpOf(ch);
    var sNextXp = sLvl < 20 ? XP_TABLE[sLvl] : null;
    var sXpPct = sNextXp ? Math.max(0, Math.min(100, Math.round(
      (sXp - XP_TABLE[sLvl-1]) / (sNextXp - XP_TABLE[sLvl-1]) * 100))) : 100;
    var html = '<div class="dd-game">';
    // Top: character summary + status summary (always visible, incl. XP)
    html += '<div class="dd-summary">' + avatarHtml('', true) +
      '<div class="dd-summary-main"><div class="dd-summary-name"><b>' + esc(ch.name) + '</b>' +
      '<span>' + t(ch.race) + ' ' + t(ch.class) + ' · ' + t('level') + ' ' + ch.level + '</span></div>' +
      '<div class="dd-summary-hp"><span>' + t('hp') + ' ' + ch.hp + '/' + ch.maxHp + '</span>' + hpBar(ch.hp, ch.maxHp) +
      '<span>' + t('ac') + ' ' + ch.ac + '</span></div>' +
      '<div class="dd-xp"><span>⭐ XP ' + sXp + (sNextXp ? ' / ' + sNextXp : ' · MAX') +
      (canLevelUp(ch) ? ' ⬆️' : '') + '</span>' +
      '<div class="dd-xpbar"><i style="width:' + sXpPct + '%"></i></div></div>' +
      (cond ? '<div class="dd-summary-cond">' + t('conditions') + ': ' + esc(cond) + '</div>' : '') +
      '</div></div>' + dmStatusHtml() +
      (demoHigh ? '<div class="dd-demobar">🧪 ' + t('demoBanner') +
        '<button id="demoOffBtn">' + t('demoOff') + '</button></div>' : '');
    // Tab content (scrolls internally; page itself does not). On the
    // character tab the icon-only segment (Stats/Equipment/Inventory/
    // Skills/Feats, no labels) stays fixed at the top and only the
    // content below it scrolls.
    if (tab === 'character') {
      html += '<div class="dd-charpage"><div class="dd-segment">' +
        [['stats','📊',t('stats')],['equipment','🛡️',t('equipment')],
         ['inventory','🎒',t('inventory')],['skills','✨',t('skills')],
         ['feats','🌟',t('feats')]].map(function (x) {
          return '<button class="dd-seg' + (charSeg === x[0] ? ' sel' : '') +
            '" data-seg="' + x[0] + '" aria-label="' + esc(x[2]) +
            '" title="' + esc(x[2]) + '">' + x[1] + '</button>';
        }).join('') + '</div><div class="dd-charscroll" id="tabPage">';
      if (charSeg === 'equipment') {
        html += equipmentHtml(ch);
      } else if (charSeg === 'inventory') {
        html += inventoryHtml(ch);
      } else if (charSeg === 'skills') {
        html += '<div class="dd-card">' + skillsHtml(ch) + '</div>';
      } else if (charSeg === 'feats') {
        var myFeats = ch.feats || [];
        html += '<div class="dd-card">' +
          '<h3>🌟 ' + t('feats') + '</h3>' +
          (myFeats.length ? myFeats.map(function (f) {
            var def = featById(f.id) || f;
            return '<div class="dd-feat"><b>' + (def.icon || '🌟') + ' ' +
              esc(lang === 'ko' ? (def.nameKo || def.nameEn) : (def.nameEn || def.nameKo)) +
              '</b><span>' + esc(lang === 'ko' ? (def.descKo || def.descEn || '') : (def.descEn || def.descKo || '')) + '</span></div>';
          }).join('') : '<p class="dd-empty">' + t('noFeats') + '</p>') + '</div>';
      } else {
        var lvl = levelOf(ch);
        html += '<div class="dd-card dd-char">' +
          '<div class="dd-stats">' + ABILITIES.map(function (ab) {
            var v = (ch.abilities || {})[ab] || 10;
            var mod = Math.floor((v - 10) / 2);
            return '<div class="dd-stat"><b>' + v + '</b><span>' + t(ab) + ' (' +
              (mod >= 0 ? '+' : '') + mod + ')</span></div>';
          }).join('') + '</div>';
        if (canLevelUp(ch) && !levelUpOpen) {
          html += '<button class="dd-btn dd-levelup-btn" id="levelUpBtn">⬆️ ' +
            t('levelUp') + ' → ' + t('level') + ' ' + (lvl + 1) + '</button>';
        }
        if (levelUpOpen && canLevelUp(ch)) html += levelUpPanelHtml(ch);
        html += '</div>';
      }
    } else if (tab === 'log') {
      html += '<div class="dd-tabpage" id="tabPage"><div class="dd-chatfeed full" id="logFeed">' +
        chatFeedHtml(chatItems(), true) + '</div>';
    } else {
      html += '<div class="dd-tabpage" id="tabPage"><div class="dd-card"><h3>' + t('settings') + '</h3>' +
        '<div class="dd-label">' + t('language') + '</div>' +
        '<div class="dd-choices"><button class="dd-choice' + (lang === 'ko' ? ' sel' : '') + '" id="langKo">🇰🇷 한글</button>' +
        '<button class="dd-choice' + (lang === 'en' ? ' sel' : '') + '" id="langEn">🇨🇦 English</button></div>' +
        '<div class="dd-label">' + t('photo') + '</div>' +
        '<label class="dd-btn ghost dd-photo-btn" for="photoInput">📷 ' +
          t(validPhoto(m) ? 'photoChange' : 'photoUpload') + '</label>' +
        (validPhoto(m) ? '<button class="dd-btn ghost dd-photo-btn" id="photoDeleteBtn">🗑️ ' + t('photoDelete') + '</button>' : '') +
        '<div class="dd-label">📖 ' + t('rulebook') + '</div>' +
        '<button class="dd-btn ghost dd-photo-btn" id="rulebookBtn">' + (rulebookOpen ? '▲ ' : '▼ ') + t('rulebook') + '</button>' +
        (rulebookOpen ? rulebookHtml(ch) : '') +
        '<div class="dd-label">🧪 ' + t('demo') + '</div>' +
        '<button class="dd-btn ghost dd-photo-btn" id="demoToggleBtn">' +
          (demoHigh ? '⏹️ ' + t('demoOff') : '🧪 ' + t('demoOn')) + '</button>' +
        '<div class="dd-charline">' + t('account') + ': ' + esc(accountId) + '</div>' +
        '<button class="dd-btn ghost" id="leaveBtn" style="margin-top:14px">' + t('leave') + '</button></div>';
    }
    html += (tab === 'character' ? '</div></div>' : '</div>');
    // Dice roll bar only when Emma requests a roll
    var req = pendingDiceRequest();
    if (req) {
      html += '<div class="dd-rollbar"><div class="dd-roll-reason">' +
        biHtml(req.reasonEn || t('rollNow'), req.reasonKo || '') +
        diceMetaHtml(req, diceCalc(req)) + '</div>' +
        '<button class="dd-rollbtn" id="rollBtn">🎲 d' + req.die + ' ' + t('roll') + '</button></div>';
    }
    // Bottom chat input fixed above the tab bar. No recent-message feed
    // here: history lives only in the Log tab; a sent message shows as a
    // fading toast instead. Input locks until the DM replies / my turn.
    var lock = sendLock();
    var lockPh = lock ? (lock.reason === 'notYourTurn'
      ? '⏳ ' + (lock.name && lock.name !== '?' ? lock.name + ' ' : '') + t('notYourTurn')
      : '⏳ ' + t('waitReply')) : t('declarePh');
    html += gatherHtml();
    html += '<div class="dd-declare"><div class="dd-row">' +
      '<input class="dd-input" id="declareInput" maxlength="300" placeholder="' + esc(lockPh) + '"' +
      (lock ? ' disabled' : '') + '>' +
      '<button id="sendBtn"' + (lock ? ' disabled' : '') + '>' + t('send') + '</button></div></div>';
    html += '<nav class="dd-tabbar">' +
      [['character','🧑',t('sheet')],['log','💬',t('logTab')],['settings','⚙️',t('settings')]].map(function (x) {
        return '<button class="dd-tab' + (tab === x[0] ? ' sel' : '') + '" data-tab="' + x[0] + '">' +
          '<span class="dd-tabicon">' + x[1] + '</span><span>' + x[2] + '</span></button>';
      }).join('') + '</nav>';
    html += '<input type="file" id="photoInput" accept="image/*" style="display:none">';
    html += '</div>';
    app.innerHTML = html;
    var input = document.getElementById('declareInput');
    if (prevVal) input.value = prevVal;
    if (prevFocus) input.focus();
    var page = document.getElementById('tabPage');
    if (page && tab === 'log') {
      page.scrollTop = (lastTab !== 'log' || !prevPage || prevPage.nearBottom)
        ? page.scrollHeight : prevPage.top;
    } else if (page && prevPage && tab !== 'log') {
      page.scrollTop = prevPage.top;
    }
    document.getElementById('sendBtn').onclick = sendDeclaration;
    input.onkeydown = function (e) { if (e.key === 'Enter') sendDeclaration(); };
    var rollBtn = document.getElementById('rollBtn');
    if (rollBtn) rollBtn.onclick = function () { rollRequested(req); };
    var luBtn = document.getElementById('levelUpBtn');
    if (luBtn) luBtn.onclick = function () { levelUpOpen = true; asiPicks = []; featPick = null; renderGame(); };
    var luOk = document.getElementById('levelUpConfirm');
    if (luOk) luOk.onclick = applyLevelUp;
    var luNo = document.getElementById('levelUpCancel');
    if (luNo) luNo.onclick = function () { levelUpOpen = false; renderGame(); };
    app.querySelectorAll('[data-asi]').forEach(function (b) {
      b.onclick = function () {
        featPick = null;
        var ab = b.getAttribute('data-asi');
        if (asiPicks.length < 2) asiPicks.push(ab);
        else asiPicks = [ab];
        renderGame();
      };
    });
    app.querySelectorAll('[data-feat]').forEach(function (b) {
      b.onclick = function () {
        featPick = b.getAttribute('data-feat'); asiPicks = []; renderGame();
      };
    });
    var rbBtn = document.getElementById('rulebookBtn');
    if (rbBtn) rbBtn.onclick = function () { rulebookOpen = !rulebookOpen; renderGame(); };
    var leaveBtn = document.getElementById('leaveBtn');
    if (leaveBtn) leaveBtn.onclick = showLeaveConfirm;
    app.querySelectorAll('[data-tab]').forEach(function (b) {
      b.onclick = function () {
        tab = b.getAttribute('data-tab');
        if (tab === 'log') {
          var toast = document.getElementById('sentToast');
          if (toast) toast.remove();
        }
        renderGame();
      };
    });
    app.querySelectorAll('[data-seg]').forEach(function (b) {
      b.onclick = function () {
        charSeg = b.getAttribute('data-seg'); renderGame();
        var sc = document.getElementById('tabPage');
        if (sc) sc.scrollTop = 0;
      };
    });
    function setDemo(on) {
      demoHigh = on;
      try { localStorage.setItem('dnd-demo-high', on ? '1' : '0'); } catch (e) {}
      if (on) tab = 'character';
      renderGame();
    }
    var demoBtn = document.getElementById('demoToggleBtn');
    if (demoBtn) demoBtn.onclick = function () { setDemo(!demoHigh); };
    var demoOff = document.getElementById('demoOffBtn');
    if (demoOff) demoOff.onclick = function () { setDemo(false); };
    var lk = document.getElementById('langKo'), le = document.getElementById('langEn');
    if (lk) lk.onclick = function () { lang = 'ko'; localStorage.setItem('dnd-lang', lang); render(); };
    if (le) le.onclick = function () { lang = 'en'; localStorage.setItem('dnd-lang', lang); render(); };
    bindPhoto();
    lastTab = tab;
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

  // Free-exploration gathering window (meta.dmGather, written by the
  // master server): the first declaration opens a 10-second countdown
  // and everyone may declare inside it; the DM then answers the whole
  // batch once. Combat / turn play never sets this — replies there are
  // immediate and the normal send lock applies.
  function gatherWindow() {
    var g = (state.meta || {}).dmGather;
    if (!g || !g.endsAt) return null;
    var remain = g.endsAt - Date.now();
    if (remain <= 0 || remain > 10500) return null;
    return { startedAt: g.startedAt || (g.endsAt - 10000), endsAt: g.endsAt, remain: remain };
  }
  function declaredInGather(g) {
    var mine = false;
    Object.keys(state.declarations || {}).forEach(function (id) {
      var d = state.declarations[id];
      if (d && d.pid === uid && (d.at || 0) >= g.startedAt) mine = true;
    });
    return mine;
  }
  function gatherHtml() {
    var g = gatherWindow();
    if (!g) return '';
    var secs = Math.ceil(g.remain / 1000);
    var frac = Math.max(0, Math.min(1, g.remain / 10000));
    var circ = 2 * Math.PI * 19;
    var sent = declaredInGather(g);
    return '<div class="dd-gather" role="status" aria-label="' + esc(t('gather')) + ' ' + secs + 's">' +
      '<svg width="44" height="44" viewBox="0 0 44 44" aria-hidden="true">' +
      '<circle cx="22" cy="22" r="19" fill="none" stroke="rgba(255,255,255,.18)" stroke-width="4"/>' +
      '<circle id="gatherRing" cx="22" cy="22" r="19" fill="none" stroke="#e8b64c" stroke-width="4" stroke-linecap="round" ' +
      'stroke-dasharray="' + circ + '" stroke-dashoffset="' + (circ * (1 - frac)) + '" transform="rotate(-90 22 22)"/>' +
      '<text id="gatherSecs" x="22" y="27" text-anchor="middle" font-size="15" font-weight="900" fill="#fff">' + secs + '</text></svg>' +
      '<div class="dd-gather-txt"><b>' + esc(sent ? t('gatherSent') : t('gather')) + '</b>' +
      '<span>' + esc(t('gatherSub')) + '</span></div></div>';
  }
  // Tick the countdown ring in place (no full re-render, so typing is
  // never disturbed); when it expires, re-render once to relock input.
  setInterval(function () {
    var ring = document.getElementById('gatherRing');
    if (!ring) return;
    var g = gatherWindow();
    if (!g) { render(); return; }
    var circ = 2 * Math.PI * 19;
    ring.style.strokeDashoffset = String(circ * (1 - Math.max(0, Math.min(1, g.remain / 10000))));
    var secsEl = document.getElementById('gatherSecs');
    if (secsEl) secsEl.textContent = String(Math.ceil(g.remain / 1000));
  }, 200);

  // Send lock: one declaration at a time. After sending, input stays
  // locked until the DM replies (narration after my declaration); when a
  // turn is set, only that player may send. During a gathering window
  // everyone may declare once, turn or not.
  function sendLock() {
    var g = gatherWindow();
    if (g) return declaredInGather(g) ? { reason: 'waitReply' } : null;
    var meta = state.meta || {};
    var st = deriveDmStatus();
    var turnPid = meta.turn || (st.state === 'waiting_action' ? st.pid : null);
    var myLast = 0, dmLast = 0;
    Object.keys(state.declarations || {}).forEach(function (id) {
      var d = state.declarations[id];
      if (d && d.pid === uid) myLast = Math.max(myLast, d.at || 0);
    });
    Object.keys(state.log || {}).forEach(function (id) {
      var l = state.log[id];
      if (l && l.kind === 'narration') dmLast = Math.max(dmLast, l.at || 0);
    });
    if (state.narration) dmLast = Math.max(dmLast, state.narration.at || 0);
    var pendingMine = myLast > dmLast;
    if (pendingMine && !(st.state === 'waiting_input' && st.since && st.since > myLast)) {
      return { reason: 'waitReply' };
    }
    if (st.state === 'processing' || st.state === 'speaking') return { reason: 'waitReply' };
    if (turnPid && turnPid !== uid) return { reason: 'notYourTurn', name: nameOf(turnPid) };
    if (st.state === 'waiting_dice' && st.pid && st.pid !== uid) {
      return { reason: 'notYourTurn', name: nameOf(st.pid) };
    }
    return null;
  }
  // Own-message feedback: the sent text floats up above the input and
  // fades out, so sending is visible even though the feed lives in Log.
  // In the Log tab the message itself is already visible in the feed,
  // so no toast there.
  function showSentToast(text) {
    var old = document.getElementById('sentToast');
    if (old) old.remove();
    if (tab === 'log') return;
    var el = document.createElement('div');
    el.id = 'sentToast';
    el.className = 'dd-sent-toast';
    el.innerHTML = '<span class="dd-sent-check">✓</span> ' + esc(text);
    document.body.appendChild(el);
    requestAnimationFrame(function () { el.classList.add('show'); });
    setTimeout(function () { el.classList.add('fade'); }, 1600);
    setTimeout(function () { if (el.parentNode) el.remove(); }, 2800);
  }
  function sendDeclaration() {
    var input = document.getElementById('declareInput');
    var text = input.value.trim();
    if (!text || sendLock()) return;
    input.value = '';
    showSentToast(text);
    roomRef.child('declarations').push({ pid: uid, text: text, at: Date.now() })
      .then(function () { invokeSpaceAction('dmautorespond', { code: roomCode }); });
  }
  function render() {
    if (!uid) return renderHome();
    if (kicked) return renderKicked();
    if (!joined) return;
    var m = me();
    if (!m || !m.character) return renderCreate();
    renderGame();
  }

  auth.onAuthStateChanged(function (user) {
    if (!user || user.isAnonymous) {
      uid = null; joined = false; kicked = false;
      if (user && user.isAnonymous) auth.signOut();
      renderHome();
      return;
    }
    uid = user.uid;
    accountId = (user.email || '').split('@')[0];
    kicked = false; joined = false;
    enterRoom();
  });
})();
