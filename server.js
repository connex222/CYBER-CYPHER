'use strict';
// CYBER CYPHER — HTTP static server + WebSocket hub.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');
const { parse, makeLimiter } = require('./src/validate');
const { rooms, createRoom } = require('./src/room');
const { LIMITS } = require('./src/config');
const { openCheckpoints } = require('./src/checkpoints');
const { isAllowedOrigin } = require('./src/ws-origin');
const { clientIp, isLocalAddress, makeBudget, safeSend } = require('./src/abuse');

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC = path.join(__dirname, 'public');
const checkpoints = openCheckpoints(process.env.CC_CHECKPOINT_DIR, PUBLIC);
checkpoints.restore();
let shuttingDown = false;
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json',
  '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.woff2': 'font/woff2', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.mp4': 'video/mp4', '.webm': 'video/webm' };

const server = http.createServer((req, res) => {
  try { serveHttp(req, res); } catch (e) {
    console.error('[cc] http error', e && e.message);
    if (!res.headersSent) { res.writeHead(400, { 'Content-Type': 'text/plain' }); res.end('Bad request'); } else res.destroy();
  }
});

function serveHttp(req, res) {
  if (shuttingDown) { res.writeHead(503, {'Content-Type':'text/plain','Retry-After':'2'}); return res.end('Server restarting'); }
  const url = new URL(req.url, 'http://x');
  let p;
  try { p = decodeURIComponent(url.pathname); } catch (e) { res.writeHead(400, { 'Content-Type': 'text/plain' }); return res.end('Bad request'); }
  if (p.includes('\0')) { res.writeHead(400, { 'Content-Type': 'text/plain' }); return res.end('Bad request'); }
  if (p === '/healthz') { res.writeHead(200, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' }); return res.end('ok'); }
  if (p === '/' || p === '/tv') p = '/tv.html';
  if (p === '/play' || p === '/join') p = '/play.html';
  if (/^\/[A-Z]{4}$/i.test(p)) { res.writeHead(302, { Location: '/play.html?room=' + p.slice(1).toUpperCase() }); return res.end(); }
  const file = path.normalize(path.join(PUBLIC, p));
  if (!file.startsWith(PUBLIC + path.sep)) { res.writeHead(403); return res.end('Forbidden'); }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('Not found'); }
    const ext = path.extname(file).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Content-Length': st.size, 'X-Content-Type-Options': 'nosniff',
      'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=86400' });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).on('error', () => res.destroy()).pipe(res);
  });
}

