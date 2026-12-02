'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { createRoom, rooms } = require('../src/room');
const { openCheckpoints } = require('../src/checkpoints');
const { T } = require('../src/config');
const { publicGame, secretFor } = require('../src/views');

function socket() {
  return { readyState: 1, send() {}, close() {} };
}

test('practice accepts the guided clue and uses the normal lock without scoring', () => {
  const now = Date.now();
  const room = createRoom(now);
  try {
    const tv = socket();
    room.attachTv(tv, now);
    room.join(socket(), { name: 'Operator', avatar: 0 }, now);
    room.join(socket(), { name: 'Runner', avatar: 1 }, now);
    room.hostCmd(tv, { cmd: 'practice' }, now);
    const [operator, runner] = room.players;
    assert.equal(room.game.giveClue(operator.id, 'SEA', 2), 'cluePractice');
    assert.equal(room.game.giveClue(operator.id, 'OCEAN', 2), null);
    room.game.ping(runner.id, 0);
    room.game.update(T.BREACH_MS - 1);
    assert.equal(room.game.cards[0].revealed, false);
    room.game.update(1);
    assert.equal(room.game.reason, 'practiceComplete');
    assert.equal(room.game.phase, 'OVER');
    assert.equal(room.score.crewWins, 0);
    assert.equal(room.gameNo, 0);
    assert.equal(room.used.family.size, 0);
    room.hostCmd(tv, { cmd: 'lobby' }, now);
    assert.equal(room.phase, 'LOBBY');
    assert.equal(room.players.length, 2);
  } finally {
    rooms.delete(room.code);
  }
});

test('checkpoint restores seats, private key, revealed cards and clock, and restarts vote collection', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'cyber-cypher-test-'));
  const checkpoints = openCheckpoints(directory, path.join(__dirname, '../public'));
  const now = Date.now();
  const room = createRoom(now);
  try {
    const tv = socket();
    room.attachTv(tv, now);
    room.join(socket(), { name: 'Operator', avatar: 0 }, now);
    room.join(socket(), { name: 'Runner', avatar: 1 }, now);
    room.hostCmd(tv, { cmd: 'start' }, now);
    const [operator, runner] = room.players;
    const game = room.game;
    const clue = ['ZXTEST', 'ZXCVB', 'QWERTY'].find(word => !game.giveClue(operator.id, word, 2));
    assert.ok(clue);
    const [first, second] = game.cards.flatMap((card, i) => card.owner === 'volt' ? [i] : []);
    game.ping(runner.id, first);
    game.update(T.BREACH_MS);
    game.update(T.REVEAL_PAUSE_MS);
    game.ping(runner.id, second);
    checkpoints.save();
    rooms.delete(room.code);
    checkpoints.restore();

    const restored = rooms.get(room.code);
    assert.equal(restored.tv.token, room.tv.token);
    assert.equal(restored.players[0].token, operator.token);
    assert.equal(restored.game.gt, game.gt);
    assert.equal(restored.game.rng.next(), game.rng.next());
    assert.deepEqual(restored.game.cards, game.cards);
    assert.equal(restored.game.breach, null);
    assert.equal(restored.paused.reason, 'tv');
    restored.attachTv(socket(), now);
    assert.equal(restored.resumeAt, null);
    restored.rejoin(socket(), { playerId: runner.id, token: runner.token }, now);
    assert.equal(restored.resumeAt, null);
    restored.tick(now);
    assert.equal(restored.resumeAt, now + T.RESUME_COUNTDOWN_MS);
    assert.equal(publicGame(restored.game, restored.settings).cards[second].owner, undefined);
    assert.equal(secretFor(restored.game, runner.id).key, undefined);
    assert.equal(secretFor(restored.game, operator.id).key[second], 'volt');
  } finally {
    rooms.delete(room.code);
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
