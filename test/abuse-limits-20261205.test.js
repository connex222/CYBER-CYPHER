'use strict';
// Abuse limits added in the 5 December 2026 security review.
const test = require('node:test');
const assert = require('node:assert/strict');
const net = require('node:net');
const http = require('node:http');
const path = require('node:path');
const { spawn } = require('node:child_process');
const WebSocket = require('ws');
const { clientIp, isLocalAddress, makeBudget, safeSend } = require('../src/abuse');
const { Room, rooms, createRoom } = require('../src/room');
const { LIMITS } = require('../src/config');

const ROOT = path.join(__dirname, '..');

async function freePort() {
  const l = net.createServer();
  await new Promise(r => l.listen(0, '127.0.0.1', r));
  const { port } = l.address();
  await new Promise(r => l.close(r));
  return port;
}

async function startServer() {
  const port = await freePort();
  const child = spawn(process.execPath, ['server.js'], {
    cwd: ROOT, env: { ...process.env, PORT: String(port), TRUST_PROXY: '1', NODE_ENV: 'test', CC_CHECKPOINT_DIR: '' },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let out = '';
  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('server did not start: ' + out)), 8000);
    child.stdout.on('data', c => { out += c; if (out.includes('running on')) { clearTimeout(t); resolve(); } });
    child.stderr.on('data', c => { out += c; });
    child.once('exit', code => { clearTimeout(t); reject(new Error('server exited ' + code + ': ' + out)); });
  });
  return { port, child, stop: () => new Promise(r => { child.once('exit', r); child.kill('SIGTERM'); }) };
}

function get(port, rawPath) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: rawPath, method: 'GET' }, res => { res.resume(); res.on('end', () => resolve(res.statusCode)); });
    req.on('error', reject); req.end();
  });
}

