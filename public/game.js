(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.TarneebCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const SUITS = ['♠', '♥', '♦', '♣'];
  const SUIT_NAMES = { '♠': 'البستوني', '♥': 'القلوب', '♦': 'الديناري', '♣': 'السباتي' };
  const RANK_NAMES = { 11: 'J', 12: 'Q', 13: 'K', 14: 'A' };

  function rankLabel(rank) { return RANK_NAMES[rank] || String(rank); }
  function cardLabel(card) { return `${rankLabel(card.rank)}${card.suit}`; }
  function makeDeck() {
    const cards = [];
    for (const suit of SUITS) for (let rank = 2; rank <= 14; rank++) cards.push({ suit, rank, id: `${suit}-${rank}` });
    return cards;
  }
  function shuffle(cards) {
    const a = cards.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }
  function nextSeat(seat) { return (seat + 1) % 4; }
  function teamOf(seat) { return seat % 2 === 0 ? 0 : 1; }
  function sortHand(hand) {
    const order = { '♠': 0, '♥': 1, '♦': 2, '♣': 3 };
    return hand.sort((a, b) => order[a.suit] - order[b.suit] || b.rank - a.rank);
  }

  function newRound(players, targetScore, dealer, scores, roundNumber) {
    const deck = shuffle(makeDeck());
    const nextPlayers = players.map((p, seat) => ({
      seat,
      name: p.name || `لاعب ${seat + 1}`,
      bot: !!p.bot,
      connected: p.connected !== false,
      socketId: p.socketId || null,
      hand: []
    }));
    for (let i = 0; i < 52; i++) nextPlayers[i % 4].hand.push(deck[i]);
    nextPlayers.forEach(p => sortHand(p.hand));
    return {
      targetScore: targetScore || 31,
      scores: scores ? scores.slice() : [0, 0],
      dealer: dealer == null ? 0 : dealer,
      roundNumber: roundNumber || 1,
      players: nextPlayers,
      phase: 'bidding',
      currentTurn: nextSeat(dealer == null ? 0 : dealer),
      bid: { highest: 0, bidder: null, passes: 0, bids: [null, null, null, null] },
      trump: null,
      trick: [],
      trickNumber: 0,
      tricksWon: [0, 0, 0, 0],
      lastTrick: null,
      roundResult: null,
      winner: null,
      message: 'المزايدة بدأت — اختر قيمة طلبك',
      createdAt: Date.now()
    };
  }

  function createGame(options) {
    const opts = options || {};
    const players = opts.players || [
      { name: 'أنت', bot: false },
      { name: 'ليلى', bot: true },
      { name: 'شريكك', bot: true },
      { name: 'عمر', bot: true }
    ];
    return newRound(players, opts.targetScore || 31, opts.dealer || 0, [0, 0], 1);
  }

  function isPlayersTurn(game, seat) {
    return game && game.currentTurn === seat;
  }

  function bid(game, seat, value) {
    if (game.phase !== 'bidding') return { ok: false, error: 'المزايدة غير متاحة الآن.' };
    if (!isPlayersTurn(game, seat)) return { ok: false, error: 'ليس دورك الآن.' };
    const current = game.bid.highest;
    if (value === 'pass') {
      game.bid.bids[seat] = 'pass';
      game.bid.passes += 1;
      if (current === 0 && game.bid.passes >= 4) {
        const players = game.players.map(p => ({ name: p.name, bot: p.bot, connected: p.connected, socketId: p.socketId }));
        const next = newRound(players, game.targetScore, nextSeat(game.dealer), game.scores, game.roundNumber);
        next.message = 'مرّر الجميع — تمت إعادة توزيع الأوراق.';
        Object.keys(game).forEach(k => delete game[k]);
        Object.assign(game, next);
      } else if (current > 0 && game.bid.passes >= 3) {
        game.phase = 'trump';
        game.currentTurn = game.bid.bidder;
        game.message = `${game.players[game.bid.bidder].name} صاحب أعلى طلب. اختر الطرنيب.`;
      } else {
        game.currentTurn = nextSeat(seat);
        game.message = 'تم تسجيل الباس.';
      }
      return { ok: true };
    }
    const number = Number(value);
    if (!Number.isInteger(number) || number < 7 || number > 13 || number <= current) {
      return { ok: false, error: `اختر رقماً أعلى من ${current} وحتى 13.` };
    }
    game.bid.highest = number;
    game.bid.bidder = seat;
    game.bid.passes = 0;
    game.bid.bids[seat] = number;
    game.currentTurn = nextSeat(seat);
    game.message = `${game.players[seat].name} طلب ${number}`;
    return { ok: true };
  }

  function chooseTrump(game, seat, suit) {
    if (game.phase !== 'trump') return { ok: false, error: 'اختيار الطرنيب غير متاح الآن.' };
    if (seat !== game.bid.bidder) return { ok: false, error: 'اختيار الطرنيب لصاحب أعلى طلب.' };
    if (!SUITS.includes(suit)) return { ok: false, error: 'نوع ورق غير صالح.' };
    game.trump = suit;
    game.phase = 'playing';
    game.currentTurn = seat;
    game.message = `${game.players[seat].name} اختار ${SUIT_NAMES[suit]} طرنيب. ابدأ اللعب.`;
    return { ok: true };
  }

  function legalCards(game, seat) {
    const hand = game.players[seat].hand;
    if (!game.trick.length) return hand.slice();
    const leadSuit = game.trick[0].card.suit;
    const matching = hand.filter(card => card.suit === leadSuit);
    return matching.length ? matching : hand.slice();
  }

  function beats(card, currentWinnerCard, leadSuit, trump) {
    if (card.suit === currentWinnerCard.suit) return card.rank > currentWinnerCard.rank;
    if (card.suit === trump && currentWinnerCard.suit !== trump) return true;
    if (card.suit === leadSuit && currentWinnerCard.suit !== trump && currentWinnerCard.suit !== leadSuit) return true;
    return false;
  }

  function getTrickWinner(trick, trump) {
    const leadSuit = trick[0].card.suit;
    let winner = trick[0];
    for (let i = 1; i < trick.length; i++) {
      if (beats(trick[i].card, winner.card, leadSuit, trump)) winner = trick[i];
    }
    return winner.seat;
  }

  function finishRound(game) {
    const bidTeam = teamOf(game.bid.bidder);
    const otherTeam = 1 - bidTeam;
    const teamTricks = game.tricksWon[bidTeam] + game.tricksWon[bidTeam + 2];
    const opponentTricks = game.tricksWon[otherTeam] + game.tricksWon[otherTeam + 2];
    const contractMade = teamTricks >= game.bid.highest;
    const delta = [0, 0];
    if (contractMade) delta[bidTeam] = teamTricks;
    else delta[bidTeam] = -game.bid.highest;
    delta[otherTeam] = opponentTricks;
    game.scores[0] += delta[0];
    game.scores[1] += delta[1];
    let winner = null;
    if (game.scores[0] >= game.targetScore && game.scores[1] >= game.targetScore) {
      winner = game.scores[0] === game.scores[1] ? null : (game.scores[0] > game.scores[1] ? 0 : 1);
    } else if (game.scores[0] >= game.targetScore) winner = 0;
    else if (game.scores[1] >= game.targetScore) winner = 1;
    game.phase = winner == null && game.scores[0] < game.targetScore && game.scores[1] < game.targetScore ? 'roundOver' : 'gameOver';
    game.winner = winner;
    game.roundResult = {
      bidTeam,
      bid: game.bid.highest,
      bidder: game.bid.bidder,
      teamTricks,
      opponentTricks,
      contractMade,
      delta: delta.slice(),
      scores: game.scores.slice()
    };
    game.message = winner == null && game.phase === 'gameOver' ? 'انتهت المباراة بالتعادل.' : game.phase === 'gameOver' ? `انتهت المباراة — فاز الفريق ${winner === 0 ? 'الأول' : 'الثاني'}.` : (contractMade ? 'تم تنفيذ الطلب بنجاح.' : 'لم يتم تنفيذ الطلب.');
  }

  function playCard(game, seat, cardId) {
    if (game.phase !== 'playing') return { ok: false, error: 'اللعب غير متاح الآن.' };
    if (!isPlayersTurn(game, seat)) return { ok: false, error: 'ليس دورك الآن.' };
    const allowed = legalCards(game, seat);
    const card = allowed.find(c => c.id === cardId);
    if (!card) return { ok: false, error: 'يجب أن تتبع نوع الورق المفتوح إذا كان لديك منه.' };
    const hand = game.players[seat].hand;
    const index = hand.findIndex(c => c.id === cardId);
    hand.splice(index, 1);
    game.trick.push({ seat, card });
    if (game.trick.length < 4) {
      game.currentTurn = nextSeat(seat);
      game.message = `لعب ${game.players[seat].name} ورقة.`;
      return { ok: true };
    }
    const winnerSeat = getTrickWinner(game.trick, game.trump);
    game.tricksWon[winnerSeat] += 1;
    game.trickNumber += 1;
    game.lastTrick = { cards: game.trick.map(x => ({ seat: x.seat, card: x.card })), winner: winnerSeat };
    game.trick = [];
    game.currentTurn = winnerSeat;
    if (game.trickNumber >= 13) finishRound(game);
    else game.message = `${game.players[winnerSeat].name} أخذ اللمة ${game.trickNumber}.`;
    return { ok: true };
  }

  function handStrength(hand) {
    let strength = 0;
    const suitCounts = { '♠': 0, '♥': 0, '♦': 0, '♣': 0 };
    for (const c of hand) {
      suitCounts[c.suit]++;
      if (c.rank === 14) strength += 1.15;
      else if (c.rank === 13) strength += 0.7;
      else if (c.rank === 12) strength += 0.35;
      else if (c.rank === 11) strength += 0.15;
    }
    strength += Math.max(...Object.values(suitCounts)) * 0.17;
    for (const n of Object.values(suitCounts)) if (n === 0) strength += 0.55;
    return strength;
  }

  function chooseBotBid(game, seat) {
    const strength = handStrength(game.players[seat].hand);
    const high = game.bid.highest;
    let suggestion = Math.max(7, Math.min(13, 7 + Math.floor((strength - 3.2) / 0.85)));
    if (high === 0) return strength < 2.65 ? 'pass' : suggestion;
    if (suggestion > high && strength >= 3.1 + (high - 7) * 0.72) return suggestion;
    return 'pass';
  }

  function botChooseTrump(game, seat) {
    const hand = game.players[seat].hand;
    const counts = Object.fromEntries(SUITS.map(s => [s, hand.filter(c => c.suit === s).length]));
    return SUITS.sort((a, b) => {
      const score = s => counts[s] * 1.7 + hand.filter(c => c.suit === s).reduce((v, c) => v + (c.rank - 9) * 0.18, 0);
      return score(b) - score(a);
    })[0];
  }

  function compareCurrentWinner(game) {
    if (!game.trick.length) return null;
    const winnerSeat = getTrickWinner(game.trick, game.trump);
    return { seat: winnerSeat, team: teamOf(winnerSeat), card: game.trick.find(x => x.seat === winnerSeat).card };
  }

  function botChooseCard(game, seat) {
    const legal = legalCards(game, seat).slice().sort((a, b) => a.rank - b.rank);
    if (!game.trick.length) {
      const counts = Object.fromEntries(SUITS.map(s => [s, game.players[seat].hand.filter(c => c.suit === s).length]));
      const leadSuit = SUITS.slice().sort((a, b) => {
        const aHigh = game.players[seat].hand.filter(c => c.suit === a).reduce((v, c) => v + c.rank, 0);
        const bHigh = game.players[seat].hand.filter(c => c.suit === b).reduce((v, c) => v + c.rank, 0);
        return (counts[b] * 10 + bHigh / 10) - (counts[a] * 10 + aHigh / 10);
      })[0];
      const preferred = legal.filter(c => c.suit === leadSuit);
      return (preferred.length ? preferred : legal).sort((a, b) => b.rank - a.rank)[0].id;
    }
    const current = compareCurrentWinner(game);
    const partnerWinning = current && current.team === teamOf(seat);
    const leadSuit = game.trick[0].card.suit;
    if (partnerWinning) {
      const nonTrump = legal.filter(c => c.suit !== game.trump);
      return (nonTrump.length ? nonTrump : legal)[0].id;
    }
    const winning = legal.filter(c => {
      const trial = game.trick.concat([{ seat, card: c }]);
      return getTrickWinner(trial, game.trump) === seat;
    });
    if (winning.length) return winning.sort((a, b) => a.rank - b.rank)[0].id;
    return legal[0].id;
  }

  function botAction(game, seat) {
    if (game.currentTurn !== seat) return null;
    if (game.phase === 'bidding') return { type: 'bid', value: chooseBotBid(game, seat) };
    if (game.phase === 'trump') return { type: 'trump', suit: botChooseTrump(game, seat) };
    if (game.phase === 'playing') return { type: 'play', cardId: botChooseCard(game, seat) };
    return null;
  }

  function startNextRound(game, playersOverride) {
    if (game.phase !== 'roundOver') return { ok: false, error: 'الجولة لم تنته بعد.' };
    const players = playersOverride || game.players.map(p => ({ name: p.name, bot: p.bot, connected: p.connected, socketId: p.socketId }));
    const next = newRound(players, game.targetScore, nextSeat(game.dealer), game.scores, game.roundNumber + 1);
    Object.keys(game).forEach(k => delete game[k]);
    Object.assign(game, next);
    return { ok: true };
  }

  function stateFor(game, viewerSeat, revealAll) {
    return {
      targetScore: game.targetScore,
      scores: game.scores.slice(),
      dealer: game.dealer,
      roundNumber: game.roundNumber,
      phase: game.phase,
      currentTurn: game.currentTurn,
      bid: JSON.parse(JSON.stringify(game.bid)),
      trump: game.trump,
      trick: game.trick.map(x => ({ seat: x.seat, card: x.card })),
      trickNumber: game.trickNumber,
      tricksWon: game.tricksWon.slice(),
      lastTrick: game.lastTrick,
      roundResult: game.roundResult,
      winner: game.winner,
      message: game.message,
      players: game.players.map(p => ({ seat: p.seat, name: p.name, bot: p.bot, connected: p.connected, handCount: p.hand.length, hand: revealAll || p.seat === viewerSeat ? p.hand : undefined }))
    };
  }

  return {
    SUITS, SUIT_NAMES, rankLabel, cardLabel, createGame, newRound, bid, chooseTrump, playCard,
    legalCards, botAction, startNextRound, stateFor, teamOf, nextSeat, sortHand
  };
});
