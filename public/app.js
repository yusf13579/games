(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  let socket = null;
  let mode = 'solo';
  let localGame = null;
  let currentGame = null;
  let mySeat = 0;
  let lobby = null;
  let botTimer = null;
  let toastTimer = null;
  let soundOn = true;
  let lastResultKey = '';
  let matchRecorded = false;
  let audioContext = null;

  const screens = ['homeScreen', 'lobbyScreen', 'gameScreen'];
  const suitColor = suit => (suit === '♥' || suit === '♦') ? 'red' : '';
  const esc = value => String(value == null ? '' : value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const nameFromStore = () => localStorage.getItem('majlis-player-name') || 'لاعب';
  const targetFromStore = () => Number(localStorage.getItem('majlis-target') || 31);

  function showScreen(id) {
    screens.forEach(screen => $(screen).classList.toggle('active', screen === id));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  function showToast(message) {
    const node = $('toast');
    node.textContent = message;
    node.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => node.classList.remove('show'), 2600);
  }
  function playTick() {
    if (!soundOn) return;
    try {
      audioContext = audioContext || new (window.AudioContext || window.webkitAudioContext)();
      const osc = audioContext.createOscillator();
      const gain = audioContext.createGain();
      osc.type = 'sine'; osc.frequency.value = 540;
      gain.gain.setValueAtTime(.04, audioContext.currentTime);
      gain.gain.exponentialRampToValueAtTime(.001, audioContext.currentTime + .075);
      osc.connect(gain); gain.connect(audioContext.destination);
      osc.start(); osc.stop(audioContext.currentTime + .08);
    } catch (_) { /* Audio is optional. */ }
  }
  function updateStats() {
    $('matchesStat').textContent = localStorage.getItem('majlis-matches') || '0';
    $('winsStat').textContent = localStorage.getItem('majlis-wins') || '0';
  }
  function recordMatch(won) {
    if (matchRecorded) return;
    matchRecorded = true;
    localStorage.setItem('majlis-matches', String(Number(localStorage.getItem('majlis-matches') || 0) + 1));
    if (won) localStorage.setItem('majlis-wins', String(Number(localStorage.getItem('majlis-wins') || 0) + 1));
    updateStats();
  }
  function isNativeApp() {
    return !!(window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform());
  }
  function normalizeServerUrl(value) {
    let text = String(value || '').trim();
    if (!text) throw new Error('أدخل عنوان الخادم.');
    if (!/^https?:\/\//i.test(text)) text = `http://${text}`;
    const parsed = new URL(text);
    if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error('يجب أن يبدأ العنوان بـ http أو https.');
    return parsed.origin;
  }
  function showNetworkSettings() {
    const native = isNativeApp();
    const saved = localStorage.getItem('majlis-server-url') || (native ? 'http://192.168.43.1:3000' : location.origin);
    openModal('إعدادات الاتصال', `
      <p>أدخل عنوان الكمبيوتر الذي يشغّل خادم مجلس طرنيب. يجب أن يكون الهاتف والكمبيوتر على شبكة Wi‑Fi أو نقطة الاتصال نفسها.</p>
      <div class="rule-row"><label>عنوان الخادم<input id="networkServerInput" class="modal-select" type="text" dir="ltr" value="${esc(saved)}" placeholder="http://192.168.1.5:3000" autocomplete="url"></label></div>
      <p>على الكمبيوتر شغّل <strong>START-WINDOWS.bat</strong>. لمعرفة العنوان افتح CMD ونفّذ <strong>ipconfig</strong>، ثم استخدم عنوان IPv4 مع المنفذ 3000.</p>
    `, [
      { label: 'حفظ العنوان', primary: true, onClick: () => {
        try {
          const address = normalizeServerUrl($('networkServerInput').value);
          localStorage.setItem('majlis-server-url', address);
          if (socket) { socket.disconnect(); socket = null; }
          closeModal(); showToast('تم حفظ عنوان خادم اللعب.');
        } catch (error) { showToast(error.message || 'عنوان غير صالح.'); }
      } },
      { label: 'إلغاء', onClick: closeModal }
    ]);
  }
  function ensureSocket() {
    if (socket && socket.connected) return socket;
    if (typeof io !== 'function') { showToast('تعذر تحميل مكتبة الاتصال. أعد تشغيل اللعبة بعد تثبيت المتطلبات.'); return null; }
    if (!socket) {
      let endpoint;
      if (isNativeApp()) {
        endpoint = localStorage.getItem('majlis-server-url');
        if (!endpoint) { showNetworkSettings(); return null; }
      }
      socket = io(endpoint || undefined, { autoConnect: false, reconnection: true, transports: ['websocket', 'polling'] });
      socket.on('connect', () => showToast('تم الاتصال بخادم الطاولة.'));
      socket.on('connect_error', () => showToast('تعذر الاتصال بالخادم. تأكد أن الصفحة مفتوحة من جهاز المضيف.'));
      socket.on('app:error', data => showToast(data && data.message || 'حدث خطأ.'));
      socket.on('room:created', data => {
        lobby = data; mySeat = 0; mode = 'lan';
        $('playerNameInput').value = nameFromStore();
        $('targetScoreSelect').value = String(data.targetScore || 31);
        renderLobby(); showScreen('lobbyScreen');
      });
      socket.on('room:joined', data => {
        lobby = data; mySeat = data.seat; mode = 'lan';
        $('playerNameInput').value = nameFromStore();
        $('targetScoreSelect').value = String(data.targetScore || 31);
        renderLobby(); showScreen(data.status === 'playing' ? 'gameScreen' : 'lobbyScreen');
      });
      socket.on('room:lobby', data => {
        lobby = data;
        if ($('lobbyScreen').classList.contains('active')) renderLobby();
      });
      socket.on('game:update', data => {
        mode = 'lan'; mySeat = data.seat; lobby = data.lobby;
        currentGame = data.game;
        renderGame(currentGame);
        showScreen('gameScreen');
      });
    }
    if (!socket.connected) socket.connect();
    return socket;
  }

  function renderLobby() {
    if (!lobby) return;
    $('roomCode').textContent = lobby.code;
    $('targetScoreSelect').value = String(lobby.targetScore || 31);
    const labels = ['المقعد الأول', 'المقعد الثاني', 'المقعد الثالث', 'المقعد الرابع'];
    $('lobbySeats').innerHTML = lobby.players.map((p, i) => {
      if (!p) return `<div class="lobby-seat"><div class="seat-avatar">＋</div><strong>مقعد فارغ</strong><small>${labels[i]}</small></div>`;
      return `<div class="lobby-seat filled"><div class="seat-avatar">${p.seat === mySeat ? 'أنت' : '♟'}</div><strong>${esc(p.name)}</strong><small>${p.isHost ? 'مضيف الغرفة' : p.connected ? 'متصل' : 'غير متصل'}</small></div>`;
    }).join('');
    const isHost = lobby.hostSocket === (socket && socket.id);
    $('startRoomBtn').disabled = !isHost;
    $('startRoomBtn').style.opacity = isHost ? '1' : '.45';
    $('lobbyNote').textContent = isHost
      ? 'يمكنك بدء المباراة الآن؛ ستملأ البوتات المقاعد الفارغة.'
      : 'بانتظار مضيف الغرفة لبدء المباراة. ستملأ البوتات المقاعد الفارغة إذا لزم الأمر.';
  }

  function relativePosition(seat) { return (seat - mySeat + 4) % 4; }
  function bidText(game, seat) {
    const item = game.bid && game.bid.bids ? game.bid.bids[seat] : null;
    if (typeof item === 'number') return `طلب ${item}`;
    if (item === 'pass') return 'باس';
    if (game.bid && game.bid.bidder === seat && game.bid.highest) return `أعلى طلب ${game.bid.highest}`;
    return `${game.players[seat].handCount ?? 0} ورقة`;
  }
  function seatMarkup(game, seat, self = false) {
    const p = game.players[seat];
    if (!p) return '';
    const position = relativePosition(seat);
    const active = game.currentTurn === seat && ['bidding', 'trump', 'playing'].includes(game.phase);
    const teamClass = Core.teamOf(seat) === Core.teamOf(mySeat) ? 'team-mate' : '';
    const content = `<div class="seat-badge">${p.bot ? '♟' : '●'}</div><div class="seat-info"><strong>${esc(p.name)}${seat === mySeat ? ' • أنت' : ''}</strong><small>${esc(bidText(game, seat))}</small></div>`;
    if (self) return content;
    return `<div class="seat ${['seat-bottom','seat-left','seat-top','seat-right'][position]} ${active ? 'active-turn' : ''} ${teamClass}" id="seat${seat}">${content}</div>`;
  }
  function renderGame(game) {
    if (!game) return;
    currentGame = game;
    $('roundLabel').textContent = `الجولة ${game.roundNumber || 1}`;
    $('scoreA').textContent = game.scores[Core.teamOf(mySeat)];
    $('scoreB').textContent = game.scores[1 - Core.teamOf(mySeat)];
    $('scoreTarget').textContent = game.targetScore;
    $('trickCount').textContent = `اللمة ${game.trickNumber} / 13`;
    $('tableStatus').textContent = game.phase === 'bidding' ? 'مرحلة المزايدة' : game.phase === 'trump' ? 'اختيار الطرنيب' : game.phase === 'playing' ? 'اللعب جارٍ' : game.phase === 'roundOver' ? 'نهاية الجولة' : 'نهاية المباراة';
    const turnPlayer = game.players[game.currentTurn];
    $('turnStatus').textContent = ['bidding', 'trump', 'playing'].includes(game.phase) ? (game.currentTurn === mySeat ? 'دورك الآن' : `دور ${turnPlayer ? turnPlayer.name : 'لاعب آخر'}`) : 'اكتملت الجولة';
    $('trumpChip').textContent = game.trump || '♠';
    $('trumpChip').style.color = suitColor(game.trump || '♠') ? '#f08a91' : '#f0d79c';
    $('seat0').innerHTML = seatMarkup(game, mySeat, true);
    for (let seat = 0; seat < 4; seat++) {
      if (seat === mySeat) continue;
      const node = $(`seat${seat}`);
      if (node) node.remove();
      $('table-felt-dummy')?.remove();
      $('table-felt').insertAdjacentHTML('beforeend', seatMarkup(game, seat, false));
    }
    const trickHTML = (game.trick || []).map(play => {
      const pos = relativePosition(play.seat);
      const card = play.card;
      return `<div class="played-card ${suitColor(card.suit)} pos-${pos}"><span class="rank">${Core.rankLabel(card.rank)}</span><span class="suit">${card.suit}</span></div>`;
    }).join('');
    $('trickCenter').innerHTML = trickHTML;
    if (game.lastTrick) {
      const lastWinner = game.players[game.lastTrick.winner];
      $('lastTrick').textContent = `آخر لمة: ${lastWinner ? lastWinner.name : ''}`;
    } else $('lastTrick').textContent = '';

    const myPlayer = game.players[mySeat];
    const hand = myPlayer && myPlayer.hand ? myPlayer.hand : [];
    $('handCount').textContent = myPlayer ? myPlayer.handCount ?? hand.length : 0;
    const isMyTurn = game.currentTurn === mySeat;
    const allowed = game.phase === 'playing' && isMyTurn ? Core.legalCards(game, mySeat).map(c => c.id) : [];
    $('handHint').textContent = game.phase === 'playing' ? (isMyTurn ? 'اختر ورقة للعب' : 'انتظر حتى يصل دورك') : game.phase === 'bidding' ? 'حدد عدد اللمات التي تتوقع الفوز بها' : game.phase === 'trump' ? 'اختر نوع الطرنيب من الأزرار أدناه' : 'انتهت أوراق الجولة';
    $('handArea').innerHTML = hand.map(card => {
      const legal = allowed.includes(card.id);
      const disabled = game.phase !== 'playing' || !isMyTurn || !legal;
      return `<button class="playing-card ${suitColor(card.suit)} ${legal ? 'legal' : 'disabled'}" data-card="${card.id}" ${disabled ? 'disabled' : ''} aria-label="${Core.rankLabel(card.rank)} ${Core.SUIT_NAMES[card.suit]}"><span class="rank">${Core.rankLabel(card.rank)}</span><span class="suit">${card.suit}</span></button>`;
    }).join('');
    renderActions(game);
    if (game.phase === 'roundOver' || game.phase === 'gameOver') announceResult(game);
  }

  function renderActions(game) {
    const dock = $('actionDock');
    const myTurn = game.currentTurn === mySeat;
    if (game.phase === 'bidding') {
      if (!myTurn) { dock.innerHTML = `<span class="turn-pill">بانتظار مزايدة ${esc(game.players[game.currentTurn].name)}</span>`; return; }
      const min = Math.max(7, game.bid.highest + 1);
      let buttons = '';
      for (let n = min; n <= 13; n++) buttons += `<button class="bid-btn" data-bid="${n}">${n}</button>`;
      buttons += '<button class="bid-btn pass" data-bid="pass">باس</button>';
      dock.innerHTML = `<span class="hint-text">${game.bid.highest ? `أعلى طلب حالي: ${game.bid.highest}` : 'ابدأ المزايدة من 7'}</span>${buttons}`;
    } else if (game.phase === 'trump') {
      if (!myTurn) { dock.innerHTML = `<span class="turn-pill">${esc(game.players[game.currentTurn].name)} يختار الطرنيب</span>`; return; }
      dock.innerHTML = `<span class="hint-text">اختر نوع الطرنيب</span>${Core.SUITS.map(s => `<button class="suit-btn ${suitColor(s)}" data-trump="${s}">${s}</button>`).join('')}`;
    } else if (game.phase === 'playing') {
      dock.innerHTML = myTurn ? '<span class="turn-pill">دورك — العب ورقة من يدك</span>' : `<span class="turn-pill">دور ${esc(game.players[game.currentTurn].name)}</span>`;
    } else if (game.phase === 'roundOver') {
      const canNext = mode === 'solo' || (lobby && lobby.hostSocket === (socket && socket.id));
      dock.innerHTML = `<span class="turn-pill">انتهت الجولة — راجع النتيجة</span>${canNext ? '<button class="dock-next" data-next-round>الجولة التالية ←</button>' : ''}`;
    } else {
      dock.innerHTML = '<span class="turn-pill">انتهت المباراة</span><button class="dock-next" data-finish>العودة للرئيسية</button>';
    }
  }

  function announceResult(game) {
    const key = `${mode}-${game.roundNumber}-${game.phase}-${game.scores.join('-')}`;
    if (lastResultKey === key) return;
    lastResultKey = key;
    if (game.phase === 'gameOver') {
      const won = game.winner === Core.teamOf(mySeat);
      recordMatch(won);
      const title = game.winner == null ? 'تعادل!' : won ? 'مبروك، فزتم!' : 'انتهت المباراة';
      const sub = game.winner == null ? 'انتهت المباراة دون فائز.' : won ? 'فريقك وصل إلى هدف النقاط أولًا.' : 'الفريق المنافس وصل إلى الهدف أولًا.';
      openModal(title, `<p>${sub}</p><div class="rule-row">النتيجة: <strong>${game.scores[Core.teamOf(mySeat)]} — ${game.scores[1-Core.teamOf(mySeat)]}</strong></div>`, [
        { label: 'العودة للرئيسية', primary: true, onClick: () => finishToHome() }
      ]);
    } else {
      const r = game.roundResult;
      const myTeam = Core.teamOf(mySeat);
      const contract = r.bidTeam === myTeam ? 'فريقك' : 'الفريق المنافس';
      const made = r.contractMade ? 'نفّذ الطلب بنجاح' : 'لم ينفّذ الطلب';
      const text = `<p>${contract} طلب <strong>${r.bid}</strong> لمّة، وجمع <strong>${r.teamTricks}</strong> من أصل 13.</p><div class="rule-row">${made}.</div><div class="rule-row">النتيجة الحالية: <strong>${game.scores[Core.teamOf(mySeat)]} — ${game.scores[1-Core.teamOf(mySeat)]}</strong></div>`;
      const actions = mode === 'solo'
        ? [{ label: 'الجولة التالية', primary: true, onClick: () => { closeModal(); Core.startNextRound(localGame); currentGame = localGame; lastResultKey = ''; renderGame(localGame); runSoloBots(); } }, { label: 'إنهاء والعودة', onClick: () => finishToHome() }]
        : [{ label: lobby && lobby.hostSocket === socket.id ? 'الجولة التالية' : 'بانتظار المضيف', primary: true, disabled: !(lobby && lobby.hostSocket === socket.id), onClick: () => { closeModal(); socket.emit('game:next'); } }, { label: 'مغادرة الطاولة', onClick: () => finishToHome() }];
      openModal('نتيجة الجولة', text, actions);
    }
  }

  function sendAction(action) {
    if (mode === 'lan') {
      if (!socket || !socket.connected) return showToast('انقطع الاتصال بالخادم.');
      socket.emit('game:action', action);
      playTick();
      return;
    }
    if (!localGame) return;
    let result;
    if (action.type === 'bid') result = Core.bid(localGame, mySeat, action.value);
    else if (action.type === 'trump') result = Core.chooseTrump(localGame, mySeat, action.suit);
    else if (action.type === 'play') result = Core.playCard(localGame, mySeat, action.cardId);
    if (!result || !result.ok) return showToast(result ? result.error : 'تعذر تنفيذ الحركة.');
    playTick(); renderGame(Core.stateFor(localGame, mySeat, true)); runSoloBots();
  }

  function runSoloBots() {
    if (mode !== 'solo' || !localGame || botTimer) return;
    const game = localGame;
    if (!['bidding', 'trump', 'playing'].includes(game.phase)) return;
    if (game.currentTurn === mySeat || !game.players[game.currentTurn].bot) return;
    botTimer = setTimeout(() => {
      botTimer = null;
      if (mode !== 'solo' || localGame !== game || !['bidding', 'trump', 'playing'].includes(game.phase)) return;
      const seat = game.currentTurn;
      const action = Core.botAction(game, seat);
      if (action) {
        if (action.type === 'bid') Core.bid(game, seat, action.value);
        else if (action.type === 'trump') Core.chooseTrump(game, seat, action.suit);
        else if (action.type === 'play') Core.playCard(game, seat, action.cardId);
        renderGame(Core.stateFor(game, mySeat, true));
      }
      runSoloBots();
    }, 550 + Math.random() * 430);
  }

  function startSolo() {
    mode = 'solo'; mySeat = 0; matchRecorded = false; lastResultKey = '';
    if (botTimer) clearTimeout(botTimer); botTimer = null;
    localGame = Core.createGame({ targetScore: targetFromStore() });
    currentGame = Core.stateFor(localGame, mySeat, true);
    renderGame(currentGame); showScreen('gameScreen');
  }

  function createRoom() {
    const s = ensureSocket(); if (!s) return;
    $('playerNameInput').value = nameFromStore();
    const target = targetFromStore();
    $('targetScoreSelect').value = String(target);
    s.emit('room:create', { name: nameFromStore(), targetScore: target });
  }
  function joinRoom() {
    const code = $('joinCodeInput').value.trim().toUpperCase();
    if (code.length !== 5) return showToast('أدخل رمز الغرفة المكوّن من خمسة أحرف.');
    const s = ensureSocket(); if (!s) return;
    s.emit('room:join', { code, name: nameFromStore() });
  }
  function finishToHome() {
    closeModal();
    if (mode === 'lan' && socket) socket.emit('room:leave');
    if (botTimer) clearTimeout(botTimer); botTimer = null;
    localGame = null; currentGame = null; lobby = null; lastResultKey = '';
    showScreen('homeScreen'); updateStats();
  }

  function openModal(title, html, actions = [], kicker = 'مَجلِس • طَرنيب') {
    $('modalKicker').textContent = kicker;
    $('modalTitle').textContent = title;
    $('modalContent').innerHTML = html;
    $('modalActions').innerHTML = actions.map((a, i) => `<button class="${a.primary ? 'primary-button' : 'outline-button'}" data-modal-action="${i}" ${a.disabled ? 'disabled style="opacity:.45"' : ''}>${esc(a.label)}</button>`).join('');
    $('modalBackdrop').classList.add('open');
    $('modalBackdrop')._actions = actions;
  }
  function closeModal() { $('modalBackdrop').classList.remove('open'); }
  function showRules() {
    openModal('كيف تُلعب الطرنيب؟', `
      <div class="rule-row"><strong>1. التوزيع:</strong> أربعة لاعبين، 13 ورقة لكل لاعب، وشريكان يجلسان متقابلين.</div>
      <div class="rule-row"><strong>2. المزايدة:</strong> تبدأ من 7 حتى 13. كل لاعب يرفع الطلب أو يقول باس. أعلى مزايد يختار نوع الطرنيب.</div>
      <div class="rule-row"><strong>3. اللعب:</strong> يجب أن تلعب من نفس نوع الورقة الأولى إذا كان لديك منه. أعلى ورقة من النوع المفتوح تفوز، إلا إذا لعب أحدهم طرنيبًا.</div>
      <div class="rule-row"><strong>4. الحساب:</strong> إذا حقق فريق صاحب الطلب عدد اللمات أو أكثر، تُضاف اللمات التي جمعها. إذا فشل، يُخصم مقدار الطلب. الفريق الآخر يسجل عدد لماته.</div>
      <div class="rule-row"><strong>5. الفوز:</strong> أول فريق يصل إلى 31 نقطة يفوز افتراضيًا. يمكن تغيير الهدف إلى 41 أو 51 أو 61.</div>
      <p>هذه النسخة تستخدم قواعد طرنيب كلاسيكية مبسطة. قد تختلف تفاصيل الحساب بين المناطق والجلسات.</p>
    `, [{ label: 'فهمت', primary: true, onClick: closeModal }]);
  }

  $('soloBtn').addEventListener('click', () => {
    openModal('ابدأ مباراة جديدة', `<p>اختر عدد النقاط المطلوبة للفوز. ستلعب أنت وشريكك ضد فريق من البوتات.</p><div class="rule-row"><label>هدف المباراة <select id="soloTarget" class="modal-select"><option value="31" ${targetFromStore() === 31 ? 'selected' : ''}>31 نقطة</option><option value="41" ${targetFromStore() === 41 ? 'selected' : ''}>41 نقطة</option><option value="51" ${targetFromStore() === 51 ? 'selected' : ''}>51 نقطة</option><option value="61" ${targetFromStore() === 61 ? 'selected' : ''}>61 نقطة</option></select></label></div>`, [{ label: 'ابدأ اللعب', primary: true, onClick: () => { const target = Number($('soloTarget').value); localStorage.setItem('majlis-target', String(target)); closeModal(); startSolo(); } }]);
  });
  $('createRoomBtn').addEventListener('click', createRoom);
  $('joinRoomBtn').addEventListener('click', joinRoom);
  $('joinCodeInput').addEventListener('keydown', e => { if (e.key === 'Enter') joinRoom(); });
  $('joinCodeInput').addEventListener('input', e => e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''));
  $('startRoomBtn').addEventListener('click', () => socket && socket.emit('room:start'));
  $('leaveRoomBtn').addEventListener('click', finishToHome);
  $('copyCodeBtn').addEventListener('click', async () => {
    if (!lobby) return;
    try { await navigator.clipboard.writeText(lobby.code); showToast('تم نسخ رمز الغرفة.'); }
    catch (_) { showToast(`رمز الغرفة: ${lobby.code}`); }
  });
  $('playerNameInput').addEventListener('change', e => {
    const name = e.target.value.trim().slice(0, 16) || 'لاعب';
    e.target.value = name; localStorage.setItem('majlis-player-name', name);
    if (socket && lobby) socket.emit('room:updateProfile', { name });
  });
  $('targetScoreSelect').addEventListener('change', e => {
    localStorage.setItem('majlis-target', e.target.value);
    if (socket && lobby) socket.emit('room:settings', { targetScore: Number(e.target.value) });
  });
  $('actionDock').addEventListener('click', e => {
    if (e.target.closest('[data-next-round]')) {
      if (mode === 'solo' && localGame) { closeModal(); Core.startNextRound(localGame); currentGame = localGame; lastResultKey = ''; renderGame(Core.stateFor(localGame, mySeat, true)); runSoloBots(); }
      else if (mode === 'lan' && socket) { closeModal(); socket.emit('game:next'); }
      return;
    }
    if (e.target.closest('[data-finish]')) { finishToHome(); return; }
    const bid = e.target.closest('[data-bid]');
    const trump = e.target.closest('[data-trump]');
    if (bid) sendAction({ type: 'bid', value: bid.dataset.bid === 'pass' ? 'pass' : Number(bid.dataset.bid) });
    if (trump) sendAction({ type: 'trump', suit: trump.dataset.trump });
  });
  $('handArea').addEventListener('click', e => {
    const card = e.target.closest('[data-card]');
    if (card && !card.disabled) sendAction({ type: 'play', cardId: card.dataset.card });
  });
  $('exitGameBtn').addEventListener('click', () => openModal('مغادرة الطاولة؟', '<p>ستخرج من المباراة الحالية. في اللعب المحلي ستفقد الجولة الحالية، وفي غرفة الشبكة سيتحول مقعدك إلى بوت.</p>', [{ label: 'البقاء', primary: true, onClick: closeModal }, { label: 'مغادرة', onClick: finishToHome }]));
  $('helpBtn').addEventListener('click', showRules);
  $('gameRulesBtn').addEventListener('click', showRules);
  $('modalClose').addEventListener('click', closeModal);
  $('modalBackdrop').addEventListener('click', e => { if (e.target === $('modalBackdrop')) closeModal(); });
  $('modalActions').addEventListener('click', e => {
    const button = e.target.closest('[data-modal-action]');
    if (!button) return;
    const action = $('modalBackdrop')._actions[Number(button.dataset.modalAction)];
    if (action && !action.disabled && typeof action.onClick === 'function') action.onClick();
  });
  $('networkBtn').addEventListener('click', showNetworkSettings);
  $('soundBtn').addEventListener('click', () => {
    soundOn = !soundOn;
    $('soundBtn').textContent = soundOn ? '♫' : '♪̸';
    showToast(soundOn ? 'الصوت مفعّل.' : 'الصوت مكتوم.');
  });
  document.querySelectorAll('[data-home]').forEach(btn => btn.addEventListener('click', finishToHome));

  if (!isNativeApp() && 'serviceWorker' in navigator && location.protocol.startsWith('http')) {
    window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
  }
  updateStats();
  $('playerNameInput').value = nameFromStore();
})();
