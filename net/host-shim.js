// Standalone stand-in for the Claude page runtime (window.claude).
//
// The game talks to the network only through claude.use('room'): presence(patch) to publish its own state,
// onPeers(fn) to hear everyone else's, join(name) for private rooms. This file gives it the same interface
// over direct WebRTC connections between players. Players find each other through public Nostr relays
// (via Trystero), so there is no server of our own to run.
//
// Reliability, without a server:
//   - matchmaking uses 8 relays at once, so a few being down changes nothing;
//   - the scale() plugin routes through other players when two players can't connect directly
//     (strict home or mobile networks), so one blocked pair doesn't split the room;
//   - the relay and peer health is watched: the game shows "connecting" when no relay is reachable
//     and nobody is connected, and each player's ping and route are passed on for the players list.
//
// It also answers claude.use('downloads') with a real save dialog in the desktop app, and returns null for
// everything else (db, user, permissions), which the game already handles: saves stay on this device.
import {joinRoom, scale, getRelaySockets} from 'trystero';

// Bump PROTOCOL whenever a game update changes what players send each other. Players on different protocol
// numbers land in different rooms, so an old copy never misreads a new one.
const PROTOCOL = 3;
const APP_ID = 'wreckworks-p2p-v' + PROTOCOL;
const RELAYS = 8;                 // how many matchmaking relays to use at once (of Trystero's public list)
const MAX_USERS = 16;             // a full mesh gets heavy past this; the game is best at 8 or fewer
const MAX_MSG = 64 * 1024;        // the game keeps presence under ~4 KB; anything far bigger is not from a real copy
// Leaving is normally seen at once (the connection closes). This only catches a peer whose connection hangs
// without closing. It is long because a browser tab in the background may run its timers only once a minute,
// and a player who switched tabs for a moment must not be dropped; the heartbeat keeps a quiet tab alive.
const STALE_MS = 180000;
const HEARTBEAT_MS = 10000;
const HEALTH_MS = 3000;           // how often to measure ping and relay health
const NOTIFY_MS = 16;             // coalesce bursts of incoming updates into one onPeers call per frame

const isObj = x => !!x && typeof x === 'object' && !Array.isArray(x);

// presence(patch) merges into the last value; a key set to null is removed (the game relies on this)
function merge(base, patch) {
  const out = Object.assign({}, base);
  for (const k of Object.keys(patch || {})) { if (patch[k] === null) delete out[k]; else out[k] = patch[k]; }
  return out;
}

function openRelays() {
  let open = 0, total = 0;
  try { for (const ws of Object.values(getRelaySockets())) { total++; if (ws && ws.readyState === 1) open++; } } catch (e) {}
  return {open, total};
}

