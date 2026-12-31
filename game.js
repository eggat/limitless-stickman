'use strict';
(() => {
  const $ = s => document.querySelector(s);
  const canvas = $('#arena'), ctx = canvas.getContext('2d');
  const colors = { red: '#df4968', blue: '#168dbb', purple: '#8850d5', mint: '#19816b' };
  const defaults = { shake: true, particles: true, dummies: true, enemyAttack: true, sound: false, volume: 40, controlMode: 'auto' };
  let settings = { ...defaults };
  try { settings = { ...defaults, ...JSON.parse(localStorage.getItem('limitless-settings') || '{}') }; } catch (_) {}
  if (!['auto', 'mobile', 'desktop'].includes(settings.controlMode)) settings.controlMode = 'auto';
  let training = { hp: 1000, count: 6, enemyAttack: false, freeCooldown: false };
  try { training = { ...training, ...JSON.parse(localStorage.getItem('limitless-training') || '{}') }; } catch (_) {}
  training.hp = Math.max(1, Math.min(1000000000, Math.floor(Number(training.hp) || 1000)));
  training.count = Math.max(1, Math.min(16, Math.floor(Number(training.count) || 6)));
  const keys = new Set();
  const touchHolds = new Map();
  const joystick = { pointerId: null, x: 0, y: 0, upLatched: false };
  const state = { mode: 'home', time: 0, width: 1280, height: 720, camera: 0, shake: 0,
    player: null, enemies: [], particles: [], projectiles: [], rings: [], texts: [], slashes: [],
    red: { active: 0, cd: 0 }, blue: { active: 0, cd: 0 }, ultimateCd: 0, ultimate: null,
    kills: 0, elapsed: 0, attackCd: 0, shootCd: 0, hintTime: 0, mouseRight: false, cleared: false,
    session: 'stage', aim: { x: 700, y: 490 }, scenery: [], debris: [], scars: [], destroyed: 0,
    storm: 0, aftermath: 0, flash: 0, projectileId: 0, redResidues: [], groundFusions: [], repulsionWaves: [], lastGroundBlast: null,
    touchAttacking: false, touchBlocking: false, impacts: [] };
  const FLOOR = 552, END = 3300, WORLD = 3550;
  const GRAVITY_RADIUS = 660, GRAVITY_DURATION = 7;
  const RED_BLAST_RADIUS = 480, GROUND_FUSION_TOLERANCE = 190, GROUND_BLAST_RADIUS = 700;
  const SELF_BLAST_DAMAGE = 100, SAME_ORIGIN_REDUCTION = .8;
  let dpr = 1, last = performance.now(), toastTimer, priorFocus, modalReturn = 'home', touchMode = false, viewHeight = innerHeight, viewScale = 1, viewOffsetY = 0;
  let audioCtx, orientationBlocked = false, orientationRequestPending = false;

  function syncOrientation() {
    const blocked = touchMode && innerHeight > innerWidth && state.mode !== 'home';
    if (blocked !== orientationBlocked) clearInput();
    orientationBlocked = blocked;
    $('#rotate-screen').classList.toggle('hidden', !blocked);
    $('#game').inert = blocked;
    $('#modal').inert = blocked;
  }
  async function requestLandscape() {
    if (!touchMode || orientationRequestPending) return;
    orientationRequestPending = true;
    try {
      if (!document.fullscreenElement && document.documentElement?.requestFullscreen) {
        try { await document.documentElement.requestFullscreen(); } catch (_) {}
      }
      try { await window.screen?.orientation?.lock?.('landscape'); } catch (_) {}
    } finally {
      orientationRequestPending = false;
      resize();
    }
  }

  function resize() {
    const previousMode = touchMode;
    const coarsePointer = window.matchMedia?.('(pointer: coarse)')?.matches;
    const detectedTouch = typeof coarsePointer === 'boolean' ? coarsePointer : (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0) || innerWidth <= 900;
    touchMode = settings.controlMode === 'mobile' || (settings.controlMode === 'auto' && !!detectedTouch);
    if (joystick.pointerId !== null) resetJoystick();
    viewHeight = innerHeight;
    viewScale = Math.max(viewHeight / 720, touchMode ? .6 : 0);
    viewOffsetY = touchMode ? innerHeight * .74 - FLOOR * viewScale : 0;
    if (previousMode !== touchMode) clearInput();
    $('#game').classList.toggle('touch-mode', touchMode);
    $('#touch-controls').classList.toggle('hidden', !touchMode);
    $('#menu-control-hint').innerHTML = touchMode ? '<span>手機橫屏 · 左下搖桿，上推跳、下推蹲</span><span>右下普攻／格擋 · 1、2、3 技能</span>' : '<span>W A S D 移動／跳躍／蹲下 · 1 / 2 / 3 技能</span><span>左鍵普攻 · 右鍵格擋／投射</span>';
    canvas.style.height = `${viewHeight}px`;
    dpr = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(innerWidth * dpr); canvas.height = Math.round(viewHeight * dpr);
    state.width = innerWidth / viewScale;
    syncOrientation();
  }
  addEventListener('resize', resize);
  document.addEventListener('fullscreenchange', resize);
  window.screen?.orientation?.addEventListener?.('change', resize);
  resize();
  function saveSettings() { try { localStorage.setItem('limitless-settings', JSON.stringify(settings)); } catch (_) {} }
  function toast(message) {
    clearTimeout(toastTimer); $('#toast').textContent = message; $('#toast').classList.remove('hidden');
    toastTimer = setTimeout(() => $('#toast').classList.add('hidden'), 2400);
  }
  function sfx(kind) {
    if (!settings.sound) return;
    try {
      audioCtx ||= new (window.AudioContext || window.webkitAudioContext)();
      if (audioCtx.state === 'suspended') audioCtx.resume();
      const length = kind === 'ultimate' ? .65 : .13;
      const buffer = audioCtx.createBuffer(1, Math.ceil(audioCtx.sampleRate * length), audioCtx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / data.length, 2.5);
      const source = audioCtx.createBufferSource(), gain = audioCtx.createGain(), filter = audioCtx.createBiquadFilter();
      source.buffer = buffer; filter.type = 'lowpass'; filter.frequency.value = kind === 'block' ? 2600 : kind === 'ultimate' ? 450 : 1000;
      gain.gain.value = settings.volume / 100 * .4;
      source.connect(filter); filter.connect(gain); gain.connect(audioCtx.destination); source.start();
    } catch (_) {}
  }
  function openModal(html, returnTo = state.mode) {
    priorFocus = document.activeElement;
    modalReturn = returnTo;
    $('#modal-content').innerHTML = html;
    $('#modal').classList.remove('hidden');
    if (state.mode === 'play') state.mode = 'pause';
    clearInput(); $('#close-modal').focus();
  }
  function closeModal() {
    $('#modal').classList.add('hidden');
    if (modalReturn === 'play' && !['dead', 'win'].includes(state.mode)) state.mode = 'play';
    priorFocus?.focus({ preventScroll: true });
  }
  function heading(eyebrow, title, desc) {
    return `<div class="modal-eyebrow">${eyebrow}</div><h2 id="modal-title">${title}</h2><p class="subtitle">${desc}</p>`;
  }
  function showPanel(panel) {
    const origin = state.mode === 'pause' ? modalReturn : state.mode;
    if (panel === 'levels') {
      openModal(heading('CHAPTER SELECT', '關卡選擇', '每一次試煉，都是掌握術式的開始。') +
        `<button class="select-card" id="select-level"><span class="big-num">01</span><div><strong>初始之地</strong><p>單一平地 · 4 個假人 · 可摧毀的背景佈景<br>到達終點即可完成試煉。</p></div><span class="badge">已選擇 ✓</span></button><div class="select-card locked-card"><span class="big-num">02</span><div><strong>下一段旅程</strong><p>更多地形與敵人，等待後續擴充。</p></div><span class="badge">尚未開放</span></div><button class="primary" id="level-start">進入第 01 關 →</button>`, origin);
      $('#select-level').onclick = () => toast('已選擇：第 01 關 · 初始之地');
      $('#level-start').onclick = startGame;
    } else if (panel === 'training') {
      openModal(heading('TRAINING CENTER', '訓練中心', '自由測試引力與破壞力。設定敵人血量，再建立你的訓練場。') +
        `<div class="training-fields"><div class="training-field"><label for="training-hp">每名敵人的血量</label><input id="training-hp" type="number" min="1" max="1000000000" step="1" value="${training.hp}" inputmode="numeric"><small>1 ～ 1,000,000,000 HP</small></div><div class="training-field"><label for="training-count">敵人數量</label><input id="training-count" type="number" min="1" max="16" step="1" value="${training.count}" inputmode="numeric"><small>1 ～ 16 名</small></div></div><div class="hp-presets" aria-label="血量快速設定"><button data-hp="140">140 HP</button><button data-hp="1000">1,000 HP</button><button data-hp="10000">10,000 HP</button><button data-hp="1000000">100 萬 HP</button></div><div class="setting"><label for="training-attack">敵人反擊<small>關閉時可安心觀察吸引、命中與破壞效果</small></label><input id="training-attack" type="checkbox" ${training.enemyAttack ? 'checked' : ''}></div><div class="setting"><label for="training-free">技能無冷卻<small>開啟後可立即重新附魔，方便測試兩種芷</small></label><input id="training-free" type="checkbox" ${training.freeCooldown ? 'checked' : ''}></div><p id="training-error" class="form-error" role="alert"></p><button class="primary" id="training-enter">${state.session === 'training' && origin === 'play' ? '套用並重建訓練場' : '進入訓練中心'} →</button><p class="fine">訓練沒有通關終點。R 可重建假人與背景、恢復生命及技能；T 可再次調整設定。芷可用 Q 向前發射，也可由紅藍同點引爆。定點爆炸會波及自身，同源減傷 80%。</p>`, origin);
      $('#modal-content').querySelectorAll('[data-hp]').forEach(b => b.onclick = () => { $('#training-hp').value = b.dataset.hp; });
      $('#training-enter').onclick = () => {
        const hp = Number($('#training-hp').value), count = Number($('#training-count').value);
        if (!Number.isSafeInteger(hp) || hp < 1 || hp > 1000000000 || !Number.isSafeInteger(count) || count < 1 || count > 16) {
          $('#training-error').textContent = '請輸入有效整數：血量 1～1,000,000,000，數量 1～16。'; return;
        }
        training = { hp, count, enemyAttack: $('#training-attack').checked, freeCooldown: $('#training-free').checked };
        try { localStorage.setItem('limitless-training', JSON.stringify(training)); } catch (_) {}
        startGame('training');
      };
    } else if (panel === 'characters') {
      openModal(heading('CHARACTER SELECT', '角色選擇', '術師 01 · 引力與斥力的操縱者。') +
        `<div class="select-card"><span class="big-num">∞</span><div><strong>角色 1 · 無限術師</strong><p>火柴人 / 近戰與遠程<br><span style="color:var(--red)">赫</span> · 斥力　<span style="color:var(--blue)">蒼</span> · 引力　<span style="color:var(--purple)">芷</span> · 融合</p></div><span class="badge">使用中 ✓</span></div><div class="control-list"><div class="control-row"><kbd>1 / 2（E / SHIFT）</kbd><span>持有上限 6 秒；發射或到期後冷卻 8 秒</span></div><div class="control-row"><kbd>附魔 + 左鍵 / 右鍵</kbd><span>近戰保留附魔 / 發射後消耗並進入冷卻</span></div><div class="control-row"><kbd>3 / Q · 發射芷</kbd><span>手持雙附魔 · 向前發射 · 冷卻 20 秒</span></div><div class="control-row"><kbd>紅藍球同點 · 定點芷</kbd><span>落點接近自動融合 · 爆炸會波及自身</span></div></div><button class="primary" id="character-confirm">確認角色</button><p class="fine">目前提供角色 1；其他角色將於後續版本加入。</p>`, origin);
      $('#character-confirm').onclick = closeModal;
    } else if (panel === 'options') {
      const check = k => settings[k] ? 'checked' : '';
      openModal(heading('PREFERENCES', '選項', '調整屬於你的試煉體驗。設定會自動儲存。') +
        `<div class="setting"><label for="set-controlMode">操作介面<small>自動依主要輸入裝置選擇，也可手動指定</small></label><select id="set-controlMode"><option value="auto" ${settings.controlMode === 'auto' ? 'selected' : ''}>自動偵測</option><option value="mobile" ${settings.controlMode === 'mobile' ? 'selected' : ''}>手機：觸控按鍵</option><option value="desktop" ${settings.controlMode === 'desktop' ? 'selected' : ''}>電腦：鍵盤滑鼠</option></select></div><div class="setting"><label for="set-shake">畫面震動<small>強力命中與大招的衝擊感</small></label><input id="set-shake" type="checkbox" ${check('shake')}></div><div class="setting"><label for="set-particles">粒子特效<small>關閉可減少畫面粒子數量</small></label><input id="set-particles" type="checkbox" ${check('particles')}></div><div class="setting"><label for="set-dummies">測試假人<small>移除關卡假人；下次開始生效，訓練中心不受影響</small></label><input id="set-dummies" type="checkbox" ${check('dummies')}></div><div class="setting"><label for="set-enemyAttack">假人反擊<small>靠近時會揮拳，可用格擋練習防禦</small></label><input id="set-enemyAttack" type="checkbox" ${check('enemyAttack')}></div><div class="setting"><label for="set-sound">戰鬥音效<small>短促撞擊與能量音效</small></label><input id="set-sound" type="checkbox" ${check('sound')}></div><div class="setting"><label for="set-volume">音效音量</label><input id="set-volume" type="range" min="0" max="100" value="${settings.volume}" aria-label="音效音量"></div><button class="primary" id="options-back">完成設定</button>`, origin);
      Object.keys(defaults).forEach(k => { const input = $(`#set-${k}`); input.oninput = () => { settings[k] = k === 'controlMode' ? input.value : k === 'volume' ? +input.value : input.checked; saveSettings(); if (k === 'controlMode') { resize(); updateHUD(); } }; });
      $('#options-back').onclick = closeModal;
    } else if (panel === 'help') {
      openModal(heading('HOW TO PLAY', '操作說明', touchMode ? '手機請橫放：拖曳左下搖桿左右移動，上推跳躍、下推蹲下。右下大圓左下半普攻、右上半格擋，均可按住。技能 1 赫、2 蒼、3 芷；附魔後點場景投射。' : '移動決定面向，攻擊時也能用滑鼠選擇左右方向。') +
        `<div class="control-list"><div class="control-row"><kbd>A / D 或 ← / →</kbd><span>左右移動</span></div><div class="control-row"><kbd>SPACE / W / ↑</kbd><span>跳躍</span></div><div class="control-row"><kbd>S / ↓</kbd><span>蹲下／慢速移動</span></div><div class="control-row"><kbd>滑鼠左鍵</kbd><span>普通近戰；附魔時變為強化近戰</span></div><div class="control-row"><kbd>按住滑鼠右鍵</kbd><span>正常狀態格擋；附魔時向點擊位置發射</span></div><div class="control-row"><kbd>1 / E · 赫</kbd><span>紅色拳頭 · 近戰高傷擊退 / 斥力球</span></div><div class="control-row"><kbd>2 / SHIFT · 蒼</kbd><span>青藍拳頭 · 必中近戰 / 定點強引力場</span></div><div class="control-row"><kbd>3 / Q · 融合</kbd><span>赫 + 蒼同時附魔時可用；融合後向前發射芷球，摧毀沿途敵人與佈景</span></div><div class="control-row"><kbd>紅藍球落點接近</kbd><span>自動融合定點芷，1.5 秒後原地引爆</span></div><div class="control-row"><kbd>ESC</kbd><span>暫停 / 繼續</span></div></div><p class="fine">附魔最多持有 6 秒，近戰不消耗；右鍵投射或持有到期後冷卻 8 秒。赫在點擊位置爆炸，將半徑 480 內敵人向外彈飛；蒼會在落點停留 7 秒並強力吸附。<br><br>紅藍落點相距 190 內即可自動融合成定點芷，順序不限；赫爆炸後有 4 秒能量殘留可供融合。融合 1.5 秒後，半徑 700 內敵人與佈景遭到毀滅性爆炸。自身也會被波及，但同源減傷 80%，實際扣 20 HP。融合期間可自由移動離開範圍。<br><br>手持雙附魔按 Q 仍是向前發射芷，冷卻 20 秒。T 調整訓練設定，訓練時 R 重建場景。</p><button class="primary" id="help-back">了解，繼續試煉</button>`, origin);
      $('#help-back').onclick = closeModal;
    }
  }
  function pauseGame() {
    if (state.mode === 'play') {
      openModal(heading('TAKE A BREATH', '試煉暫停', '時間暫停，術式也在等待你的回歸。') +
        `<button class="primary" id="resume">繼續試煉 →</button><button class="secondary" id="pause-training">訓練中心 · 自訂敵人血量</button><button class="secondary" id="pause-help">操作說明</button><button class="secondary" id="pause-options">選項</button><button class="secondary" id="restart">重新開始</button><button class="secondary" id="quit">返回主選單</button>`, 'play');
      $('#resume').onclick = closeModal; $('#pause-help').onclick = () => showPanel('help');
      $('#pause-options').onclick = () => showPanel('options'); $('#restart').onclick = () => startGame(state.session); $('#quit').onclick = home;
      $('#pause-training').onclick = () => showPanel('training');
    } else if (state.mode === 'pause') closeModal();
  }
  function home() {
    state.mode = 'home'; clearInput(); $('#modal').classList.add('hidden'); $('#game').classList.add('hidden'); $('#home').classList.remove('hidden'); $('#cinema').classList.add('hidden'); $('#start').focus();
    syncOrientation();
  }
  function createEnemies(session) {
    const positions = session === 'training' ? Array.from({ length: training.count }, (_, i) => 540 + i * Math.min(210, 2530 / Math.max(1, training.count - 1))) : settings.dummies ? [780, 1430, 2070, 2690] : [];
    const hp = session === 'training' ? training.hp : 140;
    return positions.map((x, i) => ({ x, y: FLOOR, vx: 0, vy: 0, hp, maxHp: hp, flash: 0, hit: 0, timer: 1.5 + i * .15, windup: 0, attacking: 0, dead: false, face: -1, id: i + 1, gravityHeld: false, repel: 0, trail: [] }));
  }
  function skillCooldown() { return state.session === 'training' && training.freeCooldown ? 0 : 8; }
  function startGame(session = 'stage') {
    session = session === 'training' ? 'training' : 'stage';
    Object.assign(state, { mode: 'play', camera: 0, shake: 0, time: 0, elapsed: 0, kills: 0, cleared: false,
      impacts: [], session, scenery: createScenery(), debris: [], scars: [], destroyed: 0, storm: 0, aftermath: 0, flash: 0, projectileId: 0,
      redResidues: [], groundFusions: [], repulsionWaves: [], lastGroundBlast: null,
      player: { x: 190, y: FLOOR, vx: 0, vy: 0, face: 1, hp: 100, attack: 0, crouch: false, comboIndex: -1, comboTimer: 0, action: 'strike', block: false, hurt: 0, land: 0 },
      enemies: createEnemies(session),
      particles: [], projectiles: [], rings: [], texts: [], slashes: [], red: { active: 0, cd: 0 }, blue: { active: 0, cd: 0 },
      ultimateCd: 0, ultimate: null, attackCd: 0, shootCd: 0, hintTime: 0, mouseRight: false });
    clearInput(); $('#home').classList.add('hidden'); $('#modal').classList.add('hidden'); $('#cinema').classList.add('hidden'); $('#game').classList.remove('hidden');
    $('#tip').style.opacity = 1; $('#tip').innerHTML = '<span>試煉開始</span>A / D 移動 · W 跳躍 / S 蹲下 · 1 / 2 / 3 技能';
    $('#game').classList.remove('apocalypse'); $('#cataclysm-label').classList.add('hidden');
    $('#training-tools').classList.toggle('hidden', session !== 'training');
    $('#level-title').textContent = session === 'training' ? '∞ / 訓練中心' : '01 / 初始之地';
    $('#objective').textContent = session === 'training' ? '自由測試 · T 設定 · R 重建' : '向右前進，抵達終點';
    if (session === 'training') $('#tip').innerHTML = '<span>訓練中心</span>右鍵點選任意位置投射 · R 重建訓練場 · T 自訂血量';
    document.activeElement?.blur(); resize(); state.camera = minimumCamera(); updateHUD();
    if (touchMode) $('#tip').innerHTML = session === 'training' ? '<span>訓練中心</span>點技能附魔，再點場景投射 · 上方可設定與重建' : '<span>開始遊戲</span>左下搖桿：上推跳、下推蹲 · 右下普攻／格擋與技能 1、2、3';
    void requestLandscape();
  }
  $('#rotate-fullscreen').onclick = requestLandscape;
  $('#rotate-home').onclick = home;
  $('#start').onclick = startGame; $('#pause').onclick = pauseGame; $('#help').onclick = () => showPanel('help');
  $('#training-start').onclick = () => showPanel('training'); $('#training-settings').onclick = () => showPanel('training');
  $('#training-reset').onclick = () => startGame('training');
  $('#close-modal').onclick = () => { if (['dead', 'win'].includes(state.mode)) home(); else closeModal(); };
  document.querySelectorAll('[data-panel]').forEach(b => b.onclick = () => showPanel(b.dataset.panel));
  document.querySelectorAll('[data-home],.brand').forEach(b => b.onclick = e => { e.preventDefault(); home(); });
  $('#modal').addEventListener('mousedown', e => { if (e.target === $('#modal') && !['dead', 'win'].includes(state.mode)) closeModal(); });
  function clearInput() {
    resetJoystick();
    keys.clear(); state.mouseRight = false; state.touchAttacking = false; state.touchBlocking = false;
    for (const hold of touchHolds.values()) hold.button.classList.remove('pressed');
    touchHolds.clear(); if (state.player) { state.player.block = false; state.player.crouch = false; }
  }
  addEventListener('blur', () => { clearInput(); if (state.mode === 'play') pauseGame(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden && state.mode === 'play') pauseGame(); });
  addEventListener('keydown', e => {
    if (orientationBlocked) return;
    if (e.code === 'Tab' && !$('#modal').classList.contains('hidden')) {
      const focusable = [...$('#modal').querySelectorAll('button, input, a')].filter(el => !el.disabled);
      const first = focusable[0], end = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); end.focus(); }
      else if (!e.shiftKey && document.activeElement === end) { e.preventDefault(); first.focus(); }
      return;
    }
    if (e.code === 'Escape') { e.preventDefault(); if (state.mode === 'play' || state.mode === 'pause') pauseGame(); else if (!$('#modal').classList.contains('hidden') && state.mode === 'home') closeModal(); return; }
    if (state.mode !== 'play') return;
    if (e.code === 'KeyT' && !e.repeat) { e.preventDefault(); showPanel('training'); return; }
    if (e.code === 'KeyR' && state.session === 'training' && !e.repeat) { e.preventDefault(); startGame('training'); return; }
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ShiftLeft', 'ShiftRight', 'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyE', 'KeyQ', 'Digit1', 'Digit2', 'Digit3', 'Numpad1', 'Numpad2', 'Numpad3'].includes(e.code)) e.preventDefault();
    keys.add(e.code); if (e.repeat || state.ultimate) return;
    if (['Space', 'KeyW', 'ArrowUp'].includes(e.code)) jump();
    if (['KeyE', 'Digit1', 'Numpad1'].includes(e.code)) activate('red');
    if (['ShiftLeft', 'ShiftRight', 'Digit2', 'Numpad2'].includes(e.code)) activate('blue');
    if (['KeyQ', 'Digit3', 'Numpad3'].includes(e.code)) ultimate();
  });
  addEventListener('keyup', e => keys.delete(e.code));
  canvas.addEventListener('contextmenu', e => e.preventDefault());
  function aimAt(clientX, clientY) {
    const rect = canvas.getBoundingClientRect(), mx = (clientX - rect.left) * innerWidth / rect.width / viewScale + state.camera;
    state.aim = { x: mx, y: ((clientY - rect.top) * viewHeight / rect.height - viewOffsetY) / viewScale };
    state.player.face = mx >= state.player.x ? 1 : -1;
  }
  canvas.addEventListener('mousedown', e => {
    if (e.sourceCapabilities?.firesTouchEvents) return;
    e.preventDefault(); if (orientationBlocked || state.mode !== 'play' || state.ultimate) return;
    aimAt(e.clientX, e.clientY);
    if (e.button === 0) { if (touchMode && (state.red.active > 0 || state.blue.active > 0)) secondary(); else attack(); }
    if (e.button === 2) { state.mouseRight = true; secondary(); }
  });
  addEventListener('mouseup', e => { if (e.button === 2) { state.mouseRight = false; if (state.player) state.player.block = false; } });
  canvas.addEventListener('pointerdown', e => {
    if (e.pointerType !== 'touch' && e.pointerType !== 'pen') return;
    e.preventDefault(); if (orientationBlocked || state.mode !== 'play' || state.ultimate) return;
    aimAt(e.clientX, e.clientY);
    if (state.red.active > 0 || state.blue.active > 0) secondary();
  });
  function bindTouchHold(selector, kind) {
    const button = $(selector);
    button.addEventListener('pointerdown', e => {
      e.preventDefault(); if (orientationBlocked || state.mode !== 'play' || state.ultimate) return;
      button.setPointerCapture?.(e.pointerId);
      touchHolds.set(e.pointerId, { button, kind }); button.classList.add('pressed');
      if (kind === 'left') keys.add('KeyA');
      if (kind === 'right') keys.add('KeyD');
      if (kind === 'down') keys.add('KeyS');
      if (kind === 'attack') { state.touchAttacking = true; if (!state.touchBlocking) attack(); }
      if (kind === 'block') { state.touchBlocking = true; if (state.player) state.player.block = true; }
    });
    const release = e => {
      touchHolds.delete(e.pointerId);
      if (![...touchHolds.values()].some(hold => hold.button === button)) button.classList.remove('pressed');
      if (![...touchHolds.values()].some(hold => hold.kind === kind)) {
        if (kind === 'left') keys.delete('KeyA'); if (kind === 'right') keys.delete('KeyD'); if (kind === 'down') keys.delete('KeyS');
        if (kind === 'attack') state.touchAttacking = false; if (kind === 'block') { state.touchBlocking = false; if (state.player) state.player.block = false; }
      }
    };
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(type => button.addEventListener(type, release));
    button.addEventListener('contextmenu', e => e.preventDefault());
  }
  bindTouchHold('#touch-attack', 'attack'); bindTouchHold('#touch-block', 'block');
  [['#touch-red', () => activate('red')], ['#touch-blue', () => activate('blue')], ['#touch-purple', ultimate]].forEach(([selector, action]) => {
    $(selector).addEventListener('pointerdown', e => { e.preventDefault(); if (!orientationBlocked && state.mode === 'play' && !state.ultimate) action(); });
    $(selector).addEventListener('contextmenu', e => e.preventDefault());
  });

  function resetJoystick() {
    const pointerId = joystick.pointerId;
    Object.assign(joystick, { pointerId: null, x: 0, y: 0, upLatched: false });
    const pad = $('#touch-joystick');
    pad.classList.remove('dragging');
    pad.style.setProperty('--stick-x', '0px'); pad.style.setProperty('--stick-y', '0px');
    if (pointerId !== null) { try { pad.releasePointerCapture?.(pointerId); } catch (_) {} }
  }
  function moveJoystick(e) {
    if (!Number.isFinite(e.clientX) || !Number.isFinite(e.clientY)) return;
    const pad = $('#touch-joystick'), rect = pad.getBoundingClientRect();
    const limit = Math.max(1, rect.width * .28);
    let dx = e.clientX - rect.left - rect.width / 2, dy = e.clientY - rect.top - rect.height / 2;
    const distance = Math.hypot(dx, dy), clamp = distance > limit ? limit / distance : 1;
    dx *= clamp; dy *= clamp;
    const nx = dx / limit, ny = dy / limit;
    joystick.x = Math.abs(nx) > .18 ? Math.sign(nx) * Math.min(1, (Math.abs(nx) - .18) / .82) : 0;
    joystick.y = ny;
    pad.style.setProperty('--stick-x', `${dx}px`); pad.style.setProperty('--stick-y', `${dy}px`);
    if (ny < -.55 && !joystick.upLatched) {
      joystick.upLatched = true;
      if (!state.ultimate) jump();
    } else if (ny > -.28) joystick.upLatched = false;
  }
  const joystickPad = $('#touch-joystick');
  joystickPad.addEventListener('pointerdown', e => {
    e.preventDefault();
    if (!touchMode || orientationBlocked || state.mode !== 'play' || state.ultimate || joystick.pointerId !== null || e.button > 0) return;
    joystick.pointerId = e.pointerId; joystick.upLatched = false;
    joystickPad.setPointerCapture?.(e.pointerId); joystickPad.classList.add('dragging'); moveJoystick(e);
  });
  joystickPad.addEventListener('pointermove', e => {
    if (e.pointerId !== joystick.pointerId) return;
    e.preventDefault();
    if (orientationBlocked || state.mode !== 'play') resetJoystick(); else moveJoystick(e);
  });
  ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(type => joystickPad.addEventListener(type, e => {
    if (e.pointerId === joystick.pointerId) resetJoystick();
  }));
  joystickPad.addEventListener('contextmenu', e => e.preventDefault());
  function minimumCamera() { return touchMode ? -Math.max(0, 205 / viewScale - 190) : 0; }

  // Desktop uses the same numbered abilities without the on-screen direction pad.
  [['red',()=>activate('red')],['blue',()=>activate('blue')],['purple',ultimate]].forEach(([name,action])=>{
    $('#skill-'+name).onclick=()=>{if(!orientationBlocked&&state.mode==='play'&&!state.ultimate)action();};
  });
  const desktopBasic=$('#desktop-basic');
  desktopBasic.addEventListener('contextmenu',e=>e.preventDefault());
  desktopBasic.addEventListener('pointerdown',e=>{
    e.preventDefault();if(orientationBlocked||state.mode!=='play'||state.ultimate)return;
    desktopBasic.setPointerCapture?.(e.pointerId);
    if(e.button===2){state.mouseRight=true;secondary();}else if(e.button===0)attack();
  });
  ['pointerup','pointercancel','lostpointercapture'].forEach(type=>desktopBasic.addEventListener(type,()=>{
    state.mouseRight=false;if(state.player)state.player.block=false;
  }));

  function jump() { const p = state.player; if (p.y >= FLOOR - .1) { p.vy = -590; p.block = false; burst(p.x, FLOOR - 2, '#82a59f', 8, 90); } }
  function activate(type) {
    if (state[type].cd > 0) { toast(`${type === 'red' ? '赫' : '蒼'}尚在冷卻中`); return; }
    if (state[type].active > 0) { toast(`${type === 'red' ? '赫' : '蒼'}仍握在手中，可近戰或右鍵發射`); return; }
    state[type].active = 6; state[type].cd = 0;
    ring(state.player.x, state.player.y - 58, colors[type], 90, .45);
    burst(state.player.x, state.player.y - 66, colors[type], 20, 180);
    floatText(state.player.x, state.player.y - 145, type === 'red' ? '赫 · 斥力附魔' : '蒼 · 引力附魔', colors[type]); sfx('charge');
  }
  function attack() {
    if (state.attackCd > 0) return;
    const p = state.player, red = state.red.active > 0, blue = state.blue.active > 0;
    p.comboIndex = p.comboTimer > 0 ? (p.comboIndex + 1) % 3 : 0; p.comboTimer = 1.15; p.action = 'strike';
    state.attackCd = .38; p.attack = .28; p.block = false; sfx('punch');
    state.slashes.push({ x: p.x + p.face * 43, y: p.y - 58, face: p.face, life: .22, max: .22, color: red && blue ? colors.purple : red ? colors.red : blue ? colors.blue : '#557b70', combo:p.comboIndex, big: red || blue });
    let hits = 0;
    for (const e of state.enemies) {
      if (e.dead) continue;
      const dx = (e.x - p.x) * p.face, dy = Math.abs(e.y - p.y);
      if (dx > -22 && dx < (blue ? 520 : 102) && dy < (blue ? 150 : 83)) {
        if (blue && dx > 95) {
          const old = e.x; e.x = p.x + p.face * 66; e.y = p.y;
          for (let i = 0; i < 12; i++) burst(old + (e.x - old) * i / 12, e.y - 50, colors.blue, 2, 35);
          ring(p.x + p.face * 66, p.y - 38, colors.blue, 50, .3);
        }
        damage(e, red ? (blue ? 105 : 80) : blue ? 52 : 24, red ? 0 : p.face * 95, red ? colors.red : blue ? colors.blue : colors.mint);
        if (red && !e.dead) repelEnemy(e, p.x, p.y - 52, 1900, p.face);
        hits++;
      }
    }
    if (hits) { shake(red ? 15 : 3); if (red) repulsionWave(p.x + p.face * 65, p.y - 54, 155); sfx('hit'); }
  }
  function secondary() {
    const p = state.player, types = ['red', 'blue'].filter(k => state[k].active > 0);
    if (!types.length) { p.block = true; return; }
    p.block = false; if (state.shootCd > 0) return;
    state.shootCd = .65; p.action = 'cast'; p.attack = .32;
    types.forEach((type, i) => {
      const x = p.x + p.face * (48 + i * 14), y = p.y - 60 - i * 15;
      const distance = Math.hypot(state.aim.x - x, state.aim.y - y), speed = type === 'red' ? 900 : 780;
      state.projectiles.push({ id: ++state.projectileId, type, x, y, targetX: state.aim.x, targetY: state.aim.y,
        vx: distance > 0 ? (state.aim.x - x) / distance * speed : 0, vy: distance > 0 ? (state.aim.y - y) / distance * speed : 0,
        speed, phase: 'travel', life: distance / speed + (type === 'blue' ? GRAVITY_DURATION : .05),
        fieldLeft: GRAVITY_DURATION, r: type === 'red' ? 23 : 27, hit: new Set(), pulse: 0 });
      burst(p.x + p.face * 40, p.y - 58, colors[type], 9, 160);
      state[type].active = 0;
      state[type].cd = skillCooldown();
    }); sfx('shoot');
  }
  function ultimate() {
    if (state.ultimateCd > 0) { toast(`融合冷卻中 · ${Math.ceil(state.ultimateCd)} 秒`); return; }
    if (state.red.active <= 0 || state.blue.active <= 0) { toast('先啟動 1「赫」與 2「蒼」，再按 3 融合'); return; }
    const p = state.player;
    state.ultimate = { t: 0, x: p.x + p.face * 100, y: p.y - 78, face: p.face };
    state.red.active = 0; state.blue.active = 0; state.red.cd = skillCooldown(); state.blue.cd = skillCooldown();
    state.ultimateCd = state.session === 'training' && training.freeCooldown ? 0 : 20; p.vx = 0; p.block = false; state.mouseRight = false;
    state.aftermath = 5;
    $('#cinema').classList.remove('hidden'); sfx('ultimate');
  }
  function damage(e, amount, force, color) {
    if (e.dead) return;
    state.impacts.push({x:e.x,y:e.y-55,color,life:.24,max:.24,big:amount>=65});
    e.hp = Math.max(0, e.hp - amount); e.vx += force; e.vy = Math.min(e.vy, -Math.min(Math.abs(force) * .21, 170));
    e.flash = .16; e.hit = .3; e.windup = 0; e.attacking = 0;
    burst(e.x, e.y - 52, color, amount > 100 ? 32 : 15, amount > 100 ? 370 : 220);
    ring(e.x, e.y - 52, color, amount > 100 ? 80 : 36, .35);
    floatText(e.x, e.y - 128, amount >= 999 ? '湮滅' : `${amount}`, color);
    if (e.hp <= 0) { e.dead = true; state.kills++; burst(e.x, e.y - 50, color, 24, 260); }
  }
  function repelEnemy(e, x, y, strength, fixedDirection = 0) {
    const dx = e.x - x, dy = e.y - 50 - y;
    const direction = fixedDirection || (Math.abs(dx) < 12 ? (e.id % 2 ? -1 : 1) : Math.sign(dx));
    e.vx = direction * strength;
    e.vy = -600 - Math.max(0, -dy / Math.max(1, Math.hypot(dx, dy))) * 280;
    e.repel = 1.25; e.hit = .7; e.gravityHeld = false; e.windup = 0; e.attacking = 0;
    e.trail = [{ x: e.x, y: e.y - 50 }];
  }
  function repulsionWave(x, y, radius) {
    state.repulsionWaves.push({ x, y, radius, life: .75, max: .75 });
    ring(x, y, colors.red, radius, .65); ring(x, y, '#ff9b83', radius * .75, .45);
  }
  function explodeRed(s) {
    let count = 0;
    for (const e of state.enemies) {
      if (e.dead || Math.hypot(e.x - s.x, e.y - 50 - s.y) > RED_BLAST_RADIUS) continue;
      damage(e, 65, 0, colors.red);
      if (!e.dead) repelEnemy(e, s.x, s.y, 2100);
      count++;
    }
    state.redResidues.push({ id: s.id, x: s.x, y: s.y, life: 4 });
    repulsionWave(s.x, s.y, RED_BLAST_RADIUS);
    burst(s.x, s.y, colors.red, 60, 760); shake(22); sfx('ultimate');
    floatText(s.x, s.y - 90, `赫 · 斥力爆發${count ? ' / 彈飛 ' + count + ' 名' : ''}`, colors.red);
  }
  function checkGroundFusion() {
    for (const residue of state.redResidues) {
      if (residue.life <= 0) continue;
      const field = state.projectiles.find(s => s.type === 'blue' && s.phase === 'field' && s.life > 0 && Math.hypot(s.x - residue.x, s.y - residue.y) <= GROUND_FUSION_TOLERANCE);
      if (!field) continue;
      residue.life = 0; field.life = 0;
      const x = (field.x + residue.x) / 2, y = (field.y + residue.y) / 2;
      state.groundFusions.push({ id: ++state.projectileId, x, y, t: 0, exploded: false, life: 1.6, hit: new Set(), fusion: true });
      state.aftermath = 5; ring(x, y, '#a279dc', 260, .6); shake(10);
      floatText(x, y - 130, '蒼 × 赫 · 定點芷融合', '#8850d5'); sfx('charge');
      // The consumed blue sphere transfers its capture to the merging core.
      for (const e of state.enemies) if (e.gravityHeld) { e.vx = 0; e.vy = 0; }
    }
    state.redResidues = state.redResidues.filter(r => r.life > 0);
    state.projectiles = state.projectiles.filter(s => s.life > 0);
  }
  function explodeGroundFusion(g) {
    g.exploded = true; g.life = 1.6;
    let count = 0;
    for (const e of state.enemies) if (!e.dead && Math.hypot(e.x - g.x, e.y - 50 - g.y) <= GROUND_BLAST_RADIUS) {
      damage(e, Math.max(999, e.hp), 0, colors.purple); count++;
    }
    for (const object of state.scenery) {
      const closestX = Math.max(object.x - object.w / 2, Math.min(g.x, object.x + object.w / 2));
      const closestY = Math.max(object.y - object.h, Math.min(g.y, object.y));
      if (Math.hypot(closestX - g.x, closestY - g.y) <= GROUND_BLAST_RADIUS) destroyScenery(object, Math.sign(object.x - g.x) || 1);
    }
    const p = state.player;
    let selfDamage = 0;
    if (Math.hypot(p.x - g.x, p.y - 50 - g.y) <= GROUND_BLAST_RADIUS) {
      selfDamage = Math.round(SELF_BLAST_DAMAGE * (1 - SAME_ORIGIN_REDUCTION));
      p.hp = Math.max(0, p.hp - selfDamage); p.hurt = .9; p.vx = (Math.sign(p.x - g.x) || -p.face) * 850; p.vy = -360;
      floatText(p.x, p.y - 145, `同源減傷 80% · −${selfDamage}`, '#f0bde7');
    }
    state.lastGroundBlast = { x: g.x, y: g.y, radius: GROUND_BLAST_RADIUS, selfDamage, kills: count };
    const groundReach = Math.sqrt(Math.max(0, GROUND_BLAST_RADIUS ** 2 - (FLOOR - g.y) ** 2));
    for (let x = Math.max(0, g.x - groundReach); x <= Math.min(WORLD, g.x + groundReach); x += 40) state.scars.push({ x, w: 38 + Math.random() * 25, seed: state.scars.length });
    if (state.scars.length > 240) state.scars.splice(0, state.scars.length - 240);
    burst(g.x, g.y, '#ca8bff', 110, 1050); ring(g.x, g.y, '#d4a5ff', GROUND_BLAST_RADIUS, 1.25);
    ring(g.x, g.y, '#ffbadf', GROUND_BLAST_RADIUS * .78, .9); shake(36); state.flash = .28; state.aftermath = 5; sfx('ultimate');
    if (p.hp <= 0) finish(false);
  }
  function updateGroundFusions(dt) {
    for (const r of state.redResidues) r.life -= dt;
    state.redResidues = state.redResidues.filter(r => r.life > 0);
    for (const g of state.groundFusions) {
      g.t += dt;
      if (!g.exploded && g.t >= 1.5) explodeGroundFusion(g);
      else if (g.exploded) g.life -= dt;
    }
    state.groundFusions = state.groundFusions.filter(g => !g.exploded || g.life > 0);
  }
  function hitPlayer(e) {
    const p = state.player;
    if (p.hurt > 0 || Math.abs(e.x - p.x) > 105 || Math.abs(e.y - p.y) > 83) return;
    const front = (e.x - p.x) * p.face > -12;
    if (p.block && front) {
      ring(p.x + p.face * 30, p.y - 54, colors.mint, 38, .3); burst(p.x + p.face * 30, p.y - 54, colors.mint, 9, 160);
      floatText(p.x, p.y - 134, '格擋', colors.mint); e.vx = p.face * 90; sfx('block'); return;
    }
    p.hp = Math.max(0, p.hp - 10); p.hurt = .7; p.vx = Math.sign(p.x - e.x) * 240;
    shake(5); burst(p.x, p.y - 52, colors.red, 13, 150); floatText(p.x, p.y - 128, '-10', colors.red); sfx('hit');
    if (p.hp <= 0) finish(false);
  }
  function finish(win) {
    if (state.mode !== 'play') return;
    state.mode = win ? 'win' : 'dead'; state.cleared = win; clearInput();
    const t = Math.floor(state.elapsed), time = `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
    openModal(heading(win ? 'TRIAL COMPLETE' : 'TRY AGAIN', win ? '試煉完成' : '再試一次', win ? '你已抵達初始之地的終點。下一段旅程，等待你來創造。' : '調整距離，善用格擋與術式，重新掌握節奏。') +
      `<div class="control-list"><div class="control-row"><kbd>試煉時間</kbd><span>${time}</span></div><div class="control-row"><kbd>擊破假人</kbd><span>${state.kills} / ${state.enemies.length}</span></div><div class="control-row"><kbd>剩餘生命</kbd><span>${state.player.hp} / 100</span></div></div><button class="primary" id="again">再次挑戰 →</button><button class="secondary" id="result-home">返回主選單</button>`, state.mode);
    $('#again').onclick = () => startGame(state.session); $('#result-home').onclick = home;
  }
  function shake(n) { if (settings.shake) state.shake = Math.max(state.shake, n); }
  function burst(x, y, color, n, speed) {
    n = settings.particles ? n : Math.min(n, 3);
    for (let i = 0; i < n; i++) {
      if (state.particles.length > 650) break;
      const a = Math.random() * Math.PI * 2, s = speed * (.15 + Math.random() * .85), life = .2 + Math.random() * .5;
      state.particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, color, life, max: life, r: 1 + Math.random() * 2.3 });
    }
  }
  function ring(x, y, color, r, life) { state.rings.push({ x, y, color, r, life, max: life }); }
  function floatText(x, y, text, color) { state.texts.push({ x, y, text, color, life: 1.1 }); }
  function createScenery() {
    return Array.from({ length: 16 }, (_, i) => ({ x: 80 + i * 232 + Math.sin(i * 2) * 28, y: FLOOR - 22,
      w: 76 + i % 3 * 28, h: 112 + i % 4 * 38, type: i % 5 === 3 ? 'tree' : i % 4 === 2 ? 'tower' : 'building', seed: i, destroyed: false }));
  }
  function segmentDistance(px, py, ax, ay, bx, by) {
    const dx = bx - ax, dy = by - ay, length = dx * dx + dy * dy;
    const t = length ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / length)) : 0;
    return Math.hypot(px - ax - dx * t, py - ay - dy * t);
  }
  function destroyScenery(object, direction) {
    if (object.destroyed) return;
    object.destroyed = true; state.destroyed++;
    ring(object.x, object.y - object.h * .45, '#b583f2', object.w + 75, .65);
    burst(object.x, object.y - object.h * .4, '#a67bcd', 30, 320);
    const amount = settings.particles ? 16 : 5;
    for (let i = 0; i < amount; i++) {
      if (state.debris.length > 220) break;
      state.debris.push({ x: object.x + (Math.random() - .5) * object.w, y: object.y - Math.random() * object.h,
        vx: direction * (100 + Math.random() * 400), vy: -80 - Math.random() * 340,
        w: 5 + Math.random() * 19, h: 5 + Math.random() * 24, angle: Math.random() * 6,
        spin: (Math.random() - .5) * 10, life: 4, color: i % 3 === 0 ? '#b18ada' : '#8d809f' });
    }
  }
  function updateProjectiles(dt) {
    for (const s of state.projectiles) {
      const oldX = s.x, oldY = s.y;
      s.pulse += dt; s.life -= dt;
      if (s.type !== 'purple' && s.phase === 'travel') {
        const dx = s.targetX - s.x, dy = s.targetY - s.y, distance = Math.hypot(dx, dy), step = s.speed * dt;
        if (distance <= step) {
          s.x = s.targetX; s.y = s.targetY; s.vx = 0; s.vy = 0;
          if (s.type === 'blue') { s.phase = 'field'; s.life = GRAVITY_DURATION; ring(s.x, s.y, colors.blue, 190, .6); }
          else { s.life = 0; explodeRed(s); }
        } else { s.x += dx / distance * step; s.y += dy / distance * step; }
      } else if (s.type === 'purple') { s.x += s.vx * dt; }
      if (s.type === 'blue' && s.phase === 'field') s.fieldLeft = Math.max(0, s.life);
      if (settings.particles && Math.random() < .75) burst(s.x, s.y + (Math.random() - .5) * s.r, colors[s.type], s.type === 'purple' ? 3 : 1, 65);
      if (s.type === 'purple') for (const e of state.enemies) {
        if (e.dead || s.hit.has(e)) continue;
        const contact = segmentDistance(e.x, e.y - 50, oldX, oldY, s.x, s.y) < s.r + 30;
        if (!contact) continue;
        s.hit.add(e);
        const direction = s.type === 'purple' ? Math.sign(s.vx) : Math.sign(e.x - s.x) || state.player.face;
        damage(e, s.type === 'purple' ? Math.max(999, e.hp) : 65, direction * (s.type === 'purple' ? 1200 : 900), colors[s.type]);
        shake(s.type === 'purple' ? 16 : 6); sfx('hit');
      }
      if (s.type === 'purple') {
        const minX = Math.min(oldX, s.x) - s.r, maxX = Math.max(oldX, s.x) + s.r;
        for (const object of state.scenery) if (!object.destroyed && object.x + object.w / 2 > minX && object.x - object.w / 2 < maxX &&
          s.y + s.r > object.y - object.h && s.y - s.r < object.y + 20) destroyScenery(object, Math.sign(s.vx));
        if (Math.abs(s.x - s.trailX) > 32) {
          state.scars.push({ x: s.x, w: 35 + Math.random() * 25, seed: state.scars.length }); s.trailX = s.x;
          if (state.scars.length > 240) state.scars.shift();
        }
        state.aftermath = 5;
      }
      if (s.pulse > .22) {
        s.pulse = 0;
        if (s.type === 'purple') ring(s.x, s.y, '#bf91ff', s.r * 1.9, .45);
        if (s.type === 'blue' && s.phase === 'field') ring(s.x, s.y, colors.blue, 210, .6);
      }
    }
    state.projectiles = state.projectiles.filter(s => s.life > 0 && (s.type !== 'purple' || s.x > -300 && s.x < WORLD + 300));
    checkGroundFusion();
  }
  function applyGravity(dt) {
    const fields = [...state.projectiles.filter(s => s.type === 'blue' && s.life > 0), ...state.groundFusions.filter(g => !g.exploded)];
    for (const e of state.enemies) {
      e.gravityHeld = false;
      if (e.dead) continue;
      let nearest, nearestDistance = Infinity;
      for (const field of fields) {
        const distance = Math.hypot(e.x - field.x, e.y - 50 - field.y);
        if (distance < (field.fusion ? 860 : GRAVITY_RADIUS) && distance < nearestDistance) { nearest = field; nearestDistance = distance; }
      }
      if (!nearest) continue;
      const s = nearest, pull = 1 - Math.exp(-22 * dt), targetY = s.y + 50;
      e.x += (s.x - e.x) * pull; e.y += (targetY - e.y) * pull;
      if (Math.hypot(e.x - s.x, e.y - targetY) < 12) { e.x = s.x; e.y = targetY; }
      e.vx = 0; e.vy = 0; e.repel = 0; e.trail = []; e.gravityHeld = true; e.windup = 0; e.attacking = 0;
      if (Math.random() < .14) burst(e.x, e.y - 50, '#4eb9e0', 2, 45);
      if (!s.fusion && Math.hypot(e.x - s.x, e.y - targetY) < 42 && !s.hit.has(e)) {
        s.hit.add(e); damage(e, 40, 0, colors.blue); e.vx = 0; e.vy = 0;
      }
    }
  }
  function updateAtmosphere(dt) {
    const purple = state.projectiles.some(s => s.type === 'purple');
    const ground = state.groundFusions.length > 0;
    if (purple || state.ultimate || ground) state.aftermath = 5; else state.aftermath = Math.max(0, state.aftermath - dt);
    const target = state.ultimate ? Math.min(1, .3 + state.ultimate.t / 1.2) : purple || ground ? 1 : state.aftermath / 5 * .85;
    state.storm += (target - state.storm) * Math.min(1, dt * 3.5);
    state.flash = Math.max(0, state.flash - dt * .9);
    if (state.ultimate || purple || ground) shake(state.ultimate ? 3 + state.storm * 6 : ground ? 12 : 11);
    $('#game').classList.toggle('apocalypse', state.storm > .4);
    $('#cataclysm-label').classList.toggle('hidden', !purple && !ground && state.flash <= .05);
    $('#cataclysm-label').querySelector('span').textContent = ground ? '定點融合' : '極式解放';
    $('#cataclysm-label').querySelector('small').textContent = ground ? '範圍爆發 · 同源減傷 80%' : '空間崩壞 · 沿途湮滅';
    const quake = settings.shake ? Math.min(6, state.shake * .25) : 0;
    $('#game').style.setProperty('--quake-x', `${(Math.random() - .5) * quake}px`);
    $('#game').style.setProperty('--quake-y', `${(Math.random() - .5) * quake}px`);
  }
  function update(dt) {
    if (orientationBlocked) return;
    state.time += dt;
    if (state.mode !== 'play') return;
    state.elapsed += dt;
    updateAtmosphere(dt);
    const p = state.player;
    if (state.ultimate) {
      const u = state.ultimate; u.t += dt;
      if (u.t > 1.2 && Math.random() < .55) burst(u.x, u.y, u.t > 1.8 ? colors.purple : (Math.random() < .5 ? colors.red : colors.blue), 1, 80);
      if (u.t >= 2.8) {
        state.projectiles.push({ type: 'purple', x: u.x, y: u.y, vx: u.face * 900, vy: 0, life: 5.5, r: 88, hit: new Set(), pulse: 0, trailX: u.x });
        burst(u.x, u.y, colors.purple, 75, 600); ring(u.x, u.y, colors.purple, 180, .65);
        shake(26); state.flash = .3; state.aftermath = 5; state.ultimate = null; $('#cinema').classList.add('hidden'); sfx('ultimate');
      }
      updateFX(dt); updateHUD(); return;
    }
    for (const k of ['red', 'blue']) {
      const skill = state[k];
      if (skill.active > 0) {
        const remaining = skill.active - dt;
        skill.active = Math.max(0, remaining);
        if (remaining <= 0) skill.cd = Math.max(0, skillCooldown() + remaining);
      } else skill.cd = Math.max(0, skill.cd - dt);
    }
    state.ultimateCd = Math.max(0, state.ultimateCd - dt); state.attackCd = Math.max(0, state.attackCd - dt); state.shootCd = Math.max(0, state.shootCd - dt);
    p.comboTimer = Math.max(0, p.comboTimer - dt); p.attack = Math.max(0, p.attack - dt); p.hurt = Math.max(0, p.hurt - dt); p.land = Math.max(0, p.land - dt);
    if (state.mouseRight) secondary(); else p.block = state.touchBlocking;
    if (state.touchAttacking && !p.block) attack();
    const keyboardMove = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
    const move = keyboardMove || joystick.x;
    p.crouch = p.y >= FLOOR - .1 && (keys.has('KeyS') || keys.has('ArrowDown') || joystick.y > .55);
    const targetSpeed = move * (p.crouch ? 105 : p.block ? 105 : 310);
    p.vx += (targetSpeed - p.vx) * Math.min(1, dt * (p.hurt > .5 ? 3 : 15));
    if (move && p.attack <= 0 && !p.block) p.face = Math.sign(move);
    p.x = Math.max(35, Math.min(WORLD - 40, p.x + p.vx * dt));
    const airborne = p.y < FLOOR; p.vy += 1550 * dt; p.y += p.vy * dt;
    if (p.y >= FLOOR) { p.y = FLOOR; if (airborne && p.vy > 300) { burst(p.x, FLOOR - 2, '#789d96', 9, 90); p.land = .14; } p.vy = 0; }
    const cinematicShot = state.projectiles.find(s => s.type === 'purple');
    const focusX = cinematicShot ? cinematicShot.x - state.width * .45 : p.x - state.width * .3;
    state.camera += (Math.max(minimumCamera(), Math.min(WORLD - state.width, focusX)) - state.camera) * Math.min(1, dt * (cinematicShot ? 9 : 5));
    state.camera = Math.max(minimumCamera(), state.camera);
    for (const e of state.enemies) {
      if (e.dead) continue;
      e.flash = Math.max(0, e.flash - dt); e.hit = Math.max(0, e.hit - dt); e.attacking = Math.max(0, e.attacking - dt);
      e.repel = Math.max(0, e.repel - dt);
      if (e.gravityHeld) { e.windup = 0; e.attacking = 0; continue; }
      e.x = Math.max(40, Math.min(WORLD - 40, e.x + e.vx * dt)); e.vx *= Math.exp(-(e.repel > 0 ? .65 : 4.5) * dt);
      e.vy += 1550 * dt; e.y += e.vy * dt; if (e.y > FLOOR) { e.y = FLOOR; e.vy = 0; }
      if (e.repel > 0) { e.trail.push({ x: e.x, y: e.y - 50 }); if (e.trail.length > 12) e.trail.shift(); }
      else if (e.trail.length) e.trail.shift();
      e.face = p.x >= e.x ? 1 : -1;
      if ((state.session === 'training' ? training.enemyAttack : settings.enemyAttack) && e.hit <= 0) {
        if (e.windup > 0) { e.windup -= dt; if (e.windup <= 0) { e.attacking = .24; hitPlayer(e); e.timer = 1.65; } }
        else { e.timer -= dt; if (e.timer <= 0 && Math.abs(e.x - p.x) < 100 && Math.abs(e.y - p.y) < 80) e.windup = .55; }
      }
    }
    updateProjectiles(dt);
    updateGroundFusions(dt);
    applyGravity(dt);
    updateFX(dt); updateHUD();
    if (p.x >= END && state.session !== 'training') finish(true);
    state.hintTime += dt;
    if (state.hintTime > 7 && state.hintTime < 14) $('#tip').innerHTML = '<span>兩種芷</span>雙附魔按 Q 發射／紅藍球落點接近，自動定點引爆';
    $('#tip').style.opacity = state.hintTime > 16 ? 0 : 1;
  }
  function updateFX(dt) {
    state.shake *= Math.exp(-9 * dt);
    for (const hit of state.impacts) hit.life -= dt; state.impacts = state.impacts.filter(hit=>hit.life>0);
    for (const p of state.particles) { p.life -= dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= Math.exp(-2 * dt); p.vy += 85 * dt; }
    state.particles = state.particles.filter(p => p.life > 0);
    for (const r of state.rings) r.life -= dt; state.rings = state.rings.filter(r => r.life > 0);
    for (const t of state.texts) { t.life -= dt; t.y -= 26 * dt; } state.texts = state.texts.filter(t => t.life > 0);
    for (const s of state.slashes) s.life -= dt; state.slashes = state.slashes.filter(s => s.life > 0);
    for (const wave of state.repulsionWaves) wave.life -= dt;
    state.repulsionWaves = state.repulsionWaves.filter(wave => wave.life > 0);
    for (const d of state.debris) {
      d.life -= dt; d.x += d.vx * dt; d.y += d.vy * dt; d.vy += 660 * dt; d.angle += d.spin * dt;
      if (d.y > FLOOR - 10) { d.y = FLOOR - 10; d.vy *= -.2; d.vx *= .8; d.spin *= .7; }
    }
    state.debris = state.debris.filter(d => d.life > 0);
  }
  function updateHUD() {
    const p = state.player; if (!p) return;
    $('#health').style.width = `${p.hp}%`; $('#hp-label').textContent = `${p.hp} / 100`;
    const red = state.red.active > 0, blue = state.blue.active > 0;
    $('#stance').textContent = state.ultimate ? '術式融合中' : red && blue ? '雙重附魔 · 共鳴' : red ? '赫 · 斥力附魔' : blue ? '蒼 · 引力附魔' : p.block ? '格擋中' : '通常狀態';
    const pendingGround = state.groundFusions.find(g => !g.exploded && Math.hypot(p.x - g.x, p.y - 50 - g.y) <= GROUND_BLAST_RADIUS);
    if (pendingGround) $('#stance').textContent = `芷 ${Math.max(0, 1.5 - pendingGround.t).toFixed(1)}s · 波及 20 HP`;
    $('#left-label').textContent = red && blue ? '吸引 + 高傷擊退' : red ? '高傷擊退近戰' : blue ? '吸引必中近戰' : '普通攻擊';
    $('#right-label').textContent = red && blue ? '發射雙色能量球' : red ? '發射斥力球' : blue ? '發射引力球' : '按住格擋';
    const progress = state.session === 'training' ? state.kills / Math.max(1, state.enemies.length) * 100 : Math.max(0, Math.min(100, (p.x - 190) / (END - 190) * 100));
    $('#progress').style.width = `${progress}%`; $('#distance').textContent = state.session === 'training' ? `${state.enemies.length - state.kills}/${state.enemies.length} 存活` : `${Math.round(progress)}%`;
    $('#training-stats').textContent = `HP ${training.hp.toLocaleString()} · 佈景摧毀 ${state.destroyed}/${state.scenery.length}`;
    ['red', 'blue'].forEach(k => {
      const el = $(`#skill-${k}`), skill = state[k]; el.classList.toggle('active', skill.active > 0);
      el.querySelector('.cooldown').textContent = skill.active > 0 ? `持有 ${skill.active.toFixed(1)}s` : skill.cd > 0 ? `冷卻 ${skill.cd.toFixed(1)}s` : '就緒';
      el.querySelector('.skill-meter').style.width = `${(skill.active > 0 ? skill.active / 6 : skill.cd > 0 ? 1 - skill.cd / 8 : 1) * 100}%`;
      el.querySelector('.skill-meter').style.opacity = skill.active > 0 ? 1 : .35;
      el.style.setProperty('--charge-angle', ((skill.active > 0 ? 1 : skill.cd > 0 ? 1-skill.cd/8 : 1)*360)+'deg');
    });
    const q = $('#skill-purple'), ready = red && blue && state.ultimateCd <= 0;
    const ultimateAngle=(state.ultimateCd>0?1-state.ultimateCd/20:ready?1:0)*360+'deg';
    q.style.setProperty('--charge-angle',ultimateAngle);$('#touch-purple').style.setProperty('--charge-angle',ultimateAngle);
    q.classList.toggle('ready', ready); q.classList.toggle('locked', !ready && state.ultimateCd <= 0 && !state.ultimate);
    q.querySelector('.cooldown').textContent = state.ultimate ? '融合中' : state.ultimateCd > 0 ? `${state.ultimateCd.toFixed(1)}s` : ready ? '共鳴 · 可釋放' : '未共鳴';
    q.querySelector('div>span').textContent = state.groundFusions.some(g => !g.exploded) ? '定點芷融合中' : ready ? '按 Q 發射芷' : 'Q 發射／同點引爆';
    q.querySelector('.skill-meter').style.width = `${(state.ultimateCd > 0 ? 1 - state.ultimateCd / 20 : ready ? 1 : 0) * 100}%`;
    ['red', 'blue'].forEach(k => {
      const button = $(`#touch-${k}`), skill = state[k];
      button.classList.toggle('enchanted', skill.active > 0); button.classList.toggle('cooling', skill.cd > 0 && skill.active <= 0);
      button.style.setProperty('--charge-angle', ((skill.active > 0 ? 1 : skill.cd > 0 ? 1-skill.cd/8 : 1)*360)+'deg');
      button.querySelector('small').textContent = skill.active > 0 ? `持有 ${skill.active.toFixed(1)}s` : skill.cd > 0 ? `${skill.cd.toFixed(1)}s` : '就緒';
    });
    $('#touch-purple').classList.toggle('enchanted', ready);
    $('#touch-purple').querySelector('small').textContent = state.ultimate ? '融合中' : state.ultimateCd > 0 ? `${state.ultimateCd.toFixed(1)}s` : ready ? '點擊發射芷' : '需雙附魔';
  }

  function line(x1, y1, x2, y2, color, width = 1) { ctx.strokeStyle = color; ctx.lineWidth = width; ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); }
  function circle(x, y, r, color) { ctx.fillStyle = color; ctx.beginPath(); ctx.arc(x, y, Math.max(.01, r), 0, Math.PI * 2); ctx.fill(); }
  function glow(x, y, r, color, strength = 1) {
    ctx.save(); ctx.globalAlpha *= strength;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, color + '70'); g.addColorStop(.25, color + '25'); g.addColorStop(1, color + '00');
    circle(x, y, r, g); ctx.restore();
  }
  function orb(x,y,r,type,t){
    const color=colors[type];glow(x,y,r*4,color,.9);ctx.save();
    const g=ctx.createRadialGradient(x-r*.24,y-r*.24,r*.08,x,y,r);g.addColorStop(0,'#ffffff');g.addColorStop(.2,type==='purple'?'#e4bbff':'#fff5e6');g.addColorStop(.48,color);g.addColorStop(1,type==='blue'?'#164c80':type==='red'?'#ab2447':'#422167');
    circle(x,y,r,g);ctx.strokeStyle=type==='blue'?'#70eaff':type==='red'?'#ffb794':'#dca2ff';ctx.lineWidth=2;ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.stroke();
    ctx.strokeStyle=color;ctx.lineWidth=type==='purple'?2.2:1.5;
    for(let i=0;i<3;i++){ctx.beginPath();ctx.ellipse(x,y,r*(1.25+i*.18),r*.48,t*(i%2?-1.6:1.8)+i,0,Math.PI*2);ctx.stroke();}
    if(type==='purple'){ctx.strokeStyle='#eed7ff';ctx.lineWidth=1.4;for(let i=0;i<7;i++){const a=i*Math.PI*2/7+t,rr=r*(1.5+Math.sin(t*6+i)*.15);line(x+Math.cos(a)*r,y+Math.sin(a)*r,x+Math.cos(a+.14)*rr,y+Math.sin(a+.14)*rr,'#dfb2ff',1.4);}}
    else{ctx.strokeStyle=type==='blue'?'#c7ffff':'#ffe4c2';ctx.beginPath();ctx.arc(x-r*.12,y-r*.12,r*.57,3.5,5.1);ctx.stroke();}
    ctx.restore();
  }
  function mixColor(a, b, amount) {
    const t = Math.max(0, Math.min(1, amount));
    return '#' + [1, 3, 5].map(i => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - t) + parseInt(b.slice(i, i + 2), 16) * t).toString(16).padStart(2, '0')).join('');
  }
  function drawStormSky(w) {
    if (state.storm < .01) return;
    const dark = state.storm, t = state.time;
    ctx.save(); ctx.globalAlpha = dark;
    glow(w * .6, 260, 420, '#6e388f', .4);
    for (let i = 0; i < 6; i++) {
      ctx.fillStyle = i % 2 ? '#131322b0' : '#261b32a0';
      ctx.beginPath(); ctx.ellipse((i * 271 + Math.sin(t * .16 + i) * 120) % (w + 250) - 100, 95 + i % 3 * 48, 270, 35 + i * 8, -.08, 0, Math.PI * 2); ctx.fill();
    }
    // Slow, soft lightning avoids repeated white flashes.
    const phase = (t * .45) % 1, opacity = Math.max(0, 1 - phase * 2.4) * .35;
    ctx.globalAlpha = dark * opacity;
    for (let i = 0; i < 2; i++) {
      const x = w * (.22 + .55 * i) + Math.sin(Math.floor(t * .45) * 8 + i) * 60;
      ctx.strokeStyle = '#c397e8'; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x - 22, 62); ctx.lineTo(x + 13, 97); ctx.lineTo(x - 37, 159); ctx.lineTo(x - 17, 188); ctx.stroke();
    }
    ctx.restore();
  }
  function drawScenery(cam, w) {
    const storm = state.storm, body = mixColor('#cadbd3', '#262031', storm), edge = mixColor('#8aa9a1', '#665376', storm);
    for (const o of state.scenery) {
      if (o.x + o.w < cam || o.x - o.w > cam + w) continue;
      ctx.save(); ctx.translate(o.x, o.y);
      if (settings.shake && storm > .15 && (state.ultimate || state.projectiles.some(s => s.type === 'purple'))) ctx.translate(Math.sin(state.time * 39 + o.seed) * storm * 2, Math.cos(state.time * 35 + o.seed) * storm);
      ctx.fillStyle = body; ctx.strokeStyle = edge; ctx.lineWidth = 1.2;
      if (o.destroyed) {
        for (let j = 0; j < 6; j++) {
          const x = -o.w / 2 + j * o.w / 6, h = 9 + (Math.sin(j * 8 + o.seed) + 1) * 12;
          ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x + 5, -h); ctx.lineTo(x + o.w / 8, -h * .6); ctx.lineTo(x + o.w / 6, 0); ctx.closePath(); ctx.fill(); ctx.stroke();
        }
        line(-o.w * .25, -18, -o.w * .18, -35, edge, 2);
        line(o.w * .2, -10, o.w * .3, -27, edge, 2);
        glow(0, -10, o.w * .6, '#9259bc', .12 + storm * .2);
      } else if (o.type === 'tree') {
        ctx.fillStyle = mixColor('#b6c7ae', '#33293d', storm); ctx.fillRect(-5, -o.h * .57, 10, o.h * .57);
        ctx.fillStyle = mixColor('#c3d5bb', '#292438', storm);
        for (let j = 0; j < 3; j++) { ctx.beginPath(); ctx.ellipse((j - 1) * o.w * .2, -o.h * (.6 + j % 2 * .18), o.w * .39, o.h * .29, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
      } else if (o.type === 'tower') {
        const left = -o.w * .33, right = o.w * .33;
        line(left, 0, left + 14, -o.h, edge, 4); line(right, 0, right - 14, -o.h, edge, 4);
        for (let j = 0; j < 4; j++) { const y = -j * o.h / 4; line(left, y, right, y - o.h / 4, edge); line(right, y, left, y - o.h / 4, edge); }
        ctx.fillStyle = body; ctx.fillRect(left - 10, -o.h - 20, right - left + 20, 22); ctx.strokeRect(left - 10, -o.h - 20, right - left + 20, 22);
        line(0, -o.h - 20, 0, -o.h - 42, edge, 2);
      } else {
        ctx.fillRect(-o.w / 2, -o.h, o.w, o.h); ctx.fillStyle=mixColor('#a7c1b7','#1c1727',storm);ctx.fillRect(o.w/2-13,-o.h,13,o.h);ctx.fillStyle=body; ctx.strokeRect(-o.w / 2, -o.h, o.w, o.h);
        ctx.fillStyle = mixColor('#e9f0e6', '#4a3e5b', storm);
        for (let y = -o.h + 19; y < -18; y += 29) for (let x = -o.w / 2 + 12; x < o.w / 2 - 10; x += 24) ctx.fillRect(x, y, 11, 15);
        ctx.fillStyle = body; ctx.fillRect(-o.w / 2 - 5, -o.h - 9, o.w + 10, 9); ctx.strokeRect(-o.w / 2 - 5, -o.h - 9, o.w + 10, 9);
        if (o.seed % 2) { ctx.fillRect(-o.w * .2, -o.h - 30, o.w * .4, 21); ctx.strokeRect(-o.w * .2, -o.h - 30, o.w * .4, 21); }
      }
      ctx.restore();
    }
  }
  function drawGravityField(s) {
    ctx.save();
    const t = state.time, settled = s.phase === 'field';
    glow(s.x, s.y, settled ? 410 : 280, '#2197dd', settled ? .35 : .2);
    ctx.strokeStyle = '#168dbb';
    for (let i = 0; i < 3; i++) {
      const r = 115 + i * 85 + Math.sin(t * 2 + i) * 10;
      ctx.globalAlpha = .09 + i * .025; ctx.lineWidth = 1.1;
      ctx.beginPath(); ctx.ellipse(s.x, s.y, r, r * .65, t * .14 + i * .7, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.save();ctx.translate(s.x,s.y);ctx.rotate(-t*.6);ctx.strokeStyle='#2187c3';ctx.lineWidth=2.2;ctx.globalAlpha=settled?.38:.18;
    for(let i=0;i<4;i++){ctx.beginPath();ctx.ellipse(0,0,70+i*18,24+i*9,i*.8,.4,Math.PI*1.6);ctx.stroke();}ctx.restore();
    const count = settings.particles ? 40 : 12;
    for (let i = 0; i < count; i++) {
      const phase = (t * .9 + i / count) % 1, angle = i * 2.399 + t * 1.4;
      const r = 45 + (1 - phase) * 350, length = 14 + phase * 18;
      ctx.globalAlpha = Math.sin(phase * Math.PI) * .5;
      line(s.x + Math.cos(angle) * r, s.y + Math.sin(angle) * r * .75, s.x + Math.cos(angle + .025) * (r - length), s.y + Math.sin(angle + .025) * (r - length) * .75, '#46b9ed', 1.5);
    }
    ctx.globalAlpha = 1;
    const trapped = state.enemies.filter(e => !e.dead && e.gravityHeld && Math.hypot(e.x - s.x, e.y - 50 - s.y) < 50).length;
    if (settled || trapped) {
      ctx.textAlign = 'center'; ctx.font = `bold ${touchMode ? 20 : 14}px "Microsoft JhengHei",sans-serif`; ctx.fillStyle = state.storm > .4 ? '#8ce2ff' : '#156e98';
      ctx.fillText(`蒼 · ${settled ? s.life.toFixed(1) + 's' : '吸引中'}${trapped ? ' / 鎖定 ' + trapped + ' 名' : ''}`, s.x, s.y - 105);
    }
    ctx.restore();
  }
  function drawRepulsionWave(wave) {
    const t = 1 - wave.life / wave.max, r = wave.radius * Math.sqrt(t);
    ctx.save(); ctx.globalAlpha = (1 - t) * .45;
    ctx.strokeStyle = '#ec5276'; ctx.lineWidth = 5 * (1 - t) + 1;
    ctx.beginPath(); ctx.arc(wave.x, wave.y, Math.max(1, r), 0, Math.PI * 2); ctx.stroke();
    glow(wave.x, wave.y, Math.max(1, r * .9), '#f34c72', (1 - t) * .6);
    ctx.save();ctx.translate(wave.x,wave.y);ctx.rotate(t*.35);ctx.strokeStyle='#ffac78';ctx.lineWidth=8*(1-t);ctx.beginPath();ctx.ellipse(0,0,Math.max(1,r*.86),Math.max(1,r*.42),-.3,0,Math.PI*2);ctx.stroke();ctx.restore();
    for (let i = 0; i < 24; i++) {
      const a = i / 24 * Math.PI * 2, length = 20 + (1 - t) * 80;
      line(wave.x + Math.cos(a) * Math.max(0, r - length), wave.y + Math.sin(a) * Math.max(0, r - length), wave.x + Math.cos(a) * r, wave.y + Math.sin(a) * r, '#f06a85', 2);
    }
    ctx.restore();
  }
  function drawGroundFusion(g) {
    ctx.save();
    if (!g.exploded) {
      const progress = Math.min(1, g.t / 1.5), r = 85 * (1 - progress), a = g.t * 7;
      glow(g.x, g.y, 330, '#9052cc', .7);
      ctx.globalAlpha = .2 + progress * .2; ctx.strokeStyle = '#d9a2ff'; ctx.lineWidth = 1.3;
      ctx.setLineDash([12, 10]); ctx.beginPath(); ctx.arc(g.x, g.y, GROUND_BLAST_RADIUS, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
      ctx.globalAlpha = 1;
      orb(g.x + Math.cos(a) * r, g.y + Math.sin(a) * r * .65, 23 + progress * 12, 'blue', state.time);
      orb(g.x - Math.cos(a) * r, g.y - Math.sin(a) * r * .65, 23 + progress * 12, 'red', -state.time);
      if (progress > .35) orb(g.x, g.y, 15 + progress * 38, 'purple', state.time * 2);
      ctx.textAlign = 'center'; ctx.fillStyle = '#f0dcff'; ctx.font = 'bold 18px "Microsoft JhengHei",sans-serif';
      ctx.fillText(`芷 · 定點爆發 ${(1.5 - g.t).toFixed(1)}s`, g.x, g.y - 145);
      ctx.font = '14px "Microsoft JhengHei",sans-serif'; ctx.fillStyle = '#e8b8d9'; ctx.fillText('離開爆炸範圍 / 同源減傷 80%', g.x, g.y - 118);
    } else {
      const progress = Math.min(1, 1 - g.life / 1.6);
      glow(g.x, g.y, 620, '#b16cf5', (1 - progress) * .95);
      ctx.globalAlpha = (1 - progress) * .12;
      circle(g.x, g.y, GROUND_BLAST_RADIUS * Math.min(1, progress * 4 + .15), '#ca8bff');
      for (let i = 0; i < 6; i++) {
        const phase = Math.max(0, Math.min(1, progress * 1.5 - i * .065));
        ctx.globalAlpha = (1 - phase) * .65 * (1 - progress);
        ctx.strokeStyle = i % 2 ? '#efa9df' : '#cfa4ff'; ctx.lineWidth = 2 + (1 - progress) * 3;
        ctx.beginPath(); ctx.ellipse(g.x, g.y, Math.max(1, GROUND_BLAST_RADIUS * Math.sqrt(phase)), Math.max(1, GROUND_BLAST_RADIUS * Math.sqrt(phase) * (.8 + i * .05)), i * .5, 0, Math.PI * 2); ctx.stroke();
      }
      ctx.globalAlpha = (1 - progress) * .8;
      for (let i = 0; i < 32; i++) {
        const a = i / 32 * Math.PI * 2 + g.id;
        line(g.x + Math.cos(a) * 40, g.y + Math.sin(a) * 40, g.x + Math.cos(a) * GROUND_BLAST_RADIUS * Math.min(1, progress * 3 + .25), g.y + Math.sin(a) * GROUND_BLAST_RADIUS * Math.min(1, progress * 3 + .25), '#dfb1ff', 1.5);
      }
      ctx.globalAlpha = 1 - progress;
      orb(g.x, g.y, Math.max(4, 105 * (1 - progress)), 'purple', state.time * 2);
    }
    ctx.restore();
  }
  // Two-segment limbs keep the silhouette readable through windup, contact and recovery.
  function limb(ax, ay, bx, by, bend, color, width, length = 24) {
    const dx=bx-ax,dy=by-ay,d=Math.max(.01,Math.hypot(dx,dy));
    const reach=Math.min(d,length*1.98), midX=ax+dx*.5,midY=ay+dy*.5;
    const h=Math.sqrt(Math.max(0,length*length-reach*reach*.25))*bend;
    const jx=midX-dy/d*h,jy=midY+dx/d*h;
    line(ax,ay,jx,jy,color,width);line(jx,jy,bx,by,color,width);
  }
  function stick(p, enemy = false) {
    const speed=enemy?0:Math.min(1,Math.abs(p.vx)/280),air=p.y<FLOOR-2;
    const phase=state.time*14,step=Math.sin(phase),bounce=air?0:Math.abs(Math.cos(phase))*speed*2;
    const attacking=enemy?p.attacking>0:p.attack>0,duration=enemy?.24:p.action==='cast'?.32:.28;
    const progress=attacking?Math.max(0,Math.min(1,1-(enemy?p.attacking:p.attack)/duration)):1;
    const punch=attacking?(progress<.2?-Math.sin(progress/.2*Math.PI/2)*.25:Math.pow(Math.sin(Math.min(1,(progress-.2)/.8)*Math.PI),.55)):0;
    const uppercut=!enemy&&p.comboIndex===2&&p.action==='strike';
    const guarding=p.block||enemy&&p.windup>0,held=enemy&&p.gravityHeld;
    const recoil=enemy&&p.hit>0?Math.min(1,p.hit/.3):!enemy&&p.hurt>.4?.65:0;
    const crouch=!air?(p.land||0)*24+(p.crouch?12:0)+(guarding?4:0)+(uppercut?Math.max(0,-punch)*14:0):0;
    const lean=speed*5+Math.max(0,punch)*9-recoil*12-(guarding?4:0);
    const color=enemy?(p.flash>0?'#d85043':p.windup>0?'#b45739':mixColor('#637e7e','#c3accf',state.storm)):mixColor('#223d49','#f0e8ff',state.storm);
    ctx.save();ctx.fillStyle='#324b3a24';ctx.beginPath();ctx.ellipse(p.x,FLOOR+4,29-Math.min(12,(FLOOR-p.y)*.035),5,0,0,Math.PI*2);ctx.fill();
    ctx.translate(p.x,p.y-bounce);ctx.scale(p.face*1.45,1.45);
    if(enemy&&p.repel>0&&!held)ctx.rotate(Math.sin(p.repel*9)*Math.min(.55,p.repel*.5));
    ctx.translate(0,crouch);ctx.lineCap='round';ctx.lineJoin='round';
    if(!enemy&&p.hurt>0&&Math.floor(p.hurt*18)%2)ctx.globalAlpha=.55;
    const hipX=lean*.35,hipY=-25,shoulderX=lean,shoulderY=-46;
    let backFoot={x:-17-step*23*speed,y:Math.min(0,Math.cos(phase))*11*speed-crouch};
    let frontFoot={x:20+step*23*speed,y:Math.min(0,-Math.cos(phase))*11*speed-crouch};
    if(air){backFoot={x:-22,y:-13};frontFoot={x:19,y:p.vy<0?-26:-10};}
    if(guarding){backFoot.x=-25;frontFoot.x=22;}
    if(held){backFoot={x:-18,y:-14};frontFoot={x:20,y:-18};}
    const kneeBend=air?.65:.28+speed*.4;
    limb(hipX,hipY,backFoot.x,backFoot.y,kneeBend,color,4.5,19);limb(hipX,hipY,frontFoot.x,frontFoot.y,-kneeBend,color,4.5,19);
    line(hipX,hipY,shoulderX,shoulderY,color,5.5);
    const fist={x:guarding?22:23+Math.max(-.25,punch)*48,y:guarding?-58:uppercut?-36-Math.max(0,punch)*39:-37-Math.max(0,punch)*8};
    const rear={x:guarding?11:-9-step*speed*9,y:guarding?-49:-31-Math.max(0,punch)*12};
    limb(shoulderX-2,shoulderY+2,rear.x,rear.y,1,color,3.8,17);
    limb(shoulderX+1,shoulderY+2,fist.x,fist.y,uppercut?-1:1,color,4.2,attacking?27:19);
    circle(fist.x,fist.y,3.4,color);circle(rear.x,rear.y,2.7,color);
    const headX=lean+recoil*2,headY=-61;
    circle(headX,headY,11.5,enemy?'#f2f1e7':'#fffaf0');ctx.strokeStyle=color;ctx.lineWidth=3.8;ctx.beginPath();ctx.arc(headX,headY,11.5,0,Math.PI*2);ctx.stroke();
    line(headX-7,headY-1,headX+7,headY-1,enemy?'#a0b4ae':'#111111',3.1);
    if(!enemy){
      if(state.red.active>0)orb(fist.x,fist.y,11.5,'red',state.time);
      if(state.blue.active>0)orb(state.red.active>0?rear.x:fist.x,state.red.active>0?rear.y:fist.y,12,'blue',state.time);
      if(p.block){ctx.strokeStyle='#308b85';ctx.lineWidth=2.4;ctx.beginPath();ctx.ellipse(31,-42,8,29,-.15,-Math.PI/2,Math.PI/2);ctx.stroke();line(32,-56,36,-48,'#fafff3',2);}
      if(speed>.5&&!air){ctx.globalAlpha=.25;line(-36,-12,-55,-11,'#668b7e',1.5);line(-34,-7,-45,-6,'#668b7e',1.5);}
    }else if(p.windup>0){ctx.fillStyle='#c85232';ctx.font='bold 25px "Segoe UI"';ctx.textAlign='center';ctx.fillText('!',headX,-89);}
    ctx.restore();
    if(enemy&&!held){
      ctx.fillStyle=state.storm>.4?'#352b41':'#c7d4c4';ctx.fillRect(p.x-42,p.y-133,84,5);
      ctx.fillStyle=p.hp<40?'#d35b47':'#527e71';ctx.fillRect(p.x-42,p.y-133,84*p.hp/p.maxHp,5);
      ctx.textAlign='center';ctx.fillStyle=mixColor('#456054','#eddaff',state.storm);ctx.font='bold '+(touchMode?18:14)+'px "Segoe UI",sans-serif';
      ctx.fillText(state.session==='training'?'HP '+p.hp.toLocaleString():p.hp.toLocaleString()+' / '+p.maxHp.toLocaleString(),p.x,p.y-145);
      ctx.font=(touchMode?17:12)+'px "Microsoft JhengHei",sans-serif';ctx.fillText('假人 '+String(p.id).padStart(2,'0'),p.x,p.y+30);
    }
  }
  function drawImpacts() {
    for(const hit of state.impacts){
      const t=1-hit.life/hit.max,r=(hit.big?67:39)*(.45+t),n=hit.big?12:8;
      ctx.save();ctx.translate(hit.x,hit.y);ctx.rotate(.4);ctx.globalAlpha=(1-t)*.95;
      ctx.fillStyle=hit.color;ctx.beginPath();
      for(let i=0;i<n*2;i++){const a=i/(n*2)*Math.PI*2,reach=i%2?r*.24:r*(.75+(i%3)*.12);const x=Math.cos(a)*reach,y=Math.sin(a)*reach*.8;if(!i)ctx.moveTo(x,y);else ctx.lineTo(x,y);}ctx.closePath();ctx.fill();
      circle(0,0,r*.21,'#fff8dc');ctx.strokeStyle=hit.color;ctx.lineWidth=2;
      for(let i=0;i<5;i++){const a=i*Math.PI*.4;line(Math.cos(a)*r*1.1,Math.sin(a)*r*.8,Math.cos(a)*r*1.4,Math.sin(a)*r*1.1,hit.color,2);}
      ctx.restore();
    }
  }
  function drawDaySky(w,cam){
    const dark=state.storm;ctx.save();ctx.globalAlpha=1-dark;
    circle(w*.78,160,64,'#ffe2a5');circle(w*.78,160,80,'#ffe2a521');
    ctx.fillStyle='#cbded9';ctx.beginPath();ctx.moveTo(0,420);
    for(let x=-150;x<w+200;x+=180)ctx.lineTo(x,230+Math.sin((x+cam*.12)*.006)*75);ctx.lineTo(w,552);ctx.lineTo(0,552);ctx.fill();
    ctx.fillStyle='#fffdf3';
    for(let i=0;i<4;i++){const x=((i*390-cam*.1+state.time*2)%(w+350)+w+350)%(w+350)-150,y=140+i%2*60;ctx.beginPath();ctx.ellipse(x,y,65,11,0,0,Math.PI*2);ctx.ellipse(x-12,y-9,32,16,0,0,Math.PI*2);ctx.fill();}
    ctx.restore();
  }
  function render() {
    if (state.mode === 'home' || !state.player) return;
    const scale = viewScale, w = state.width, cam = state.camera;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, innerWidth, viewHeight);
    ctx.setTransform(dpr * scale, 0, 0, dpr * scale, 0, dpr * viewOffsetY);
    const storm = state.storm;
    const bg = ctx.createLinearGradient(0, 0, 0, 720); bg.addColorStop(0, mixColor('#eaf5f2', '#060710', storm)); bg.addColorStop(.6, mixColor('#faf8e9', '#151022', storm)); bg.addColorStop(1, mixColor('#eadfbd', '#281c32', storm)); ctx.fillStyle = bg; ctx.fillRect(0, 0, w, 720);
    glow(w * .55, 330, 400, storm > .4 ? '#7b409e' : '#afd6bc', .24);
    drawDaySky(w,cam);
    drawStormSky(w);
    ctx.save(); ctx.globalAlpha = .23;
    for (let x = -((cam * .17) % 64); x < w; x += 64) for (let y = 150; y < FLOOR - 35; y += 45) circle(x, y, .6, '#7eaa96');
    ctx.restore();
    ctx.font = '13px "Segoe UI",sans-serif'; ctx.textAlign = 'right'; ctx.fillStyle = mixColor('#55745e', '#b09ac6', storm); if (!touchMode) ctx.fillText(state.session === 'training' ? '訓練中心 / INFINITY LAB' : '初始之地 / TRAINING GROUND 01', w - 34, 190);
    ctx.save();
    if (state.shake > .2) ctx.translate((Math.random() - .5) * state.shake, (Math.random() - .5) * state.shake);
    ctx.translate(-cam, 0);
    drawScenery(cam, w);
    const ground = ctx.createLinearGradient(0, FLOOR, 0, 720); ground.addColorStop(0, mixColor('#d6c59d', '#392942', storm)); ground.addColorStop(.07, mixColor('#eadfbd', '#251d32', storm)); ground.addColorStop(1, mixColor('#f1e6c9', '#171321', storm));
    ctx.fillStyle = ground; ctx.fillRect(cam, FLOOR, w, 720 - FLOOR);
    line(cam, FLOOR, cam + w, FLOOR, mixColor('#577b6b','#715080',storm), 2.2);
    for(let x=Math.floor(cam/170)*170;x<cam+w+170;x+=170){line(x,FLOOR+12,x-50,720,mixColor('#c8b890','#49314e',storm),1);}
    line(cam,FLOOR+85,cam+w,FLOOR+85,mixColor('#c8b890','#49314e',storm),1); line(cam, FLOOR + 4, cam + w, FLOOR + 4, '#b8cfb2', 2);
    for (let x = Math.floor(cam / 100) * 100; x < cam + w; x += 100) {
      line(x, FLOOR + 6, x, FLOOR + 13, '#71936c50');
      if (x % 500 === 0) { ctx.textAlign = 'center'; ctx.fillStyle = '#75926f'; ctx.font = '12px "Segoe UI"'; ctx.fillText(String(x).padStart(4, '0'), x, FLOOR + 29); }
    }
    for (const scar of state.scars) {
      if (scar.x < cam - 100 || scar.x > cam + w + 100) continue;
      const color = mixColor('#9b7baf', '#b47ee4', storm);
      line(scar.x - scar.w * .5, FLOOR, scar.x + scar.w * .5, FLOOR + 2, color, 3);
      line(scar.x, FLOOR + 1, scar.x + Math.sin(scar.seed * 4) * 18, FLOOR + 15 + scar.seed % 4 * 7, color, 1.5);
    }
    ctx.textAlign = 'center'; ctx.font = '14px "Microsoft JhengHei",sans-serif'; ctx.fillStyle = '#5c8863'; ctx.fillText('起點', 150, FLOOR - 14);
    if (END - cam < w + 100 && state.session !== 'training') {
      const goal = ctx.createLinearGradient(END - 30, 0, END + 30, 0); goal.addColorStop(0, '#19816b00'); goal.addColorStop(.5, '#19816b18'); goal.addColorStop(1, '#19816b00');
      ctx.fillStyle = goal; ctx.fillRect(END - 30, FLOOR - 170, 60, 170);
      line(END, FLOOR - 165, END, FLOOR, '#19816b65', 1); ctx.fillStyle = '#19816b'; ctx.font = '18px "Microsoft JhengHei"'; ctx.fillText('終點 →', END, FLOOR - 190);
      ctx.font = '12px "Segoe UI"'; ctx.fillStyle = '#6e8f77'; ctx.fillText('TRIAL COMPLETE', END, FLOOR - 175);
    }
    for (const residue of state.redResidues) {
      ctx.save(); ctx.globalAlpha = Math.min(.7, residue.life / 4); glow(residue.x, residue.y, 105, colors.red, .5); orb(residue.x, residue.y, 15, 'red', state.time);
      ctx.textAlign = 'center'; ctx.fillStyle = state.storm > .4 ? '#ffb4ce' : '#c43d60'; ctx.font = '13px "Microsoft JhengHei",sans-serif'; ctx.fillText(`赫殘留 ${residue.life.toFixed(1)}s · 可與蒼融合`, residue.x, residue.y + 52); ctx.restore();
    }
    for (const wave of state.repulsionWaves) drawRepulsionWave(wave);
    for (const s of state.projectiles) if (s.type === 'blue') drawGravityField(s);
    for (const e of state.enemies) if (!e.dead && e.trail.length > 1 && !e.gravityHeld) {
      ctx.save();
      for (let i = 1; i < e.trail.length; i++) { ctx.globalAlpha = i / e.trail.length * .5; line(e.trail[i - 1].x, e.trail[i - 1].y, e.trail[i].x, e.trail[i].y, '#ec5679', 4); }
      ctx.restore();
    }
    for (const e of state.enemies) if (!e.dead && e.x > cam - 80 && e.x < cam + w + 80) stick(e, true);
    stick(state.player);
    for (const s of state.slashes) {
      const t = 1 - s.life / s.max; ctx.save(); ctx.globalAlpha = s.life / s.max; ctx.strokeStyle = s.color; ctx.lineWidth = s.big ? 5 : 3; ctx.lineCap = 'round';
      ctx.translate(s.x,s.y);ctx.scale(s.face,1);ctx.rotate(s.combo===2?-.8:s.combo===1?.2:-.15);
      const radius=s.big?64:45;ctx.lineWidth=(s.big?9:5)*(1-t)+1;ctx.beginPath();ctx.ellipse(0,0,radius*(.7+t*.35),radius*.52,0,-1.2+t*.3,1.1+t*.3);ctx.stroke();
      ctx.strokeStyle='#fffbee';ctx.lineWidth=1.5;ctx.beginPath();ctx.ellipse(2,-2,radius*(.7+t*.35),radius*.52,0,-.85+t*.3,.55+t*.3);ctx.stroke(); ctx.restore();
    }
    for (const s of state.projectiles) {
      ctx.save();
      if (s.type === 'purple') {
        const trail = ctx.createLinearGradient(s.x - Math.sign(s.vx) * 450, 0, s.x, 0); trail.addColorStop(0, '#be83ff00'); trail.addColorStop(1, '#be83ff80'); ctx.fillStyle = trail; ctx.beginPath(); ctx.moveTo(s.x - Math.sign(s.vx) * 450, s.y); ctx.lineTo(s.x, s.y - s.r * .85); ctx.lineTo(s.x, s.y + s.r * .85); ctx.fill();
        glow(s.x, s.y, 380, '#b45cf6', .9);
        ctx.strokeStyle = '#dfb1ff80'; ctx.lineWidth = 2;
        for (let i = 0; i < 5; i++) { ctx.beginPath(); ctx.ellipse(s.x - Math.sign(s.vx) * i * 36, s.y, s.r + i * 12, s.r * 1.15 + i * 6, 0, -1.15, 1.15); ctx.stroke(); }
      } else if (s.phase === 'travel') {
        ctx.globalAlpha = .6; ctx.strokeStyle = colors[s.type]; ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.arc(s.targetX, s.targetY, 12, 0, Math.PI * 2); ctx.stroke();
        line(s.targetX - 18, s.targetY, s.targetX + 18, s.targetY, colors[s.type]); line(s.targetX, s.targetY - 18, s.targetX, s.targetY + 18, colors[s.type]); ctx.globalAlpha = 1;
      }
      orb(s.x, s.y, s.r, s.type, state.time); ctx.restore();
    }
    drawImpacts();
    if (state.ultimate) drawFusion(state.ultimate);
    for (const g of state.groundFusions) drawGroundFusion(g);
    for (const r of state.rings) { ctx.save(); const progress = 1 - r.life / r.max; ctx.globalAlpha = (1 - progress) * .8; ctx.strokeStyle = r.color; ctx.lineWidth = 2 * (1 - progress) + .5; ctx.beginPath(); ctx.arc(r.x, r.y, r.r * (.15 + .85 * progress), 0, Math.PI * 2); ctx.stroke(); ctx.restore(); }
    for (const p of state.particles) { ctx.globalAlpha = p.life / p.max; circle(p.x, p.y, p.r, p.color); } ctx.globalAlpha = 1;
    for (const d of state.debris) { ctx.save(); ctx.globalAlpha = Math.min(1, d.life); ctx.translate(d.x, d.y); ctx.rotate(d.angle); ctx.fillStyle = d.color; ctx.fillRect(-d.w / 2, -d.h / 2, d.w, d.h); ctx.restore(); }
    ctx.textAlign = 'center';
    for (const t of state.texts) { ctx.globalAlpha = Math.min(1, t.life * 3); ctx.fillStyle = mixColor(t.color, '#eedaff', storm * .6); ctx.font = `${/^\d+$/.test(t.text) ? 'bold 23' : '17'}px "Segoe UI","Microsoft JhengHei",sans-serif`; ctx.fillText(t.text, t.x, t.y); } ctx.globalAlpha = 1;
    ctx.restore();
    const knockedLeft = state.enemies.filter(e => !e.dead && e.repel > 0 && e.x < cam - 40).length;
    const knockedRight = state.enemies.filter(e => !e.dead && e.repel > 0 && e.x > cam + w + 40).length;
    ctx.font = 'bold 16px "Microsoft JhengHei",sans-serif'; ctx.fillStyle = state.storm > .4 ? '#ffa6c3' : '#c33f5f';
    if (knockedLeft) { ctx.textAlign = 'left'; ctx.fillText(`← 彈飛 ${knockedLeft} 名`, 25, FLOOR - 150); }
    if (knockedRight) { ctx.textAlign = 'right'; ctx.fillText(`彈飛 ${knockedRight} 名 →`, w - 25, FLOOR - 150); }
    if (state.flash > 0) { ctx.fillStyle = `rgba(221,192,255,${state.flash})`; ctx.fillRect(0, 0, w, 720); }
    if (state.storm > .1) {
      const edge = ctx.createLinearGradient(0, 0, w, 0); edge.addColorStop(0, `rgba(194,71,134,${state.storm * .13})`); edge.addColorStop(.18, 'transparent'); edge.addColorStop(.82, 'transparent'); edge.addColorStop(1, `rgba(68,166,237,${state.storm * .13})`); ctx.fillStyle = edge; ctx.fillRect(0, 0, w, 720);
    }
    if (state.ultimate) { ctx.fillStyle = `rgba(4,3,12,${Math.min(.8, state.ultimate.t * 3)})`; ctx.fillRect(0, 0, w, 54); ctx.fillRect(0, 614, w, 106); }
  }
  function drawFusion(u) {
    const t = u.t, merge = Math.max(0, Math.min(1, (t - .8) / 1.5));
    const dist = 75 * (1 - merge), angle = t * (3 + merge * 6), bx = u.x + Math.cos(angle) * dist, by = u.y + Math.sin(angle) * dist * .65;
    const rx = u.x - Math.cos(angle) * dist, ry = u.y - Math.sin(angle) * dist * .65;
    glow(u.x, u.y, 180, colors.purple, merge);
    if (merge < .95) {
      line(bx, by, rx, ry, '#9974cfa0', 1 + merge * 2);
      orb(bx, by, 20 + merge * 10, 'blue', state.time * 2); orb(rx, ry, 20 + merge * 10, 'red', -state.time * 2);
    }
    if (merge > .45) { ctx.save(); ctx.globalAlpha = Math.min(1, (merge - .45) * 2.4); orb(u.x, u.y, 12 + merge * 40, 'purple', state.time * 2); ctx.restore(); }
    if (t > 2.25) { ctx.save(); ctx.globalAlpha = (t - 2.25) * .7; ctx.strokeStyle = colors.purple; ctx.lineWidth = 1; for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2 + t; line(u.x + Math.cos(a) * 55, u.y + Math.sin(a) * 55, u.x + Math.cos(a) * 130, u.y + Math.sin(a) * 130, colors.purple); } ctx.restore(); }
  }
  function frame(now) {
    const dt = Math.min((now - last) / 1000, .035); last = now;
    if (!document.hidden) { update(dt); render(); }
    requestAnimationFrame(frame);
  }
  // Read-only inspection for smoke testing; game state is never modified through this API.
  window.limitless = Object.freeze({ inspect: () => ({ mode: state.mode, hp: state.player?.hp, x: state.player?.x, y: state.player?.y,
    blocking: state.player?.block, crouching: state.player?.crouch, facing: state.player?.face, red: { ...state.red }, blue: { ...state.blue }, ultimateCd: state.ultimateCd,
    fusion: state.ultimate ? state.ultimate.t : null, projectiles: state.projectiles.map(s => ({ type: s.type, x: s.x, y: s.y, targetX: s.targetX, targetY: s.targetY, phase: s.phase, life: s.life })),
    groundFusions: state.groundFusions.map(g => ({ x: g.x, y: g.y, t: g.t, exploded: g.exploded })), redResidues: state.redResidues.map(r => ({ x: r.x, y: r.y, life: r.life })), lastGroundBlast: state.lastGroundBlast ? { ...state.lastGroundBlast } : null,
    session: state.session, touchMode, orientationBlocked, viewHeight, viewScale, viewOffsetY, screenFloor: FLOOR * viewScale + viewOffsetY, joystick: { active: joystick.pointerId !== null, x: joystick.x, y: joystick.y, upLatched: joystick.upLatched }, camera: state.camera, storm: state.storm, destroyed: state.destroyed, scenery: state.scenery.map(o => ({ x: o.x, destroyed: o.destroyed })),
    kills: state.kills, enemies: state.enemies.map(e => ({ x: e.x, y: e.y, vx: e.vx, vy: e.vy, repel: e.repel, hp: e.hp, maxHp: e.maxHp, gravityHeld: e.gravityHeld, dead: e.dead })), settings: { ...settings }, training: { ...training } }) });
  requestAnimationFrame(frame);
})();




