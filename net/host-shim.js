// Standalone stand-in for the Claude page runtime (window.claude).
//
// The game talks to the network only through claude.use('room'): presence(patch) to publish its own state,
// onPeers(fn) to hear everyone else's, join(name) for private rooms. This file gives it the same interface
// over direct WebRTC connections between players. Players find each other through public Nostr relays
// (via Trystero), so there is no server of our own to run.
//
// It also answers claude.use('downloads') with a real save dialog in the desktop app, and returns null for
// everything else (db, user, permissions), which the game already handles: saves stay on this device.
import {joinRoom} from 'trystero';

// Bump PROTOCOL whenever a game update changes what players send each other. Players on different protocol
// numbers land in different rooms, so an old copy never misreads a new one.
const PROTOCOL = 1;
const APP_ID = 'wreckworks-p2p-v' + PROTOCOL;
const MAX_MSG = 64 * 1024;        // the game keeps presence under ~4 KB; anything far bigger is not from a real copy
// Leaving is normally seen at once (the connection closes). This only catches a peer whose connection hangs
// without closing. It is long because a browser tab in the background may run its timers only once a minute,
// and a player who switched tabs for a moment must not be dropped; the heartbeat keeps a quiet tab alive.
const STALE_MS = 180000;
const HEARTBEAT_MS = 10000;
const NOTIFY_MS = 16;             // coalesce bursts of incoming updates into one onPeers call per frame

const isObj = x => !!x && typeof x === 'object' && !Array.isArray(x);

// presence(patch) merges into the last value; a key set to null is removed (the game relies on this)
function merge(base, patch) {
  const out = Object.assign({}, base);
  for (const k of Object.keys(patch || {})) { if (patch[k] === null) delete out[k]; else out[k] = patch[k]; }
  return out;
}

function makeChannel(roomId) {
  const room = joinRoom({appId: APP_ID}, roomId);
  const pres = room.makeAction('pres');
  const peers = new Map();          // peerId -> {presence, at}
  const peerSubs = new Set(), connSubs = new Set();
  let mine = {}, selfId = '', connected = false, left = false, notifyT = 0, lastSent = 0;

  room.getSelf().then(s => { selfId = s.peerId; notify(); }).catch(() => {});
  Promise.resolve(room.ready).then(() => { if (!left) { connected = true; for (const f of connSubs) try { f(true); } catch (e) {} } }).catch(() => {});

  function snapshot() {
    const list = [{peer: selfId || 'me', sameTab: true, presence: mine, guest: false}];
    for (const [id, p] of peers) list.push({peer: id, sameTab: false, presence: p.presence, guest: false});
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
    peers.set(ctx.peerId.slice(0, 80), {presence: obj, at: Date.now()});
    notify();
  });
  room.onPeerJoin(ctx => {
    // a newcomer gets my current state straight away instead of waiting for my next update
    if (Object.keys(mine).length) pres.send(JSON.stringify(mine), {target: ctx.peerId}).catch(() => {});
  });
  room.onPeerLeave(ctx => { if (peers.delete(ctx.peerId)) notify(); });
  const sweep = setInterval(() => {
    const now = Date.now(); let gone = false;
    for (const [id, p] of peers) if (now - p.at > STALE_MS) { peers.delete(id); gone = true; }
    if (gone) notify();
    if (now - lastSent > HEARTBEAT_MS && Object.keys(mine).length) { lastSent = now; pres.send(JSON.stringify(mine)).catch(() => {}); }
  }, 5000);

  return {
    connected: () => connected && !left,
    peers: () => snapshot().peers,
    presence(patch) {
      if (left) return Promise.resolve();
      mine = merge(mine, patch);
      const msg = JSON.stringify(mine);
      if (msg.length > MAX_MSG) return Promise.resolve();
      notify(); lastSent = Date.now();
      return pres.send(msg).catch(() => {});
    },
    onPeers(fn) { peerSubs.add(fn); notify(); return () => peerSubs.delete(fn); },
    onConnection(fn) { connSubs.add(fn); if (connected) setTimeout(() => fn(true), 0); return () => connSubs.delete(fn); },
    // the game uses presence only; emit/on are here so the interface is complete
    emit() { return Promise.resolve(); },
    on() { return () => {}; },
    async leave() {
      if (left) return; left = true; connected = false; clearInterval(sweep); clearTimeout(notifyT);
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
  window.claude = Object.freeze({
    use(name) {
      if (name === 'room') { if (!roomApi) roomApi = makeRoomApi(); return Promise.resolve(roomApi); }
      if (name === 'downloads') return Promise.resolve(downloads);
      return Promise.resolve(null);
    },
  });
}