function connect(port, ip) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}`, { headers: { 'X-Forwarded-For': ip } });
    ws.inbox = [];
    ws.on('message', raw => ws.inbox.push(JSON.parse(raw.toString())));
    ws.once('open', () => resolve(ws));
    ws.once('unexpected-response', (_req, res) => reject(Object.assign(new Error('HTTP ' + res.statusCode), { status: res.statusCode })));
    ws.once('error', reject);
  });
}

function request(ws, t, d, want) {
  const start = ws.inbox.length;
  ws.send(JSON.stringify({ t, d }));
  return new Promise((resolve, reject) => {
    const deadline = Date.now() + 3000;
    (function poll() {
      const hit = ws.inbox.slice(start).find(m => want.includes(m.t));
      if (hit) return resolve(hit);
      if (Date.now() > deadline) return reject(new Error('no reply to ' + t));
      setTimeout(poll, 10);
    })();
  });
}

test('malformed URLs get 400 and do not crash the server', async () => {
  const s = await startServer();
  try {
    assert.equal(await get(s.port, '/%E0'), 400);
    assert.equal(await get(s.port, '/a%00b'), 400);
    assert.equal(await get(s.port, '/%'), 400);
    assert.equal(await get(s.port, '/healthz'), 200);
    assert.equal(s.child.exitCode, null);
  } finally { await s.stop(); }
});

test('one public address can open at most 3 rooms; a repeat create returns the same room', async () => {
  const s = await startServer();
  const socks = [];
  try {
    const codes = [];
    for (let i = 0; i < LIMITS.MAX_ROOMS_PER_IP; i++) {
      const ws = await connect(s.port, '203.0.113.5'); socks.push(ws);
      const r = await request(ws, 'tvCreate', {}, ['tvCreated', 'error']);
      assert.equal(r.t, 'tvCreated'); codes.push(r.d.room);
    }
    const again = await request(socks[0], 'tvCreate', {}, ['tvCreated', 'error']);
    assert.equal(again.t, 'tvCreated'); assert.equal(again.d.room, codes[0]);
    const extra = await connect(s.port, '203.0.113.5'); socks.push(extra);
    const denied = await request(extra, 'tvCreate', {}, ['tvCreated', 'error']);
    assert.equal(denied.t, 'error'); assert.equal(denied.d.code, 'tooManyRooms');
    const other = await connect(s.port, '198.51.100.7'); socks.push(other);
    assert.equal((await request(other, 'tvCreate', {}, ['tvCreated', 'error'])).t, 'tvCreated');
  } finally { socks.forEach(w => w.terminate()); await s.stop(); }
});

test('one public address can hold at most 20 WebSocket connections', async () => {
  const s = await startServer();
  const socks = [];
  try {
    for (let i = 0; i < LIMITS.MAX_CONN_PER_IP; i++) socks.push(await connect(s.port, '203.0.113.9'));
    await assert.rejects(connect(s.port, '203.0.113.9'), e => e.status === 429);
    socks.pop().close();
    await new Promise(r => setTimeout(r, 150));
    socks.push(await connect(s.port, '203.0.113.9'));
    socks.push(await connect(s.port, '192.168.1.20'));   // home networks are never capped
  } finally { socks.forEach(w => w.terminate()); await s.stop(); }
});

test('guessing room codes is limited to 30 wrong tries a minute', async () => {
  const s = await startServer();
  const socks = [];
  try {
    const tv = await connect(s.port, '198.51.100.1'); socks.push(tv);
    const { d: { room } } = await request(tv, 'tvCreate', {}, ['tvCreated']);
    const letters = 'BCDFGHJKLMNPQRSTVWXZ';
    const guesser = await connect(s.port, '203.0.113.44'); socks.push(guesser);
    let sent = 0;
    for (let i = 0; sent < LIMITS.BAD_LOOKUPS_PER_MIN; i++) {
      const code = 'Q' + letters[Math.floor(i / 400) % 20] + letters[Math.floor(i / 20) % 20] + letters[i % 20];
      if (code === room) continue;
      const r = await request(guesser, 'join', { room: code, name: 'X', avatar: 0 }, ['error', 'joined']);
      assert.equal(r.d.code, 'noRoom'); sent++;
      await new Promise(res => setTimeout(res, 55));   // stay under the 20 messages a second limit
    }
    const blocked = await request(guesser, 'join', { room, name: 'X', avatar: 0 }, ['error', 'joined']);
    assert.equal(blocked.t, 'error'); assert.equal(blocked.d.code, 'slowDown');
    const friend = await connect(s.port, '198.51.100.2'); socks.push(friend);
    assert.equal((await request(friend, 'join', { room, name: 'Pal', avatar: 1 }, ['error', 'joined'])).t, 'joined');
  } finally { socks.forEach(w => w.terminate()); await s.stop(); }
});

function fakeSock() { return { readyState: 1, bufferedAmount: 0, sent: [], send(x) { this.sent.push(x); }, close() { this.readyState = 3; }, terminate() { this.readyState = 3; this.terminated = true; } }; }

test('spectator seats left by disconnected viewers are reused', () => {
  const room = new Room('TEST', Date.now());
  for (let i = 0; i < LIMITS.MAX_SPECTATORS; i++) {
    const s = fakeSock();
    room.join(s, { name: 'Viewer', avatar: 0, spectator: true }, Date.now());
    room.disconnect(s, Date.now());
  }
  const late = fakeSock();
  room.join(late, { name: 'Late', avatar: 0, spectator: true }, Date.now());
  assert.equal(room.spectators.length, LIMITS.MAX_SPECTATORS);
  assert.ok(late.sent.some(x => JSON.parse(x).t === 'joined'));
  // When every spectator is still connected the room is genuinely full.
  const full = new Room('FULL', Date.now());
  for (let i = 0; i < LIMITS.MAX_SPECTATORS; i++) full.join(fakeSock(), { name: 'V', avatar: 0, spectator: true }, Date.now());
  const extra = fakeSock();
  full.join(extra, { name: 'Extra', avatar: 0, spectator: true }, Date.now());
  assert.equal(JSON.parse(extra.sent[0]).d.code, 'roomFull');
});

test('createRoom stops at the global room limit instead of looping', () => {
  const saved = new Map(rooms); rooms.clear();
  try {
    for (let i = 0; i < LIMITS.MAX_ROOMS; i++) rooms.set('R' + i, {});
    assert.equal(createRoom(Date.now()), null);
  } finally { rooms.clear(); for (const [k, v] of saved) rooms.set(k, v); }
});

test('a client that stops reading is dropped instead of buffering forever', () => {
  const s = fakeSock();
  assert.equal(safeSend(s, 'x', 1000), true);
  s.bufferedAmount = 5000;
  assert.equal(safeSend(s, 'x', 1000), false);
  assert.equal(s.terminated, true);
});

test('client address: right-most X-Forwarded-For only behind a trusted proxy', () => {
  const req = { headers: { 'x-forwarded-for': '1.2.3.4, 203.0.113.8' }, socket: { remoteAddress: '10.0.0.5' } };
  assert.equal(clientIp(req, { RENDER: 'true' }), '203.0.113.8');
  assert.equal(clientIp(req, { TRUST_PROXY: '1' }), '203.0.113.8');
  assert.equal(clientIp(req, {}), '10.0.0.5');
  for (const ip of ['127.0.0.1', '::1', '10.1.2.3', '192.168.0.9', '172.20.0.1', '::ffff:192.168.1.1', 'fd12::1']) assert.ok(isLocalAddress(ip), ip);
  for (const ip of ['203.0.113.8', '172.32.0.1', '8.8.8.8']) assert.ok(!isLocalAddress(ip), ip);
  const b = makeBudget(2);
  assert.equal(b('k', 0), true); assert.equal(b('k', 1), true); assert.equal(b('k', 2), false);
  assert.equal(b.blocked('k', 3), true); assert.equal(b('k', 60001), true);
});

test('a socket that switches seats leaves no ghost seat marked connected', async () => {
  const s = await startServer();
  const socks = [];
  try {
    const tv = await connect(s.port, '198.51.100.30'); socks.push(tv);
    const { d: { room } } = await request(tv, 'tvCreate', {}, ['tvCreated']);
    const sneaky = await connect(s.port, '203.0.113.31'); socks.push(sneaky);
    const joined = await request(sneaky, 'join', { room, name: 'Ghost', avatar: 0 }, ['joined']);
    await request(sneaky, 'tvCreate', {}, ['tvCreated']);   // takes a TV seat elsewhere
    sneaky.close();
    await new Promise(r => setTimeout(r, 300));
    const view = [...tv.inbox].reverse().find(m => m.t === 'room').d;
    const seat = view.players.find(p => p.id === joined.d.playerId);
    assert.equal(seat.connected, false);
  } finally { socks.forEach(w => w.terminate()); await s.stop(); }
});

test('the TV can remove a host; host passes to the next connected agent', () => {
  const room = new Room('KICK', Date.now());
  const tv = fakeSock(); room.attachTv(tv, Date.now());
  const a = fakeSock(), b = fakeSock();
  room.join(a, { name: 'Host', avatar: 0 }, Date.now());
  room.join(b, { name: 'Next', avatar: 1 }, Date.now());
  const hostId = room.hostId, nextId = room.players[1].id;
  room.hostCmd(a, { cmd: 'kick', target: hostId }, Date.now());           // a host cannot remove themselves
  assert.equal(room.players.length, 2);
  room.hostCmd(tv, { cmd: 'kick', target: hostId }, Date.now());
  assert.equal(room.players.length, 1);
  assert.equal(room.hostId, nextId);
});

test('settings ignore timer values that are not real timer names', () => {
  const room = new Room('TIME', Date.now());
  const tv = fakeSock(); room.attachTv(tv, Date.now());
  for (const bad of [['off'], '__proto__', 'constructor', 'toString']) {
    room.hostCmd(tv, { cmd: 'settings', value: { timer: bad } }, Date.now());
    assert.equal(room.settings.timer, 'standard', String(bad));
  }
  room.hostCmd(tv, { cmd: 'settings', value: { timer: 'off' } }, Date.now());
  assert.equal(room.settings.timer, 'off');
});