function makeChannel(roomId) {
  const room = joinRoom({appId: APP_ID, maxUsers: MAX_USERS, relayConfig: {redundancy: RELAYS}, use: [scale()]}, roomId);
  const pres = room.makeAction('pres');
  const peers = new Map();          // peerId -> {presence, at, ping, direct}
  const peerSubs = new Set(), connSubs = new Set();
  // Updates go to each player on their own, and nobody gets a new one while several are still on their way to them: on a slow
  // connection they would only queue up, and everyone would be seen further and further in the past. The newest waits instead.
  // Copies of the game from before this don't answer (got), and are sent everything as before.
  const got = room.makeAction('got'), out = new Map();   // peerId -> {seq, ack, answers, wait, at}
  const lane = id => { let o = out.get(id); if (!o) out.set(id, o = {seq: 0, ack: 0, answers: false, wait: false, at: 0}); return o; };
  function post(id) {
    const o = lane(id), now = Date.now(); if (left) return;
    const p = peers.get(id), most = Math.min(12, 3 + Math.ceil((p && p.ping || 0) / 50));
    if (o.answers && o.seq - o.ack >= most && now - o.at < 2000) { o.wait = true; return; }
    o.wait = false; o.seq++; o.at = now; pres.send(JSON.stringify(Object.assign({}, mine, {_q: o.seq})), {target: id}).catch(() => {});
  }
  got.onMessage((n, ctx) => { const o = ctx && out.get(ctx.peerId); if (!o || typeof n !== 'number' || !(n <= o.seq)) return; o.answers = true; if (n > o.ack) o.ack = n; if (o.wait) post(ctx.peerId); });
  let mine = {}, selfId = '', connected = false, left = false, notifyT = 0, lastSent = 0, full = false;

  room.getSelf().then(s => { selfId = s.peerId; notify(); }).catch(() => {});
  room.onError(e => { if (e && e.code === 'room-full') full = true; });

  function setConnected(c) {
    if (c === connected || left) return;
    connected = c;
    for (const f of connSubs) try { f(c); } catch (e) {}
  }
  function snapshot() {
    const list = [{peer: selfId || 'me', sameTab: true, presence: mine, guest: false}];
    for (const [id, p] of peers) list.push({peer: id, sameTab: false, presence: p.presence, guest: false, ping: p.ping, direct: p.direct});
    return {peers: list};
  }
  function notify() {
    if (notifyT || left) return;
    notifyT = setTimeout(() => { notifyT = 0; const s = snapshot(); for (const f of peerSubs) try { f(s); } catch (e) {} }, NOTIFY_MS);
  }

  pres.onMessage((data, ctx) => {
    if (left || !ctx || typeof ctx.peerId !== 'string') return;
    let obj = data;
    if (typeof data === 'string') {
      if (data.length > MAX_MSG) return;
      try { obj = JSON.parse(data); } catch (e) { return; }
    }
    if (!isObj(obj)) return;
    if (typeof obj._q === 'number') got.send(obj._q, {target: ctx.peerId}).catch(() => {});
    delete obj._q;
    const id = ctx.peerId.slice(0, 80), old = peers.get(id);
    peers.set(id, {presence: obj, at: Date.now(), ping: old ? old.ping : undefined, direct: old ? old.direct : undefined});
    notify();
  });
  room.onPeerJoin(ctx => {
    // a newcomer gets my current state straight away instead of waiting for my next update
    out.delete(ctx.peerId); lane(ctx.peerId); if (Object.keys(mine).length) post(ctx.peerId);
    setConnected(true);
  });
  room.onPeerLeave(ctx => { out.delete(ctx.peerId); if (peers.delete(ctx.peerId)) notify(); });

  // health: relay reachability, each player's ping and whether we reach them directly or through someone
  const health = setInterval(async () => {
    if (left) return;
    const now = Date.now(); let changed = false;
    for (const [id, p] of peers) if (now - p.at > STALE_MS) { peers.delete(id); changed = true; }
    if (now - lastSent > HEARTBEAT_MS && Object.keys(mine).length) { lastSent = now; for (const id of out.keys()) post(id); }
    let info = {};
    try { info = room.getPeers() || {}; } catch (e) {}
    for (const [id, p] of peers) {
      const d = info[id] ? !!info[id].direct : undefined;
      if (d !== p.direct) { p.direct = d; changed = true; }
      room.ping(id).then(ms => { const q = peers.get(id); if (q && typeof ms === 'number' && isFinite(ms)) { const r = Math.round(ms); if (r !== q.ping) { q.ping = r; notify(); } } }).catch(() => {});
    }
    if (changed) notify();
    setConnected(openRelays().open > 0 || peers.size > 0);
  }, HEALTH_MS);
  // first health check soon after start, so "Online" shows as soon as a relay answers
  setTimeout(() => setConnected(openRelays().open > 0 || peers.size > 0), 1200);

  return {
    connected: () => connected && !left,
    peers: () => snapshot().peers,
    full: () => full,
    presence(patch) {
      if (left) return Promise.resolve();
      mine = merge(mine, patch);
      const msg = JSON.stringify(mine);
      if (msg.length > MAX_MSG) return Promise.resolve();
      notify(); lastSent = Date.now();
      for (const id of out.keys()) post(id);
      return Promise.resolve();
    },
    onPeers(fn) { peerSubs.add(fn); notify(); return () => peerSubs.delete(fn); },
    onConnection(fn) { connSubs.add(fn); if (connected) setTimeout(() => fn(true), 0); return () => connSubs.delete(fn); },
    // the game uses presence only; emit/on are here so the interface is complete
    emit() { return Promise.resolve(); },
    on() { return () => {}; },
    async leave() {
      if (left) return; left = true; connected = false; clearInterval(health); clearTimeout(notifyT);
      peers.clear(); peerSubs.clear(); connSubs.clear();
      await room.leave().catch(() => {});
    },
  };
}

function makeRoomApi() {
  const lobby = makeChannel('lobby');
  const rooms = new Map();
  return Object.assign({}, lobby, {
    async join(name) {
      name = String(name || '').slice(0, 64);
      const old = rooms.get(name); if (old) return old;
      const ch = makeChannel('room:' + name);
      const leave = ch.leave;
      ch.leave = async () => { rooms.delete(name); await leave(); };
      rooms.set(name, ch);
      return ch;
    },
  });
}

// downloads: the desktop app's preload offers a native save dialog; in a plain browser, fall back to a blob link
const downloads = {
  async save({filename, data, mimeType}) {
    const host = window.wreckworksHost;
    if (host && typeof host.saveFile === 'function') {
      const r = await host.saveFile(String(filename || 'download.txt'), typeof data === 'string' ? data : String(data));
      if (r === 'cancelled') { const e = new Error('cancelled'); e.code = 'cancelled'; throw e; }
      return;
    }
    const url = URL.createObjectURL(new Blob([data], {type: mimeType || 'application/octet-stream'}));
    const a = document.createElement('a'); a.href = url; a.download = filename || 'download.txt';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  },
};

if (!window.claude) {
  let roomApi = null;
  window.wreckworksNet = {relays: openRelays, protocol: PROTOCOL};
  window.claude = Object.freeze({
    use(name) {
      if (name === 'room') { if (!roomApi) roomApi = makeRoomApi(); return Promise.resolve(roomApi); }
      if (name === 'downloads') return Promise.resolve(downloads);
      return Promise.resolve(null);
    },
  });
}
