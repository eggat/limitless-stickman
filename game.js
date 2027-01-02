'use strict';
(() => {
  const $ = s => document.querySelector(s);
  const canvas = $('#arena'), ctx = canvas.getContext('2d');
  const LEVELS=window.BeyondCampaign.levels, B=window.BeyondCampaign.balance;
  let selectedStage=0,progressRecords={};
  try{selectedStage=Math.max(0,Math.min(9,parseInt(localStorage.getItem('beyond-selected-stage'),10)||0));const saved=JSON.parse(localStorage.getItem('beyond-progress')||'{}');if(saved&&typeof saved==='object')progressRecords=saved;}catch(_){}
  const colors = { red: '#df4968', blue: '#168dbb', purple: '#8850d5', mint: '#19816b' };
  const defaults = { shake: true, particles: true, dummies: true, enemyAttack: true, sound: false, volume: 40, controlMode: 'auto' };
  let settings = { ...defaults };
  try { settings = { ...defaults, ...JSON.parse(localStorage.getItem('limitless-settings') || '{}') }; } catch (_) {}
  if (!['auto', 'mobile', 'desktop'].includes(settings.controlMode)) settings.controlMode = 'auto';
  let training = { hp: 1000, count: 6, enemyAttack: false, freeCooldown: false };
  try { training = { ...training, ...JSON.parse(localStorage.getItem('limitless-training') || '{}') }; } catch (_) {}
  training.hp = Math.max(1, Math.min(1000000000, Math.floor(Number(training.hp) || 1000)));
  training.count = Math.max(1, Math.min(16, Math.floor(Number(training.count) || 6)));
  // Old accessibility/debug switches must not disable the campaign on returning visits.
  settings.dummies=true;settings.enemyAttack=true;
  settings.quality=['high','balanced','low'].includes(settings.quality)?settings.quality:settings.particles?(settings.shake?'high':'balanced'):'low';
  applyQuality(settings.quality);
  const keys = new Set();
  const touchHolds = new Map();
  const joystick = { pointerId: null, x: 0, y: 0, upLatched: false };
  const state = { mode: 'home', time: 0, width: 1280, height: 720, camera: 0, shake: 0,
    player: null, enemies: [], particles: [], projectiles: [], rings: [], texts: [], slashes: [],
    red: { active: 0, cd: 0 }, blue: { active: 0, cd: 0 }, ultimateCd: 0, ultimate: null, cinematic: null,
    kills: 0, elapsed: 0, attackCd: 0, shootCd: 0, mouseRight: false, cleared: false,
    session: 'stage', aim: { x: 700, y: 490 }, scenery: [], debris: [], scars: [], destroyed: 0,
    storm: 0, aftermath: 0, flash: 0, projectileId: 0, redResidues: [], groundFusions: [], repulsionWaves: [], lastGroundBlast: null,
    touchAttacking: false, touchBlocking: false, pullTrails: [], dashTrails:[], meleeSerial:0, impacts: [], ultimateBursts: [], purpleImpacts: [], purpleImpactSerial:0, crushBursts: [], map: null, stageId: 0, hostiles: [], enemyId: 0 };
  const FLOOR = 552; let END = 3300, WORLD = 3550;
  const GRAVITY_RADIUS = 660, GRAVITY_DURATION = B.blueDuration;
  const RED_BLAST_RADIUS = 480, GROUND_FUSION_TOLERANCE = 190, GROUND_BLAST_RADIUS = 900;
  const SAME_ORIGIN_REDUCTION = .9;
  const CHANT_WORDS=['九綱','偏光','烏與聲明','表裡之間'];
  function percentDamage(target,ratio){return Math.max(0,Math.round(target.maxHp*ratio*100)/100);}
  function updateIncantation(){
    const ground=[...state.groundFusions].reverse().find(g=>!g.exploded);
    const source=state.ultimate||ground,overlay=$('#incantation');
    if(!source||!['play','pause'].includes(state.mode)){overlay.classList.add('hidden');$('#incantation-word').textContent='';state.chantKey='';return;}
    const duration=state.ultimate?2.8:B.purpleFusionDuration,progress=Math.min(1,source.t/duration);
    if(progress>=.96){overlay.classList.add('hidden');$('#incantation-word').textContent='';state.chantKey='';return;}
    const beat=Math.min(3,Math.floor(progress/.24)),key=(state.ultimate?'hand':'ground'+source.id)+':'+beat;
    if(state.chantKey!==key){state.chantKey=key;overlay.className='incantation '+(beat%2?'chant-b':'chant-a');const word=$('#incantation-word');word.textContent=CHANT_WORDS[beat];word.innerHTML=[...CHANT_WORDS[beat]].map((glyph,i)=>`<span style="--glyph:${i}">${glyph}</span>`).join('');}
    overlay.classList.remove('hidden');overlay.style.setProperty('--chant-progress',progress);
    $('#incantation-mode').textContent=state.ultimate?'虛式 · 詠唱':'共鳴 · 融合';
  }
  let dpr = 1, last = performance.now(), priorFocus, modalReturn = 'home', touchMode = false, viewHeight = innerHeight, viewScale = 1, viewOffsetY = 0;
  let audioCtx, orientationBlocked = false, orientationRequestPending = false;

  function syncOrientation() {
    const blocked = touchMode && innerHeight > innerWidth && state.mode !== 'home';
    if (blocked !== orientationBlocked) clearInput();
    orientationBlocked = blocked;
    $('#rotate-screen').classList.toggle('hidden', !blocked);
    $('#game').inert = blocked;
    $('#modal').inert = blocked;
    if(state.player)updateInfinityHUD();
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
    $('#menu-control-hint').innerHTML = touchMode ? '<span>手機橫屏 · 左下搖桿，上推跳躍</span><span>右下普攻／格擋 · 1、2、3 技能</span>' : '<span>A / D 移動 · W / Space 跳躍 · E / Shift / Q 技能</span><span>左鍵普攻 · 右鍵格擋／投射</span>';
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
  function applyQuality(quality){settings.quality=quality;settings.particles=quality!=='low';settings.shake=quality==='high';}
  function saveSettings() { try { const {controlMode,quality,sound,volume}=settings;localStorage.setItem('limitless-settings', JSON.stringify({controlMode,quality,sound,volume})); } catch (_) {} }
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
    clearInput();if(state.mode==='pause')updateInfinityHUD(); $('#close-modal').focus();
  }
  function closeModal() {
    $('#modal').classList.add('hidden');
    if (modalReturn === 'play' && !['dead', 'win'].includes(state.mode)) state.mode = 'play';
    if(state.player)updateInfinityHUD();priorFocus?.focus({ preventScroll: true });
  }
  function heading(eyebrow, title, desc) {
    return `<div class="modal-eyebrow">${eyebrow}</div><h2 id="modal-title">${title}</h2><p class="subtitle">${desc}</p>`;
  }
  function showPanel(panel, returnToSelection=null) {
    if (['help', 'characters'].includes(panel) && state.mode !== 'home') return;
    const origin = state.mode === 'pause' ? modalReturn : state.mode;
    if (panel === 'levels') {
      showLevels();
    } else if (panel === 'training') {
      openModal(heading('TRAINING CENTER', '訓練中心', '自訂敵人的血量、數量與行動。') +
        `<div class="training-fields"><div class="training-field"><label for="training-hp">每名敵人的血量</label><input id="training-hp" type="number" min="1" max="1000000000" step="1" value="${training.hp}" inputmode="numeric"><small>1 ～ 1,000,000,000 HP</small></div><div class="training-field"><label for="training-count">敵人數量</label><input id="training-count" type="number" min="1" max="16" step="1" value="${training.count}" inputmode="numeric"><small>1 ～ 16 名</small></div></div><div class="hp-presets" aria-label="血量快速設定"><button data-hp="140">140 HP</button><button data-hp="1000">1,000 HP</button><button data-hp="10000">10,000 HP</button><button data-hp="1000000">100 萬 HP</button></div><div class="setting"><label for="training-attack">敵人反擊<small>關閉時可安心觀察吸引、命中與破壞效果</small></label><input id="training-attack" type="checkbox" ${training.enemyAttack ? 'checked' : ''}></div><div class="setting"><label for="training-free">技能無冷卻<small>施放後立即恢復冷卻</small></label><input id="training-free" type="checkbox" ${training.freeCooldown ? 'checked' : ''}></div><p id="training-error" class="form-error" role="alert"></p><button class="primary" id="training-enter">${state.session === 'training' && origin === 'play' ? '套用並重建訓練場' : '進入訓練中心'} →</button>`, origin);
      $('#modal-content').querySelectorAll('[data-hp]').forEach(b => b.onclick = () => { $('#training-hp').value = b.dataset.hp; });
      $('#training-enter').onclick = () => {
        const hp = Number($('#training-hp').value), count = Number($('#training-count').value);
        if (!Number.isSafeInteger(hp) || hp < 1 || hp > 1000000000 || !Number.isSafeInteger(count) || count < 1 || count > 16) {
          $('#training-error').textContent = '請輸入有效整數：血量 1～1,000,000,000，數量 1～16。'; return;
        }
        training = { hp, count, enemyAttack: $('#training-attack').checked, freeCooldown: $('#training-free').checked };
        try { localStorage.setItem('limitless-training', JSON.stringify(training)); } catch (_) {}
        if(origin==='home')chooseCharacter('training');else startGame('training');
      };
    } else if (panel === 'characters') {
      openModal(heading('CHARACTER ARCHIVE', '角色介紹', '角色 01 · 最強') +
        `<div class="select-card"><span class="big-num"><svg width="64" height="82" viewBox="0 0 64 82" role="img" aria-label="最強，戴黑色眼罩"><g fill="none" stroke="#263e49" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"><circle cx="32" cy="18" r="11" fill="#fffaf0"/><path d="M32 30v26L19 76M32 56l15 20M32 38L17 47 13 35M32 38l13 9 5-13"/></g><path d="M21 14h22v9H21zM21 18l-8 4 4 2 6-4" fill="#11151c"/></svg></span><div><strong>最強</strong><p>近戰與遠程 · 引力與斥力</p></div><span class="badge">角色 01</span></div>
        <div class="character-guides"><article class="character-guide infinity"><h3><b>∞</b>無下限 <small>被動</small></h3><p>敵人能貼近最強，拳頭卻會像芝諾的烏龜般不斷縮短剩餘距離，越接近身體越慢，永遠差最後一線。飛行攻擊也會在幾乎碰到身體時停滯；攻擊前的空間會局部彎折、重影與密集收束，呈現無限分割。無下限啟用時，最強與敵人可以貼近但不會重疊；把敵人壓向地圖左右邊界時，會逐漸壓扁並持續受傷，壓得越扁傷害越高，掙扎、顫動與壓力折線也越明顯；持續壓迫可壓死敵人，最後本體碎裂成火柴人碎片，掉落並揚起灰塵；退開便停止壓迫傷害，敵人會從回彈、扶穩重心到重新站穩，約一秒內自然回復外形；途中能順接走路與攻擊，再受擊則從當下姿勢接續反應。無下限失效後即可重疊。初始無下限值為 100／100，與生命上限一致，和生命一樣直接以數值表示。受到多少敵人或機關傷害，就扣除多少無下限值；例如 10 點傷害扣 10 點。數值歸零後防護失效，超出剩餘防護值的傷害正常扣生命。停止受擊 3 秒後，每秒恢復 10 點，回滿 100 為止；再次受到敵人、機關或自身傷害便重新等待，暫停及直接大招期間不計時。恢復時身旁空間會逐漸折射、重影與收束，不形成護盾；防護值從零恢復時，會有一次明顯的空間收束並短暫顯示「防護已恢復」。</p><p><strong>真正的無下限：</strong>只要本局實際生命降至 10 HP 以下（含 10），就會覺醒，改為無限防護值；不需要先耗盡防護，回復生命也不會解除。致命傷仍會結束挑戰，不自動復活。墜落與自己的芷爆炸保留原本的自傷；場景機關、潮汐與追趕屏障先由無下限攔下，累積傷害會消耗防護；防護耗盡後才會傷到角色。每次重新開始重置被動。</p></article>
          <article class="character-guide red"><h3><b>1</b>赫 <small>斥力</small></h3><p>拳頭覆蓋紅色能量。單獨持有時，近戰造成 78 傷害並強力斥退敵人；與蒼同時持有時，赫只加成傷害，不附帶斥力或擊飛。近戰不消耗附魔。右鍵或點場景，將斥力球投向指定落點；抵達後爆炸，造成 68 傷害並將範圍內敵人向外彈飛。</p></article>
          <article class="character-guide blue"><h3><b>2</b>蒼 <small>引力</small></h3><p>拳頭覆蓋青藍能量。近戰會將前方範圍內敵人拉到面前，造成 50 傷害並命中。投射停留 4.5 秒，造成一次 42 傷害，並以大範圍引力牢牢鎖住敵人。</p><p><strong>蒼的再按移動：</strong>蒼已投出且尚未融合、消失時，再按 Shift／2，會以約 0.24 秒的藍色殘影快速移動到蒼目前的位置。蒼存在期間可重複移動，不消耗蒼，也不重置原本冷卻；途中蒼若融合或消失則中止。格擋、施放大招或位移途中不能再啟動。</p></article>
          <article class="character-guide purple"><h3><b>3</b>芷 <small>融合</small></h3><p><strong>直接發射：</strong>電腦按 Q，手機點 3，無須先使用赫或蒼，也不消耗手上的附魔。點按造成敵人最大生命值 35% 傷害；按住蓄力最高兩秒，到達 200% 基礎傷害，也就是最大生命值 70%。一般球體半徑 140，蓄力時連續放大，滿蓄力半徑 230；球體、尾流、命中範圍及佈景破壞同步擴大。命中會產生向前爆裂的衝擊波、碎屑與貼地塵浪；蓄力越高，衝擊、震動與碎塊飛散越強。建築會分塊崩散，擊破敵人會留下火柴人碎片，特效不追加傷害。放手確定力道，蓄滿會自動確定，之後完成詠唱並向前貫穿。冷卻 24 秒；格擋時不能施放。蓄力與詠唱開始時關卡及其他戰鬥完全暫停，只有角色施法與大招特效繼續，鏡頭回到角色後恢復；投射融合不暫停時間。</p><p><strong>定點引爆：</strong>赫與蒼丟在接近的位置會自動融合，順序不限；落點容許 190 的誤差，赫爆炸後有 4 秒能量殘留。融合期間恢復大範圍引力，吸住附近敵人，但不造成持續傷害；3.2 秒後只爆炸一次，爆炸半徑擴大至 900，造成敵人最大生命值 75% 傷害，赫與蒼先前命中傷害另計。爆炸後停止引力。</p><p><strong>低血量擊破：</strong>芷的貫穿或最終爆炸命中當下，敵人若剩餘血量不超過 300 HP，會直接死亡；融合期間不觸發這項判定，機關與核心仍按原規則受傷。</p><p><strong>同源減傷：</strong>定點爆炸仍會波及最強，但不套用低血量擊破，同源減傷 90%，實際扣自身最大生命值 10%（目前為 10 HP）。引力與直接發射不傷害自己。</p></article>
        </div><div class="character-rules"><p><strong>附魔規則：</strong>赫、蒼最多持有 6 秒。近戰保留手上的能量；丟出或持有到期後，消耗附魔並冷卻 7 秒。普通近戰前兩擊各造成 32 傷害，第三擊 44 傷害；雙附魔近戰會將敵人拉近，造成 100 傷害且不擊退，方便接續近戰。</p><p><strong>手機施放：</strong>點 1／2 附魔，再點場景指定投射落點。大圓左下半普攻、右上半格擋；格擋只防禦，不會誤丟手上的技能。</p></div>
        <button class="primary" id="character-confirm">${returnToSelection?'返回出戰選擇':'返回主選單'}</button><p class="fine">目前可用角色 01；後續角色將加入陣容。</p>`, origin);
      $('#character-confirm').onclick = returnToSelection||closeModal;
    } else if (panel === 'options') {
      const volume=settings.sound?settings.volume:0;
      openModal(heading('YOUR PLAY / YOUR WAY', '遊戲設定', '調整手感、畫質與聲音，設定會自動儲存。') +
        `<div class="preferences-grid">
          <section class="preference-section input-section"><div class="preference-title"><span>01</span><div><h3>操作介面</h3><p>選擇適合目前裝置的操作方式</p></div><b>↗</b></div><div class="setting"><label for="set-controlMode">介面配置</label><select id="set-controlMode"><option value="auto" ${settings.controlMode==='auto'?'selected':''}>自動偵測</option><option value="mobile" ${settings.controlMode==='mobile'?'selected':''}>手機觸控</option><option value="desktop" ${settings.controlMode==='desktop'?'selected':''}>電腦鍵鼠</option></select></div></section>
          <section class="preference-section quality-section"><div class="preference-title"><span>02</span><div><h3>畫質調整</h3><p>一次設定粒子特效與畫面震動</p></div><b>✦</b></div><div class="setting"><label for="set-quality">視覺品質</label><select id="set-quality"><option value="high" ${settings.quality==='high'?'selected':''}>華麗</option><option value="balanced" ${settings.quality==='balanced'?'selected':''}>均衡</option><option value="low" ${settings.quality==='low'?'selected':''}>流暢</option></select></div><p class="preference-note" id="quality-detail"></p></section>
          <section class="preference-section sound-section"><div class="preference-title"><span>03</span><div><h3>音量</h3><p>調整戰鬥音效，設為 0 即靜音</p></div><b>♪</b></div><div class="volume-control"><label for="set-volume">遊戲音量 <output id="volume-value">${volume}%</output></label><input id="set-volume" type="range" min="0" max="100" value="${volume}" aria-label="遊戲音量"></div></section>
        </div><button class="primary" id="options-back">儲存並返回 →</button>`, origin);
      const descriptions={high:'完整粒子特效與畫面震動，呈現全部衝擊感。',balanced:'保留完整粒子特效，關閉畫面震動。',low:'精簡粒子數量並關閉震動，優先保持流暢。'};
      $('#quality-detail').textContent=descriptions[settings.quality];
      $('#set-controlMode').oninput=()=>{settings.controlMode=$('#set-controlMode').value;saveSettings();resize();updateHUD();};
      $('#set-quality').oninput=()=>{applyQuality($('#set-quality').value);$('#quality-detail').textContent=descriptions[settings.quality];saveSettings();};
      $('#set-volume').oninput=()=>{settings.volume=Math.max(0,Math.min(100,Number($('#set-volume').value)||0));settings.sound=settings.volume>0;$('#volume-value').textContent=settings.volume+'%';saveSettings();};
      $('#options-back').onclick = closeModal;
    } else if (panel === 'help') {
      openModal(heading('HOW TO PLAY', '操作說明', '選擇十關之一開始挑戰。各關的過關條件與機關規則，列在關卡選單。完成目標後向右抵達出口。') +
        `<h3 class="guide-section-title">手機 · 橫屏遊玩</h3><div class="control-list"><div class="control-row"><kbd>左下虛擬搖桿</kbd><span>左右移動；輕推慢走、推到底快走。左上／右上是向左／右移動加跳躍，左下／右下只向左／右移動；鬆手回中。</span></div><div class="control-row"><kbd>右下大圓</kbd><span>左下半按住普攻，右上半按住格擋。</span></div><div class="control-row"><kbd>技能 1／2／3</kbd><span>點圖示施放，支援另一指同時操作搖桿。詳細招式請到角色選單查看。</span></div></div>
        <h3 class="guide-section-title">電腦 · 鍵盤與滑鼠</h3><div class="control-list"><div class="control-row"><kbd>A / D · ← / →</kbd><span>左右移動</span></div><div class="control-row"><kbd>W / SPACE / ↑</kbd><span>跳躍</span></div><div class="control-row"><kbd>滑鼠左鍵 / 右鍵</kbd><span>普攻 / 格擋或角色的投射動作</span></div><div class="control-row"><kbd>E / Shift / Q</kbd><span>依序施放赫、蒼、芷；右下圖示只顯示技能狀態，不能點擊。</span></div><div class="control-row"><kbd>ESC / 右上暫停</kbd><span>暫停與繼續</span></div></div>
        <h3 class="guide-section-title">訓練與裝置</h3><p class="subtitle">所有守衛共用追擊、近戰、蓄力突進與脈衝彈，瞬移每名守衛每局只可完成一次；瞬移有預兆，已被蒼鎖住時無法脫困。墜落扣 14 HP 並回到檢查點。訓練中心可自訂敵人血量、數量、反擊與無冷卻。T 開啟設定，R 重建訓練場；手機可用上方設定與重建按鈕。手機請橫放，直屏時暫停；若無法自動旋轉，請關閉手機方向鎖定。選項可手動切換操作介面。</p><button class="secondary" id="guide-character">前往角色與技能說明</button><button class="primary" id="help-back">返回開始介面</button>`, 'home');
      $('#guide-character').onclick = () => showPanel('characters');
      $('#help-back').onclick = closeModal;
    }
  }
  function pauseGame() {
    if (state.mode === 'play') {
      openModal(heading('TAKE A BREATH', '試煉暫停', '時間暫停，術式也在等待你的回歸。') +
        `<button class="primary" id="resume">繼續試煉 →</button><button class="secondary" id="pause-training">訓練中心 · 自訂敵人血量</button><button class="secondary" id="pause-options">選項</button><button class="secondary" id="restart">重新開始</button><button class="secondary" id="quit">返回主選單</button>`, 'play');
      $('#resume').onclick = closeModal;
      $('#pause-options').onclick = () => showPanel('options'); $('#restart').onclick = () => startGame(state.session); $('#quit').onclick = home;
      $('#pause-training').onclick = () => showPanel('training');
    } else if (state.mode === 'pause') closeModal();
  }
  function chooseCharacter(session='stage'){
    if(state.mode!=='home')home();
    const title=session==='training'?'訓練中心':String(selectedStage+1).padStart(2,'0')+' / '+LEVELS[selectedStage].name;
    openModal(heading('READY TO CROSS', '選擇出戰角色', title)+
      `<div class="deployment-roster"><button class="deployment-character selected" id="pick-strongest" aria-pressed="true"><span class="deployment-number">01 / STRONGEST</span><svg viewBox="0 0 240 260" aria-hidden="true"><defs><radialGradient id="pickAura"><stop stop-color="#bd9aee" stop-opacity=".5"/><stop offset="1" stop-color="#bd9aee" stop-opacity="0"/></radialGradient></defs><circle cx="130" cy="120" r="116" fill="url(#pickAura)"/><path d="M15 210 222 39M7 242 228 63" stroke="#c9badf" stroke-width="1"/><g fill="none" stroke="#203646" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"><circle cx="110" cy="64" r="21" fill="#fffaf0"/><path d="M110 86 116 151 90 184 72 227M116 151 145 183 162 226M112 103 140 118 165 92M111 105 85 126 71 107"/></g><path d="M89 57h42v16H89zM91 66 72 78 79 81 96 69" fill="#11151c"/><circle cx="170" cy="86" r="16" fill="#e95b78"/><circle cx="65" cy="101" r="15" fill="#18add9"/><circle cx="170" cy="86" r="25" fill="none" stroke="#e95b78"/><circle cx="65" cy="101" r="23" fill="none" stroke="#18add9"/></svg><span class="deployment-copy"><strong>最強</strong><small>引力 · 斥力 · 無限可能</small></span><span class="deployment-check">✓ 已選擇</span></button><div class="deployment-locked"><span>02</span><b>?</b><p>新角色即將加入</p></div></div><div class="deployment-actions"><button class="secondary" id="character-info">查看招式介紹</button><button class="primary" id="character-start">${session==='training'?'進入訓練場':'出戰，突破界線'} →</button></div>`,'home');
    $('#pick-strongest').onclick=()=>{$('#pick-strongest').setAttribute?.('aria-pressed','true');};
    $('#character-info').onclick=()=>showPanel('characters',()=>chooseCharacter(session));
    $('#character-start').onclick=()=>startGame(session);
  }
  function home() {
    state.cinematic=null;
    state.mode = 'home';$('#incantation').classList.add('hidden');state.chantKey='';clearInput(); $('#modal').classList.add('hidden'); $('#game').classList.add('hidden'); $('#home').classList.remove('hidden'); $('#cinema').classList.add('hidden'); $('#start').focus();
    syncOrientation();refreshHome();
  }
  function skillCooldown() { return state.session === 'training' && training.freeCooldown ? 0 : B.skillCooldown; }
  function startGame(session = 'stage') {
    session = session === 'training' ? 'training' : 'stage';
    state.session=session;state.stageId=selectedStage;state.enemyId=0;state.map=window.BeyondCampaign.build(selectedStage,session==='training');END=state.map.end;WORLD=state.map.world;
    Object.assign(state, { mode: 'play', camera: 0, shake: 0, time: 0, elapsed: 0, kills: 0, cleared: false,
      hostiles: [], pullTrails: [], dashTrails:[], meleeSerial:0, impacts: [], ultimateBursts: [], purpleImpacts: [], purpleImpactSerial:0, crushBursts: [], session, scenery: createScenery(), debris: [], scars: [], destroyed: 0, storm: 0, aftermath: 0, flash: 0, projectileId: 0,
      redResidues: [], groundFusions: [], repulsionWaves: [], lastGroundBlast: null,
      player: { x: 190, y: FLOOR, vx: 0, vy: 0, face: 1, hp: 100, maxHp:100, grounded: true, support: -1, coyote: .1, portalCd: 0, springCd: 0, waterClock:0,pulseHurt:0,wallHurt:0, infinity:newInfinity(),blueDash:null,dashCamera:0,motion:null,strikeStart:null,attack: 0, meleeSettle:0,strikeRed:false,strikeBlue:false,castFace:1, castRecovery:0, fusionGesture:0, crouch: false, comboIndex: -1, comboTimer: 0, action: 'strike', block: false, hurt: 0, land: 0 },
      enemies: createEnemies(session),
      particles: [], projectiles: [], rings: [], texts: [], slashes: [], red: { active: 0, cd: 0 }, blue: { active: 0, cd: 0 },
      ultimateCd: 0, ultimate: null, cinematic: null, attackCd: 0, shootCd: 0, mouseRight: false });
    state.chantKey='';$('#incantation').classList.add('hidden');clearInput(); $('#home').classList.add('hidden'); $('#modal').classList.add('hidden'); $('#cinema').classList.add('hidden'); $('#game').classList.remove('hidden');
    $('#game').classList.remove('apocalypse');
    $('#training-tools').classList.toggle('hidden', session !== 'training');
    $('#level-title').textContent = session === 'training' ? '∞ / 訓練中心' : String(selectedStage+1).padStart(2,'0')+' / '+state.map.level.name;
    $('#objective').textContent = session === 'training' ? '訓練紀錄' : '關卡進度';
    $('#game').style.setProperty('--stage-accent',state.map.level.theme.accent);
    document.activeElement?.blur(); resize(); state.camera = minimumCamera();updatePlayerMotion(0);for(const enemy of state.enemies)updateEnemyMotion(enemy,0);updateHUD();
    void requestLandscape();
  }
  $('#rotate-fullscreen').onclick = requestLandscape;
  $('#rotate-home').onclick = home;
  $('#start').onclick = () => chooseCharacter(); $('#pause').onclick = pauseGame;
  $('#training-start').onclick = () => showPanel('training'); $('#training-settings').onclick = () => showPanel('training');
  $('#training-reset').onclick = () => startGame('training');
  $('#close-modal').onclick = () => { if (['dead', 'win'].includes(state.mode)) home(); else closeModal(); };
  document.querySelectorAll('[data-panel]').forEach(b => b.onclick = () => showPanel(b.dataset.panel));
  document.querySelectorAll('[data-home],.brand').forEach(b => b.onclick = e => { e.preventDefault(); home(); });
  $('#modal').addEventListener('mousedown', e => { if (e.target === $('#modal') && !['dead', 'win'].includes(state.mode)) closeModal(); });
  function clearInput() {
    releaseUltimateCharge();resetJoystick();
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
    keys.add(e.code); if (e.repeat || state.ultimate || state.cinematic) return;
    if (['Space', 'KeyW', 'ArrowUp'].includes(e.code)) jump();
    if (['KeyE', 'Digit1', 'Numpad1'].includes(e.code)) activate('red');
    if (['ShiftLeft', 'ShiftRight', 'Digit2', 'Numpad2'].includes(e.code)) activate('blue');
    if (['KeyQ', 'Digit3', 'Numpad3'].includes(e.code)) ultimate({kind:'key',code:e.code});
  });
  addEventListener('keyup', e => {keys.delete(e.code);if(state.ultimate?.input?.kind==='key'&&state.ultimate.input.code===e.code)releaseUltimateCharge();});
  canvas.addEventListener('contextmenu', e => e.preventDefault());
  function aimAt(clientX, clientY) {
    const rect = canvas.getBoundingClientRect(), mx = (clientX - rect.left) * innerWidth / rect.width / viewScale + state.camera;
    state.aim = { x: mx, y: ((clientY - rect.top) * viewHeight / rect.height - viewOffsetY) / viewScale };
    state.player.face = mx >= state.player.x ? 1 : -1;
  }
  canvas.addEventListener('mousedown', e => {
    if (e.sourceCapabilities?.firesTouchEvents) return;
    e.preventDefault(); if (orientationBlocked || state.mode !== 'play' || state.ultimate || state.cinematic) return;
    aimAt(e.clientX, e.clientY);
    if (e.button === 0) { if (touchMode && (state.red.active > 0 || state.blue.active > 0)) secondary(); else attack(); }
    if (e.button === 2) { state.mouseRight = true; secondary(); }
  });
  addEventListener('mouseup', e => { if (e.button === 2) { state.mouseRight = false; if (state.player) state.player.block = false; } });
  canvas.addEventListener('pointerdown', e => {
    if (e.pointerType !== 'touch' && e.pointerType !== 'pen') return;
    e.preventDefault(); if (orientationBlocked || state.mode !== 'play' || state.ultimate || state.cinematic) return;
    aimAt(e.clientX, e.clientY);
    if (state.red.active > 0 || state.blue.active > 0) secondary();
  });
  function bindTouchHold(selector, kind) {
    const button = $(selector);
    button.addEventListener('pointerdown', e => {
      e.preventDefault(); if (orientationBlocked || state.mode !== 'play' || state.ultimate || state.cinematic) return;
      button.setPointerCapture?.(e.pointerId);
      touchHolds.set(e.pointerId, { button, kind }); button.classList.add('pressed');
      if (kind === 'left') keys.add('KeyA');
      if (kind === 'right') keys.add('KeyD');
      if (kind === 'attack') { state.touchAttacking = true; if (!state.touchBlocking) attack(); }
      if (kind === 'block') { state.touchBlocking = true; beginGuard(); }
    });
    const release = e => {
      touchHolds.delete(e.pointerId);
      if (![...touchHolds.values()].some(hold => hold.button === button)) button.classList.remove('pressed');
      if (![...touchHolds.values()].some(hold => hold.kind === kind)) {
        if (kind === 'left') keys.delete('KeyA'); if (kind === 'right') keys.delete('KeyD');
        if (kind === 'attack') state.touchAttacking = false; if (kind === 'block') { state.touchBlocking = false; if (state.player) state.player.block = false; }
      }
    };
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(type => button.addEventListener(type, release));
    button.addEventListener('contextmenu', e => e.preventDefault());
  }
  bindTouchHold('#touch-attack', 'attack'); bindTouchHold('#touch-block', 'block');
  [['#touch-red', () => activate('red')], ['#touch-blue', () => activate('blue')]].forEach(([selector, action]) => {
    $(selector).addEventListener('pointerdown', e => { e.preventDefault(); if (!orientationBlocked && state.mode === 'play' && !state.ultimate) action(); });
    $(selector).addEventListener('contextmenu', e => e.preventDefault());
  });

  const ultimateButton=$('#touch-purple');
  ultimateButton.addEventListener('pointerdown',e=>{e.preventDefault();if(orientationBlocked||state.mode!=='play')return;if(ultimate({kind:'pointer',pointerId:e.pointerId}))ultimateButton.setPointerCapture?.(e.pointerId);});
  ultimateButton.addEventListener('pointerup',e=>{if(state.ultimate?.input?.kind==='pointer'&&state.ultimate.input.pointerId===e.pointerId)releaseUltimateCharge();});
  for(const type of ['pointercancel','lostpointercapture'])ultimateButton.addEventListener(type,e=>cancelPointerUltimate(e.pointerId));
  ultimateButton.addEventListener('contextmenu',e=>e.preventDefault());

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
    joystick.x = Math.abs(nx) > .18 ? Math.sign(nx) * Math.min(1, Math.sqrt((Math.abs(nx) - .18) / .82)) : 0;
    // Upper diagonal sectors combine horizontal movement with jumping.
    const diagonal=Math.abs(nx)>.32&&Math.abs(ny)>.32;
    joystick.y = diagonal?Math.sign(ny)*Math.max(.68,Math.abs(ny)):ny;
    pad.style.setProperty('--stick-x', `${dx}px`); pad.style.setProperty('--stick-y', `${dy}px`);
    if (joystick.y < -.55 && !joystick.upLatched) {
      joystick.upLatched = true;
      if (!state.ultimate && !state.cinematic) jump();
    } else if (joystick.y > -.28) joystick.upLatched = false;
  }
  const joystickPad = $('#touch-joystick');
  joystickPad.addEventListener('pointerdown', e => {
    e.preventDefault();
    if (!touchMode || orientationBlocked || state.mode !== 'play' || state.ultimate || state.cinematic || joystick.pointerId !== null || e.button > 0) return;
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

  // Desktop abilities are keyboard-only readouts; mobile retains touch controls.
  function guarding(){return !!(state.player?.block||state.touchBlocking||state.mouseRight);}
  function beginGuard(){const p=state.player;if(!p)return;p.block=true;p.attack=0;p.meleeSettle=0;p.castRecovery=0;p.fusionGesture=0;}
  function recallableBlue(){return [...state.projectiles].reverse().find(s=>s.type==='blue'&&s.life>0);}
  function blueDestination(orb){
    const x=Math.max(35,Math.min(WORLD-40,orb.x));let y=Math.max(135,Math.min(FLOOR,orb.y+50));
    for(const surface of state.map.surfaces)if(surface.active&&x>=surface.x&&x<=surface.x+surface.w&&surface.y>=orb.y-20&&surface.y<y)y=surface.y;
    return {x,y};
  }
  function recallBlue(orb){
    const p=state.player;if(!orb||guarding()||state.ultimate||state.cinematic||p.blueDash)return false;
    const target=blueDestination(orb),fx={fromX:p.x,fromY:p.y,toX:p.x,toY:p.y,pose:p.motion?.pose,face:p.face,life:.55,max:.55};
    state.dashTrails.push(fx);if(state.dashTrails.length>4)state.dashTrails.shift();
    p.blueDash={orbId:orb.id,fromX:p.x,fromY:p.y,targetX:target.x,targetY:target.y,t:0,duration:.24,fx};p.dashCamera=.3;
    p.attack=0;p.meleeSettle=0;p.castRecovery=0;p.fusionGesture=0;p.vx=0;p.vy=0;p.grounded=false;p.support=-1;
    ring(p.x,p.y-70,colors.blue,65,.3);sfx('charge');return true;
  }
  function updateBlueDash(dt){
    const p=state.player,dash=p.blueDash;if(!dash)return;
    const orb=state.projectiles.find(s=>s.id===dash.orbId&&s.type==='blue'&&s.life>0);
    if(!orb){p.blueDash=null;return;}
    dash.t=Math.min(dash.duration,dash.t+dt);const target=blueDestination(orb),q=dash.t/dash.duration,ease=1-Math.pow(1-q,3);
    dash.targetX=target.x;dash.targetY=target.y;p.x=dash.fromX+(target.x-dash.fromX)*ease;p.y=dash.fromY+(target.y-dash.fromY)*ease;p.vx=0;p.vy=0;p.grounded=false;p.support=-1;
    dash.fx.toX=p.x;dash.fx.toY=p.y;dash.finishing=q>=1;
  }
  function settleBlueDash(){
    const p=state.player,dash=p.blueDash;if(!dash)return;
    const orb=state.projectiles.find(s=>s.id===dash.orbId&&s.type==='blue'&&s.life>0);
    if(!orb){p.blueDash=null;return;}
    if(!dash.finishing)return;
    const target=blueDestination(orb);p.x=target.x;p.y=target.y;p.vx=0;p.vy=0;dash.fx.toX=p.x;dash.fx.toY=p.y;p.blueDash=null;p.dashCamera=.18;
    const support=supportAt(p.x,p.y-1,p.y+1);p.grounded=!!support;p.support=support?support.id:-1;if(support)p.y=support.y;
    ring(p.x,p.y-65,colors.blue,85,.4);burst(p.x,p.y-65,'#7cd9ed',settings.particles?14:4,170);
  }
  function ultimatePower(time){return 1+Math.max(0,Math.min(1,(time-B.purpleChargeGrace)/(B.purpleChargeDuration-B.purpleChargeGrace)));}
  function purpleShotRadius(power=1){return B.purpleShotRadius+(B.purpleChargedRadius-B.purpleShotRadius)*Math.max(0,Math.min(1,power-1));}
  function releaseUltimateCharge(){if(state.ultimate)state.ultimate.charging=false;}
  function cancelPointerUltimate(pointerId){const u=state.ultimate;if(!u||!u.charging||u.input?.kind!=='pointer'||u.input.pointerId!==pointerId)return;state.ultimate=null;state.player.castRecovery=.2;$('#cinema').classList.add('hidden');$('#incantation').classList.add('hidden');}
  function drawBlueDashTrails(){
    for(const fx of state.dashTrails){
      const fade=fx.life/fx.max,dx=fx.toX-fx.fromX,dy=fx.toY-fx.fromY;
      ctx.save();ctx.globalAlpha=fade*.32;line(fx.fromX,fx.fromY-65,fx.toX,fx.toY-65,'#43b7df',9);line(fx.fromX,fx.fromY-68,fx.toX,fx.toY-68,'#b7f3fa',2);
      if(fx.pose)for(let i=1;i<=(settings.particles?3:1);i++){
        const q=i/4,x=fx.fromX+dx*q,y=fx.fromY+dy*q,pose=fx.pose;ctx.save();ctx.translate(x,y);ctx.scale(fx.face*PLAYER_SCALE,PLAYER_SCALE);ctx.globalAlpha=fade*.2;
        const segment=(a,b,w)=>line(...a,...b,'#8ce3f2',w);
        for(const [a,b]of [['hip','backKnee'],['backKnee','backFoot'],['hip','frontKnee'],['frontKnee','frontFoot'],['hip','shoulder'],['shoulder','neck'],['shoulder','elbow'],['elbow','hand'],['shoulder','otherElbow'],['otherElbow','otherHand']])segment(pose[a],pose[b],4);
        circle(...pose.head,10.5,'#b3eff4');ctx.restore();
      }
      ctx.restore();
    }
  }
  function drawUltimateCharge(u){
    if(!u.charging&&u.chargeTime<B.purpleChargeGrace)return;
    const p=state.player,power=u.power||1,x=p.x,y=p.y-163,width=128;
    ctx.save();ctx.globalAlpha=.95;ctx.fillStyle='#211a32';ctx.fillRect(x-width/2-3,y-4,width+6,13);ctx.fillStyle='#cf91ff';ctx.fillRect(x-width/2,y-1,width*(power-1),7);
    ctx.fillStyle='#fff2d8';ctx.font='bold 18px "Beyond Sans",sans-serif';ctx.textAlign='center';ctx.fillText('蓄力 '+Math.round(power*100)+'%',x,y-11);
    ctx.strokeStyle='#cda1f0';ctx.lineWidth=1.5;ctx.beginPath();ctx.arc(u.x,u.y,45+(power-1)*24,state.time*.6,state.time*.6+Math.PI*1.5);ctx.stroke();ctx.restore();
  }

  function jump() { const p = state.player; if (p.grounded || p.coyote > 0) { p.grounded=false;p.support=-1;p.coyote=0;p.vy = -B.jumpSpeed; p.block = false; burst(p.x, FLOOR - 2, '#82a59f', 8, 90); } }
  function activate(type) {
    if(state.player?.blueDash||state.cinematic)return;
    if(type==='blue'){const orb=recallableBlue();if(orb){recallBlue(orb);return;}}
    if (state[type].cd > 0) return;
    if (state[type].active > 0) return;
    state[type].active = 6; state[type].cd = 0;
    ring(state.player.x, state.player.y - 58, colors[type], 90, .45);
    burst(state.player.x, state.player.y - 66, colors[type], 20, 180);
    floatText(state.player.x, state.player.y - 145, type === 'red' ? '赫' : '蒼', colors[type]); sfx('charge');
  }
  function attack(carry=0) {
    if (state.attackCd > 1e-7 || guarding() || state.ultimate || state.cinematic || state.player?.blueDash) return;
    const p = state.player, red = state.red.active > 0, blue = state.blue.active > 0;
    p.strikeStart=p.attack<=0&&p.motion?.pose?blendPose(p.motion.pose,p.motion.pose,0):null;
    p.comboIndex = p.comboTimer > 0 ? (p.comboIndex + 1) % 3 : 0; p.comboTimer = 1.15; p.action = 'strike';
    const carried=Math.max(0,Math.min(.035,carry));state.attackCd = B.attackCooldown-carried;p.attack=.28-carried;p.meleeSettle=.12;p.strikeRed=red;p.strikeBlue=blue;state.meleeSerial++;p.block=false;sfx('punch');
    state.slashes.push({ x: p.x + p.face * 43, y: p.y - 58, face: p.face, life: .22, max: .22, color: red && blue ? colors.purple : red ? colors.red : blue ? colors.blue : '#557b70', combo:p.comboIndex, dual:red&&blue, blue, red, big: red || blue });
    let hits = 0;
    const attackDamage=red?(blue?B.dualMelee:B.redMelee):blue?B.blueMelee:p.comboIndex===2?B.finisherDamage:B.normalDamage;
    for (const e of state.enemies) {
      if (e.dead) continue;
      const dx = (e.x - p.x) * p.face, dy = Math.abs(e.y - p.y);
      if (dx > -22 && dx < (blue ? 520 : 102) && dy < (blue ? 150 : 83)) {
        const fromX=e.x,fromY=e.y-88;
        if (blue && dx > 95) {
          const old = e.x; e.x = Math.max(35,Math.min(WORLD-40,p.x+p.face*66)); e.y = Math.max(135,Math.min(FLOOR,p.y));e.support=-1;e.grounded=p.grounded;
          for (let i = 0; i < (settings.particles?8:3); i++) burst(old + (e.x - old) * i / 8, e.y - 50, colors.blue, 1, 30);
          ring(p.x + p.face * 66, p.y - 38, colors.blue, 50, .3);
        }
        // Attraction cancels old launch momentum so the next close strike can connect.
        if(blue){e.vx=0;e.vy=0;e.repel=0;e.trail=[];state.pullTrails.push({fromX,fromY,toX:e.x,toY:e.y-88,dual:red,life:.24,max:.24});if(state.pullTrails.length>24)state.pullTrails.shift();}
        damage(e, attackDamage, red ? 0 : p.face * 95, red&&blue?(p.comboIndex===0?colors.blue:p.comboIndex===1?colors.red:colors.purple):red?colors.red:blue?colors.blue:colors.mint,undefined,{combo:p.comboIndex,dual:red&&blue,blue,red,face:p.face});
        if(red&&!blue&&!e.dead)repelEnemy(e,p.x,p.y-60,B.redMeleeRepel,p.face);
        hits++;
      }
    }
    meleeTargets(red,blue,attackDamage);
    if(hits&&red&&!blue)repulsionWave(p.x+p.face*62,p.y-60,170);
    if (hits) { shake(red ? (p.comboIndex===2?8:4) : 3); sfx('hit'); }
  }
  function secondary() {
    const p = state.player;if(p.block||state.touchBlocking||state.ultimate||state.cinematic||p.blueDash)return;
    const types = ['red', 'blue'].filter(k => state[k].active > 0);
    if (!types.length) { beginGuard(); return; }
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
  const PLAYER_UPPER_ARM=23,PLAYER_FOREARM=23;
  function playerArm(root,target,bend=1){
    const dx=target[0]-root[0],dy=target[1]-root[1],distance=Math.hypot(dx,dy),reach=Math.min(PLAYER_UPPER_ARM+PLAYER_FOREARM-.05,Math.max(.05,distance));
    const ux=distance>.0001?dx/distance:1,uy=distance>.0001?dy/distance:0;
    const along=(PLAYER_UPPER_ARM**2-PLAYER_FOREARM**2+reach**2)/(2*reach),height=Math.sqrt(Math.max(0,PLAYER_UPPER_ARM**2-along**2));
    return {elbow:[root[0]+ux*along-uy*height*bend,root[1]+uy*along+ux*height*bend],hand:[root[0]+ux*reach,root[1]+uy*reach]};
  }
  function fitPlayerArms(pose,casting=false){
    const root=pose.shoulder,front=playerArm(root,pose.hand),finger=pose.finger?[pose.finger[0]-pose.hand[0],pose.finger[1]-pose.hand[1]]:null;
    pose.elbow=front.elbow;pose.hand=front.hand;
    if(finger)pose.finger=[front.hand[0]+finger[0],front.hand[1]+finger[1]];
    const support=Object.hasOwn(pose,'support'),handKey=support?'support':'otherHand',elbowKey=support?'supportElbow':'otherElbow';
    if(casting)pose[handKey]=[front.elbow[0]+(front.hand[0]-front.elbow[0])*.45,front.elbow[1]+(front.hand[1]-front.elbow[1])*.45];
    const rear=playerArm(root,pose[handKey]||pose.support);pose[elbowKey]=rear.elbow;pose[handKey]=rear.hand;
    return pose;
  }
  function drawBlindfold(x,y){
    ctx.save();ctx.fillStyle='#11151c';ctx.strokeStyle='#11151c';ctx.lineCap='round';ctx.lineJoin='round';
    ctx.beginPath();ctx.moveTo(x-10.6,y-4.8);ctx.quadraticCurveTo(x,y-6,x+10.6,y-4);ctx.lineTo(x+10.2,y+3.3);ctx.quadraticCurveTo(x,y+5.4,x-10.3,y+3.7);ctx.closePath();ctx.fill();
    line(x-10,y-1,x-14,y+1,'#11151c',3);line(x-13,y+1,x-18,y+5,'#11151c',2.6);line(x-13,y+1,x-17,y-3,'#11151c',2.4);
    line(x-7,y-3.5,x+6,y-3.8,'#454951',.8);ctx.restore();
  }

  const CAST_SCALE=1.2,CAST_RECOVERY=.58;
  const CAST_FRAMES=[
    {t:0,head:[-3,-61],neck:[-1,-50],shoulder:[-1,-46],hip:[-4,-25],backKnee:[-17,-12],backFoot:[-26,0],frontKnee:[16,-14],frontFoot:[25,0],elbow:[13,-39],hand:[21,-42],supportElbow:[5,-28],support:[14,-39],finger:[28,-44]},
    {t:.5,head:[-6,-64],neck:[-2,-52],shoulder:[-2,-47],hip:[-7,-25],backKnee:[-20,-11],backFoot:[-28,0],frontKnee:[16,-14],frontFoot:[26,0],elbow:[18,-48],hand:[32,-55],supportElbow:[12,-30],support:[22,-49],finger:[40,-58]},
    {t:1.15,head:[-7,-65],neck:[-2,-53],shoulder:[-2,-47],hip:[-8,-25],backKnee:[-21,-11],backFoot:[-29,0],frontKnee:[17,-13],frontFoot:[27,0],elbow:[20,-54],hand:[43,-61],supportElbow:[13,-32],support:[28,-56],finger:[53,-65]},
    {t:2.25,head:[-7,-65],neck:[-2,-53],shoulder:[-2,-47],hip:[-8,-25],backKnee:[-21,-11],backFoot:[-29,0],frontKnee:[17,-13],frontFoot:[27,0],elbow:[20,-54],hand:[43,-61],supportElbow:[13,-32],support:[28,-56],finger:[53,-65]},
    {t:2.66,head:[-1,-64],neck:[3,-52],shoulder:[3,-47],hip:[-5,-25],backKnee:[-22,-11],backFoot:[-30,0],frontKnee:[18,-13],frontFoot:[28,0],elbow:[29,-55],hand:[51,-62],supportElbow:[20,-34],support:[35,-58],finger:[61,-66]},
    {t:2.8,head:[3,-63],neck:[6,-51],shoulder:[6,-47],hip:[-4,-25],backKnee:[-22,-11],backFoot:[-30,0],frontKnee:[19,-13],frontFoot:[29,0],elbow:[35,-55],hand:[58,-62],supportElbow:[24,-34],support:[41,-58],finger:[68,-66]}
  ];
  const REST_CAST={t:CAST_RECOVERY,head:[0,-61],neck:[0,-50],shoulder:[0,-46],hip:[0,-25],backKnee:[-12,-13],backFoot:[-17,0],frontKnee:[13,-13],frontFoot:[20,0],elbow:[15,-43],hand:[18,-13],supportElbow:[-8,-42],support:[-18,-13],finger:[18,-13]};
  const RECOVER_FRAMES=[{...CAST_FRAMES[5],t:0},{...CAST_FRAMES[2],t:.13,head:[-12,-63],shoulder:[-7,-46],neck:[-7,-51],hip:[-9,-25],hand:[38,-55],finger:[46,-58],support:[24,-50]},REST_CAST];
  function blendCast(frames,time){
    const clamped=Math.max(0,Math.min(time,frames[frames.length-1].t));let a=frames[0],b=frames[frames.length-1];
    for(let i=1;i<frames.length;i++)if(clamped<=frames[i].t){a=frames[i-1];b=frames[i];break;}
    const q=b.t===a.t?1:(clamped-a.t)/(b.t-a.t),s=q*q*(3-2*q),pose={};
    for(const key of Object.keys(a))if(key!=='t')pose[key]=[a[key][0]+(b[key][0]-a[key][0])*s,a[key][1]+(b[key][1]-a[key][1])*s];
    return pose;
  }
  function castPose(time,recovering=false){const pose=humanActionPose(blendCast(recovering?RECOVER_FRAMES:CAST_FRAMES,time));return fitPlayerArms(pose,!recovering);}
  function castAnchor(player,time,face=player.face){const pose=castPose(time);return {x:player.x+face*(pose.finger[0]*CAST_SCALE+67),y:player.y+pose.finger[1]*CAST_SCALE-4};}

  function ultimate(input=null) {
    if (state.mode!=='play'||state.ultimateCd > 0 || state.ultimate || state.cinematic || guarding() || state.player?.blueDash) return false;
    const p = state.player;
    const anchor=castAnchor(p,0);state.ultimate = { t: 0, ...anchor, face: p.face,charging:!!input,chargeTime:0,power:1,input };p.castFace=p.face;p.castRecovery=0;p.fusionGesture=0;p.attack=0;p.meleeSettle=0;p.crouch=false;
    state.ultimateCd = state.session === 'training' && training.freeCooldown ? 0 : B.ultimateCooldown; p.vx = 0; p.block = false; state.mouseRight = false;
    state.aftermath = 5;
    $('#cinema').classList.remove('hidden'); sfx('ultimate');return true;
  }
  function ultimateEnemyHit(e,ratio,force,label){
    if(e.dead||!state.enemies.includes(e))return;
    const execute=e.hp<=B.purpleExecuteHp,amount=execute?e.hp:percentDamage(e,ratio);
    damage(e,amount,force,colors.purple,execute?'擊破':label);
  }
  function damage(e, amount, force, color, label, melee=null, kind='') {
    if (e.dead) return;
    const crush=kind==='infinityCrush';
    if(!crush)interruptInfinityRecovery(e);
    if(!crush)interruptEnemyAttack(e);else e.attackMotion=null;
    if(!crush)state.impacts.push({x:e.x,y:e.y-88,color,life:.24,max:.24,big:amount>=65,melee});if(melee)beginEnemyHit(e,melee);else e.hitReaction=null;
    e.infinityStrike=null;
    e.hp = Math.max(0, Math.round((e.hp - amount)*100)/100); e.vx += force; e.vy = Math.min(e.vy, -Math.min(Math.abs(force) * .21, 170));
    e.flash = crush?0:.16; e.hit = .3; e.windup = 0; e.attacking = 0;
    if(crush){
      e.infinityCrushText=(e.infinityCrushText||0)+amount;
      if(e.infinityCrushClock>=.25||e.hp<=0){floatText(e.x,e.y-158,`−${Math.round(e.infinityCrushText*100)/100}`,color);e.infinityCrushText=0;e.infinityCrushClock=0;}
    }else{
      burst(e.x, e.y - 88, color, amount > 100 ? 32 : 15, amount > 100 ? 370 : 220);
      ring(e.x, e.y - 88, color, amount > 100 ? 80 : 36, .35);
      floatText(e.x, e.y - 158, label || `${amount.toLocaleString()}`, color);
    }
    if (e.hp <= 0) { if(crush)startInfinityCrushDeath(e);e.dead = true; state.kills++; if(!crush)burst(e.x, e.y - 50, color, 24, 260); }
  }
  function repelEnemy(e, x, y, strength, fixedDirection = 0) {
    const dx = e.x - x, dy = e.y - 50 - y;
    const direction = fixedDirection || (Math.abs(dx) < 12 ? (e.id % 2 ? -1 : 1) : Math.sign(dx));
    e.vx = direction * strength;
    e.vy = -600 - Math.max(0, -dy / Math.max(1, Math.hypot(dx, dy))) * 280;
    e.hitReaction=null;e.repel = 1.25; e.hit = .7; e.gravityHeld = false; e.windup = 0; e.attacking = 0;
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
      damage(e, B.redBlast, 0, colors.red);
      if (!e.dead) repelEnemy(e, s.x, s.y, 2100);
      count++;
    }
    for(const target of state.map.targets)if(Math.hypot(target.x-s.x,target.y-s.y)<=RED_BLAST_RADIUS)damageTarget(target,B.redBlast,'red');
    state.redResidues.push({ id: s.id, x: s.x, y: s.y, life: 4 });
    repulsionWave(s.x, s.y, RED_BLAST_RADIUS);
    burst(s.x, s.y, colors.red, 60, 760); shake(22); sfx('ultimate');
    floatText(s.x, s.y - 90, '赫', colors.red);
  }
  function checkGroundFusion() {
    for (const residue of state.redResidues) {
      if (residue.life <= 0) continue;
      const field = state.projectiles.find(s => s.type === 'blue' && s.phase === 'field' && s.life > 0 && Math.hypot(s.x - residue.x, s.y - residue.y) <= GROUND_FUSION_TOLERANCE);
      if (!field) continue;
      residue.life = 0; field.life = 0;
      const x = (field.x + residue.x) / 2, y = (field.y + residue.y) / 2;
      state.groundFusions.push({ id: ++state.projectileId, x, y, t: 0, exploded: false, life: 1.6, fusion:true });
      state.player.fusionGesture=.65;state.aftermath = 5; ring(x, y, '#a279dc', 260, .6); shake(10);
      sfx('charge');
    }
    state.redResidues = state.redResidues.filter(r => r.life > 0);
    state.projectiles = state.projectiles.filter(s => s.life > 0);
  }
  function explodeGroundFusion(g) {
    g.exploded = true; g.life = 1.6;state.ultimateBursts.push({x:g.x,y:g.y,t:0,life:2.25,kind:'ground',radius:GROUND_BLAST_RADIUS,seed:g.id});if(state.ultimateBursts.length>8)state.ultimateBursts.shift();
    let count = 0;
    for (const e of state.enemies) if (!e.dead && Math.hypot(e.x - g.x, e.y - 50 - g.y) <= GROUND_BLAST_RADIUS) {
      ultimateEnemyHit(e,B.purpleBlastRatio,0,`${B.purpleBlastRatio*100}% · 爆裂`); count++;
    }
    for(const target of state.map.targets)if(Math.hypot(target.x-g.x,target.y-g.y)<=GROUND_BLAST_RADIUS)damageTarget(target,percentDamage(target,B.purpleBlastRatio),'purple');
    for (const object of state.scenery) {
      const closestX = Math.max(object.x - object.w / 2, Math.min(g.x, object.x + object.w / 2));
      const closestY = Math.max(object.y - object.h, Math.min(g.y, object.y));
      if (Math.hypot(closestX - g.x, closestY - g.y) <= GROUND_BLAST_RADIUS) destroyScenery(object, Math.sign(object.x - g.x) || 1,g.x);
    }
    const p = state.player;
    let selfDamage = 0;
    if (Math.hypot(p.x - g.x, p.y - 50 - g.y) <= GROUND_BLAST_RADIUS) {
      selfDamage = Math.round(p.maxHp * (1 - SAME_ORIGIN_REDUCTION));
      noteInfinityHit();p.hp = Math.max(0, p.hp - selfDamage);awakenInfinity(); p.hurt = .9; p.vx = (Math.sign(p.x - g.x) || -p.face) * 850; p.vy = -360;
      floatText(p.x, p.y - 145, `−${selfDamage}`, '#f0bde7');
    }
    state.lastGroundBlast = { x: g.x, y: g.y, radius: GROUND_BLAST_RADIUS, selfDamage, kills: count };
    const groundReach = Math.sqrt(Math.max(0, GROUND_BLAST_RADIUS ** 2 - (FLOOR - g.y) ** 2));
    if(groundReach>0)for (let x = Math.max(0, g.x - groundReach); x <= Math.min(WORLD, g.x + groundReach); x += 40) state.scars.push({ x, w: 38 + Math.random() * 25, seed: state.scars.length });
    if(groundReach>0)state.scars.push({kind:'blast',x:g.x,w:groundReach*2,seed:g.id});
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
      // Fusion is visual buildup only; all damage happens at detonation.
      if (!g.exploded && g.t >= B.purpleFusionDuration) explodeGroundFusion(g);
      else if (g.exploded) g.life -= dt;
    }
    state.groundFusions = state.groundFusions.filter(g => !g.exploded || g.life > 0);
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
    return Array.from({ length: Math.ceil(WORLD/232) }, (_, i) => ({ x: 80 + i * 232 + Math.sin(i * 2) * 28, y: FLOOR - 22,
      w: 76 + i % 3 * 28, h: 112 + i % 4 * 38, type: i % 5 === 3 ? 'tree' : i % 4 === 2 ? 'tower' : 'building', seed: i, destroyed: false }));
  }
  function segmentDistance(px, py, ax, ay, bx, by) {
    const dx = bx - ax, dy = by - ay, length = dx * dx + dy * dy;
    const t = length ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / length)) : 0;
    return Math.hypot(px - ax - dx * t, py - ay - dy * t);
  }
  function destroyScenery(object, direction,blastX=null,options={}) {
    if (object.destroyed) return;
    object.destroyed = true; state.destroyed++;
    const violent=Number.isFinite(blastX)||!!options.purple,power=Math.max(1,Math.min(2,options.power||1)),charge=power-1;
    if(violent)object.collapse={t:0,life:options.purple?1.05+charge*.3:.9,delay:Number.isFinite(blastX)?Math.min(.18,Math.abs(object.x-blastX)/GROUND_BLAST_RADIUS*.18):0,direction,power,chunks:buildPurpleCollapse(object,direction,power)};
    if(options.purple)purpleImpact(object.x,object.y-object.h*.45,power,direction,'building');
    ring(object.x, object.y - object.h * .45, '#b583f2', object.w + 75, .65);
    burst(object.x, object.y - object.h * .4, '#a67bcd', 30, 320);
    const amount = settings.particles ? (violent?Math.round((touchMode?18:22)+charge*(touchMode?8:12)):16) : (violent?6:5);
    for (let i = 0; i < amount; i++) {
      if (state.debris.length >= 220) break;
      state.debris.push({ x: object.x + (Math.random() - .5) * object.w, y: object.y - Math.random() * object.h,
        vx: direction * ((violent?240:100) + Math.random() * (violent?580:400))*(1+charge*.55), vy: (-(violent?180:80) - Math.random() * (violent?450:340))*(1+charge*.3),
        w: 5 + Math.random() * (violent&&i<4?34+charge*15:19), h: 5 + Math.random() * (violent&&i<4?48+charge*18:24), angle: Math.random() * 6,
        spin: (Math.random() - .5) * 10, life: 4, color: violent?(i%3===0?'#d0c7c0':object.type==='tree'?'#92846c':'#8b8792'):(i % 3 === 0 ? '#b18ada' : '#8d809f') });
    }
  }
  function updateProjectiles(dt, only=null) {
    for (const s of state.projectiles) {
      if(only && s!==only)continue;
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
        const ratio=s.damageRatio??B.purpleShotRatio;ultimateEnemyHit(e,ratio,direction*1200,`${Math.round(ratio*10000)/100}% · 貫穿`);
        purpleImpact(e.x,e.y-60,s.power||1,direction,'enemy',e);sfx('hit');
      }
      if (s.type === 'purple') {
        for(const target of state.map.targets)if(!s.hit.has(target)&&segmentDistance(target.x,target.y,oldX,oldY,s.x,s.y)<s.r+35){s.hit.add(target);if(damageTarget(target,percentDamage(target,s.damageRatio??B.purpleShotRatio),'purple'))purpleImpact(target.x,target.y,s.power||1,Math.sign(s.vx),'mechanism');}
        const minX = Math.min(oldX, s.x) - s.r, maxX = Math.max(oldX, s.x) + s.r;
        for (const object of state.scenery) if (!object.destroyed && object.x + object.w / 2 > minX && object.x - object.w / 2 < maxX &&
          s.y + s.r > object.y - object.h && s.y - s.r < object.y + 20) destroyScenery(object, Math.sign(s.vx),null,{purple:true,power:s.power||1});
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
    if(!only)checkGroundFusion();
  }
  function gravityAnchor(field){return blueDestination(field);}
  function applyGravity(dt) {
    for(const s of state.projectiles)if(s.type==='blue'&&s.phase==='field')for(const target of state.map.targets)if(!s.hit.has(target)&&Math.hypot(target.x-s.x,target.y-s.y)<90){s.hit.add(target);damageTarget(target,B.blueBall,'blue');}
    const fields = [...state.projectiles.filter(s => s.type === 'blue' && s.life > 0),...state.groundFusions.filter(g=>!g.exploded).map(g=>({...g,fusion:true}))];
    for (const e of state.enemies) {
      e.gravityHeld = false;e.gravitySource=null;
      if (e.dead) continue;
      let nearest, nearestDistance = Infinity;
      for (const field of fields) {
        const distance = Math.hypot(e.x - field.x, e.y - 50 - field.y);
        if (distance < (field.fusion?860:GRAVITY_RADIUS) && distance < nearestDistance) { nearest = field; nearestDistance = distance; }
      }
      if (!nearest) continue;
      const s = nearest, pull = 1 - Math.exp(-22 * dt), target=gravityAnchor(s),targetX=target.x,targetY=target.y;
      e.x = Math.max(35,Math.min(WORLD-40,e.x+(targetX-e.x)*pull));e.y=Math.max(135,Math.min(FLOOR,e.y+(targetY-e.y)*pull));
      if (Math.hypot(e.x - targetX, e.y - targetY) < 12) { e.x = targetX; e.y = targetY; }
      e.vx = 0; e.vy = 0; e.repel = 0; e.trail = []; e.gravityHeld = true;e.gravitySource=(s.fusion?'fusion:':'blue:')+s.id; e.grounded=false;e.support=-1;e.windup = 0; e.attacking = 0;
      if (Math.random() < .14) burst(e.x, e.y - 50, '#4eb9e0', 2, 45);
      if (!s.fusion && Math.hypot(e.x - targetX, e.y - targetY) < 42 && !s.hit.has(e)) {
        s.hit.add(e); damage(e, B.blueBall, 0, colors.blue); e.vx = 0; e.vy = 0;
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

    const quake = settings.shake ? Math.min(6, state.shake * .25) : 0;
    $('#game').style.setProperty('--quake-x', `${(Math.random() - .5) * quake}px`);
    $('#game').style.setProperty('--quake-y', `${(Math.random() - .5) * quake}px`);
  }
  function playerCameraTarget(){return Math.max(minimumCamera(),Math.min(WORLD-state.width,state.player.x-state.width*.3));}
  function updateCinematic(dt){
    const cinematic=state.cinematic,p=state.player;
    if(cinematic.phase==='flight'){
      updateProjectiles(dt,cinematic.shot);
      if(state.projectiles.includes(cinematic.shot)){
        const target=Math.max(minimumCamera(),Math.min(WORLD-state.width,cinematic.shot.x-state.width*.45));
        state.camera+=(target-state.camera)*Math.min(1,dt*9);
      }else cinematic.phase='return';
    }
    if(cinematic.phase==='return'){
      const target=playerCameraTarget();
      state.camera+=(target-state.camera)*Math.min(1,dt*7);
      if(Math.abs(state.camera-target)<=2){state.camera=target;state.cinematic=null;}
    }
    // The shot and its presentation run on real time; world simulation resumes next frame.
    p.castRecovery=Math.max(0,p.castRecovery-dt);updatePlayerMotion(dt);updateFX(dt);updateHUD();
  }
  function update(dt) {
    if (orientationBlocked) return;
    state.time += dt;
    if (state.mode !== 'play') return;
    updateAtmosphere(dt);
    const p = state.player,previousPlayerX=p.x;awakenInfinity();
    if(state.cinematic){updateCinematic(dt);return;}
    if (state.ultimate) {
      const u = state.ultimate;
      if(u.charging){u.chargeTime=Math.min(B.purpleChargeDuration,u.chargeTime+dt);u.power=ultimatePower(u.chargeTime);if(u.chargeTime>=B.purpleChargeDuration)u.charging=false;}
      u.t += dt*(u.charging?.45:1);p.face=u.face;Object.assign(u,castAnchor(p,Math.min(2.8,u.t),u.face));
      if (u.t > 1.2 && Math.random() < .55) burst(u.x, u.y, u.t > 1.8 ? colors.purple : (Math.random() < .5 ? colors.red : colors.blue), 1, 80);
      if (u.t >= 2.8) {
        const shot={type:'purple',damageRatio:B.purpleShotRatio*(u.power||1),power:u.power||1,x:u.x,y:u.y,vx:u.face*900,vy:0,life:5.5,r:purpleShotRadius(u.power),hit:new Set(),pulse:0,trailX:u.x};
        state.projectiles.push(shot);state.cinematic={phase:'flight',shot};clearInput();
        state.ultimateBursts.push({x:u.x,y:u.y,t:0,life:1,kind:'launch',radius:shot.r});if(state.ultimateBursts.length>8)state.ultimateBursts.shift();
        burst(u.x, u.y, colors.purple, 75, 600); ring(u.x, u.y, colors.purple, shot.r*2.1, .65);
        shake(26); state.flash = .3; state.aftermath = 5; p.castRecovery=CAST_RECOVERY;p.castFace=u.face;state.ultimate = null; $('#cinema').classList.add('hidden'); sfx('ultimate');
      }
      updatePlayerMotion(dt);updateFX(dt);updateHUD();return;
    }
    updateInfinityRegen(dt);
    state.elapsed += dt;
    for (const k of ['red', 'blue']) {
      const skill = state[k];
      if (skill.active > 0) {
        const remaining = skill.active - dt;
        skill.active = Math.max(0, remaining);
        if (remaining <= 0) skill.cd = Math.max(0, skillCooldown() + remaining);
      } else skill.cd = Math.max(0, skill.cd - dt);
    }
    const attackCarry=Math.max(0,dt-state.attackCd);
    state.ultimateCd = Math.max(0, state.ultimateCd - dt); state.attackCd = Math.max(0, state.attackCd - dt); state.shootCd = Math.max(0, state.shootCd - dt);
    updateStage(dt);
    if(state.mode!=='play')return;
    for(const timer of ['waterClock','pulseHurt','wallHurt'])p[timer]=Math.max(0,(p[timer]||0)-dt);
    p.castRecovery=Math.max(0,(p.castRecovery||0)-dt);p.fusionGesture=Math.max(0,(p.fusionGesture||0)-dt);
    p.comboTimer = Math.max(0, p.comboTimer - dt); p.attack = Math.max(0, p.attack - dt); p.hurt = Math.max(0, p.hurt - dt); p.land = Math.max(0, p.land - dt);
    if(p.attack<=0)p.meleeSettle=Math.max(0,(p.meleeSettle||0)-dt);
    if (state.mouseRight) secondary(); else p.block = state.touchBlocking;
    if (state.touchAttacking && !p.block) attack(attackCarry);
    const keyboardMove = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
    const move = keyboardMove || joystick.x;
    if(move||p.attack>0||p.block)p.castRecovery=0;
    p.crouch = false;
    const wind=state.session==='stage'&&state.map.level.wind&&p.x>500&&p.x<3100?Math.sin(state.map.time*.8)*110:0;
    const targetSpeed = move * (p.block ? B.guardSpeed : B.moveSpeed)+wind;
    p.vx += (targetSpeed - p.vx) * Math.min(1, dt * (p.hurt > .5 ? 3 : 20));
    if (move && p.attack <= 0 && !p.block) p.face = Math.sign(move);
    p.dashCamera=Math.max(0,p.dashCamera-dt);if(p.blueDash)updateBlueDash(dt);else advanceBody(p,dt);updatePlayerMotion(dt);
    state.camera += (playerCameraTarget() - state.camera) * Math.min(1, dt * (p.blueDash||p.dashCamera>0?22:5));
    state.camera = Math.max(minimumCamera(), state.camera);
    updateEnemies(dt);
    if(state.mode!=='play'){updateHUD();return;}
    updateProjectiles(dt);settleBlueDash();
    updateGroundFusions(dt);
    if(state.mode!=='play'){updateHUD();return;}
    applyGravity(dt);
    resolveInfinityBodies(dt,previousPlayerX);
    updateFX(dt); updateHUD();
    checkStage(dt);
  }
  function updateFX(dt) {
    updateInfinityFX(dt);
    if(!state.ultimate&&!state.cinematic){for(const fx of state.crushBursts)fx.t+=dt;state.crushBursts=state.crushBursts.filter(fx=>fx.t<fx.life);}
    for(const object of state.scenery)if(object.collapse){object.collapse.t+=dt;if(object.collapse.t>=object.collapse.life+object.collapse.delay)delete object.collapse;}
    for(const fx of state.dashTrails)fx.life-=dt;state.dashTrails=state.dashTrails.filter(fx=>fx.life>0);
    for(const fx of state.pullTrails)fx.life-=dt;state.pullTrails=state.pullTrails.filter(fx=>fx.life>0);
    for(const fx of state.ultimateBursts)fx.t+=dt;state.ultimateBursts=state.ultimateBursts.filter(fx=>fx.t<fx.life);
    for(const fx of state.purpleImpacts)fx.t+=dt;state.purpleImpacts=state.purpleImpacts.filter(fx=>fx.t<fx.life);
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
    updateIncantation();
    const p = state.player; if (!p) return;
    $('#objective').textContent=objectiveText();
    updateInfinityHUD();
    $('#health').style.width = `${p.hp}%`; $('#hp-label').textContent = `${p.hp} / 100`;
    const red = state.red.active > 0, blue = state.blue.active > 0,recall=recallableBlue();
    $('#stance').textContent = state.ultimate ? (state.ultimate.charging?'蓄力 '+Math.round(state.ultimate.power*100)+'%':'術式融合中') : p.blueDash?'蒼 · 位移':red && blue ? '雙重附魔 · 共鳴' : red ? '赫' : blue ? '蒼' : p.block ? '格擋中' : '通常狀態';
    const pendingGround = state.groundFusions.find(g => !g.exploded && Math.hypot(p.x - g.x, p.y - 50 - g.y) <= GROUND_BLAST_RADIUS);
    if (pendingGround) $('#stance').textContent = `芷 ${Math.max(0, B.purpleFusionDuration - pendingGround.t).toFixed(1)}s`;
    const progress = state.session === 'training' ? state.kills / Math.max(1, state.enemies.length) * 100 : Math.max(0, Math.min(100, (p.x - 190) / (END - 190) * 100));
    $('#progress').style.width = `${progress}%`; $('#distance').textContent = state.session === 'training' ? `${state.enemies.length - state.kills}/${state.enemies.length} 存活` : `${Math.round(progress)}%`;
    $('#training-stats').textContent = `HP ${training.hp.toLocaleString()} · 佈景摧毀 ${state.destroyed}/${state.scenery.length}`;
    ['red', 'blue'].forEach(k => {
      const el = $(`#skill-${k}`), skill = state[k]; el.classList.toggle('active', skill.active > 0||k==='blue'&&!!recall);
      el.querySelector('.cooldown').textContent = k==='blue'&&recall?'位移就緒':skill.active > 0 ? `持有 ${skill.active.toFixed(1)}s` : skill.cd > 0 ? `冷卻 ${skill.cd.toFixed(1)}s` : '就緒';
      el.querySelector('.skill-meter').style.width = `${(skill.active > 0 ? skill.active / 6 : skill.cd > 0 ? 1 - skill.cd / B.skillCooldown : 1) * 100}%`;
      el.querySelector('.skill-meter').style.opacity = skill.active > 0 ? 1 : .35;
      el.style.setProperty('--charge-angle', ((k==='blue'&&recall?1:skill.active > 0 ? 1 : skill.cd > 0 ? 1-skill.cd/B.skillCooldown : 1)*360)+'deg');
    });
    const q = $('#skill-purple'), ready = state.ultimateCd <= 0 && !state.ultimate;
    const ultimateAngle=(state.ultimateCd>0?1-state.ultimateCd/B.ultimateCooldown:ready?1:0)*360+'deg';
    q.style.setProperty('--charge-angle',ultimateAngle);$('#touch-purple').style.setProperty('--charge-angle',ultimateAngle);
    q.classList.toggle('ready', ready); q.classList.toggle('locked', !ready && state.ultimateCd <= 0 && !state.ultimate);
    q.querySelector('.cooldown').textContent = state.ultimate ? (state.ultimate.charging?'蓄力 '+Math.round(state.ultimate.power*100)+'%':'融合中') : state.ultimateCd > 0 ? `${state.ultimateCd.toFixed(1)}s` : ready ? '可釋放' : '就緒';
    q.querySelector('.skill-meter').style.width = `${(state.ultimateCd > 0 ? 1 - state.ultimateCd / B.ultimateCooldown : ready ? 1 : 0) * 100}%`;
    ['red', 'blue'].forEach(k => {
      const button = $(`#touch-${k}`), skill = state[k];
      button.classList.toggle('enchanted', skill.active > 0||k==='blue'&&!!recall); button.classList.toggle('cooling', skill.cd > 0 && skill.active <= 0&&!(k==='blue'&&recall));
      button.style.setProperty('--charge-angle', ((k==='blue'&&recall?1:skill.active > 0 ? 1 : skill.cd > 0 ? 1-skill.cd/B.skillCooldown : 1)*360)+'deg');
      button.querySelector('small').textContent = k==='blue'&&recall?'位移就緒':skill.active > 0 ? `持有 ${skill.active.toFixed(1)}s` : skill.cd > 0 ? `${skill.cd.toFixed(1)}s` : '就緒';
    });
    $('#touch-purple').classList.toggle('enchanted', ready);
    $('#touch-purple').querySelector('small').textContent = state.ultimate ? (state.ultimate.charging?'蓄力 '+Math.round(state.ultimate.power*100)+'%':'融合中') : state.ultimateCd > 0 ? `${state.ultimateCd.toFixed(1)}s` : '就緒';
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
        drawSceneryCollapse(o,body,edge);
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
      ctx.textAlign = 'center'; ctx.font = `bold ${touchMode ? 20 : 14}px "Beyond Sans", "Microsoft JhengHei",sans-serif`; ctx.fillStyle = state.storm > .4 ? '#8ce2ff' : '#156e98';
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
  // Bounded, procedural layers keep the cinematic readable on mobile.
  function drawEnergyCrown(x,y,r,t,power=1,inward=true) {
    const count=settings.particles?(touchMode?12:18):6;
    ctx.save();ctx.translate(x,y);ctx.globalCompositeOperation='lighter';
    glow(0,0,r*2.1,'#7941e6',.35*power);
    for(let k=0;k<3;k++){
      const rr=r*(.68+k*.23),angle=t*(k%2?-.5:.38)+k*.8;
      ctx.save();ctx.rotate(angle);ctx.globalAlpha=(.25+k*.07)*power;
      ctx.strokeStyle=k===1?'#ffbcda':k===2?'#f8dfa6':'#84dcff';ctx.lineWidth=k===1?2.3:1.2;
      ctx.beginPath();ctx.ellipse(0,0,rr,rr*(k===1?.34:.76),k*.7,0,Math.PI*2);ctx.stroke();
      for(let i=0;i<count;i++){
        const a=i/count*Math.PI*2,span=.035+((i+k)%3)*.025;
        ctx.beginPath();ctx.arc(0,0,rr,a,a+span);ctx.stroke();
        const inner=rr+5,outer=rr+(i%3===0?18:9);
        line(Math.cos(a)*inner,Math.sin(a)*inner,Math.cos(a)*outer,Math.sin(a)*outer,k===2?'#ffe3b0':'#d2a8ff',1.5);
      }
      ctx.restore();
    }
    if(inward)for(let i=0;i<count;i++){
      const phase=(t*.46+i/count)%1,a=i*2.399+t*.25,outer=r*(.4+(1-phase)*1.15),inner=outer-25-phase*35;
      ctx.globalAlpha=Math.sin(phase*Math.PI)*power*.6;
      line(Math.cos(a)*outer,Math.sin(a)*outer,Math.cos(a+.035)*inner,Math.sin(a+.035)*inner,i%3===0?'#ffe6bb':i%2?'#91deff':'#f3a3d6',1.3);
      circle(Math.cos(a)*inner,Math.sin(a)*inner,1.5,'#fff7e2');
    }
    ctx.restore();
  }
  function drawFusionThreads(x,y,t,progress,radius) {
    const count=settings.particles?(touchMode?8:12):4;
    ctx.save();ctx.translate(x,y);ctx.globalCompositeOperation='lighter';
    for(let i=0;i<count;i++){
      const a=i/count*Math.PI*2+t*.3,reach=radius*(.8+Math.sin(i*3.1)*.15),end=a+1.1+progress;
      ctx.globalAlpha=(.18+progress*.2)*(i%2?.8:1);ctx.strokeStyle=i%2?'#72cfff':'#ff9ebc';ctx.lineWidth=i%3===0?3:1.2;
      ctx.beginPath();ctx.moveTo(Math.cos(a)*reach,Math.sin(a)*reach*.65);
      ctx.bezierCurveTo(Math.cos(a+.6)*reach*.8,Math.sin(a+.6)*reach*.9,Math.cos(end)*reach*.25,Math.sin(end)*reach*.25,0,0);ctx.stroke();
    }
    ctx.restore();
  }
  function drawPurpleWake(s) {
    const face=Math.sign(s.vx)||1,t=state.time,span=740*(.72+s.r/B.purpleShotRadius*.28);
    ctx.save();ctx.translate(s.x,s.y);ctx.scale(face,1);ctx.globalCompositeOperation='lighter';
    const tail=ctx.createLinearGradient(-span,0,60,0);tail.addColorStop(0,'#8c51ff00');tail.addColorStop(.65,'#a75fff38');tail.addColorStop(1,'#e8b6ffbb');
    ctx.fillStyle=tail;ctx.beginPath();ctx.moveTo(-span,0);ctx.bezierCurveTo(-span*.55,-s.r*.32,-span*.27,-s.r,20,-s.r*.9);ctx.lineTo(20,s.r*.9);ctx.bezierCurveTo(-span*.27,s.r,-span*.55,s.r*.32,-span,0);ctx.fill();
    for(let i=0;i<(settings.particles?7:3);i++){
      const offset=Math.sin(t*2+i*.9)*s.r*.65;
      ctx.globalAlpha=.25+(i%3)*.12;ctx.strokeStyle=i%3===0?'#ffe8bd':i%2?'#88dfff':'#ffafd7';ctx.lineWidth=i%3===0?3:1.3;
      ctx.beginPath();ctx.moveTo(-span*.82-i*9,offset*.3);ctx.bezierCurveTo(-span*.53,offset*1.8,-span*.2,-offset*1.7,35,offset*.4);ctx.stroke();
    }
    ctx.restore();drawEnergyCrown(s.x,s.y,s.r*1.8,t,1);
    ctx.save();ctx.globalAlpha=.8;line(s.x-face*s.r*.65,s.y,s.x+face*s.r*1.3,s.y,'#fff4dc',2);ctx.restore();
  }
  function purpleImpactProfile(power=1,kind='enemy'){
    const charge=clamp01(power-1),large=kind==='building';
    return {charge,reach:(large?215:165)*(1+charge*.8),life:(large?1.25:1)+charge*.35,
      shake:16+charge*14+(large?3:0),fragments:settings.particles?Math.round((large?20:14)*(touchMode?.7:1)+charge*(touchMode?6:10)):5};
  }
  function purpleImpact(x,y,power=1,direction=1,kind='enemy',enemy=null){
    power=Math.max(1,Math.min(2,power));const profile=purpleImpactProfile(power,kind);
    let fx=state.purpleImpacts.find(f=>f.kind===kind&&f.direction===(direction||1)&&f.t<.075&&Math.hypot(f.x-x,f.y-y)<100);
    if(fx){fx.power=Math.max(fx.power,power);fx.life=Math.max(fx.life,profile.life);fx.weight=Math.min(3,fx.weight+1);}
    else{
      fx={x,y,power,direction:direction||1,kind,t:0,life:profile.life,seed:++state.purpleImpactSerial,weight:1,bodies:[]};
      state.purpleImpacts.push(fx);const cap=settings.particles?(touchMode?8:12):6;
      if(state.purpleImpacts.length>cap)state.purpleImpacts.splice(0,state.purpleImpacts.length-cap);
    }
    if(enemy?.dead&&fx.bodies.length<2){
      const body={x:enemy.x,y:enemy.y,face:enemy.motion?.face||enemy.face,width:enemyVisualWidth(enemy),side:-fx.direction,seed:enemy.id,pose:blendPose(enemyDisplayPose(enemy),enemyDisplayPose(enemy),0)};
      body.fragments=buildCrushFragments(body).filter((_,i)=>settings.particles?(!touchMode||i%2===0):i%3===0).map(part=>({...part,vx:fx.direction*(150+profile.charge*220)+part.vx*(1+profile.charge*.7),vy:part.vy-60-profile.charge*60}));
      fx.bodies.push(body);
    }
    shake(profile.shake);return fx;
  }
  function drawPurpleImpact(fx){
    const style=purpleImpactProfile(fx.power,fx.kind),t=fx.t,q=clamp01(t/fx.life),fade=Math.pow(1-q,1.4),travel=1-Math.exp(-9*t),r=style.reach*travel;
    const light=Math.max(0,1-t/.14),strength=1+Math.min(2,fx.weight-1)*.1;
    ctx.save();ctx.translate(fx.x,fx.y);ctx.scale(fx.direction,1);ctx.lineCap='round';
    ctx.save();ctx.globalCompositeOperation='lighter';
    glow(0,0,35+r*.55,'#a45bff',fade*.65);
    if(light>0){glow(0,0,45+style.reach*.3,'#fff4db',light*.85);circle(0,0,12+30*(1-light),'#fff8ee');}
    const waves=settings.particles?3:2;
    for(let i=0;i<waves;i++){
      const age=t-i*.045;if(age<0||age>.65)continue;
      const front=style.reach*(1-Math.exp(-8*age))*(1-i*.12),alpha=(1-age/.65)*.8;
      ctx.globalAlpha=alpha;ctx.strokeStyle=i%2?'#d6b8ff':'#fff0df';ctx.lineWidth=(1-age/.65)*(5+style.charge*5)+1;
      ctx.beginPath();ctx.ellipse(front*.18,0,Math.max(1,front),Math.max(1,front*.65),0,-1.95,1.95);ctx.stroke();
      ctx.globalAlpha=alpha*.3;ctx.strokeStyle='#9561f1';ctx.lineWidth=12+style.charge*10;ctx.stroke();
    }
    const rays=settings.particles?(touchMode?10:16):6;
    for(let i=0;i<rays;i++){
      const angle=-1.35+i/(rays-1)*2.7+Math.sin(fx.seed+i*3)*.08;
      const distance=r*(.4+(i%4)*.11),length=(30+style.charge*40+i%3*13)*fade;
      ctx.globalAlpha=fade*(i%3===0?.85:.45)*strength;
      line(Math.cos(angle)*distance,Math.sin(angle)*distance*.7,Math.cos(angle)*(distance+length),Math.sin(angle)*(distance+length)*.7,i%3===0?'#fff1d5':i%2?'#bb92ff':'#ffb5e0',i%3===0?2.5+style.charge:1.2);
    }
    ctx.restore();
    // Fragments and ground dust are material, with no hit boxes or extra damage.
    for(let i=0;i<style.fragments;i++){
      const angle=-1.45+(i*.618%1)*2.9,speed=95+(i%5)*33+style.charge*140,age=Math.max(0,t-.035);
      const x=Math.cos(angle)*speed*age,y=Math.sin(angle)*speed*age*.7-75*age+220*age*age;
      ctx.save();ctx.globalAlpha=fade*.85;ctx.translate(x,y);ctx.rotate(fx.seed+i+age*(i%2?4:-4));
      const size=(2+i%4*1.3)*(1+style.charge*.35);ctx.fillStyle=i%4===0?'#e7d9c6':i%2?'#8c8596':'#b6aab9';
      ctx.beginPath();ctx.moveTo(-size,-size*.5);ctx.lineTo(size*.7,-size);ctx.lineTo(size,size*.8);ctx.lineTo(-size*.6,size);ctx.closePath();ctx.fill();ctx.restore();
    }
    const ground=FLOOR-fx.y,dust=(1-Math.exp(-10*Math.max(0,t-.06)))*fade;
    if(Math.abs(ground)<style.reach+40&&dust>.01){
      const count=settings.particles?(touchMode?6:9):3;
      for(let i=0;i<count;i++){
        const portion=(i+1)/count,x=(portion*1.25-.2)*r*.92,puff=(13+portion*23)*(1+style.charge*.5);
        ctx.globalAlpha=dust*(.48-portion*.15);ctx.fillStyle=i%3===0?'#c9b8ca':i%2?'#796c7c':'#aa96ad';
        ctx.beginPath();ctx.ellipse(x,ground-puff*.22,puff*(1.5+portion*.4),puff*.66,-portion*.15,0,Math.PI*2);ctx.fill();
      }
      ctx.globalAlpha=dust*.7;line(-r*.15,ground,r*.9,ground,'#d8b3f0',2+style.charge);
    }
    ctx.restore();
    for(const body of fx.bodies){
      const sample={...body,t};ctx.save();ctx.globalAlpha=fade;ctx.lineCap='round';
      for(const part of body.fragments){const p=crushFragmentState(sample,part);ctx.save();ctx.translate(p.x,p.y);ctx.rotate(p.angle);line(-part.length/2,0,part.length/2,0,part.head?'#ede9df':'#707775',part.head?2:3);ctx.restore();}
      ctx.restore();
    }
  }
  function groundBlastEnvelope(time,radius=GROUND_BLAST_RADIUS){
    const t=Math.max(0,time);
    return {front:radius*(1-Math.exp(-7.5*t)),light:Math.max(0,1-t/.24),volume:(1-Math.exp(-22*t))*Math.exp(-3.5*t),plume:(1-Math.exp(-14*t))*Math.exp(-2.5*t),dust:(1-Math.exp(-9*Math.max(0,t-.1)))*Math.max(0,1-t/2.25),fade:Math.max(0,1-t/2.25)};
  }
  function drawGroundBlast(fx){
    const t=fx.t,radius=fx.radius||GROUND_BLAST_RADIUS,env=groundBlastEnvelope(t,radius),seed=fx.seed||0;
    const footprint=Math.sqrt(Math.max(0,radius*radius-(FLOOR-fx.y)**2));
    ctx.save();ctx.translate(fx.x,fx.y);ctx.lineCap='round';ctx.lineJoin='round';
    // All fronts and fragments travel outward. This layer has no game-state effects.
    ctx.save();ctx.globalCompositeOperation='lighter';
    glow(0,0,70+env.front*.6,'#9143ef',env.fade*.7);
    const columnHeight=130+(1-Math.exp(-10*t))*radius*.95,columnWidth=12+env.plume*150;
    if(env.plume>.01){
      const beam=ctx.createLinearGradient(0,-columnHeight,0,90);beam.addColorStop(0,'#b66bff00');beam.addColorStop(.58,'#a861ff38');beam.addColorStop(.88,'#e6caffbd');beam.addColorStop(1,'#fff5e400');
      ctx.globalAlpha=env.plume*.85;ctx.fillStyle=beam;ctx.beginPath();ctx.moveTo(-columnWidth*.2,-columnHeight);ctx.lineTo(columnWidth*.25,-columnHeight*.92);ctx.lineTo(columnWidth,30);ctx.lineTo(-columnWidth,35);ctx.closePath();ctx.fill();
    }
    if(env.volume>.01){
      const size=45+radius*.46*(1-Math.exp(-9*t)),rise=-size*.18,cloud=ctx.createRadialGradient(0,rise,5,0,rise,size);
      cloud.addColorStop(0,'#fff8eb');cloud.addColorStop(.22,'#f4dbff');cloud.addColorStop(.65,'#b16affad');cloud.addColorStop(1,'#7e42bf00');
      ctx.globalAlpha=env.volume*.95;ctx.fillStyle=cloud;ctx.beginPath();
      const lobes=settings.particles?24:14,point=i=>{const a=i/lobes*Math.PI*2,r=size*(.93+Math.sin(i*2.4+seed)*.07);return [Math.cos(a)*r,rise+Math.sin(a)*r*.82];};
      const first=point(0),last=point(lobes-1);ctx.moveTo((first[0]+last[0])/2,(first[1]+last[1])/2);
      for(let i=0;i<lobes;i++){const p=point(i),next=point((i+1)%lobes);ctx.quadraticCurveTo(p[0],p[1],(p[0]+next[0])/2,(p[1]+next[1])/2);}ctx.closePath();ctx.fill();
    }
    const waves=settings.particles?(touchMode?4:6):3;
    for(let i=0;i<waves;i++){
      const age=t-i*.055;if(age<0)continue;const q=Math.min(1,age/.62),r=Math.max(1,radius*(1-Math.exp(-7.5*age))*(1-i*.027)),fade=(1-q)*.78;
      ctx.globalAlpha=fade;ctx.strokeStyle=i%2?'#dfb3ff':'#ffeddd';ctx.lineWidth=(1-q)*(i===0?18:9)+1;
      ctx.beginPath();ctx.ellipse(0,0,r,r*(.75+i*.035),i*.12,0,Math.PI*2);ctx.stroke();
      ctx.globalAlpha=fade*.42;ctx.strokeStyle='#a657ff';ctx.lineWidth=(1-q)*27+1;ctx.stroke();
    }
    const rays=settings.particles?(touchMode?20:32):9;
    for(let i=0;i<rays;i++){
      const angle=i/rays*Math.PI*2+Math.sin(seed+i*5)*.055,travel=env.front*(.65+(i%4)*.085),length=(70+i%3*28)*Math.max(0,1-t/.85);
      ctx.globalAlpha=Math.max(0,1-t/.95)*(i%4===0?.9:.45);
      line(Math.cos(angle)*travel,Math.sin(angle)*travel*.8,Math.cos(angle)*(travel+length),Math.sin(angle)*(travel+length)*.8,i%4===0?'#fff0c9':i%2?'#dd9fff':'#9d96ff',i%4===0?3.5:1.7);
    }
    if(env.light>0){
      glow(0,0,100+(1-env.light)*260,'#fff2df',env.light*.95);ctx.globalAlpha=env.light*.9;
      circle(0,0,28+(1-env.light)*105,'#fff9ee');
      line(-env.front*.8,0,env.front*.8,0,'#fff6db',7*env.light+.5);
    }
    ctx.restore();
    // Ash rolls away along the ground rather than converging on the sphere.
    if(footprint>0&&env.dust>.001){
      const lobes=settings.particles?(touchMode?10:16):6,groundY=FLOOR-fx.y;
      for(let i=0;i<lobes;i++){
        const side=i%2?1:-1,q=(Math.floor(i/2)+1)/(lobes/2),x=side*footprint*(.12+q*.78)*(1-Math.exp(-4*t));
        const puff=12+(1-Math.exp(-3*t))*(24+q*38),y=groundY-puff*.2-Math.sin(i*3+seed)*7;
        ctx.globalAlpha=env.dust*(.52-q*.14);ctx.fillStyle=i%3===0?'#cba4d9':i%2?'#746071':'#b49aaf';ctx.beginPath();ctx.ellipse(x,y,puff*(1.3+q*.5),puff*.7,-side*.12,0,Math.PI*2);ctx.fill();
      }
      ctx.globalAlpha=env.dust*.6;ctx.strokeStyle='#e6baff';ctx.lineWidth=4*(1-t/2.25)+1;ctx.beginPath();ctx.ellipse(0,groundY,Math.max(1,footprint*(1-Math.exp(-6*t))),18+env.front*.025,0,0,Math.PI*2);ctx.stroke();
    }
    const fragments=settings.particles?(touchMode?14:22):5;
    for(let i=0;i<fragments;i++){
      const angle=i/fragments*Math.PI*2+seed*.7,speed=130+(i%5)*67,distance=35+speed*t;
      const x=Math.cos(angle)*distance,y=Math.sin(angle)*distance*.55-140*t+170*t*t,size=3+i%4*2;
      ctx.save();ctx.globalAlpha=env.fade*.85;ctx.translate(x,y);ctx.rotate(angle+t*(i%2?2:-2));ctx.fillStyle=i%4===0?'#f2dcc5':i%2?'#8b6e9b':'#b397c5';ctx.beginPath();ctx.moveTo(-size,-size);ctx.lineTo(size*.8,-size*.55);ctx.lineTo(size,size*.6);ctx.lineTo(-size*.45,size);ctx.closePath();ctx.fill();ctx.restore();
    }
    ctx.restore();
  }
  function drawBlastScar(scar){
    const half=scar.w/2;
    ctx.save();ctx.globalAlpha=.68;ctx.fillStyle='#302234';ctx.beginPath();ctx.ellipse(scar.x,FLOOR+8,half,19,0,0,Math.PI*2);ctx.fill();
    ctx.globalAlpha=.5;ctx.strokeStyle='#8b5a9d';ctx.lineWidth=3;ctx.beginPath();ctx.ellipse(scar.x,FLOOR+8,half*.94,17,0,0,Math.PI*2);ctx.stroke();
    const n=settings.particles?14:8;
    for(let i=0;i<n;i++){
      const x=scar.x-half*.9+i/(n-1)*half*1.8,lean=Math.sin(i*5+scar.seed)*22,depth=14+(i%4)*8;
      ctx.globalAlpha=.8;ctx.strokeStyle='#352139';ctx.lineWidth=i%3===0?4:2;ctx.beginPath();ctx.moveTo(x,FLOOR+2);ctx.lineTo(x+lean*.4,FLOOR+depth*.4);ctx.lineTo(x-lean*.3,FLOOR+depth*.7);ctx.lineTo(x+lean,FLOOR+depth);ctx.stroke();
      line(x+lean*.4,FLOOR+depth*.4,x+lean+13,FLOOR+depth*.55,'#674078',1.5);
    }
    ctx.restore();
  }
  function buildPurpleCollapse(object,direction,power=1){
    const charge=clamp01(power-1),chunks=[],columns=settings.particles?3:2,rows=object.type==='building'?4:3;
    for(let row=0;row<rows;row++)for(let col=0;col<columns;col++){
      const index=row*columns+col,wood=object.type==='tree',beam=object.type==='tower';
      const w=object.w/columns*(wood?.5:beam?.25:.95),h=object.h/rows*(beam?1.1:.94);
      chunks.push({x:-object.w/2+(col+.5)*object.w/columns,y:-object.h+(row+.5)*object.h/rows,w,h,
        angle:beam?(col%2?.5:-.5):wood?Math.sin(index)*.35:0,
        vx:direction*(28+(columns-col)*17+(rows-row)*12)*(1+charge*.9),vy:-(35+(rows-row)*22)*(1+charge*.5),
        spin:(index%2?1:-1)*(.5+index%3*.35)*(1+charge*.8),pane:!wood&&!beam,
        color:wood?'#9c9474':beam?'#8c9a99':index%3===0?'#d0c4d0':'#a49baa'});
    }
    return chunks;
  }
  function drawSceneryCollapse(object,body,edge){
    const fx=object.collapse;if(!fx)return;
    const q=Math.max(0,Math.min(1,(fx.t-fx.delay)/fx.life));if(q>=1)return;
    if(fx.chunks){
      const age=Math.max(0,fx.t-fx.delay),fade=Math.pow(1-q,.6);
      for(const part of fx.chunks){
        const x=part.x+part.vx*age,y=Math.min(FLOOR-object.y-6,part.y+part.vy*age+360*age*age);
        ctx.save();ctx.globalAlpha=fade;ctx.translate(x,y);ctx.rotate(part.angle+part.spin*age);
        ctx.fillStyle=part.color;ctx.strokeStyle=edge;ctx.lineWidth=1.2;
        ctx.beginPath();ctx.moveTo(-part.w/2,-part.h/2);ctx.lineTo(part.w*.42,-part.h*.47);ctx.lineTo(part.w/2,part.h*.35);ctx.lineTo(-part.w*.4,part.h/2);ctx.closePath();ctx.fill();ctx.stroke();
        if(part.pane){ctx.globalAlpha=fade*.8;ctx.fillStyle='#ebe4dc';ctx.fillRect(-part.w*.2,-part.h*.23,Math.min(10,part.w*.4),Math.min(14,part.h*.4));}
        ctx.restore();
      }
      return;
    }
    ctx.save();ctx.globalAlpha=.9*(1-q);ctx.transform(1,0,fx.direction*q*.19,1,fx.direction*q*26,q*object.h*.45);
    const h=object.h*(1-q*.28);ctx.fillStyle=body;ctx.strokeStyle=edge;ctx.lineWidth=1.5;ctx.fillRect(-object.w/2,-h,object.w,h);ctx.strokeRect(-object.w/2,-h,object.w,h);
    ctx.strokeStyle='#e7b5ed';ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(-object.w*.35,-h*.75);ctx.lineTo(object.w*.1,-h*.55);ctx.lineTo(-object.w*.12,-h*.35);ctx.lineTo(object.w*.4,-h*.13);ctx.stroke();
    ctx.fillStyle='#decae3';for(let row=0;row<3;row++)for(let col=0;col<3;col++){ctx.globalAlpha=.3*(1-q);ctx.fillRect(-object.w*.35+col*object.w*.28,-h*.85+row*h*.25,8,11);}
    ctx.restore();
  }

  function drawUltimateBurst(fx) {
    if(fx.kind==='ground'){drawGroundBlast(fx);return;}
    const p=Math.min(1,fx.t/fx.life),fade=Math.pow(1-p,1.5),reach=520*(fx.radius?fx.radius/B.purpleShotRadius:1)*Math.sqrt(p),count=settings.particles?(touchMode?18:28):8;
    ctx.save();ctx.translate(fx.x,fx.y);ctx.globalCompositeOperation='lighter';
    glow(0,0,Math.max(10,reach*.9),'#b767fa',fade*.75);
    ctx.globalAlpha=fade*.48;
    for(let i=0;i<4;i++){
      const r=Math.max(1,reach*(1-i*.1));ctx.strokeStyle=i%2?'#ffc6df':'#b4ddff';ctx.lineWidth=(1-p)*7+1;
      ctx.beginPath();ctx.ellipse(0,0,r,r*(.24+i*.19),i*.5,0,Math.PI*2);ctx.stroke();
    }
    for(let i=0;i<count;i++){
      const a=i/count*Math.PI*2+Math.sin(i*7)*.1,inner=reach*(.45+(i%4)*.07),outer=reach*(.85+(i%3)*.1);
      ctx.globalAlpha=fade*(i%3===0?.7:.35);ctx.strokeStyle=i%3===0?'#ffe9b9':i%2?'#ffafd7':'#b1b6ff';ctx.lineWidth=i%3===0?3:1;
      ctx.beginPath();ctx.moveTo(Math.cos(a)*inner,Math.sin(a)*inner);ctx.lineTo(Math.cos(a+.025)*outer*.8,Math.sin(a+.025)*outer*.8);ctx.lineTo(Math.cos(a)*outer,Math.sin(a)*outer);ctx.stroke();
      if(settings.particles){ctx.save();ctx.translate(Math.cos(a)*outer,Math.sin(a)*outer);ctx.rotate(a+p);ctx.fillStyle='#cf91fa';ctx.fillRect(-3,-5,6,10);ctx.restore();}
    }
    const flash=Math.max(0,1-fx.t/.24);ctx.globalAlpha=flash*.65;
    line(-reach,0,reach,0,'#fff2cf',4);line(0,-reach*.8,0,reach*.8,'#f7ddff',2);
    ctx.restore();
  }

  function drawGroundFusion(g) {
    ctx.save();
    if (!g.exploded) {
      const progress = Math.min(1, g.t / B.purpleFusionDuration), r = 85 * (1 - progress), a = g.t * (4+progress*4);
      glow(g.x, g.y, 330, '#9052cc', .7);
      drawEnergyCrown(g.x,g.y,175+progress*110,state.time,.65+progress*.35,false);
      for(const e of state.enemies)if(!e.dead&&e.gravitySource==='fusion:'+g.id){ctx.save();ctx.globalAlpha=.23;ctx.strokeStyle='#b994eb';ctx.lineWidth=1.5;ctx.beginPath();ctx.moveTo(e.x,e.y-85);ctx.quadraticCurveTo((e.x+g.x)/2,g.y-70,g.x,g.y);ctx.stroke();ctx.restore();}
      ctx.globalAlpha = .2 + progress * .2; ctx.strokeStyle = '#d9a2ff'; ctx.lineWidth = 1.3;
      ctx.setLineDash([12, 10]); ctx.beginPath(); ctx.arc(g.x, g.y, GROUND_BLAST_RADIUS, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
      ctx.globalAlpha = 1;
      orb(g.x + Math.cos(a) * r, g.y + Math.sin(a) * r * .65, 23 + progress * 12, 'blue', state.time);
      orb(g.x - Math.cos(a) * r, g.y - Math.sin(a) * r * .65, 23 + progress * 12, 'red', -state.time);
      if (progress > .35) orb(g.x, g.y, 15 + progress * 38, 'purple', state.time * 2);
      ctx.textAlign = 'center'; ctx.fillStyle = '#f0dcff'; ctx.font = 'bold 18px "Beyond Sans", "Microsoft JhengHei",sans-serif';
      ctx.fillText(`芷 · 融合 ${(Math.max(0,B.purpleFusionDuration - g.t)).toFixed(1)}s`, g.x, g.y - 145);
    }
    ctx.restore();
  }
  const MELEE_READY={head:[0,-62],neck:[0,-51],shoulder:[0,-47],hip:[-2,-25],elbow:[12,-43],hand:[24,-49],otherElbow:[-1,-39],otherHand:[11,-53],backKnee:[-15,-12],backFoot:[-23,0],frontKnee:[15,-13],frontFoot:[25,0]};
  const MELEE_CONTACTS=[
    {...MELEE_READY,head:[5,-63],neck:[6,-52],shoulder:[7,-47],hip:[0,-25],elbow:[30,-47],hand:[53,-48],otherElbow:[1,-37],otherHand:[16,-54]},
    {...MELEE_READY,head:[8,-61],neck:[9,-50],shoulder:[10,-46],hip:[3,-24],hand:[20,-56],elbow:[12,-44],otherElbow:[29,-42],otherHand:[55,-48],backFoot:[-27,0],frontFoot:[27,0]},
    {...MELEE_READY,head:[6,-60],neck:[7,-49],shoulder:[7,-44],hip:[0,-22],elbow:[27,-34],hand:[49,-64],otherElbow:[10,-36],otherHand:[23,-52],backKnee:[-18,-10],backFoot:[-29,0],frontKnee:[19,-10],frontFoot:[28,0]}
  ];
  const MELEE_IDLE={head:[0,-61],neck:[0,-50],shoulder:[0,-46],hip:[0,-25],elbow:[10,-40],hand:[18,-13],otherElbow:[-8,-41],otherHand:[-18,-13],backKnee:[-12,-13],backFoot:[-17,0],frontKnee:[13,-13],frontFoot:[20,0]};
  const MELEE_MOTIONS=MELEE_CONTACTS.map((contact,i)=>[{...MELEE_READY,t:0},{...contact,t:i===2?.10:.07},{...contact,t:i===2?.15:.11},{...MELEE_READY,t:.28}]);
  function meleePose(combo,elapsed,dual=false,settling=false){
    const index=((combo%3)+3)%3;
    const pose=settling?blendCast([{...MELEE_READY,t:0},{...MELEE_IDLE,t:.12}],elapsed):blendCast(MELEE_MOTIONS[index],elapsed);
    if(dual&&index===2&&!settling){const strength=Math.sin(Math.min(1,elapsed/.28)*Math.PI);pose.otherHand=[pose.otherHand[0]+strength*20,pose.otherHand[1]+strength*7];pose.otherElbow=[pose.otherElbow[0]+strength*6,pose.otherElbow[1]];}
    return fitPlayerArms(humanActionPose(pose));
  }
  const PLAYER_SCALE=1.2;
  const STANDING_POSE={head:[0,-97],neck:[0,-84],shoulder:[0,-78],hip:[0,-47],elbow:[3,-55],hand:[8,-33],otherElbow:[-8,-55],otherHand:[-8,-33],backKnee:[-4,-23],backFoot:[-7,0],frontKnee:[5,-23],frontFoot:[7,0]};
  const clamp01=value=>Math.max(0,Math.min(1,value));
  function blendPose(a,b,weight){const pose={};for(const key of new Set([...Object.keys(a),...Object.keys(b)])){const start=a[key]||b[key],target=b[key]||start;pose[key]=[start[0]+(target[0]-start[0])*weight,start[1]+(target[1]-start[1])*weight];}return pose;}
  function playerLeg(root,target){
    const reach=47.98,dy=Math.max(-reach,Math.min(reach,target[1]-root[1])),limit=Math.sqrt(Math.max(0,reach*reach-dy*dy));
    const foot=[Math.max(root[0]-limit,Math.min(root[0]+limit,target[0])),root[1]+dy],dx=foot[0]-root[0],d=Math.max(.001,Math.hypot(dx,dy)),h=Math.sqrt(Math.max(0,24*24-d*d/4));
    return {knee:[root[0]+dx/2+dy/d*h,root[1]+dy/2-dx/d*h],foot};
  }
  function fitPlayerLegs(pose){for(const side of ['back','front']){const leg=playerLeg(pose.hip,pose[side+'Foot']);pose[side+'Knee']=leg.knee;pose[side+'Foot']=leg.foot;}return pose;}
  function humanActionPose(pose){
    // Existing action keys use the same arms, on a taller torso and longer legs.
    for(const key of Object.keys(pose)){const offset=['head','neck'].includes(key)?28:['hip'].includes(key)?18:key.endsWith('Foot')?0:key.endsWith('Knee')?9:26;pose[key]=[pose[key][0],pose[key][1]-offset];}
    return fitPlayerLegs(pose);
  }
  function locomotionPose(p,motion){
    const move=motion.move||0,run=clamp01((Math.abs(p.vx)-160)/340),phase=motion.phase||0,direction=p.vx*p.face<0?-1:1;
    const compress=(2+run*3)*move,bob=Math.cos(phase*2)*move*(.5+run*.45),lean=move*(2+run*4)*direction+(motion.drive||0)*2*p.face;
    let pose=blendPose(STANDING_POSE,STANDING_POSE,0);
    for(const key of ['hip','shoulder','neck','head','hand','otherHand'])pose[key][1]+=compress+bob;
    pose.hip[0]+=Math.sin(phase*2)*move*1.3;
    pose.shoulder[0]=lean;pose.neck[0]=lean;pose.head[0]=lean+run*move;
    const breath=Math.sin(state.time*2.1)*.2*(1-move);for(const key of ['head','neck','shoulder'])pose[key][1]+=breath;
    const stride=(12+run*14)*move;
    pose.frontFoot=[7+Math.cos(phase)*stride*direction,-Math.pow(Math.max(0,Math.sin(phase)),1.35)*(6+run*12)*move];
    pose.backFoot=[-7+Math.cos(phase+Math.PI)*stride*direction,-Math.pow(Math.max(0,Math.sin(phase+Math.PI)),1.35)*(6+run*12)*move];
    const swing=Math.sin(phase)*(10+run*13)*move;
    pose.hand=[lean+8-swing,pose.shoulder[1]+45-run*12*move-Math.abs(swing)*.12];
    pose.otherHand=[lean-8+swing,pose.shoulder[1]+45-run*12*move-Math.abs(swing)*.12];
    const ready=motion.ready||0;
    if(ready>0){
      const armed={...pose,hand:[lean+24-swing*.22,pose.shoulder[1]-2],otherHand:[lean+11+swing*.18,pose.shoulder[1]-6]};
      if(move<.15){armed.backFoot=[-12,0];armed.frontFoot=[14,0];armed.hip=[-1,-45];}
      pose=blendPose(pose,armed,ready);
    }
    if(motion.air>0){
      const rise=clamp01(-p.vy/700),fall=clamp01(p.vy/600);
      const jump={...pose,hip:[0,-44],shoulder:[2,-76],neck:[2,-82],head:[3,-95],frontFoot:[17,-7-rise*20+fall*4],backFoot:[-16,-4-rise*10+fall*2]};
      if(ready<.5){jump.hand=[26,-80-rise*8];jump.otherHand=[-14,-55-rise*9];}
      pose=blendPose(pose,jump,motion.air);
    }
    if(motion.guard>0){
      const guard={...pose,hip:[-2,-44],shoulder:[-5,-76],neck:[-6,-82],head:[-7,-96],hand:[23,-87],otherHand:[13,-91]};
      if(p.grounded&&move<.12){guard.backFoot=[-15,0];guard.frontFoot=[16,0];}
      pose=blendPose(pose,guard,motion.guard);
    }
    const landing=p.grounded?clamp01((p.land||0)/.14):0;
    if(landing>0)for(const key of ['head','neck','shoulder','hip','hand','otherHand'])pose[key][1]+=landing*6;
    return fitPlayerLegs(fitPlayerArms(pose));
  }
  function playerTargetPose(p,motion){
    const base=locomotionPose(p,motion);
    if(p.blueDash){const q=p.blueDash.t/p.blueDash.duration;return fitPlayerLegs(fitPlayerArms({...base,hip:[-2,-45],shoulder:[8,-79],neck:[10,-84],head:[12,-98],hand:[40,-83],otherHand:[-12,-64],frontFoot:[20,-14-Math.sin(q*Math.PI)*9],backFoot:[-23,-4]}));}
    if(state.ultimate)return castBodyPose(castPose(Math.min(2.8,state.ultimate.t)));
    if(p.castRecovery>0)return castBodyPose(castPose(CAST_RECOVERY-p.castRecovery,true));
    let pose=base;
    if(!p.block&&p.action==='strike'&&p.attack>0){
      pose=meleePose(p.comboIndex,.28-p.attack,p.strikeRed&&p.strikeBlue);
      // Leave the legs on the locomotion cycle while moving or in the air.
      const lowerWeight=Math.max(motion.move,motion.air);
      for(const key of ['hip','backFoot','frontFoot']){pose[key]=[pose[key][0]+(base[key][0]-pose[key][0])*lowerWeight,pose[key][1]+(base[key][1]-pose[key][1])*lowerWeight];}
      // Enter the first jab from the current stance instead of snapping to guard.
      if(p.strikeStart&&p.attack>.235){const entry=clamp01((.28-p.attack)/.045);pose=blendPose(p.strikeStart,pose,entry*entry*(3-2*entry));}
    }else if(!p.block&&p.action==='cast'&&p.attack>0){
      const push=Math.sin(clamp01(1-p.attack/.32)*Math.PI);
      pose={...base,shoulder:[base.shoulder[0]+push*4,base.shoulder[1]],hand:[base.shoulder[0]+24+push*22,base.shoulder[1]-2-push*5],otherHand:[base.shoulder[0]+12,base.shoulder[1]-7]};
    }else if(p.fusionGesture>0&&!p.block){
      const gesture=castBodyPose(castPose(.8)),weight=Math.sin(clamp01(p.fusionGesture/.65)*Math.PI)*.6+.4;
      pose=blendPose(base,gesture,weight);for(const key of ['hip','backFoot','frontFoot'])pose[key]=[...base[key]];
    }
    return fitPlayerLegs(fitPlayerArms(pose));
  }
  function castBodyPose(cast){const {support,supportElbow,...pose}=cast;return {...pose,otherElbow:supportElbow,otherHand:support};}
  function updatePlayerMotion(dt){
    const p=state.player;if(!p)return;
    const motion=p.motion||(p.motion={phase:0,move:0,ready:0,guard:0,crouch:0,air:0,pose:null});
    const approach=(key,target,rate)=>motion[key]=(motion[key]||0)+(target-(motion[key]||0))*(1-Math.exp(-rate*dt));
    const speed=Math.abs(p.vx),run=clamp01((speed-160)/340),cycleDistance=4*(12+run*14)*PLAYER_SCALE;
    const acceleration=(p.vx-(motion.velocity??p.vx))/Math.max(.001,dt);approach('drive',Math.max(-1,Math.min(1,acceleration/2200)),12);motion.velocity=p.vx;
    motion.phase+=speed*dt/cycleDistance*Math.PI*2;
    approach('move',speed<3?0:Math.min(1,speed/120),14);approach('ready',state.red.active>0||state.blue.active>0?1:0,17);
    approach('guard',p.block?1:0,25);motion.crouch=0;approach('air',p.grounded?0:1,22);
    const target=playerTargetPose(p,motion),action=state.ultimate||p.attack>0||p.castRecovery>0;
    const alpha=1-Math.exp(-(action?48:20)*dt);
    motion.pose=motion.pose?blendPose(motion.pose,target,alpha):target;
    // Interpolation never stretches a limb. Re-solve all joints after blending.
    motion.pose=fitPlayerLegs(fitPlayerArms(motion.pose));
  }
  function drawPlayerActor(p){
    const motion=p.motion,pose=motion?.pose||locomotionPose(p,{move:0,phase:0,ready:0,air:0,guard:0,crouch:0}),face=state.ultimate?.face||p.face;
    const color=mixColor('#223d49','#f0e8ff',state.storm),segment=(a,b,width)=>line(...a,...b,color,width);
    ctx.save();ctx.fillStyle='#324b3a24';ctx.beginPath();ctx.ellipse(p.x,p.grounded?p.y+4:FLOOR+4,p.grounded?23:18,4.5,0,0,Math.PI*2);ctx.fill();
    ctx.translate(p.x,p.y);ctx.scale(face*PLAYER_SCALE,PLAYER_SCALE);ctx.lineCap='round';ctx.lineJoin='round';
    if(p.hurt>0&&Math.floor(p.hurt*18)%2)ctx.globalAlpha=.55;
    segment(pose.hip,pose.backKnee,4);segment(pose.backKnee,pose.backFoot,4);segment(pose.hip,pose.frontKnee,4.4);segment(pose.frontKnee,pose.frontFoot,4.4);
    segment(pose.hip,pose.shoulder,5);segment(pose.shoulder,pose.neck,4);
    segment(pose.shoulder,pose.otherElbow,3.7);segment(pose.otherElbow,pose.otherHand,3.7);segment(pose.shoulder,pose.elbow,4);segment(pose.elbow,pose.hand,4);
    if(p.strikeRed&&p.strikeBlue&&p.attack>0&&p.action==='strike'){
      const active=p.comboIndex===1?pose.otherHand:pose.hand;ctx.save();ctx.globalAlpha=.18;
      for(let i=1;i<=(settings.particles?3:1);i++){circle(active[0]-i*7,active[1]+i*2,3,i%2?colors.blue:colors.red);}ctx.restore();
    }
    circle(...pose.hand,3.2,color);circle(...pose.otherHand,2.8,color);circle(...pose.head,10.5,'#fffaf0');ctx.strokeStyle=color;ctx.lineWidth=3.5;ctx.beginPath();ctx.arc(...pose.head,10.5,0,Math.PI*2);ctx.stroke();drawBlindfold(...pose.head);
    if(state.ultimate||p.castRecovery>0){const finger=pose.finger||[pose.hand[0]+8,pose.hand[1]-3];line(...pose.hand,...finger,color,2.5);if(state.ultimate)glow(...pose.hand,17,'#c292f4',.3);}
    if(state.blue.active>0)orb(...pose.hand,10.5,'blue',state.time);
    if(state.red.active>0)orb(...(state.blue.active>0?pose.otherHand:pose.hand),10.5,'red',state.time);
    if((motion?.guard||0)>.1){ctx.save();ctx.globalAlpha*=motion.guard;const x=Math.max(pose.hand[0],pose.otherHand[0])+10,y=(pose.hand[1]+pose.otherHand[1])*.5+8;ctx.strokeStyle='#308b85';ctx.lineWidth=2.2;ctx.beginPath();ctx.ellipse(x,y,9,24,-.08,-Math.PI/2,Math.PI/2);ctx.stroke();ctx.restore();}
    ctx.restore();
  }

  function drawMeleePulls(){
    for(const fx of state.pullTrails){
      const q=1-fx.life/fx.max,fade=1-q,dx=fx.toX-fx.fromX,dy=fx.toY-fx.fromY,span=Math.hypot(dx,dy);
      ctx.save();ctx.globalAlpha=fade*.65;ctx.strokeStyle='#4dbad4';ctx.lineWidth=fx.dual?2.6:1.8;
      if(span>65){
        for(const bend of [-1,1]){ctx.beginPath();ctx.moveTo(fx.fromX,fx.fromY);ctx.quadraticCurveTo((fx.fromX+fx.toX)/2,(fx.fromY+fx.toY)/2+bend*Math.min(65,span*.14),fx.toX,fx.toY);ctx.stroke();}
        const n=settings.particles?3:1;
        for(let i=0;i<n;i++){const travel=Math.max(0,Math.min(1,q*1.8-i*.12)),x=fx.fromX+dx*travel,y=fx.fromY+dy*travel;ctx.globalAlpha=fade*(1-i/(n+1))*.25;circle(x,y-12,11,'#62cce1');line(x,y,x,y+24,'#59b9d0',4);line(x-10,y+9,x+10,y+9,'#59b9d0',3);line(x,y+24,x-10,y+36,'#59b9d0',3);line(x,y+24,x+10,y+36,'#59b9d0',3);}
      }
      ctx.globalAlpha=fade*.55;ctx.strokeStyle='#72d8e6';ctx.lineWidth=1.5;ctx.beginPath();ctx.ellipse(fx.toX,fx.toY,26+q*12,47-q*12,q*.7,0,Math.PI*2);ctx.stroke();
      for(let i=0;i<4;i++){const a=i*Math.PI/2+q*2,r=55-q*23;line(fx.toX+Math.cos(a)*r,fx.toY+Math.sin(a)*r,fx.toX+Math.cos(a)*(r-11),fx.toY+Math.sin(a)*(r-11),'#48b9d3',2);}
      ctx.restore();
    }
  }
  function drawMeleeImpact(hit){
    const q=1-hit.life/hit.max,fade=1-q,meta=hit.melee,r=(meta.combo===2?47:34)*(.6+q*.65);
    ctx.save();ctx.translate(hit.x,hit.y);ctx.scale(meta.face,1);ctx.globalAlpha=fade;ctx.lineCap='round';
    if(meta.dual){
      glow(0,0,r*1.8,'#9a72e2',.28*fade);
      for(let i=0;i<2;i++){ctx.strokeStyle=i?'#e6627e':'#42bbd9';ctx.lineWidth=4*(1-q)+1;ctx.beginPath();ctx.ellipse(i?5:-5,0,r,r*.52,(i?1:-1)*(.6+q*.7),i?0:Math.PI,i?Math.PI:Math.PI*2);ctx.stroke();}
    }
    const c=meta.dual?(meta.combo===1?colors.red:meta.combo===0?colors.blue:colors.purple):hit.color;
    ctx.strokeStyle=c;ctx.lineWidth=(meta.combo===2?5:3)*(1-q)+1;
    const a=meta.combo===2?-.9:meta.combo===1?.4:-.2;
    ctx.rotate(a);line(-r*.75,0,r*.9,0,c,ctx.lineWidth);line(0,-r*.7,0,r*.7,c,ctx.lineWidth*.7);
    const n=settings.particles?(meta.combo===2?10:7):4;
    for(let i=0;i<n;i++){const angle=i/n*Math.PI*2+.2,inner=r*.65,outer=r*(1.15+(i%3)*.13);line(Math.cos(angle)*inner,Math.sin(angle)*inner,Math.cos(angle)*outer,Math.sin(angle)*outer,i%3===0?'#e6bd65':c,i%2?1.5:2.3);}
    ctx.fillStyle='#fff8df';ctx.beginPath();ctx.moveTo(-12,0);ctx.lineTo(-3,-4);ctx.lineTo(0,-14);ctx.lineTo(4,-3);ctx.lineTo(14,0);ctx.lineTo(3,4);ctx.lineTo(0,13);ctx.lineTo(-4,3);ctx.closePath();ctx.fill();
    ctx.restore();
  }

  const ENEMY_HIT_REST={...STANDING_POSE};
  const ENEMY_HIT_CONTACTS=[
    {...ENEMY_HIT_REST,head:[-13,-94],neck:[-9,-82],shoulder:[-9,-76],hip:[-2,-45],hand:[12,-88],otherHand:[-23,-69]},
    {...ENEMY_HIT_REST,head:[-9,-101],neck:[-6,-87],shoulder:[-7,-81],hip:[2,-47],hand:[22,-78],otherHand:[-28,-89]},
    {...ENEMY_HIT_REST,head:[-16,-97],neck:[-11,-84],shoulder:[-11,-77],hip:[-3,-42],hand:[19,-77],otherHand:[-29,-74]}
  ];
  function enemyHitPose(reaction,time=reaction?.time||0){
    if(!reaction)return fitPlayerLegs(fitPlayerArms({...ENEMY_HIT_REST}));
    const contact=ENEMY_HIT_CONTACTS[reaction.combo],rebound={},strength=reaction.dual?1.12:1;
    const pressed={};
    for(const key of Object.keys(ENEMY_HIT_REST)){
      const rest=ENEMY_HIT_REST[key],hit=contact[key];
      pressed[key]=key.endsWith('Foot')?[...rest]:[rest[0]+(hit[0]-rest[0])*strength,rest[1]+(hit[1]-rest[1])*strength];
      rebound[key]=key.endsWith('Foot')?[...rest]:[rest[0]-(hit[0]-rest[0])*.17,rest[1]-(hit[1]-rest[1])*.12];
    }
    return fitPlayerLegs(fitPlayerArms(blendCast([{...reaction.from,t:0},{...pressed,t:.035},{...pressed,t:.065},{...rebound,t:.17},{...ENEMY_HIT_REST,t:reaction.duration}],time)));
  }
  function beginEnemyHit(e,melee){
    const old=e.hitReaction,face=-melee.face;
    let from=e.motion?.pose?blendPose(enemyDisplayPose(e),enemyDisplayPose(e),0):old?enemyHitPose(old):enemyHitPose(null);
    if((e.motion?.face||old?.face||e.face)!==face){from=Object.fromEntries(Object.entries(from).map(([key,point])=>[key,[-point[0],point[1]]]));}
    e.hitReaction={combo:melee.combo,dual:melee.dual,face,time:0,duration:.4,chain:old?Math.min(3,old.chain+1):1,from};
  }
  function enemyHandAnchor(e){const pose=enemyDisplayPose(e);return {x:e.x+(e.motion?.face||e.face)*pose.hand[0]*PLAYER_SCALE*enemyVisualWidth(e),y:e.y+pose.hand[1]*PLAYER_SCALE};}
  function enemyBasePose(e,motion){
    const body={...e,vx:e.vx*B.moveSpeed/B.enemySpeed},pose=locomotionPose(body,motion);
    if(e.gravityHeld){
      const hover={...pose,hip:[0,-44],shoulder:[0,-75],neck:[0,-81],head:[0,-94],hand:[22,-61],otherHand:[-22,-63],backFoot:[-15,-15],frontFoot:[17,-19]};
      return fitPlayerLegs(fitPlayerArms(hover));
    }
    return pose;
  }
  function beginEnemyWindup(e,kind,duration){
    const pose=enemyDisplayPose(e);
    e.castKind=kind;e.windup=duration;
    e.attackMotion={kind,phase:'windup',duration,time:0,face:e.motion?.face||e.face,from:blendPose(pose,pose,0)};
  }
  function beginEnemyRelease(e){
    const pose=enemyDisplayPose(e);
    e.attackMotion={kind:e.castKind||'melee',phase:'release',duration:.3,time:0,face:e.motion?.face||e.face,from:blendPose(pose,pose,0)};
  }
  function beginEnemyRetract(e){
    const pose=enemyDisplayPose(e);
    e.attackMotion={kind:e.castKind||'melee',phase:'retract',duration:.18,time:0,face:e.motion?.face||e.face,from:blendPose(pose,pose,0)};
  }
  function interruptEnemyAttack(e){
    if(!e.attackMotion)return;
    const pose=enemyDisplayPose(e);e.attackMotion=null;
    if(e.motion)e.motion.pose=blendPose(pose,pose,0);
  }
  function advanceEnemyAttack(e,dt){
    if(e.gravityHeld||e.repel>0||e.hitReaction){e.attackMotion=null;return;}
    if(e.windup>0&&!e.attackMotion){
      const pose=e.motion?.pose||STANDING_POSE;
      e.attackMotion={kind:e.castKind||'melee',phase:'windup',duration:e.windup+dt,time:dt,face:e.motion?.face||e.face,from:blendPose(pose,pose,0)};
    }
    const a=e.attackMotion;if(!a)return;
    if(a.phase==='windup'){
      a.time=Math.max(0,a.duration-e.windup);
      if(e.windup<=0&&!e.infinityStrike){if(e.attacking>0)beginEnemyRelease(e);else beginEnemyRetract(e);}
    }else if(!e.infinityStrike){a.time+=dt;if(a.time>=a.duration&&(a.phase==='retract'||e.attacking<=0))e.attackMotion=null;}
  }
  function enemyAttackPose(e,base){
    const a=e.attackMotion,face=e.motion?.face||e.face,from=alignEnemyPose(a.from,a.face,face),q=clamp01(a.time/a.duration);
    const guard={...STANDING_POSE,hip:[-2,-45],shoulder:[-2,-77],neck:[-3,-84],head:[-4,-98],hand:[23,-82],otherHand:[12,-87],frontFoot:[14,0],backFoot:[-12,0]};
    const load={...guard,hip:[-5,-43],shoulder:[-8,-76],neck:[-9,-83],head:[-10,-97],hand:[5,-80],otherHand:[18,-86],frontFoot:[16,0],backFoot:[-15,0]};
    const lean=Math.max(6,Math.min(22,(Math.abs(e.x-state.player.x)/PLAYER_SCALE-55)*.65));
    const contact={...guard,hip:[lean*.4,-44],shoulder:[4+lean,-76],neck:[5+lean,-83],head:[6+lean,-97],hand:[48+lean,-78],otherHand:[10+lean*.4,-86],frontFoot:[22+lean*.2,0],backFoot:[-10+lean*.2,0]};
    if(a.kind==='bolt'){
      load.hand=[15,-79];load.otherHand=[4,-77];contact.hand=[47,-79];contact.shoulder=[7,-77];contact.otherHand=[14,-76];
    }else if(a.kind==='dash'){
      load.hip=[-5,-41];load.shoulder=[-2,-73];load.head=[1,-94];load.hand=[18,-83];contact.hand=[40,-81];
    }
    let pose;
    if(a.phase==='windup'){
      const approach={...contact};
      if(a.kind==='melee'&&infinityActive(e.bypassInfinity))approach.hand=[load.hand[0]+(contact.hand[0]-load.hand[0])*.62,contact.hand[1]];
      pose=blendCast([{...from,t:0},{...guard,t:.22},{...load,t:.68},{...approach,t:1}],q);
    }else if(a.phase==='release')pose=blendCast([{...from,t:0},{...contact,t:.18},{...guard,t:.68},{...base,t:1}],q);
    else pose=blendCast([{...from,t:0},{...guard,t:.48},{...base,t:1}],q);
    const moving=Math.max(e.motion?.move||0,e.motion?.air||0);
    for(const key of ['hip','frontFoot','backFoot'])pose[key]=[pose[key][0]+(base[key][0]-pose[key][0])*moving,pose[key][1]+(base[key][1]-pose[key][1])*moving];
    return fitPlayerLegs(fitPlayerArms(pose));
  }

  function enemyTargetPose(e,motion){
    const base=enemyBasePose(e,motion);let pose=base;
    if(e.hitReaction&&e.repel<=0){
      pose=enemyHitPose(e.hitReaction);
      // Keep the moving or airborne lower body underneath the recoil.
      const lowerWeight=Math.max(motion.move,motion.air,e.gravityHeld?1:0);
      for(const key of ['hip','backFoot','frontFoot'])pose[key]=[pose[key][0]+(base[key][0]-pose[key][0])*lowerWeight,pose[key][1]+(base[key][1]-pose[key][1])*lowerWeight];
    }else if(e.repel>0){
      pose={...base,hand:[-22,-72],otherHand:[25,-61],backFoot:[-17,-13],frontFoot:[19,-19]};
    }else if(e.infinityStrike){
      pose=infinityStrikePose(e,base);
    }else if(e.attackMotion){
      pose=enemyAttackPose(e,base);
    }else if(e.attacking>0){
      const elapsed=Math.min(.28,.3-e.attacking);
      pose=meleePose(e.castKind==='bolt'?1:0,elapsed);
      for(const key of ['hip','backFoot','frontFoot'])pose[key]=[pose[key][0]+(base[key][0]-pose[key][0])*motion.move,pose[key][1]+(base[key][1]-pose[key][1])*motion.move];
    }else if(e.dashTime>0){
      pose={...base,shoulder:[base.shoulder[0]+8,base.shoulder[1]-2],neck:[base.neck[0]+9,base.neck[1]-2],head:[base.head[0]+10,base.head[1]-2],hand:[35,-78],otherHand:[-18,-64]};
    }
    if(!e.hitReaction&&e.hit>0&&e.repel<=0){const recoil=Math.min(1,e.hit/.3)*5;for(const key of ['head','neck','shoulder'])pose[key]=[pose[key][0]-recoil,pose[key][1]+recoil*.3];}
    return fitPlayerLegs(fitPlayerArms(pose));
  }
  function updateEnemyMotion(e,dt){
    advanceEnemyAttack(e,dt);
    const motion=e.motion||(e.motion={phase:0,move:0,ready:0,air:0,guard:0,crouch:0,face:e.face,pose:null});
    const approach=(key,target,rate)=>motion[key]+=(target-motion[key])*(1-Math.exp(-rate*dt));
    const speed=e.gravityHeld||e.repel>0?0:Math.abs(e.vx),run=clamp01((speed/B.enemySpeed*B.moveSpeed-160)/340);
    motion.phase+=speed*dt/(4*(12+run*14)*PLAYER_SCALE)*Math.PI*2;
    approach('move',Math.min(1,speed/90),14);approach('air',e.grounded&&!e.gravityHeld?0:1,22);
    approach('ready',e.windup>0||e.attacking>0||e.dashTime>0?1:0,20);
    const face=e.hitReaction&&e.repel<=0?e.hitReaction.face:e.face;
    if(motion.pose&&motion.face!==face)motion.pose=Object.fromEntries(Object.entries(motion.pose).map(([key,p])=>[key,[-p[0],p[1]]]));
    motion.face=face;
    const target=enemyTargetPose(e,motion),alpha=1-Math.exp(-(e.hitReaction?65:e.attacking>0?48:20)*dt);
    motion.pose=motion.pose?blendPose(motion.pose,target,alpha):target;
    motion.pose=limitInfinityFist(e,fitPlayerLegs(fitPlayerArms(motion.pose)));
  }
  function drawEnemyActor(e){
    const motion=e.motion,pose=enemyDisplayPose(e),face=motion?.face||e.face;
    const color=e.flash>0?'#b76c78':e.windup>0?'#a35d40':mixColor('#637e7e','#c3accf',state.storm),segment=(a,b,w)=>line(...a,...b,color,w);
    ctx.save();ctx.fillStyle='#324b3a24';ctx.beginPath();ctx.ellipse(e.x,(e.grounded?e.y:FLOOR)+4,e.grounded?23:18,4.5,0,0,Math.PI*2);ctx.fill();
    ctx.translate(e.x,e.y);ctx.scale(face*PLAYER_SCALE*enemyVisualWidth(e),PLAYER_SCALE);ctx.lineCap='round';ctx.lineJoin='round';
    if(e.repel>0&&!e.gravityHeld){ctx.translate(...pose.hip);ctx.rotate(Math.sin(e.repel*9)*Math.min(.55,e.repel*.5));ctx.translate(-pose.hip[0],-pose.hip[1]);}
    segment(pose.hip,pose.backKnee,4);segment(pose.backKnee,pose.backFoot,4);segment(pose.hip,pose.frontKnee,4.4);segment(pose.frontKnee,pose.frontFoot,4.4);
    segment(pose.hip,pose.shoulder,5);segment(pose.shoulder,pose.neck,4);segment(pose.shoulder,pose.otherElbow,3.7);segment(pose.otherElbow,pose.otherHand,3.7);segment(pose.shoulder,pose.elbow,4);segment(pose.elbow,pose.hand,4);
    circle(...pose.hand,3.2,color);circle(...pose.otherHand,2.8,color);circle(...pose.head,10.5,'#f2f1e7');ctx.strokeStyle=color;ctx.lineWidth=3.5;ctx.beginPath();ctx.arc(...pose.head,10.5,0,Math.PI*2);ctx.stroke();line(pose.head[0]-6,pose.head[1]-1,pose.head[0]+6,pose.head[1]-1,'#94aaa4',2.5);
    const reaction=e.hitReaction,fade=reaction?Math.max(0,1-reaction.time/.16):0;
    if(fade>0){ctx.save();ctx.globalAlpha=fade*.65;for(let i=0;i<(settings.particles?3:1);i++)line(pose.head[0]-17-i*5,pose.head[1]-4+i*8,pose.head[0]-25-i*5,pose.head[1]-6+i*8,reaction.dual?(reaction.combo===1?colors.red:colors.blue):'#748c87',1.3);ctx.restore();}
    if(e.windup>0){ctx.fillStyle='#c85232';ctx.textAlign='center';ctx.font='bold 21px "Beyond Sans",sans-serif';ctx.fillText('!',pose.head[0]+22,pose.head[1]+1);}
    ctx.restore();if(!e.gravityHeld)drawEnemyVitals(e);
  }

  function drawEnemyVitals(p){
    ctx.fillStyle=state.storm>.4?'#352b41':'#c7d4c4';ctx.fillRect(p.x-42,p.y-133,84,5);
    ctx.fillStyle=p.hp<40?'#d35b47':'#527e71';ctx.fillRect(p.x-42,p.y-133,84*p.hp/p.maxHp,5);
    ctx.textAlign='center';ctx.fillStyle=mixColor('#456054','#eddaff',state.storm);ctx.font='bold '+(touchMode?18:14)+'px "Beyond Sans", "Microsoft JhengHei", sans-serif';
    ctx.fillText(state.session==='training'?'HP '+p.hp.toLocaleString():p.hp.toLocaleString()+' / '+p.maxHp.toLocaleString(),p.x,p.y-145);
    ctx.font=(touchMode?17:12)+'px "Beyond Sans", "Microsoft JhengHei",sans-serif';ctx.fillText((state.session==='training'?'假人 ':'守衛 ')+String(p.id).padStart(2,'0'),p.x,p.y+30);
  }

  function stick(p,enemy=false){if(enemy)drawEnemyActor(p);else drawPlayerActor(p);}
  function drawImpacts() {
    for(const hit of state.impacts){
      if(hit.melee){drawMeleeImpact(hit);continue;}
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
    ctx.fillStyle=state.map.level.theme.far;ctx.beginPath();ctx.moveTo(0,420);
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
    const bg = ctx.createLinearGradient(0, 0, 0, 720); bg.addColorStop(0, mixColor(state.map.level.theme.sky, '#060710', storm)); bg.addColorStop(.6, mixColor(state.map.level.theme.low, '#151022', storm)); bg.addColorStop(1, mixColor(state.map.level.theme.ground, '#281c32', storm)); ctx.fillStyle = bg; ctx.fillRect(0, 0, w, 720);
    glow(w * .55, 330, 400, storm > .4 ? '#7b409e' : '#afd6bc', .24);
    drawDaySky(w,cam);
    drawStormSky(w);
    ctx.save(); ctx.globalAlpha = .23;
    for (let x = -((cam * .17) % 64); x < w; x += 64) for (let y = 150; y < FLOOR - 35; y += 45) circle(x, y, .6, '#7eaa96');
    ctx.restore();
    ctx.font = '13px "Beyond Sans", "Microsoft JhengHei", sans-serif,sans-serif'; ctx.textAlign = 'right'; ctx.fillStyle = mixColor('#55745e', '#b09ac6', storm); if (!touchMode) ctx.fillText(state.session === 'training' ? 'TRAINING LAB' : state.map.level.name+' / '+String(state.stageId+1).padStart(2,'0'), w - 34, 190);
    ctx.save();
    if (state.shake > .2) ctx.translate((Math.random() - .5) * state.shake, (Math.random() - .5) * state.shake);
    ctx.translate(-cam, 0);
    drawScenery(cam, w);
    drawTerrain(cam,w);
    for (const scar of state.scars) {
      if (scar.x+scar.w/2 < cam - 100 || scar.x-scar.w/2 > cam + w + 100) continue;
      if(scar.kind==='blast'){drawBlastScar(scar);continue;}
      const color = mixColor('#9b7baf', '#b47ee4', storm);
      line(scar.x - scar.w * .5, FLOOR, scar.x + scar.w * .5, FLOOR + 2, color, 3);
      line(scar.x, FLOOR + 1, scar.x + Math.sin(scar.seed * 4) * 18, FLOOR + 15 + scar.seed % 4 * 7, color, 1.5);
    }
    ctx.textAlign = 'center'; ctx.font = '14px "Beyond Sans", "Microsoft JhengHei",sans-serif'; ctx.fillStyle = '#5c8863'; ctx.fillText('起點', 150, FLOOR - 14);
    if (END - cam < w + 100 && state.session !== 'training') {
      const goal = ctx.createLinearGradient(END - 30, 0, END + 30, 0); goal.addColorStop(0, '#19816b00'); goal.addColorStop(.5, '#19816b18'); goal.addColorStop(1, '#19816b00');
      ctx.fillStyle = goal; ctx.fillRect(END - 30, FLOOR - 170, 60, 170);
      line(END, FLOOR - 165, END, FLOOR, '#19816b65', 1); ctx.fillStyle = '#19816b'; ctx.font = '18px "Microsoft JhengHei"'; ctx.fillText('終點 →', END, FLOOR - 190);
      ctx.font = '12px "Beyond Sans", "Microsoft JhengHei", sans-serif'; ctx.fillStyle = '#6e8f77'; ctx.fillText('TRIAL COMPLETE', END, FLOOR - 175);
    }
    drawInfinityRecovery();
    for (const residue of state.redResidues) {
      ctx.save(); ctx.globalAlpha = Math.min(.7, residue.life / 4); glow(residue.x, residue.y, 105, colors.red, .5); orb(residue.x, residue.y, 15, 'red', state.time);
      ctx.textAlign = 'center'; ctx.fillStyle = state.storm > .4 ? '#ffb4ce' : '#c43d60'; ctx.font = '13px "Beyond Sans", "Microsoft JhengHei",sans-serif'; ctx.fillText(`赫殘留 ${residue.life.toFixed(1)}s`, residue.x, residue.y + 52); ctx.restore();
    }
    for (const wave of state.repulsionWaves) drawRepulsionWave(wave);
    for (const s of state.projectiles) if (s.type === 'blue') drawGravityField(s);
    for (const e of state.enemies) if (!e.dead && e.trail.length > 1 && !e.gravityHeld) {
      ctx.save();
      for (let i = 1; i < e.trail.length; i++) { ctx.globalAlpha = i / e.trail.length * .5; line(e.trail[i - 1].x, e.trail[i - 1].y, e.trail[i].x, e.trail[i].y, '#ec5679', 4); }
      ctx.restore();
    }
    drawBlueDashTrails();drawMeleePulls();
    for (const e of state.enemies) if (!e.dead && e.x > cam - 80 && e.x < cam + w + 80) stick(e, true);
    drawInfinity();stick(state.player);drawInfinityCrushBursts();
    drawEnemyEffects();
    for (const s of state.slashes) {
      const t = 1 - s.life / s.max; ctx.save(); ctx.globalAlpha = s.life / s.max; ctx.strokeStyle = s.color; ctx.lineWidth = s.big ? 5 : 3; ctx.lineCap = 'round';
      ctx.translate(s.x,s.y);ctx.scale(s.face,1);ctx.rotate(s.combo===2?-.8:s.combo===1?.2:-.15);
      if(s.dual){ctx.save();ctx.globalAlpha*=.55;ctx.strokeStyle=s.combo===1?colors.blue:colors.red;ctx.lineWidth=3;ctx.beginPath();ctx.ellipse(-5,4,70,30,.25,-1.4+t*.4,1.2+t*.4);ctx.stroke();ctx.restore();}
      const radius=s.big?64:45;ctx.lineWidth=(s.big?9:5)*(1-t)+1;ctx.beginPath();ctx.ellipse(0,0,radius*(.7+t*.35),radius*.52,0,-1.2+t*.3,1.1+t*.3);ctx.stroke();
      ctx.strokeStyle='#fffbee';ctx.lineWidth=1.5;ctx.beginPath();ctx.ellipse(2,-2,radius*(.7+t*.35),radius*.52,0,-.85+t*.3,.55+t*.3);ctx.stroke(); ctx.restore();
    }
    for (const s of state.projectiles) {
      ctx.save();
      if (s.type === 'purple') {
        drawPurpleWake(s);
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
    if (state.ultimate){drawFusion(state.ultimate);drawUltimateCharge(state.ultimate);}
    for (const g of state.groundFusions) drawGroundFusion(g);
    for(const fx of state.ultimateBursts)drawUltimateBurst(fx);
    for(const fx of state.purpleImpacts)drawPurpleImpact(fx);
    for (const r of state.rings) { ctx.save(); const progress = 1 - r.life / r.max; ctx.globalAlpha = (1 - progress) * .8; ctx.strokeStyle = r.color; ctx.lineWidth = 2 * (1 - progress) + .5; ctx.beginPath(); ctx.arc(r.x, r.y, r.r * (.15 + .85 * progress), 0, Math.PI * 2); ctx.stroke(); ctx.restore(); }
    for (const p of state.particles) { ctx.globalAlpha = p.life / p.max; circle(p.x, p.y, p.r, p.color); } ctx.globalAlpha = 1;
    for (const d of state.debris) { ctx.save(); ctx.globalAlpha = Math.min(1, d.life); ctx.translate(d.x, d.y); ctx.rotate(d.angle); ctx.fillStyle = d.color; ctx.fillRect(-d.w / 2, -d.h / 2, d.w, d.h); ctx.restore(); }
    ctx.textAlign = 'center';
    for (const t of state.texts) { ctx.globalAlpha = Math.min(1, t.life * 3); ctx.fillStyle = mixColor(t.color, '#eedaff', storm * .6); ctx.font = `${/^\d+$/.test(t.text) ? 'bold 23' : '17'}px "Beyond Sans", "Microsoft JhengHei", sans-serif,"Beyond Sans", "Microsoft JhengHei",sans-serif`; ctx.fillText(t.text, t.x, t.y); } ctx.globalAlpha = 1;
    ctx.restore();
    const knockedLeft = state.enemies.filter(e => !e.dead && e.repel > 0 && e.x < cam - 40).length;
    const knockedRight = state.enemies.filter(e => !e.dead && e.repel > 0 && e.x > cam + w + 40).length;
    ctx.font = 'bold 16px "Beyond Sans", "Microsoft JhengHei",sans-serif'; ctx.fillStyle = state.storm > .4 ? '#ffa6c3' : '#c33f5f';
    if (knockedLeft) { ctx.textAlign = 'left'; ctx.fillText(`← 彈飛 ${knockedLeft} 名`, 25, FLOOR - 150); }
    if (knockedRight) { ctx.textAlign = 'right'; ctx.fillText(`彈飛 ${knockedRight} 名 →`, w - 25, FLOOR - 150); }
    if (state.flash > 0) { ctx.fillStyle = `rgba(221,192,255,${state.flash})`; ctx.fillRect(0, 0, w, 720); }
    if (state.storm > .1) {
      const edge = ctx.createLinearGradient(0, 0, w, 0); edge.addColorStop(0, `rgba(194,71,134,${state.storm * .13})`); edge.addColorStop(.18, 'transparent'); edge.addColorStop(.82, 'transparent'); edge.addColorStop(1, `rgba(68,166,237,${state.storm * .13})`); ctx.fillStyle = edge; ctx.fillRect(0, 0, w, 720);
    }
    if (state.ultimate) { ctx.fillStyle = `rgba(4,3,12,${Math.min(.8, state.ultimate.t * 3)})`; ctx.fillRect(0, 0, w, 54); ctx.fillRect(0, 614, w, 106); }
  }
  function drawFusion(u) {
    const t = u.t, merge = Math.max(0, Math.min(1, (t - .8) / 1.5)),size=purpleShotRadius(u.power)/B.purpleShotRadius;
    const dist = 55 * (1 - merge)*Math.sqrt(size), angle = t * (3 + merge * 6), bx = u.x + Math.cos(angle) * dist, by = u.y + Math.sin(angle) * dist * .65;
    const rx = u.x - Math.cos(angle) * dist, ry = u.y - Math.sin(angle) * dist * .65;
    glow(u.x, u.y, 230*size, colors.purple, merge);
    drawEnergyCrown(u.x,u.y,(125+merge*150)*size,state.time,.35+merge*.65);drawFusionThreads(u.x,u.y,state.time,merge,(250+merge*100)*size);
    if (merge < .95) {
      line(bx, by, rx, ry, '#9974cfa0', 1 + merge * 2);
      orb(bx, by, 20 + merge * 10, 'blue', state.time * 2); orb(rx, ry, 20 + merge * 10, 'red', -state.time * 2);
    }
    if (merge > .45) { ctx.save(); ctx.globalAlpha = Math.min(1, (merge - .45) * 2.4); orb(u.x, u.y, (12 + merge * 70)*size, 'purple', state.time * 2); ctx.restore(); }
    if (t > 2.25) { ctx.save(); ctx.globalAlpha = (t - 2.25) * .7; ctx.strokeStyle = colors.purple; ctx.lineWidth = 1; for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2 + t; line(u.x + Math.cos(a) * 85*size, u.y + Math.sin(a) * 85*size, u.x + Math.cos(a) * 175*size, u.y + Math.sin(a) * 175*size, colors.purple); } ctx.restore(); }
  }
  function makeEnemy(x,y,hp,id) {
    return {x,y,vx:0,vy:0,hp,maxHp:hp,flash:0,hit:0,hitReaction:null,infinityStrike:null,attackMotion:null,infinityCompression:0,infinityPressure:0,infinitySide:0,infinityCrushRemainder:0,infinityCrushClock:0,infinityCrushText:0,infinityStruggleWeight:0,infinityStrugglePhase:0,infinityDrawWidth:1,infinityWasPressured:false,infinityPressureSnapshot:null,infinityRecovery:null,infinityRecoveryHit:false,infinityStruggleFrom:null,infinityStruggleFromFace:1,motion:null,timer:.8+id*.13,windup:0,attacking:0,dead:false,face:-1,id,gravityHeld:false,repel:0,trail:[],grounded:true,support:-1,coyote:0,blinkCharges:1,blinkCount:0,blinkTime:0,blinkDest:null,dashTime:0,dashCd:2+id*.15,rangedCd:1.5+id*.2,portalCd:0,waterClock:0};
  }
  function createEnemies(session) {
    const list=session==='training'?Array.from({length:training.count},(_,i)=>[540+i*Math.min(210,2530/Math.max(1,training.count-1)),FLOOR]):settings.dummies?state.map.level.enemies:[];
    return list.map(([x,y])=>makeEnemy(x,y,session==='training'?training.hp:state.map.level.hp,++state.enemyId));
  }
  function supportAt(x,oldY,newY) {
    let result=null;
    state.map.surfaces.forEach((s,id)=>{if(s.active&&x>=s.x-5&&x<=s.x+s.w+5&&oldY<=s.y+7&&newY>=s.y&&(!result||s.y<result.y))result={y:s.y,id};});
    return result;
  }
  function safePoint(x) {
    const points=state.map.surfaces.filter(s=>s.active&&s.w>55).map(s=>({x:Math.max(s.x+26,Math.min(x,s.x+s.w-26)),y:s.y}));
    points.sort((a,b)=>Math.abs(a.x-x)-Math.abs(b.x-x));
    return points[0]||{x:190,y:FLOOR};
  }
  function advanceBody(body,dt) {
    const previousY=body.y;
    body.x=Math.max(35,Math.min(WORLD-40,body.x+body.vx*dt));
    body.vy+=B.gravity*dt;body.y+=body.vy*dt;
    const landing=body.vy>=0?supportAt(body.x,previousY,body.y):null;
    body.grounded=!!landing;body.support=landing?landing.id:-1;
    if(landing){if(body===state.player&&body.vy>320){burst(body.x,landing.y-2,'#8f9c7e',8,100);body.land=.14;}body.y=landing.y;body.vy=0;body.coyote=.1;}
    else body.coyote=Math.max(0,(body.coyote||0)-dt);
  }
  function noteInfinityHit(){
    const a=state.player?.infinity;if(!a||a.awakened)return;
    a.regenDelay=B.infinityRegenDelay;a.regenCarry=0;a.regenerating=false;
    a.recoveryVisual.rearm=0;
  }
  function updateInfinityRegen(dt){
    const p=state.player,a=p?.infinity;
    if(!a||state.mode!=='play'||orientationBlocked||state.ultimate||state.cinematic||p.hp<=0||dt<=0)return;
    a.regenerating=false;
    if(a.awakened){a.regenDelay=0;a.regenCarry=0;return;}
    const wasActive=a.value>0;
    const waiting=Math.max(0,a.regenDelay||0),available=Math.max(0,dt-waiting);
    a.regenDelay=Math.max(0,waiting-dt);
    if(a.regenDelay<1e-10)a.regenDelay=0;
    if(a.value>=a.max){a.value=a.max;a.regenCarry=0;}
    else if(available>0){
      const accrued=(a.regenCarry||0)+available*B.infinityRegenRate,gain=Math.floor((accrued+1e-8)*100)/100;
      a.regenCarry=Math.max(0,accrued-gain);
      a.value=Math.min(a.max,Math.round((a.value+gain)*100)/100);
      a.regenerating=a.value<a.max;
      if(a.value>=a.max)a.regenCarry=0;
    }
    const visual=a.recoveryVisual;
    visual.time+=dt;
    visual.blend+=(Number(a.regenerating)-visual.blend)*(1-Math.exp(-dt*(a.regenerating?5:7)));
    visual.rearm=Math.max(0,visual.rearm-dt);
    if(!wasActive&&a.value>0)visual.rearm=.9;
  }
  function updateInfinityHUD(){
    const p=state.player;if(!p?.infinity)return;
    const passive=p.infinity;
    $('#infinity-label').textContent=passive.awakened?'真正的無下限':'無下限';
    $('#infinity-count').textContent=passive.awakened?'∞':passive.value+' / '+passive.max;
    $('#infinity-meter').style.width=(passive.awakened?100:Math.max(0,Math.min(100,passive.value/passive.max*100)))+'%';
    const recovery=infinityRecoveryStatus();$('#infinity-recovery').textContent=recovery.text;
    $('#infinity-status').classList.toggle('regenerating',['regenerating','reactivated'].includes(recovery.state));$('#infinity-status').classList.toggle('reactivated',recovery.state==='reactivated');$('#infinity-status').classList.toggle('waiting',recovery.state==='waiting');$('#infinity-status').classList.toggle('regen-paused',recovery.state==='paused');
    $('#infinity-status').classList.toggle('awakened',passive.awakened);$('#infinity-status').classList.toggle('exhausted',!infinityActive());
  }
  function infinityRecoveryStatus(){
    const a=state.player.infinity;
    if(a.awakened)return {state:'awakened',text:'已覺醒 · 無限防護'};
    if(a.value>=a.max)return {state:'full',text:'已回滿'};
    if(state.mode!=='play'||orientationBlocked||state.ultimate||state.cinematic)return {state:'paused',text:'恢復暫停'};
    if(a.regenDelay>0)return {state:'waiting',text:'恢復等待 '+a.regenDelay.toFixed(1)+' 秒'};
    if(a.recoveryVisual.rearm>0)return {state:'reactivated',text:'防護已恢復 · +10／秒'};
    return {state:'regenerating',text:'恢復中 +'+B.infinityRegenRate+'／秒'};
  }

  function newInfinity(){return {value:B.infinityMax,max:B.infinityMax,regenDelay:0,regenCarry:0,regenerating:false,recoveryVisual:{time:0,blend:0,rearm:0},blocked:0,awakened:false,pulse:0,awakening:0,contacts:[]};}
  function infinityActive(bypass=false){const p=state.player,a=p?.infinity;return !!(!bypass&&p.hp>0&&a&&(a.awakened||a.value>0));}
  function awakenInfinity(){
    const p=state.player,a=p?.infinity;
    if(!a||a.awakened||p.hp<=0||p.hp>B.infinityAwakenHp)return;
    a.awakened=true;a.regenDelay=0;a.regenCarry=0;a.regenerating=false;a.awakening=1.7;a.pulse=1;
    a.recoveryVisual.blend=0;a.recoveryVisual.rearm=0;
    ring(p.x,p.y-60,'#8ddff1',145,1);ring(p.x,p.y-60,'#fff2b0',200,1.4);
    burst(p.x,p.y-65,'#c4eeff',settings.particles?32:6,170);
    floatText(p.x,p.y-174,'真正的無下限','#51b4d6');sfx('charge');
  }
  function absorbInfinity(amount,sourceX){
    const p=state.player,a=p.infinity,capacity=a.awakened?amount:Math.max(0,a.value),blocked=Math.min(amount,capacity);
    if(blocked<=0)return amount;
    if(!a.awakened)a.value=Math.max(0,Math.round((a.value-blocked)*100)/100);
    a.blocked=Math.min(Number.MAX_SAFE_INTEGER,a.blocked+blocked);a.pulse=1;
    a.contacts.push({angle:sourceX>=p.x?0:Math.PI,life:.38,max:.38});if(a.contacts.length>8)a.contacts.shift();
    sfx('block');
    return Math.max(0,Math.round((amount-blocked)*100)/100);
  }
  function updateInfinityFX(dt){
    const a=state.player?.infinity;if(!a)return;
    a.pulse=Math.max(0,a.pulse-dt*3.5);a.awakening=Math.max(0,a.awakening-dt);
    for(const hit of a.contacts)hit.life-=dt;a.contacts=a.contacts.filter(hit=>hit.life>0);
  }
  function infinitySurface(side,y){
    const p=state.player,pose=p.motion?.pose;let boundary=p.x+side*4;
    if(pose){
      const face=state.ultimate?.face||p.face,point=k=>({x:p.x+face*pose[k][0]*PLAYER_SCALE,y:p.y+pose[k][1]*PLAYER_SCALE});
      for(const [a,b]of [['hip','shoulder'],['shoulder','neck'],['shoulder','elbow'],['elbow','hand'],['shoulder','otherElbow'],['otherElbow','otherHand']]){
        const u=point(a),v=point(b),q=Math.abs(v.y-u.y)<.001?((v.x-u.x)*side>0?1:0):Math.max(0,Math.min(1,(y-u.y)/(v.y-u.y)));
        const cy=u.y+(v.y-u.y)*q,dy=y-cy;
        if(Math.abs(dy)<=3.5){const x=u.x+(v.x-u.x)*q+side*Math.sqrt(3.5*3.5-dy*dy);if((x-boundary)*side>0)boundary=x;}
      }
      const head=point('head'),dy=y-head.y,r=12.25*PLAYER_SCALE;
      if(Math.abs(dy)<r){const x=head.x+side*Math.sqrt(r*r-dy*dy);if((x-boundary)*side>0)boundary=x;}
    }
    return {x:boundary,y};
  }
  function beginInfinityStrike(e,kind='melee'){
    if(!infinityActive(e.bypassInfinity))return;
    const from=enemyDisplayPose(e);e.infinityStrike={time:0,duration:.9,kind,face:e.face,from:blendPose(from,from,0)};e.vx*=.08;e.attacking=.3;e.dashTime=0;e.windup=0;
  }
  function infinityStrikePose(e,base){
    const strike=e.infinityStrike,side=Math.sign(e.x-state.player.x)||-e.face,face=e.face;
    const y=state.player.y-84,surface=infinitySurface(side,y),fistRadius=3.2*PLAYER_SCALE;
    const target={x:surface.x+side*(fistRadius+B.infinityFistGap),y};
    const pose=strike.from?blendPose(strike.from,strike.from,0):meleePose(0,.035),progress=1-Math.pow(.5,strike.time/.075);
    const local=[(target.x-e.x)/(face*PLAYER_SCALE*infinityEnemyWidth(e)),(target.y-e.y)/PLAYER_SCALE];
    pose.hand=[pose.hand[0]+(local[0]-pose.hand[0])*progress,pose.hand[1]+(local[1]-pose.hand[1])*progress];
    for(const key of ['hip','backFoot','frontFoot'])pose[key]=[...base[key]];
    return fitPlayerLegs(fitPlayerArms(pose));
  }
  function limitInfinityFist(e,pose,width=infinityEnemyWidth(e)){
    if((!e.infinityStrike&&e.attackMotion?.kind!=='melee')||!infinityActive(e.bypassInfinity))return pose;
    const side=Math.sign(e.x-state.player.x)||-e.face,y=e.y+pose.hand[1]*PLAYER_SCALE,surface=infinitySurface(side,y);
    const safe=surface.x+side*(3.2*PLAYER_SCALE+B.infinityFistGap),x=e.x+e.face*pose.hand[0]*PLAYER_SCALE*width;
    if((x-safe)*side<0)pose.hand=[(safe-e.x)/(e.face*PLAYER_SCALE*width),pose.hand[1]];
    return fitPlayerArms(pose);
  }
  function infinityFistPoint(e){
    if(!e.motion?.pose)return null;const pose=enemyDisplayPose(e);
    return {x:e.x+(e.motion.face||e.face)*pose.hand[0]*PLAYER_SCALE*enemyVisualWidth(e),y:e.y+pose.hand[1]*PLAYER_SCALE};
  }
  function enemyVisualWidth(e){return e.infinityDrawWidth??infinityEnemyWidth(e);}
  function fitEnemyRecoveryRig(pose,hint){
    const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
    for(const [hand,elbow]of [['hand','elbow'],['otherHand','otherElbow']]){
      const a=playerArm(pose.shoulder,pose[hand],1),b=playerArm(pose.shoulder,pose[hand],-1),arm=distance(a.elbow,hint[elbow])<=distance(b.elbow,hint[elbow])?a:b;
      pose[hand]=arm.hand;pose[elbow]=arm.elbow;
    }
    for(const side of ['front','back']){
      const leg=playerLeg(pose.hip,pose[side+'Foot']),other=[pose.hip[0]+leg.foot[0]-leg.knee[0],pose.hip[1]+leg.foot[1]-leg.knee[1]];
      pose[side+'Foot']=leg.foot;pose[side+'Knee']=distance(leg.knee,hint[side+'Knee'])<=distance(other,hint[side+'Knee'])?leg.knee:other;
    }
    return pose;
  }
  function alignEnemyPose(pose,fromFace,toFace){
    return Object.fromEntries(Object.entries(pose).map(([key,p])=>[key,[p[0]*(fromFace===toFace?1:-1),p[1]]]));
  }
  function enemyRecoveryPose(e){
    const r=e.infinityRecovery,face=e.motion?.face||e.face,from=alignEnemyPose(r.from,r.face,face);
    const brace={...STANDING_POSE,hip:[-3,-38],shoulder:[-4,-68],neck:[-4,-75],head:[-4,-88],hand:[24,-69],otherHand:[-18,-59],frontFoot:[16,-2],backFoot:[-13,0]};
    const catchStep={...STANDING_POSE,hip:[-4,-40],shoulder:[4,-72],neck:[5,-79],head:[7,-93],hand:[24,-63],otherHand:[-17,-54],frontFoot:[20,0],backFoot:[-10,-4]};
    const rise={...STANDING_POSE,hip:[-1,-46],shoulder:[1,-78],neck:[1,-85],head:[1,-98],hand:[12,-44],otherHand:[-12,-46],frontFoot:[9,0],backFoot:[-8,0]};
    const pose=blendCast([{...from,t:0},{...brace,t:.22},{...catchStep,t:.5},{...rise,t:.8},{...STANDING_POSE,t:1}],clamp01(r.t/r.duration));
    if(e.grounded){const foot=pose.frontFoot[1]>=pose.backFoot[1]?'frontFoot':'backFoot';pose[foot]=[pose[foot][0],0];}
    return fitPlayerLegs(fitPlayerArms(pose));
  }
  function interruptInfinityRecovery(e){
    const r=e.infinityRecovery;
    if(!r){if(e.infinityWasPressured)e.infinityRecoveryHit=true;return;}
    const current=blendPose(enemyDisplayPose(e),enemyDisplayPose(e),0);
    r.interrupted=true;
    if(e.motion)e.motion.pose=current;
  }
  function updateInfinityStruggle(e,dt){
    const active=e.infinityPressure>0&&infinityActive(e.bypassInfinity)&&!e.gravityHeld;
    let started=false;
    if(active){
      if(e.infinityRecovery){e.infinityStruggleFrom=blendPose(enemyDisplayPose(e),enemyDisplayPose(e),0);e.infinityStruggleFromFace=e.motion?.face||e.face;e.infinityStruggleWeight=0;}
      e.infinityRecovery=null;e.infinityWasPressured=true;e.infinityRecoveryHit=false;
    }else if(e.infinityWasPressured&&e.infinityPressureSnapshot){
      const last=e.infinityPressureSnapshot;
      e.infinityRecovery={t:0,duration:.68+.34*last.severity,severity:last.severity,from:blendPose(last.pose,last.pose,0),fromWidth:last.width,face:last.face,lastPose:blendPose(last.pose,last.pose,0),lastFace:last.face,action:0,interrupted:!!(e.infinityRecoveryHit||e.hitReaction||e.repel>0||e.gravityHeld)};
      e.infinityWasPressured=false;e.infinityRecoveryHit=false;e.infinityStruggleFrom=null;started=true;
    }
    const target=active?1:0,rate=active?18:10;
    e.infinityStruggleWeight=(e.infinityStruggleWeight||0)+(target-(e.infinityStruggleWeight||0))*(1-Math.exp(-rate*dt));
    if(e.infinityStruggleWeight<.001)e.infinityStruggleWeight=0;
    if(e.infinityStruggleWeight>0)e.infinityStrugglePhase=(e.infinityStrugglePhase||0)+dt*(3+5*(e.infinityCompression||0))*Math.PI*2;
    if(active){
      e.infinityDrawWidth=enemyVisualWidth(e)+(infinityEnemyWidth(e)-enemyVisualWidth(e))*(1-Math.exp(-18*dt));
      if(e.infinityStruggleWeight>.999)e.infinityStruggleFrom=null;
      const pose=enemyDisplayPose(e);
      e.infinityPressureSnapshot={pose:blendPose(pose,pose,0),width:enemyVisualWidth(e),severity:e.infinityCompression||0,face:e.motion?.face||e.face};
    }else if(e.infinityRecovery){
      const r=e.infinityRecovery;if(!started)r.t+=dt;
      const action=e.windup>0||e.attacking>0||e.dashTime>0||e.infinityStrike?1:0;
      r.action+=(action-r.action)*(1-Math.exp(-18*dt));
      const q=clamp01(r.t/r.duration),u=clamp01(q/.62),release=u*u*(3-2*u),rebound=Math.sin(clamp01((q-.45)/.55)*Math.PI)*.025*r.severity;
      e.infinityDrawWidth=r.fromWidth+(1-r.fromWidth)*release+rebound;
      if(q>=1){e.infinityRecovery=null;e.infinityPressureSnapshot=null;e.infinityDrawWidth=1;}
      else{const current=enemyDisplayPose(e);r.lastPose=blendPose(current,current,0);r.lastFace=e.motion?.face||e.face;}
    }else e.infinityDrawWidth=enemyVisualWidth(e)+(1-enemyVisualWidth(e))*(1-Math.exp(-10*dt));
  }

  function enemyCrushPose(e){
    const c=clamp01(e.infinityCompression||0),phase=e.infinityStrugglePhase||0,force=.35+2.7*c*c;
    const shiver=Math.sin(phase)*force,heave=Math.sin(phase*.39),step=Math.sin(phase*.53);
    const shoulder=-78+11*c,hip=-46+9*c;
    return fitPlayerLegs(fitPlayerArms({...STANDING_POSE,
      hip:[-3+heave*c,hip],shoulder:[-3+shiver*.4,shoulder],neck:[-3+shiver*.6,shoulder-7],
      head:[-2+shiver*.85,-98+14*c+heave*c*1.4+Math.sin(phase*1.17)*c*c*2.6],
      hand:[29+4*c+shiver*.6,shoulder-4+Math.sin(phase+.7)*c*(3+2*c)],
      otherHand:[-20+Math.sin(phase*.91)*c*2,shoulder+9+heave*c*3],
      frontFoot:[15+2*c,-Math.max(0,step)*(1+5*c)],backFoot:[-13,-Math.max(0,-step)*c*2]
    }));
  }
  function enemyDisplayPose(e){
    const base=e.motion?.pose||enemyBasePose(e,{move:0,phase:0,ready:0,air:e.grounded?0:1,guard:0,crouch:0});
    const recovery=e.infinityRecovery;let pose=base;
    if(recovery&&!recovery.interrupted&&!e.gravityHeld&&e.repel<=0){
      const q=clamp01(recovery.t/recovery.duration),weight=1-q*q*(3-2*q),recover=enemyRecoveryPose(e);
      const air=e.motion?.air||0,upper=weight*(1-.85*recovery.action)*(1-.5*air),lower=weight*(1-.8*(e.motion?.move||0))*(1-.9*air);
      pose=blendPose(base,recover,upper);
      for(const key of ['hip','frontFoot','backFoot'])pose[key]=[base[key][0]+(recover[key][0]-base[key][0])*lower,base[key][1]+(recover[key][1]-base[key][1])*lower];
      if(e.grounded){const foot=pose.frontFoot[1]>=pose.backFoot[1]?'frontFoot':'backFoot';pose[foot]=[pose[foot][0],0];}
    }else if(!recovery&&(e.infinityStruggleWeight||0)>0&&infinityActive(e.bypassInfinity)&&!e.gravityHeld){
      const from=e.infinityStruggleFrom?alignEnemyPose(e.infinityStruggleFrom,e.infinityStruggleFromFace,e.motion?.face||e.face):base;
      pose=blendPose(from,enemyCrushPose(e),e.infinityStruggleWeight);
    }
    if(pose===base&&!e.infinityStrike)return base;
    let fitted;
    if(recovery&&!recovery.interrupted){
      const q=clamp01(recovery.t/recovery.duration),u=clamp01((q-.82)/.18),last=alignEnemyPose(recovery.lastPose||recovery.from,recovery.lastFace||recovery.face,e.motion?.face||e.face);
      fitted=fitEnemyRecoveryRig(blendPose(pose,pose,0),blendPose(last,base,u*u*(3-2*u)));
    }else fitted=fitPlayerLegs(fitPlayerArms(blendPose(pose,pose,0)));
    return limitInfinityFist(e,fitted,enemyVisualWidth(e));
  }
  function startInfinityCrushDeath(e){
    state.crushBursts.push({x:e.x,y:e.y,t:0,life:1.4,width:enemyVisualWidth(e),face:e.motion?.face||e.face,
      side:e.infinitySide||1,pose:blendPose(enemyDisplayPose(e),enemyDisplayPose(e),0),seed:e.id,awake:!!state.player.infinity.awakened});
    const fx=state.crushBursts[state.crushBursts.length-1];fx.fragments=buildCrushFragments(fx);
    if(state.crushBursts.length>10)state.crushBursts.shift();
    shake(5+(e.infinityCompression||0)*3);sfx('hit');
  }
  function buildCrushFragments(fx){
    const p=fx.pose,point=k=>[fx.x+fx.face*p[k][0]*PLAYER_SCALE*fx.width,fx.y+p[k][1]*PLAYER_SCALE],fragments=[];
    for(const [a,b]of [['hip','shoulder'],['shoulder','neck'],['shoulder','elbow'],['elbow','hand'],['shoulder','otherElbow'],['otherElbow','otherHand'],['hip','frontKnee'],['frontKnee','frontFoot'],['hip','backKnee'],['backKnee','backFoot']]){
      const u=point(a),v=point(b);
      for(let i=0;i<3;i++){const q=(i+.5)/3;fragments.push({x:u[0]+(v[0]-u[0])*q,y:u[1]+(v[1]-u[1])*q,length:Math.max(2,Math.hypot(v[0]-u[0],v[1]-u[1])*.25),angle:Math.atan2(v[1]-u[1],v[0]-u[0]),head:false});}
    }
    const head=point('head');
    for(let i=0;i<8;i++){const a=i/8*Math.PI*2;fragments.push({x:head[0]+Math.cos(a)*12*fx.width,y:head[1]+Math.sin(a)*12,length:3+i%3,angle:a+Math.PI/2,head:true});}
    return fragments.map((part,i)=>{const a=i*2.399+fx.seed*.37;return {...part,vx:Math.cos(a)*(45+i%5*18)-fx.side*42,vy:-22-Math.abs(Math.sin(a))*(45+i%4*20),spin:(i%2?-1:1)*(3+i%6)};});
  }
  function crushFragmentState(fx,part){
    const t=Math.max(0,fx.t-.055),g=980,ground=fx.y-2,fall=Math.max(0,ground-part.y);
    const hit=(-part.vy+Math.sqrt(part.vy*part.vy+2*g*fall))/g;
    let x=part.x+part.vx*t,y=part.y+part.vy*t+g*t*t*.5,angle=part.angle+part.spin*t;
    if(t>hit){const after=t-hit,impact=part.vy+g*hit,bounce=-Math.abs(impact)*.17;x=part.x+part.vx*hit+part.vx*(1-Math.exp(-5*after))/5;y=Math.min(ground,ground+bounce*after+g*after*after*.5);angle=part.angle+part.spin*(hit+(1-Math.exp(-7*after))/7);}
    return {x:Math.max(12,Math.min(WORLD-12,x)),y:Math.min(ground,y),angle,settled:t>hit};
  }
  function drawInfinityCrushBurst(fx){
    const t=fx.t,fade=clamp01((fx.life-t)/.45),p=fx.pose;
    ctx.save();ctx.lineCap='round';ctx.lineJoin='round';
    if(t<.1){
      const q=t/.1;ctx.save();ctx.globalAlpha=1-q;ctx.translate(fx.x,fx.y);ctx.scale(fx.face*PLAYER_SCALE*fx.width*(1-q*.55),PLAYER_SCALE*(1-q*.18));
      for(const [a,b]of [['hip','shoulder'],['shoulder','neck'],['shoulder','elbow'],['elbow','hand'],['shoulder','otherElbow'],['otherElbow','otherHand'],['hip','frontKnee'],['frontKnee','frontFoot'],['hip','backKnee'],['backKnee','backFoot']])line(...p[a],...p[b],'#5d6863',4);
      circle(...p.head,11,'#eeede3');ctx.strokeStyle='#5d6863';ctx.lineWidth=3;ctx.beginPath();ctx.arc(...p.head,11,0,Math.PI*2);ctx.stroke();ctx.restore();
    }
    const parts=fx.fragments||[],step=settings.particles?1:2;
    for(let i=0;i<parts.length;i+=step){
      const part=parts[i],s=crushFragmentState(fx,part);ctx.save();ctx.translate(s.x,s.y);ctx.rotate(s.angle);ctx.globalAlpha=fade*Math.min(1,t/.045);
      if(part.head){ctx.fillStyle='#eeede3';ctx.strokeStyle='#5d6863';ctx.lineWidth=1.2;ctx.beginPath();ctx.moveTo(-part.length,-1);ctx.lineTo(part.length,-2);ctx.lineTo(part.length*.4,2);ctx.lineTo(-part.length*.6,1);ctx.closePath();ctx.fill();ctx.stroke();}
      else{line(-part.length*.5,1,part.length*.5,1,'#b3afa3',3.7);line(-part.length*.5,0,part.length*.5,0,'#626d65',2.8);}
      ctx.restore();
    }
    const dust=clamp01((t-.12)/.45),opacity=fade*Math.sin(Math.min(1,t/1.25)*Math.PI)*.23;
    ctx.globalAlpha=opacity;ctx.fillStyle='#b7ac97';ctx.beginPath();ctx.ellipse(fx.x-fx.side*dust*12,fx.y-3,13+dust*54,4+dust*7,0,0,Math.PI*2);ctx.fill();
    for(let i=0;i<(settings.particles?9:4);i++){const q=clamp01((t-.1-i*.015)/.8),x=fx.x-fx.side*(i%3*7+q*(20+i*6)),y=fx.y-3-Math.sin(q*Math.PI)*(4+i%4*4);ctx.globalAlpha=(1-q)*fade*.55;line(x,y,x-fx.side*(2+q*5),y+1,'#a99c85',1.2);}
    ctx.restore();
  }

  function drawInfinityCrushBursts(){for(const fx of state.crushBursts)drawInfinityCrushBurst(fx);}

  function infinityEnemyWidth(e){return 1-.76*(e.infinityCompression||0);}
  function updateInfinityCrush(e,dt,before,compression,pressing){
    if(!pressing||dt<=0){e.infinityCrushRemainder=0;e.infinityCrushClock=0;e.infinityCrushText=0;return;}
    const rampTime=Math.min(dt,Math.max(0,(compression-before)/B.infinityCrushRate));
    const weightedTime=(compression**3-before**3)/(3*B.infinityCrushRate)+(dt-rampTime)*compression*compression;
    const accrued=(e.infinityCrushRemainder||0)+(B.infinityCrushBase+B.infinityCrushRatio*e.maxHp)*Math.max(0,weightedTime);
    const amount=Math.floor((accrued+1e-8)*100)/100;
    e.infinityCrushRemainder=Math.max(0,accrued-amount);e.infinityCrushClock=(e.infinityCrushClock||0)+dt;
    if(amount>0)damage(e,amount,0,'#726b61',null,null,'infinityCrush');
  }
  function resolveInfinityBodies(dt,previousPlayerX=state.player.x){
    const p=state.player,active=infinityActive();
    for(const e of state.enemies){
      if(e.dead)continue;
      const available=active&&!e.bypassInfinity&&Math.abs(e.y-p.y)<105;
      const before=e.infinityCompression||0;
      e.infinityPressure=0;
      if(!available){e.infinityCompression=0;e.infinitySide=0;updateInfinityCrush(e,dt,before,0,false);updateInfinityStruggle(e,dt);continue;}
      const oldPlayer=Math.abs(p.x-previousPlayerX)>140?p.x:previousPlayerX;
      const side=Math.sign(e.x-oldPlayer)||e.infinitySide||-e.face||1;
      e.infinitySide=side;
      const normalGap=B.infinityApproachGap,distance=(e.x-p.x)*side;
      if(e.gravityHeld){
        e.infinityCompression=0;updateInfinityCrush(e,dt,before,0,false);updateInfinityStruggle(e,dt);
        if(distance<normalGap){p.x=e.x-side*normalGap;if(p.vx*side>0)p.vx=0;}
        continue;
      }
      const wall=side>0?WORLD-40:35,space=(wall-p.x)*side;
      const atWall=(wall-e.x)*side<normalGap-distance+.5;
      const movingIn=(p.x-previousPlayerX)*side>.001;
      const pressing=atWall&&movingIn&&distance<normalGap+.5;
      // Pressure changes width over time; the body never snaps flat in one frame.
      const compression=pressing?Math.min(1,before+dt*B.infinityCrushRate):before*Math.exp(-dt*5);
      e.infinityCompression=compression;
      const gap=18+28*infinityEnemyWidth(e);
      if(distance<gap){
        const target=p.x+side*gap;
        e.x=Math.max(35,Math.min(WORLD-40,target));
        if((e.x-p.x)*side<gap){p.x=e.x-side*gap;if(p.vx*side>0)p.vx=0;}
        if(e.vx*side<0)e.vx=0;
      }
      if(pressing&&space<normalGap+1){e.infinityPressure=Math.max(.2,compression);e.infinityStrike=null;}
      updateInfinityStruggle(e,dt);
      updateInfinityCrush(e,dt,before,compression,pressing&&Math.abs(e.x-wall)<.5);
      // The visible hand uses the corrected position immediately, even at zero dt.
      if(e.motion?.pose)e.motion.pose=limitInfinityFist(e,e.motion.pose);
    }
    p.x=Math.max(35,Math.min(WORLD-40,p.x));
  }
  function drawInfiniteGap(surface,tip,strength=1){
    const dx=tip.x-surface.x,dy=tip.y-surface.y,length=Math.hypot(dx,dy);if(length<.25||length>100)return;
    const ux=dx/length,uy=dy/length,nx=-uy,ny=ux,awake=state.player.infinity.awakened;
    const ink=awake?'#a97a24':'#247b99',light=awake?'#ffe7a4':'#e5fbff',fringe=awake?'#fff3cf':'#a58bd1';
    const point=(u,v)=>[surface.x+ux*u+nx*v,surface.y+uy*u+ny*v];
    const n=settings.particles?7:4,reach=settings.particles?27:22;
    ctx.save();ctx.lineCap='round';ctx.lineJoin='round';
    // An open, refracted lattice local to the attack: no enclosing contour.
    for(let i=0;i<n;i++){
      const q=Math.pow(.5,i+1),u=2+Math.max(0,length-2)*q,wing=7+i*1.25+Math.sin(state.time*5+i*.8)*.8;
      const path=(offset,color,width,alpha)=>{
        ctx.strokeStyle=color;ctx.lineWidth=width;ctx.globalAlpha=strength*alpha;
        ctx.beginPath();ctx.moveTo(...point(u+wing+offset,-reach));
        ctx.bezierCurveTo(...point(u+offset,-reach*.55),...point(u+offset,-reach*.18),...point(u+offset,0));
        ctx.bezierCurveTo(...point(u+offset,reach*.18),...point(u+offset,reach*.55),...point(u+wing+offset,reach));ctx.stroke();
      };
      path(1.7,fringe,2.2,.28-i*.022);
      path(0,ink,1.7,.86-i*.075);
      if(i<3)path(-.7,light,.7,.9-i*.14);
    }
    // Cross-lines bend and bunch up as space is subdivided toward the body.
    for(const v of [-18,-8,8,18]){
      ctx.strokeStyle=ink;ctx.lineWidth=1.2;ctx.globalAlpha=strength*.6;
      ctx.beginPath();ctx.moveTo(...point(Math.max(20,length+13),v*1.2));
      ctx.bezierCurveTo(...point(14,v*1.12),...point(6,v*.48),...point(2,v*.36));ctx.stroke();
    }
    ctx.restore();
  }
  function infinityRecoveryAppearance(){
    const p=state.player,a=p?.infinity,v=a?.recoveryVisual;
    if(!v||a.awakened||p.hp<=0||(v.blend<.01&&v.rearm<=0))return null;
    const progress=Math.max(0,Math.min(1,a.value/a.max)),arrival=1-v.rearm/.9;
    const snap=v.rearm>0?Math.min(1,arrival/.055+.2)*(1-arrival):0;
    return {time:v.time,progress,blend:v.blend,snap,arrival,
      strength:Math.min(1,v.blend*(.45+progress*.45)+snap*.75),
      bands:settings.particles?6:3,folds:settings.particles?5:3};
  }
  function drawInfinityRefraction(fx){
    const p=state.player,image=ctx.canvas,matrix=ctx.getTransform();
    if(!Number.isFinite(image?.width)||!(matrix?.a>0)||!(matrix.d>0))return;
    // Read only the background already painted this frame. Open strips avoid a shell
    // and the player's silhouette is painted afterwards, so it stays crisp.
    const copy=(x,y,w,h,shift,stretch)=>{
      const sx=x*matrix.a+matrix.e,sy=y*matrix.d+matrix.f,sw=w*matrix.a,sh=h*matrix.d;
      const left=Math.max(0,sx),top=Math.max(0,sy),right=Math.min(image.width,sx+sw),bottom=Math.min(image.height,sy+sh);
      if(right<=left||bottom<=top)return;
      ctx.drawImage(image,left,top,right-left,bottom-top,
        x+(left-sx)/matrix.a+shift,y+(top-sy)/matrix.d,(right-left)/matrix.a*stretch,(bottom-top)/matrix.d);
    };
    ctx.save();ctx.globalAlpha=.62*fx.strength;
    for(const side of [-1,1])for(let i=0;i<fx.bands;i++){
      const travel=(fx.time*.55+i*.173+(side>0?.29:0))%1;
      const y=p.y-124+i*(100/Math.max(1,fx.bands-1))+Math.sin(fx.time*2+i)*3;
      const gap=13+(1-travel)*(28+fx.snap*24),w=22+fx.progress*19+fx.snap*17;
      const x=p.x+side*gap-(side<0?w:0),envelope=Math.sin(travel*Math.PI);
      const shift=side*envelope*(1.5+fx.progress*3+fx.snap*6);
      copy(x,y,w,settings.particles?4:6,shift,1+envelope*(.025+fx.snap*.05));
    }
    ctx.restore();
  }
  function drawInfinityRecovery(){
    const fx=infinityRecoveryAppearance();if(!fx)return;
    const p=state.player,t=fx.time,ink=state.storm>.4?'#a6e6ef':'#397f97';
    drawInfinityRefraction(fx);
    ctx.save();ctx.lineCap='round';ctx.lineJoin='round';
    // Disconnected folds slide inward and bunch up. Nothing closes around the body.
    for(const side of [-1,1])for(let i=0;i<fx.folds;i++){
      const flow=(t*.46+i*.197+(side>0?.17:0))%1;
      const settle=1-Math.pow(1-flow,2),gap=14+(1-settle)*(48-fx.progress*18);
      const y=p.y-116+i*23+Math.sin(t*1.7+i+side)*4;
      const x=p.x+side*(gap+fx.snap*(1-fx.arrival)*15),bend=side*(5+fx.progress*7+fx.snap*8);
      const alpha=fx.strength*Math.sin(flow*Math.PI)*(.48+fx.progress*.22);
      for(const [offset,color,width,opacity]of [[side*2,'#b19dc9',2,.4],[0,ink,1.5,1],[-side*.8,'#f0ffff',.75,.9]]){
        ctx.strokeStyle=color;ctx.lineWidth=width;ctx.globalAlpha=alpha*opacity;
        ctx.beginPath();ctx.moveTo(x+offset+side*7,y-10);
        ctx.bezierCurveTo(x+offset-bend,y-5,x+offset-bend,y+2,x+offset,y+8);ctx.stroke();
      }
      if(i%2===0){
        ctx.globalAlpha=alpha*.7;ctx.strokeStyle=ink;ctx.lineWidth=1;
        ctx.beginPath();ctx.moveTo(x+side*19,y+1);
        ctx.bezierCurveTo(x+side*11,y+4,x+side*3,y-2,x-side*3,y);ctx.stroke();
      }
    }
    if(fx.snap>0){
      const closure=Math.pow(1-fx.arrival,3),alpha=fx.snap;
      for(const side of [-1,1])for(let i=0;i<(settings.particles?4:2);i++){
        const y=p.y-113+i*29,gap=12+closure*58+i*2,x=p.x+side*gap;
        ctx.globalAlpha=alpha*(.95-i*.12);ctx.strokeStyle=ink;ctx.lineWidth=2.1;
        ctx.beginPath();ctx.moveTo(x+side*17,y-13);
        ctx.bezierCurveTo(x-side*8,y-6,x-side*8,y+5,x+side*8,y+11);ctx.stroke();
        ctx.globalAlpha=alpha*.85;line(x-side*2,y-5,x+side*11,y-8,'#f3ffff',1.4);
        ctx.globalAlpha=alpha*.5;line(x+side*8,y+13,x+side*28,y+8,'#aa8ebd',1.5);
      }
      // A short broken ground seam closes once, without an expanding impact ring.
      for(const side of [-1,1]){
        const x=p.x+side*(16+closure*43);ctx.globalAlpha=alpha*.8;
        line(x,p.y-2,x+side*17,p.y-1,ink,1.7);
        line(x+side*24,p.y-1,x+side*30,p.y-3,'#dffbff',1.3);
      }
    }
    ctx.restore();
  }
  function drawInfinityPressure(e){
    if(!(e.infinityPressure>0))return;
    const side=e.infinitySide||1,width=13*infinityEnemyWidth(e),c=e.infinityCompression||0,phase=e.infinityStrugglePhase||0;
    const surface={x:e.x-side*width,y:e.y-69},tip={x:surface.x-side*12,y:surface.y};
    drawInfiniteGap(surface,tip,.6+e.infinityPressure*.4);
    ctx.save();ctx.globalAlpha=.25+e.infinityPressure*.35;ctx.lineWidth=1.5;ctx.strokeStyle='#5c8ba1';
    const wall=side>0?WORLD-26:21;
    for(let i=0;i<4;i++){const y=e.y-109+i*26;ctx.beginPath();ctx.moveTo(wall+side*5,y-8);ctx.lineTo(wall,y);ctx.lineTo(wall+side*6,y+10);ctx.stroke();}
    const n=settings.particles?6:3;
    for(let i=0;i<n;i++){
      const travel=(phase*.065+i*.173)%1,y=e.y-108+i*13+Math.sin(phase*.35+i)*c*3;
      const x=e.x-side*(width+5+(1-travel)*23),reach=5+8*c;
      ctx.globalAlpha=(.25+.5*c)*Math.sin(travel*Math.PI);line(x-side*reach,y-2*c,x,y,'#83c6da',1.2+c*.7);
      if(c>.4){line(x,y,x-side*4,y+3,'#b39bc9',1.1);}
    }
    if(e.grounded){
      for(let i=0;i<(settings.particles?5:2);i++){
        const q=(phase*.045+i*.23)%1,x=e.x-side*(5+q*(10+14*c)),y=e.y-3-Math.sin(q*Math.PI)*(3+7*c);
        ctx.globalAlpha=(1-q)*c*.7;line(x,y,x-side*(3+q*4),y+1,'#a59b87',1+c*.6);
      }
      ctx.globalAlpha=.3+c*.35;line(e.x-10,e.y-1,e.x+10,e.y-1,'#c5b9a2',1.5);
    }
    ctx.restore();
  }

  function drawInfinity(){
    const p=state.player,a=p?.infinity;if(!a)return;
    if(a.awakening>0)glow(p.x,p.y-68,75,'#b9e5fa',Math.min(.3,a.awakening*.2));
    if(!infinityActive())return;
    for(const e of state.enemies)if(!e.dead&&e.infinityStrike){
      const tip=infinityFistPoint(e);if(!tip)continue;
      const side=Math.sign(e.x-p.x)||-e.face,surface=infinitySurface(side,tip.y);
      const edge={x:tip.x-side*3.2*PLAYER_SCALE,y:tip.y};
      drawInfiniteGap(surface,edge,.65+Math.min(1,e.infinityStrike.time*3)*.35);
    }
    for(const e of state.enemies)if(!e.dead)drawInfinityPressure(e);
    for(const s of state.hostiles)if(!s.bypassInfinity&&(s.infinityStopped||(s.infinitySpeed??1)<.8)){
      const skin=infinityBoltGeometry(s.x,s.y);
      drawInfiniteGap(skin.surface,{x:s.x-skin.nx*8,y:s.y-skin.ny*8},s.infinityStopped?Math.min(1,s.stopTime/.3):Math.min(.8,1-(s.infinitySpeed??1)));
    }
    for(const hit of a.contacts){
      const side=hit.angle===0?1:-1,surface=infinitySurface(side,p.y-84);
      drawInfiniteGap(surface,{x:surface.x+side*11,y:surface.y},hit.life/hit.max*.35);
    }
  }
  function enforceInfinitySpacing(e,oldX,dt){
    if(!infinityActive(e.bypassInfinity)||e.gravityHeld||e.hit>0||e.repel>0||Math.abs(e.y-state.player.y)>100)return;
    const p=state.player,previous=Math.abs(oldX-p.x),current=Math.abs(e.x-p.x);
    if(current>=previous||previous>=92)return;
    const direction=Math.sign(oldX-p.x)||-e.face,gap=Math.max(0,previous-B.infinityApproachGap);
    const scale=Math.max(.025,Math.min(1,gap/36)),step=Math.min(Math.abs(e.x-oldX)*scale,gap*.78);
    e.x=oldX-direction*step;e.vx*=scale;
  }
  function infinityBoltGeometry(x,y){
    const p=state.player,pose=p.motion?.pose||STANDING_POSE,face=state.ultimate?.face||p.face;
    const point=k=>({x:p.x+face*pose[k][0]*PLAYER_SCALE,y:p.y+pose[k][1]*PLAYER_SCALE});
    let best={clearance:Infinity};
    const capsule=(a,b,r)=>{
      const dx=b.x-a.x,dy=b.y-a.y,t=Math.max(0,Math.min(1,((x-a.x)*dx+(y-a.y)*dy)/(dx*dx+dy*dy||1)));
      const cx=a.x+dx*t,cy=a.y+dy*t,d=Math.hypot(x-cx,y-cy),nx=d>.001?(x-cx)/d:1,ny=d>.001?(y-cy)/d:0;
      if(d-r<best.clearance)best={clearance:d-r,nx,ny,surface:{x:cx+nx*r,y:cy+ny*r}};
    };
    capsule(point('head'),point('head'),14.7);capsule(point('hand'),point('hand'),3.84);capsule(point('otherHand'),point('otherHand'),3.36);
    for(const [a,b,r]of [['hip','shoulder',4],['shoulder','neck',4],['shoulder','elbow',2.4],['elbow','hand',2.4],['shoulder','otherElbow',2.3],['otherElbow','otherHand',2.3],['hip','frontKnee',3],['frontKnee','frontFoot',3],['hip','backKnee',3],['backKnee','backFoot',3]])capsule(point(a),point(b),r);
    return best;
  }
  function updateHostiles(dt){
    const p=state.player;
    for(const s of state.hostiles){
      const ox=s.x,oy=s.y;s.life-=dt;
      if(s.infinityStopped){
        if(!infinityActive(s.bypassInfinity)){
          s.infinityStopped=false;s.vx=s.infinityVelocity?.x||0;s.vy=s.infinityVelocity?.y||0;
        }else{
          s.stopTime-=dt;const target=s.infinityTarget;
          if(target&&Math.hypot(p.x-s.infinityAnchor.x,p.y-s.infinityAnchor.y)<24){const ease=1-Math.exp(-4*dt);s.x+=(target.x-s.x)*ease;s.y+=(target.y-s.y)*ease;}
          const skin=infinityBoltGeometry(s.x,s.y);
          if(skin.clearance<10){s.x=skin.surface.x+skin.nx*10;s.y=skin.surface.y+skin.ny*10;}
          if(s.stopTime<=0)s.life=0;continue;
        }
      }
      const protectedNow=infinityActive(s.bypassInfinity),skin=protectedNow?infinityBoltGeometry(s.x,s.y):null;
      const approaching=skin&&skin.nx*s.vx+skin.ny*s.vy<0,gap=skin?skin.clearance-8:Infinity;
      const speed=protectedNow&&approaching?Math.max(.006,Math.min(1,(gap-2)/72)):1;s.infinitySpeed=speed;
      const travel=Math.hypot(s.vx,s.vy)*dt*speed,cap=protectedNow&&approaching?Math.min(1,Math.max(0,gap-2)*.8/(travel||1)):1;
      s.x+=s.vx*dt*speed*cap;s.y+=s.vy*dt*speed*cap;
      const contact=segmentDistance(p.x,p.y-50,ox,oy,s.x,s.y);
      const reached=protectedNow?infinityBoltGeometry(s.x,s.y):null;
      if(protectedNow&&reached.clearance<13){
        if(!s.infinityAccounted)hurtPlayer(s.damage??B.enemyBolt,ox,160,false,{bypassInfinity:!!s.bypassInfinity});
        s.infinityAccounted=true;
        s.infinityVelocity={x:s.vx,y:s.vy};s.infinityTarget={x:reached.surface.x+reached.nx*10,y:reached.surface.y+reached.ny*10};s.infinityAnchor={x:p.x,y:p.y};
        s.infinityStopped=true;s.stopTime=1.05;s.life=Math.max(s.life,1.05);s.vx=0;s.vy=0;s.oldX=s.x;s.oldY=s.y;
      }else if(!protectedNow&&contact<32){if(!s.infinityAccounted)hurtPlayer(s.damage??B.enemyBolt,ox,160,false,{bypassInfinity:!!s.bypassInfinity});s.life=0;}
    }
    state.hostiles=state.hostiles.filter(s=>s.life>0&&s.x>-200&&s.x<WORLD+200);
  }

  function hurtPlayer(amount,sourceX,force=220,unblockable=false,options={}) {
    const p=state.player;if(state.mode!=='play'||!Number.isFinite(amount)||amount<=0)return false;
    noteInfinityHit();awakenInfinity();if(p.hurt>0)return false;
    if(infinityActive(options.bypassInfinity)){amount=absorbInfinity(amount,sourceX);if(amount<=0)return false;}
    if(!unblockable&&p.block&&(sourceX-p.x)*p.face>-12){ring(p.x+p.face*30,p.y-50,colors.mint,46,.3);burst(p.x+p.face*32,p.y-45,colors.mint,7,140);sfx('block');return false;}
    p.hp=Math.max(0,Math.round((p.hp-amount)*100)/100);awakenInfinity();p.hurt=.85;p.vx=(Math.sign(p.x-sourceX)||-p.face)*force;p.vy=Math.min(p.vy,-Math.min(230,force*.35));
    burst(p.x,p.y-50,colors.red,12,180);floatText(p.x,p.y-125,`−${amount}`,colors.red);shake(5);sfx('hit');if(p.hp<=0)finish(false);return true;
  }
  function hitPlayer(e) {if(Math.abs(e.x-state.player.x)<115&&Math.abs(e.y-state.player.y)<90){const protectedNow=infinityActive(e.bypassInfinity);hurtPlayer(B.enemyMelee,e.x,240,false,{bypassInfinity:!!e.bypassInfinity});if(protectedNow)beginInfinityStrike(e);}}
  function damageTarget(target,amount,type) {
    if(target.dead||!target.active||target.type&&target.type!==type)return false;
    // Energy seals react to the matching energy, rather than a health threshold.
    if(target.type)amount=target.hp;
    target.hp=Math.max(0,Math.round((target.hp-amount)*100)/100);target.flash=.18;
    state.impacts.push({x:target.x,y:target.y,color:colors[type]||colors.mint,life:.24,max:.24,big:true});
    burst(target.x,target.y,colors[type]||colors.mint,16,250);sfx('hit');
    if(target.hp<=0){target.dead=true;ring(target.x,target.y,state.map.level.theme.accent,115,.7);burst(target.x,target.y,'#e4c77e',26,360);shake(8);}
    return true;
  }
  function meleeTargets(red,blue,amount) {
    const p=state.player;for(const t of state.map.targets){const dx=(t.x-p.x)*p.face;if(dx>-25&&dx<115&&Math.abs(t.y-(p.y-50))<95)damageTarget(t,amount,red?'red':blue?'blue':'normal');}
  }
  function exitOpen() {
    if(state.session==='training')return false;
    const m=state.map,goal=m.level.goal;
    if(goal==='combat')return state.enemies.every(e=>e.dead);
    if(['relays','valves','seals','core'].includes(goal))return m.targets.every(t=>t.dead)&&(goal!=='core'||m.wave===3&&state.enemies.every(e=>e.dead));
    if(goal==='collect')return m.relics.every(r=>r.taken);
    return true;
  }
  function objectiveText() {
    if(state.session==='training')return '訓練紀錄';
    const m=state.map,goal=m.level.goal,dead=m.targets.filter(t=>t.dead).length;
    if(goal==='combat')return `守衛 ${state.kills}/${state.enemies.length}`;
    if(goal==='collect')return `星片 ${m.relics.filter(r=>r.taken).length}/${m.relics.length}`;
    if(goal==='relays')return `繼電器 ${dead}/${m.targets.length}`;
    if(goal==='valves')return `排水閥 ${dead}/${m.targets.length}`;
    if(goal==='seals')return `封印 ${dead}/${m.targets.length}`;
    if(goal==='core')return `波次 ${m.wave}/3 · 核心 ${m.targets[0].hp}`;
    return goal==='race'?'追逐進度':'關卡進度';
  }
  function updateStage(dt) {
    const m=state.map;m.time+=dt;
    for(const s of m.surfaces){
      const oldX=s.x,oldY=s.y;
      if(s.axis==='x')s.x=s.baseX+Math.sin(m.time*s.speed)*s.range;
      if(s.axis==='y')s.y=s.baseY+Math.sin(m.time*s.speed)*s.range;
      if(s.phase){const phase=(m.time+(s.offset||0))%5;s.active=phase<3.2;s.fading=phase>2.6&&phase<3.2;}
      s.dx=s.x-oldX;s.dy=s.y-oldY;
    }
    for(const body of [state.player,...state.enemies])if(body.grounded&&body.support>=0){const s=m.surfaces[body.support];if(s?.active){body.x+=s.dx||0;body.y+=s.dy||0;}else{body.grounded=false;body.support=-1;}}
    for(const t of m.targets)t.flash=Math.max(0,t.flash-dt);
    for(const h of m.hazards){h.phase=(m.time+h.id*1.2)%4.2;const disabled=m.level.waves?m.targets[0].dead:m.targets[h.id]?.dead;h.warning=!disabled&&h.phase>=1.8&&h.phase<2.8;h.active=!disabled&&h.phase>=2.8&&h.phase<3.8;}
    if(m.level.tide&&state.session==='stage')m.water=FLOOR+25-Math.sin(m.time*.72)*110+m.targets.filter(t=>t.dead).length*42;
    if(m.level.race&&state.session==='stage')m.wall+=185*dt;
    state.player.portalCd=Math.max(0,(state.player.portalCd||0)-dt);state.player.springCd=Math.max(0,(state.player.springCd||0)-dt);
  }
  function respawnFromFall() {
    const m=state.map,p=state.player;m.fallCount++;
    noteInfinityHit();p.hp=Math.max(0,p.hp-14);awakenInfinity();floatText(p.x,p.y-40,'−14',colors.red);
    if(p.hp<=0){finish(false);return;}
    const safe=safePoint(m.checkpoint.x);p.x=safe.x;p.y=safe.y;p.vx=0;p.vy=0;p.grounded=true;p.support=-1;p.hurt=1.3;
    state.camera=Math.max(minimumCamera(),p.x-state.width*.3);if(m.level.race)m.wall=p.x-680;clearInput();
  }
  function spawnWave() {
    const m=state.map,count=m.wave===1?3:4;
    if(!settings.dummies){m.wave=3;m.targets[0].active=true;return;}
    for(let i=0;i<count;i++){const x=550+i*(1400/(count-1)),e=makeEnemy(x,FLOOR,m.level.hp,++state.enemyId);e.timer=1+i*.15;state.enemies.push(e);ring(e.x,e.y-45,'#cba97c',60,.7);}
  }
  function checkStage(dt) {
    if(state.mode!=='play')return;
    const m=state.map,p=state.player;
    if(p.y>FLOOR+340){respawnFromFall();return;}
    if(state.session==='training')return;
    for(const r of m.relics)if(!r.taken&&Math.hypot(p.x-r.x,p.y-50-r.y)<58){r.taken=true;ring(r.x,r.y,'#ddb14b',70,.5);burst(r.x,r.y,'#edc979',15,180);sfx('charge');}
    const cp=m.level.checkpoint;
    if(cp&&!m.checkpoint.activated&&p.x>=cp[0]&&Math.abs(p.y-cp[1])<120){m.checkpoint={x:cp[0],y:cp[1],activated:true};p.hp=Math.min(100,p.hp+25);ring(cp[0],cp[1]-55,'#5dbd9b',90,.6);if(m.level.race)m.wall=Math.min(m.wall,cp[0]-680);}
    for(const body of [p,...state.enemies]){
      if(body.dead)continue;
      for(const portal of m.portals)if(body.grounded&&(body.portalCd||0)<=0&&Math.abs(body.x-portal.x)<40&&Math.abs(body.y-FLOOR)<15){const direction=Math.sign(body.vx)||body.face||1;body.x=portal.to+direction*70;body.portalCd=1.5;ring(portal.x,FLOOR-55,'#a97ac3',85,.45);ring(body.x,FLOOR-55,'#a97ac3',85,.45);break;}
      if(m.level.tide&&body.y>m.water&&body.y<FLOOR+80){if(body===p){if(p.waterClock<=0){hurtPlayer(8,p.x,0,true,{kind:'hazard'});p.waterClock=.7;}}else{body.waterClock=(body.waterClock||0)-dt;if(body.waterClock<=0){damage(body,6,0,'#6da8b8');body.waterClock=.7;}}}
      for(const h of m.hazards)if(h.active&&Math.abs(body.x-h.x)<h.w/2+16&&body.y>200){if(body===p){if(p.pulseHurt<=0){hurtPlayer(12,h.x,100,true,{kind:'hazard'});p.pulseHurt=.8;}}else if((body.pulseHurt||0)<=0){damage(body,12,0,'#d5a45d');body.pulseHurt=.8;}}
    }
    for(const x of m.level.springs||[])if(p.grounded&&Math.abs(p.x-x)<42&&p.springCd<=0){p.vy=-1030;p.grounded=false;p.support=-1;p.springCd=.9;ring(x,p.y,'#d59c46',75,.4);}
    if(m.level.race&&p.x<m.wall+35&&p.wallHurt<=0){hurtPlayer(18,m.wall-80,600,true,{kind:'hazard'});p.wallHurt=.8;}
    if(m.level.waves){
      if(state.enemies.every(e=>e.dead)){
        if(m.wave<3){m.waveTimer+=dt;if(m.waveTimer>1.4){m.wave++;m.waveTimer=0;spawnWave();}}
        else m.targets[0].active=true;
      }
    }
    if(p.x>=END-20&&!exitOpen()){p.x=END-21;p.vx=Math.min(0,p.vx);}
    if(p.x>=END-20&&exitOpen())finish(true);
  }
  function updateEnemies(dt) {
    const p=state.player;
    for(const e of state.enemies){
      if(e.dead)continue;
      if(e.hitReaction){e.hitReaction.time+=dt;if(e.hitReaction.time>=e.hitReaction.duration)e.hitReaction=null;}
      e.flash=Math.max(0,e.flash-dt);e.hit=Math.max(0,e.hit-dt);e.attacking=Math.max(0,e.attacking-dt);e.repel=Math.max(0,e.repel-dt);e.portalCd=Math.max(0,e.portalCd-dt);e.pulseHurt=Math.max(0,(e.pulseHurt||0)-dt);
      if(e.gravityHeld){e.attackMotion=null;e.infinityStrike=null;e.windup=0;e.attacking=0;e.blinkTime=0;updateEnemyMotion(e,dt);continue;}
      const active=(state.session==='training'?training.enemyAttack:settings.enemyAttack),dx=p.x-e.x,dy=p.y-e.y,distance=Math.abs(dx);
      e.face=dx>=0?1:-1;e.dashCd=Math.max(0,e.dashCd-dt);e.rangedCd=Math.max(0,e.rangedCd-dt);e.timer-=dt;
      if(e.infinityStrike){
        const strike=e.infinityStrike;
        if(!infinityActive(e.bypassInfinity)||e.hit>0||e.repel>0||distance>124||Math.abs(dy)>105||(p.x-e.x)*strike.face< -8){beginEnemyRetract(e);e.infinityStrike=null;e.attacking=.1;e.timer=.3;}
        else{
          strike.time+=dt;e.vx*=Math.exp(-8*dt);e.attacking=.3;
          if(strike.time>=strike.duration){beginEnemyRetract(e);e.infinityStrike=null;e.attacking=.1;e.timer=.55;}
          const oldX=e.x;advanceBody(e,dt);enforceInfinitySpacing(e,oldX,dt);updateEnemyMotion(e,dt);continue;
        }
      }
      if(active&&e.hit<=0&&e.repel<=0&&distance<900){
        if(e.blinkTime>0){
          e.blinkTime-=dt;e.vx*=Math.exp(-12*dt);
          if(e.blinkTime<=0&&e.blinkCharges>0){const dest=safePoint(e.blinkDest.x);ring(e.x,e.y-55,'#489dab',90,.5);burst(e.x,e.y-50,'#8bd8d8',20,220);e.x=dest.x;e.y=dest.y;e.vy=0;e.grounded=true;e.support=-1;e.blinkCharges--;e.blinkCount++;e.timer=.9;e.windup=0;e.dashCd=Math.max(1,e.dashCd);ring(e.x,e.y-55,'#489dab',90,.5);}
        }else{
          const threat=state.projectiles.some(s=>(s.type==='purple'||s.type==='red')&&s.phase!=='field'&&Math.abs(s.x-e.x)<620&&Math.abs(s.y-(e.y-50))<150&&(s.vx||1)*(e.x-s.x)>0);
          if(e.blinkCharges>0&&state.elapsed>1.8+e.id*.12&&(distance<250||threat)&&e.grounded){e.blinkDest=safePoint(p.x-p.face*220);e.blinkTime=.45;e.windup=0;}
          else if(e.windup>0){e.windup-=dt;e.vx*=Math.exp(-16*dt);if(e.windup<=0){beginEnemyRelease(e);e.attacking=.3;if(e.castKind==='bolt'){const {x,y}=enemyHandAnchor(e),d=Math.max(1,Math.hypot(p.x-x,p.y-50-y));state.hostiles.push({x,y,oldX:x,oldY:y,vx:(p.x-x)/d*360,vy:(p.y-50-y)/d*360,life:5,owner:e.id,bypassInfinity:!!e.bypassInfinity});e.rangedCd=4.5;}else if(e.castKind==='dash'){e.dashTime=.28;e.dashCd=4.5;e.dashFace=e.face;e.dashContact=false;}else hitPlayer(e);e.timer=1.1;}}
          else if(e.dashTime>0){e.dashTime-=dt;e.vx=e.dashFace*800;if(!e.dashContact&&Math.abs(p.x-e.x)<(infinityActive(e.bypassInfinity)?70:90)&&Math.abs(p.y-e.y)<85){e.dashContact=true;const protectedNow=infinityActive(e.bypassInfinity);hurtPlayer(B.enemyDash,e.x,380,false,{bypassInfinity:!!e.bypassInfinity});if(protectedNow)beginInfinityStrike(e,'dash');}}
          else if(e.timer<=0&&distance<(infinityActive(e.bypassInfinity)?B.infinityStrikeRange:110)&&Math.abs(dy)<85){beginEnemyWindup(e,'melee',.45);}
          else if(e.dashCd<=0&&distance>145&&distance<340&&Math.abs(dy)<90&&e.grounded){beginEnemyWindup(e,'dash',.6);e.dashFace=e.face;}
          else if(e.rangedCd<=0&&distance>350&&distance<740&&Math.abs(dy)<135){beginEnemyWindup(e,'bolt',.65);}
          else{
            const desired=distance>(infinityActive(e.bypassInfinity)?50:78)?e.face*B.enemySpeed:0;e.vx+=(desired-e.vx)*Math.min(1,dt*8);
            if(e.grounded&&distance>100){const ahead=supportAt(e.x+e.face*65,e.y-8,e.y+35);if(!ahead||dy< -65){e.vy=-730;e.grounded=false;e.support=-1;}}
          }
        }
      }else e.vx*=Math.exp(-(e.repel>0?.65:4.5)*dt);
      const previousX=e.x;advanceBody(e,dt);if(active)enforceInfinitySpacing(e,previousX,dt);updateEnemyMotion(e,dt);
      if(e.repel>0){e.trail.push({x:e.x,y:e.y-50});if(e.trail.length>12)e.trail.shift();}else if(e.trail.length)e.trail.shift();
      if(e.y>FLOOR+340)damage(e,e.hp,0,colors.mint);
    }
    updateHostiles(dt);
  }
  function refreshHome() {
    const level=LEVELS[selectedStage],number=String(selectedStage+1).padStart(2,'0');
    $('#start').querySelector('small').textContent=`第 ${number} 關 · ${level.name}`;
    $('.hub-stage-label').querySelector('b').textContent=level.name;
    $('.hub-stage-label').querySelector('span').textContent=`CHAPTER ${number}`;
  }
  function selectStage(index) {selectedStage=Math.max(0,Math.min(9,index));try{localStorage.setItem('beyond-selected-stage',selectedStage);}catch(_){}refreshHome();}
  function showLevels() {
    openModal(heading('CHAPTER SELECT','十關試煉','每關都有獨立地形、機關與目標。選擇任一關即可開始。')+`<div class="campaign-levels">${LEVELS.map((l,i)=>`<button class="campaign-level ${i===selectedStage?'selected':''}" data-stage="${i}"><b style="background:${l.theme.accent}">${String(i+1).padStart(2,'0')}</b><span><strong>${l.name}</strong><small>${l.tag}</small><p>${l.description}</p></span><em>${progressRecords[i]?'✓':''}</em></button>`).join('')}</div><button class="primary" id="level-start">進入第 ${String(selectedStage+1).padStart(2,'0')} 關 →</button>`,'home');
    $('#modal-content').querySelectorAll('[data-stage]').forEach(button=>button.onclick=()=>{selectStage(Number(button.dataset.stage));showLevels();});
    $('#level-start').onclick=()=>chooseCharacter();
  }
  function finish(win) {
    if(state.mode!=='play')return;state.mode=win?'win':'dead';$('#incantation').classList.add('hidden');clearInput();
    if(win&&state.session==='stage'){const old=progressRecords[state.stageId];progressRecords[state.stageId]=old?Math.min(old,state.elapsed):state.elapsed;try{localStorage.setItem('beyond-progress',JSON.stringify(progressRecords));}catch(_){}}
    const sec=Math.floor(state.elapsed),time=`${Math.floor(sec/60)}:${String(sec%60).padStart(2,'0')}`,last=state.stageId===9;
    openModal(heading(win?'CHAPTER COMPLETE':'TRY AGAIN',win?(last?'十關試煉完成':'關卡完成'):'挑戰結束',state.session==='training'?'訓練中心':`${String(state.stageId+1).padStart(2,'0')} / ${state.map.level.name}`)+`<div class="control-list"><div class="control-row"><kbd>時間</kbd><span>${time}</span></div><div class="control-row"><kbd>擊破守衛</kbd><span>${state.kills} / ${state.enemies.length}</span></div><div class="control-row"><kbd>剩餘生命</kbd><span>${state.player.hp} / 100</span></div></div>${win&&!last&&state.session==='stage'?'<button class="primary" id="next-stage">下一關 →</button>':''}<button class="${win&&!last?'secondary':'primary'}" id="again">再次挑戰</button><button class="secondary" id="result-home">返回主選單</button>`,state.mode);
    if(win&&!last&&state.session==='stage')$('#next-stage').onclick=()=>{selectStage(state.stageId+1);chooseCharacter();};
    $('#again').onclick=()=>{selectStage(state.stageId);startGame(state.session);};$('#result-home').onclick=home;
  }
  function drawTerrain(cam,w) {
    const m=state.map,theme=m.level.theme,dark=state.storm;
    // The abyss stays visible through broken and phased surfaces.
    ctx.fillStyle=mixColor('#c2dce1','#0b0a15',dark);ctx.fillRect(cam,FLOOR+15,w,800);
    for(const s of m.surfaces){if(s.x+s.w<cam-30||s.x>cam+w+30)continue;
      if(!s.active){ctx.save();ctx.strokeStyle=theme.accent+'70';ctx.setLineDash([9,9]);ctx.strokeRect(s.x,s.y,s.w,15);ctx.restore();continue;}
      ctx.fillStyle=mixColor(s.kind==='ground'?theme.ground:'#f0e6c9','#302339',dark);ctx.fillRect(s.x,s.y,s.w,s.kind==='ground'?300:22);
      ctx.strokeStyle=mixColor(theme.accent,'#c090e0',dark);ctx.lineWidth=s.kind==='ground'?2:3;ctx.strokeRect(s.x,s.y,s.w,s.kind==='ground'?300:22);
      if(s.fading){ctx.save();ctx.globalAlpha=.4+Math.sin(m.time*20)*.25;ctx.fillStyle='#edb96f';ctx.fillRect(s.x,s.y,s.w,22);ctx.restore();}
      line(s.x+4,s.y+5,s.x+s.w-4,s.y+5,'#fffbeeaa',2);
      if(s.kind==='ground')for(let x=Math.ceil(s.x/170)*170;x<s.x+s.w;x+=170)line(x,s.y+9,x-42,s.y+250,mixColor('#af9b7860','#79538850',dark),1);
      else for(let x=s.x+18;x<s.x+s.w-12;x+=36)line(x,s.y+9,x+12,s.y+17,theme.accent+'65',2);
    }
    if(state.session==='training')return;
    if(m.level.wind){ctx.save();ctx.globalAlpha=.35;for(let i=0;i<22;i++){const x=620+(i*143+m.time*180)%2450,y=330+(i%5)*35;line(x,y,x+52,y,theme.accent,2);}ctx.restore();}
    if(m.level.tide){ctx.save();ctx.globalAlpha=.26;ctx.fillStyle='#3d9cad';ctx.fillRect(cam,m.water,w,900);ctx.globalAlpha=.6;ctx.strokeStyle='#6ac5c3';ctx.lineWidth=2;ctx.beginPath();for(let x=cam;x<cam+w+20;x+=20){const y=m.water+Math.sin(x*.025+m.time*2)*5;if(x===cam)ctx.moveTo(x,y);else ctx.lineTo(x,y);}ctx.stroke();ctx.restore();}
    if(m.level.race){const wall=ctx.createLinearGradient(m.wall-180,0,m.wall+10,0);wall.addColorStop(0,'#e3a24b00');wall.addColorStop(1,'#e07844bb');ctx.fillStyle=wall;ctx.fillRect(m.wall-180,100,190,700);line(m.wall,100,m.wall,800,'#e8864c',4);}
    for(const x of m.level.springs||[]){ctx.fillStyle='#e8b44e';ctx.fillRect(x-34,FLOOR-12,68,12);ctx.strokeStyle='#7e6230';ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(x-20,FLOOR-14);ctx.lineTo(x,FLOOR-25);ctx.lineTo(x+20,FLOOR-14);ctx.stroke();}
    for(const portal of m.portals){glow(portal.x,FLOOR-65,85,portal.pair?'#b968ae':'#58a6bd',.4);ctx.strokeStyle=portal.pair?'#b968ae':'#58a6bd';ctx.lineWidth=4;ctx.beginPath();ctx.ellipse(portal.x,FLOOR-65,26,65,0,0,Math.PI*2);ctx.stroke();ctx.lineWidth=1;ctx.beginPath();ctx.ellipse(portal.x,FLOOR-65,18+Math.sin(m.time*3)*3,53,0,0,Math.PI*2);ctx.stroke();}
    for(const h of m.hazards){if(!h.active&&!h.warning)continue;ctx.save();ctx.globalAlpha=h.active?.6:.18;ctx.fillStyle='#eaa448';ctx.fillRect(h.x-h.w/2,180,h.w,FLOOR-180);ctx.globalAlpha=.85;line(h.x,180,h.x,FLOOR,h.active?'#fff6c9':'#df9d4f',h.active?6:2);ctx.restore();}
    for(const r of m.relics)if(!r.taken){const y=r.y+Math.sin(m.time*2+r.id)*6;glow(r.x,y,45,'#e6bd55',.45);ctx.fillStyle='#f0c45a';ctx.strokeStyle='#997c35';ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(r.x,y-16);ctx.lineTo(r.x+12,y);ctx.lineTo(r.x,y+16);ctx.lineTo(r.x-12,y);ctx.closePath();ctx.fill();ctx.stroke();}
    const cp=m.level.checkpoint;if(cp){line(cp[0],cp[1],cp[0],cp[1]-82,m.checkpoint.activated?'#348d73':'#8b9c88',3);ctx.fillStyle=m.checkpoint.activated?'#6bd3a9':'#ccd8b6';ctx.beginPath();ctx.moveTo(cp[0],cp[1]-82);ctx.lineTo(cp[0]+37,cp[1]-70);ctx.lineTo(cp[0],cp[1]-58);ctx.fill();}
    for(const t of m.targets){if(t.dead)continue;const c=t.type?colors[t.type]:theme.accent,r=t.core?57:29;glow(t.x,t.y,r*2,c,.35);ctx.save();ctx.translate(t.x,t.y);ctx.rotate(m.time*(t.core?.25:.6));ctx.strokeStyle=t.flash>0?'#fff8da':c;ctx.lineWidth=3;ctx.strokeRect(-r,-r,r*2,r*2);ctx.rotate(-m.time*(t.core?.25:.6));circle(0,0,r*.6,c);circle(0,0,r*.3,'#fff6d7');if(!t.active){ctx.strokeStyle='#8aabcb';ctx.lineWidth=4;ctx.beginPath();ctx.arc(0,0,r+13,0,Math.PI*2);ctx.stroke();}ctx.restore();ctx.fillStyle='#7d96835c';ctx.fillRect(t.x-r,t.y-r-16,r*2,5);ctx.fillStyle=c;ctx.fillRect(t.x-r,t.y-r-16,r*2*t.hp/t.maxHp,5);if(t.type){ctx.textAlign='center';ctx.fillStyle='#fff9e1';ctx.font='bold 18px "Beyond Sans", "Microsoft JhengHei", sans-serif';ctx.fillText(t.type==='red'?'1':t.type==='blue'?'2':'3',t.x,t.y+6);}}
    const open=exitOpen();ctx.strokeStyle=open?'#42a986':'#aa8bba';ctx.lineWidth=4;ctx.strokeRect(END-17,FLOOR-155,34,155);if(!open){ctx.save();ctx.globalAlpha=.25;ctx.fillStyle='#a37abd';ctx.fillRect(END-17,FLOOR-155,34,155);ctx.restore();line(END-12,FLOOR-120,END+12,FLOOR-80,'#9873b0',3);line(END+12,FLOOR-120,END-12,FLOOR-80,'#9873b0',3);}
  }
  function drawEnemyEffects() {
    for(const e of state.enemies){if(e.dead)continue;
      if(e.blinkTime>0&&e.blinkDest){ctx.save();ctx.globalAlpha=.35+Math.sin(state.time*20)*.2;ctx.strokeStyle='#3f9eaf';ctx.lineWidth=3;ctx.beginPath();ctx.ellipse(e.blinkDest.x,e.blinkDest.y-45,32,60,0,0,Math.PI*2);ctx.stroke();ctx.restore();}
      if(e.windup>0&&e.castKind==='dash'){ctx.save();ctx.globalAlpha=.25;ctx.fillStyle='#d8874d';ctx.fillRect(e.x,e.y-45,e.face*230,22);ctx.restore();}
      if(!e.gravityHeld){ctx.strokeStyle=e.blinkCharges?'#4199a8':'#acb7ac';ctx.lineWidth=2;ctx.strokeRect(e.x+49,e.y-134,9,9);if(e.blinkCharges)circle(e.x+53.5,e.y-129.5,2.3,'#4199a8');}
    }
    for(const s of state.hostiles){const fade=s.infinityStopped?Math.min(1,s.stopTime/.35):1;ctx.save();ctx.globalAlpha=fade;glow(s.x,s.y,s.infinityStopped?18:28,'#d38b4a',s.infinityStopped?.22:.35);if(!s.infinityStopped){const speed=s.infinitySpeed??1;line(s.x-s.vx*.04*speed,s.y-s.vy*.04*speed,s.x,s.y,'#db9861',4);}circle(s.x,s.y,8,'#e6a65d');circle(s.x-2,s.y-2,3,'#fff7ce');ctx.restore();}
  }

  function frame(now) {
    const dt = Math.min((now - last) / 1000, .035); last = now;
    if (!document.hidden) { update(dt); render(); }
    requestAnimationFrame(frame);
  }
  // Read-only inspection for smoke testing; game state is never modified through this API.
  window.limitless = Object.freeze({ inspect: () => ({ mode: state.mode, hp: state.player?.hp, x: state.player?.x, y: state.player?.y,
    meleeAnimation:{combo:state.player?.comboIndex,sequence:state.meleeSerial,pullTrails:state.pullTrails.length,settle:state.player?.meleeSettle||0},castAnimation:{recovery:state.player?.castRecovery||0,remoteGesture:state.player?.fusionGesture||0,face:state.player?.castFace,anchor:state.ultimate?{x:state.ultimate.x,y:state.ultimate.y}:null},incantation: state.chantKey || null, blocking: state.player?.block, crouching: state.player?.crouch, facing: state.player?.face, red: { ...state.red }, blue: { ...state.blue }, ultimateCd: state.ultimateCd,
    charge:state.ultimate?{holding:state.ultimate.charging,time:state.ultimate.chargeTime,multiplier:state.ultimate.power}:null,blueDash:state.player?.blueDash?{time:state.player.blueDash.t,orbId:state.player.blueDash.orbId}:null,
    infinity:state.player?.infinity?{value:state.player.infinity.value,max:state.player.infinity.max,regenDelay:state.player.infinity.regenDelay,regenerating:state.player.infinity.regenerating,regenRate:B.infinityRegenRate,blocked:state.player.infinity.blocked,awakened:state.player.infinity.awakened,active:infinityActive()}:null,
    cinematic:state.cinematic?{phase:state.cinematic.phase,worldFrozen:true}:null,
    fusion: state.ultimate ? state.ultimate.t : null, projectiles: state.projectiles.map(s => ({ type: s.type, x: s.x, y: s.y, targetX: s.targetX, targetY: s.targetY, phase: s.phase, life: s.life })),
    groundFusions: state.groundFusions.map(g => ({ x: g.x, y: g.y, t: g.t, exploded: g.exploded })), redResidues: state.redResidues.map(r => ({ x: r.x, y: r.y, life: r.life })), lastGroundBlast: state.lastGroundBlast ? { ...state.lastGroundBlast } : null,
    stage: {id:state.stageId,name:state.map?.level.name,end:END,world:WORLD,exitOpen:state.map?exitOpen():false,objective:state.map?objectiveText():'',wave:state.map?.wave,checkpoint:state.map?.checkpoint,fallCount:state.map?.fallCount,surfaces:state.map?.surfaces.map(s=>({x:s.x,y:s.y,w:s.w,active:s.active,kind:s.kind})),targets:state.map?.targets.map(t=>({x:t.x,y:t.y,hp:t.hp,dead:t.dead,type:t.type,active:t.active})),relics:state.map?.relics.map(r=>({...r})),water:state.map?.water,wall:state.map?.wall},balance:{...B},session: state.session, touchMode, orientationBlocked, viewHeight, viewScale, viewOffsetY, screenFloor: FLOOR * viewScale + viewOffsetY, joystick: { active: joystick.pointerId !== null, x: joystick.x, y: joystick.y, upLatched: joystick.upLatched }, camera: state.camera, storm: state.storm, destroyed: state.destroyed, scenery: state.scenery.map(o => ({ x: o.x, destroyed: o.destroyed })),
    kills: state.kills, enemies: state.enemies.map(e => ({ x: e.x, y: e.y, vx: e.vx, vy: e.vy, repel: e.repel, hp: e.hp, maxHp: e.maxHp, gravityHeld: e.gravityHeld, dead: e.dead, grounded:e.grounded, blinkCharges:e.blinkCharges,blinkCount:e.blinkCount,blinkTime:e.blinkTime,windup:e.windup,castKind:e.castKind,attackMotion:e.attackMotion?{kind:e.attackMotion.kind,phase:e.attackMotion.phase,time:e.attackMotion.time,duration:e.attackMotion.duration}:null,infinityCompression:e.infinityCompression||0,infinityPressure:e.infinityPressure||0,infinityStruggleWeight:e.infinityStruggleWeight||0,infinityStrugglePhase:e.infinityStrugglePhase||0,visualWidth:enemyVisualWidth(e),recovery:e.infinityRecovery?{time:e.infinityRecovery.t,duration:e.infinityRecovery.duration,interrupted:e.infinityRecovery.interrupted}:null })), settings: { ...settings }, training: { ...training } }) });
  refreshHome();
  requestAnimationFrame(frame);
})();