const wss = new WebSocketServer({ noServer: true, maxPayload: LIMITS.MAX_MSG_BYTES });
// Per-address limits. Home-network and loopback addresses are exempt.
const connCount = new Map();
const badLookups = makeBudget(LIMITS.BAD_LOOKUPS_PER_MIN);
const roomsByIp = ip => { let n = 0; for (const r of rooms.values()) if (r.creatorIp === ip) n++; return n; };
server.on('upgrade', (req, socket, head) => {
  if (shuttingDown) { socket.end('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\nContent-Length: 0\r\n\r\n'); return; }
  const ip = clientIp(req);
  if (!isLocalAddress(ip) && (connCount.get(ip) || 0) >= LIMITS.MAX_CONN_PER_IP) {
    socket.end('HTTP/1.1 429 Too Many Requests\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
    return;
  }
  if (!isAllowedOrigin(req.headers.origin)) {
    console.warn('[cc] rejected WebSocket upgrade (403), origin=' + JSON.stringify(req.headers.origin ?? '(missing)'));
    socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
    return;
  }
  wss.handleUpgrade(req, socket, head, ws => wss.emit('connection', ws, req));
});
const send = (ws, t, d) => { safeSend(ws, JSON.stringify({ t, d }), LIMITS.MAX_BUFFERED_BYTES); };

wss.on('connection', (ws, req) => {
  if (shuttingDown) { ws.close(1012,'Server restarting'); return; }
  ws.isAlive = true; ws.cc = null;
  ws.ip = clientIp(req); ws.local = isLocalAddress(ws.ip);
  if (!ws.local) connCount.set(ws.ip, (connCount.get(ws.ip) || 0) + 1);
  let released = false;
  const release = () => {
    if (released || ws.local) return; released = true;
    const n = (connCount.get(ws.ip) || 1) - 1;
    if (n <= 0) connCount.delete(ws.ip); else connCount.set(ws.ip, n);
  };
  const limiter = makeLimiter();
  ws.on('pong', () => { ws.isAlive = true; });
  ws.on('message', raw => {
    if (shuttingDown) return;
    const now = Date.now(), lim = limiter(now);
    if (!lim.allowed) { if (lim.kick) ws.close(4008, 'rate limit'); return; }
    const m = parse(raw);
    if (!m.ok) { if (m.fatal) ws.close(1009, 'too big'); else send(ws, 'error', { code: m.error, message: 'That message was not understood.' }); return; }
    ws.isAlive = true;
    try { route(ws, m.type, m.data, now); } catch (e) { console.error('[cc] handler error', m.type, e); send(ws, 'error', { code: 'server', message: 'Something went wrong on the server.' }); }
  });
  ws.on('close', () => { release(); const v = ws.cc; if (v && rooms.has(v.room)) rooms.get(v.room).disconnect(ws, Date.now()); });
  ws.on('error', () => {});
});

// Wrong room codes and seat tokens are budgeted per address so live rooms cannot be found by guessing.
const lookupBlocked = ws => !ws.local && badLookups.blocked(ws.ip);
const noteBadLookup = ws => { if (!ws.local) badLookups(ws.ip); };
// A socket holds one seat at a time. Before it takes a different seat, release the old one so no
// 'ghost' seat stays marked as connected (that would block host handover, pauses and team votes).
function leaveSeat(ws, now) {
  const v = ws.cc; if (!v) return;
  if (rooms.has(v.room)) rooms.get(v.room).disconnect(ws, now);
  ws.cc = null;
}
const tooManyGuesses = ws => send(ws, 'error', { code: 'slowDown', message: 'Too many wrong codes. Wait a minute and try again.' });

function route(ws, type, d, now) {
  if (type === 'clock') return send(ws, 'pong', { c: d.c, s: now });
  if (type === 'tvCreate') {
    if (ws.cc && ws.cc.kind === 'tv' && rooms.has(ws.cc.room)) {
      const own = rooms.get(ws.cc.room);
      return send(ws, 'tvCreated', { room: own.code, token: own.tv.token, rejoined: true });
    }
    leaveSeat(ws, now);
    if (!ws.local && roomsByIp(ws.ip) >= LIMITS.MAX_ROOMS_PER_IP) return send(ws, 'error', { code: 'tooManyRooms', message: 'Too many games are open from this network. Close one and try again.' });
    const room = createRoom(now);
    if (!room) return send(ws, 'error', { code: 'serverFull', message: 'The server is full right now. Try again in a few minutes.' });
    room.creatorIp = ws.local ? null : ws.ip;
    room.attachTv(ws, now); return send(ws, 'tvCreated', { room: room.code, token: room.tv.token });
  }
  if (type === 'tvRejoin') {
    if (lookupBlocked(ws)) return tooManyGuesses(ws);
    const room = rooms.get(d.room);
    if (!room || room.tv.token !== d.token) { noteBadLookup(ws); return send(ws, 'error', { code: 'badRejoin', message: 'That room has closed.' }); }
    if (ws.cc && !(ws.cc.kind === 'tv' && ws.cc.room === d.room)) leaveSeat(ws, now);
    room.attachTv(ws, now); return send(ws, 'tvCreated', { room: room.code, token: room.tv.token, rejoined: true });
  }
  if (type === 'join' || type === 'rejoin') {
    if (lookupBlocked(ws)) return tooManyGuesses(ws);
    const room = rooms.get(d.room);
    if (!room) { noteBadLookup(ws); return send(ws, 'error', { code: 'noRoom', message: 'No game with that code. Check the TV.' }); }
    if (ws.cc && (ws.cc.room !== d.room || ws.cc.kind === 'tv')) leaveSeat(ws, now);
    return type === 'join' ? room.join(ws, d, now) : room.rejoin(ws, d, now);
  }
  const v = ws.cc;
  if (!v || !rooms.has(v.room)) return send(ws, 'error', { code: 'notJoined', message: 'Join a game first.' });
  rooms.get(v.room).handle(ws, type, d, now);
}

const gameTimer = setInterval(() => {
  const now = Date.now();
  for (const [code, room] of rooms) {
    try { room.tick(now); } catch (e) { console.error('[cc] tick error', code, e); }
    if (room.expired(now)) { for (const s of room.sockets()) { try { s.close(4002, 'room closed'); } catch (e) { /* ignore */ } } rooms.delete(code); }
  }
}, 50);
const checkpointTimer = setInterval(() => checkpoints.save(), 1000);
const sweepTimer = setInterval(() => badLookups.sweep(), 60000);
sweepTimer.unref?.();
const heartbeatTimer = setInterval(() => {
  const now = Date.now();
  for (const ws of wss.clients) {
    if (!ws.isAlive && now - (ws.lastPingAt || 0) > 20000) { ws.terminate(); continue; }
    if (ws.isAlive) { ws.isAlive = false; ws.lastPingAt = now; try { ws.ping(); } catch (e) { /* ignore */ } }
  }
}, 15000);

server.listen(PORT, () => console.log(`Cyber Cypher is running on http://localhost:${PORT}  (TV: /  Phones: /play)${process.env.BOTS && process.env.BOTS !== '0' ? '  [BOTS on]' : ''}`));

// Render's SIGTERM must leave all connected TVs and phones with a clear
// restart signal. The standard close code 1012 is not mistaken for a kick.
function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log('CYBER CYPHER: draining multiplayer connections for ' + signal);
  clearInterval(gameTimer);clearInterval(heartbeatTimer);
  clearInterval(checkpointTimer);
  checkpoints.save();
  const deadline = setTimeout(() => {
    console.error('CYBER CYPHER: shutdown exceeded 9.5 seconds');
    process.exit(1);
  }, 9500);
  const force = setTimeout(() => {
    for(const ws of wss.clients)try{ws.terminate();}catch{}
  }, 2500);
  force.unref?.();
  for(const ws of wss.clients){
    send(ws,'serverRestarting',{message:'Server restarting — reconnecting…'});
    try{ws.close(1012,'Server restarting');}catch{try{ws.terminate();}catch{}}
  }
  wss.close();
  server.close(error=>{
    clearTimeout(force);clearTimeout(deadline);
    if(error)console.error('CYBER CYPHER: shutdown failed:',error.message);
    process.exit(error?1:0);
  });
  server.closeIdleConnections?.();
}
process.on('uncaughtException', e => console.error('[cc] uncaught exception', e));
process.on('unhandledRejection', e => console.error('[cc] unhandled rejection', e));
process.once('SIGTERM',()=>shutdown('SIGTERM'));
process.once('SIGINT',()=>shutdown('SIGINT'));
