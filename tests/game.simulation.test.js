'use strict';
const assert = require('node:assert/strict');
const Core = require('../public/game.js');

function runAction(game, seat) {
  const action = Core.botAction(game, seat);
  assert.ok(action, `Missing bot action in ${game.phase} for seat ${seat}`);
  let result;
  if (action.type === 'bid') result = Core.bid(game, seat, action.value);
  else if (action.type === 'trump') result = Core.chooseTrump(game, seat, action.suit);
  else if (action.type === 'play') result = Core.playCard(game, seat, action.cardId);
  assert.equal(result && result.ok, true, result && result.error);
}

for (let match = 0; match < 25; match++) {
  const game = Core.createGame({ targetScore: 31 });
  let steps = 0;
  while (game.phase !== 'gameOver' && steps < 12000) {
    if (game.phase === 'roundOver') {
      assert.equal(Core.startNextRound(game).ok, true);
    } else {
      runAction(game, game.currentTurn);
    }
    steps++;
    if (game.phase === 'playing') {
      const played = game.trick.map(x => x.card.id);
      assert.equal(new Set(played).size, played.length, 'Duplicate card in current trick');
      assert.ok(game.trick.length <= 3);
    }
  }
  assert.equal(game.phase, 'gameOver', `Match ${match + 1} did not finish in ${steps} actions`);
  assert.ok(game.winner === 0 || game.winner === 1 || game.winner === null);
  assert.equal(game.players.reduce((sum, p) => sum + p.hand.length, 0), 0);
}
console.log('Passed: 25 complete bot-vs-bot matches and core game invariants.');
