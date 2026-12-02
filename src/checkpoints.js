'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { Room, rooms } = require('./room');
const { Game } = require('./game');
const { makeRng } = require('./rng');
const { LIMITS } = require('./config');

const ROOM_FIELDS = ['hostId', 'phase', 'settings', 'adultConfirmed', 'score', 'gameNo', 'opIndex', 'lastResult', 'paused'];
const GAME_FIELDS = ['mode', 'practice', 'deck', 'teams', 'timer', 'gt', 'startTeam', 'turnTeam', 'cards',
  'clue', 'guessesLeft', 'pings', 'holdUntilGt', 'clueLog', 'iceTurns', 'winner', 'reason',
  'moles', 'moleVotes', 'phase', 'deadlineGt'];
const SEAT_FIELDS = ['id', 'token', 'name', 'avatar', 'team', 'wantsOperator', 'bot', 'botNext'];

function pick(source, fields) {
  return Object.fromEntries(fields.map(field => [field, source[field]]));
}

function snapshot(room) {
  const game = room.game;
  return {
    ...pick(room, ROOM_FIELDS), code: room.code, createdAt: room.createdAt,
    lastActivity: room.lastActivity, tvToken: room.tv.token, tvGoneSince: room.tv.goneSince,
    players: room.players.map(player => pick(player, SEAT_FIELDS)),
    spectators: room.spectators.map(player => pick(player, SEAT_FIELDS)),
    used: { family: [...room.used.family], adult: [...room.used.adult] },
    game: game && {
      ...pick(game, GAME_FIELDS), seed: game.rng.seed, rngState: game.rng.state, ice: game.o.ice
    }
  };
}

function hydrate(data, now) {
  const room = new Room(data.code, now);
  Object.assign(room, pick(data, ROOM_FIELDS));
  room.createdAt = data.createdAt;
  room.lastActivity = data.lastActivity;
  room.tv.token = data.tvToken;
  room.tv.goneSince = data.tvGoneSince ?? now;
  const restoreSeat = seat => ({ ...seat, socket: null, connected: !!seat.bot, goneSince: now });
  room.players = data.players.map(restoreSeat);
  room.spectators = data.spectators.map(restoreSeat);
  room.used = { family: new Set(data.used.family), adult: new Set(data.used.adult) };
  if (data.game) {
    const game = Object.assign(Object.create(Game.prototype), pick(data.game, GAME_FIELDS), room.gameCallbacks());
    game.o = { ice: data.game.ice };
    game.rng = makeRng(data.game.seed, data.game.rngState);
    // A pending lock must earn a fresh countdown once the players are back.
    game.breach = null;
    game.pings = {};
    room.game = game;
    if (room.liveGame() && room.paused?.reason !== 'host') room.paused = { reason: 'tv', by: null, at: now };
  }
  return room;
}

function openCheckpoints(directory, publicDirectory) {
  if (!directory) return { restore() {}, save() {} };
  const target = path.resolve(directory);
  const isPublic = candidate => candidate === publicDirectory || candidate.startsWith(publicDirectory + path.sep);
  if (isPublic(target)) throw new Error('CC_CHECKPOINT_DIR must be outside public/');
  fs.mkdirSync(target, { recursive: true, mode: 0o700 });
  if (isPublic(fs.realpathSync(target))) throw new Error('CC_CHECKPOINT_DIR must be outside public/');
  const file = path.join(target, 'rooms-v1.json');
  return {
    restore() {
      const now = Date.now();
      try {
        const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
        if (saved.version !== 1 || !Array.isArray(saved.rooms)) throw new Error('Unrecognised room checkpoint');
        for (const data of saved.rooms) {
          if (now - data.lastActivity > LIMITS.ROOM_IDLE_MS ||
              (data.tvGoneSince && now - data.tvGoneSince > LIMITS.ROOM_TV_GONE_MS)) continue;
          const room = hydrate(data, now);
          rooms.set(room.code, room);
        }
      } catch (error) {
        if (error.code !== 'ENOENT') console.error('[cc] Could not restore room checkpoints:', error.message);
      }
    },
    save() {
      const temporary = file + '.' + process.pid + '.tmp';
      try {
        fs.writeFileSync(temporary, JSON.stringify({ version: 1, rooms: [...rooms.values()].map(snapshot) }),
          { mode: 0o600, flush: true });
        fs.renameSync(temporary, file);
      } catch (error) {
        console.error('[cc] Could not save room checkpoints:', error.message);
      }
    }
  };
}

module.exports = { openCheckpoints };
