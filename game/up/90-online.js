// Upgrades: invite links (a link that opens the game straight into your room) and quick-chat buttons for phones.
const W = window.__ww, Net = W.Net, $ = id => document.getElementById(id);
const css = document.createElement('style');
css.textContent = `#upQuick { display: flex; flex-wrap: wrap; gap: 5px; margin-top: 6px; } #upQuick button { font-size: 12px; padding: 4px 9px; border-radius: 999px; border: 1px solid var(--line); background: var(--panel2); }
#upInvite { width: 100%; margin-top: 6px; }`;
document.head.appendChild(css);
// where the game lives on the web: this page if it's a web page, else the published one (the desktop app's address isn't a link)
const HOME = 'https://georgeynasser-design.github.io/wreckworks/';
const base = () => /^https?:$/.test(location.protocol) && !/^(localhost|127\.)/.test(location.hostname) ? location.origin + location.pathname : HOME;
const words = ['red', 'blue', 'iron', 'rusty', 'turbo', 'wild', 'lucky', 'stormy', 'sneaky', 'mighty'], things = ['crew', 'wreck', 'garage', 'derby', 'fleet', 'gang', 'pit', 'yard'];
async function copy(t) {
  try { await navigator.clipboard.writeText(t); return true; } catch (e) {}
  try { const ta = document.createElement('textarea'); ta.value = t; document.body.appendChild(ta); ta.select(); const ok = document.execCommand('copy'); ta.remove(); return ok; } catch (e) { return false; }
}
(function invite() {
  const join = $('nJoin'); if (!join || !Net.join) return;
  const b = document.createElement('button'); b.className = 'btn'; b.id = 'upInvite'; b.textContent = 'Copy invite link';
  b.title = 'A link that opens Wreckworks straight into your room: send it to friends';
  join.closest('.row').after(b);
  b.onclick = async () => {
    let r = Net.roomName;
    if (!r) {   // in the lobby: make a room first, so the link has somewhere to go
      r = words[Math.random() * words.length | 0] + '-' + things[Math.random() * things.length | 0] + '-' + (10 + Math.random() * 90 | 0);
      await Net.join(r);
    }
    const link = base() + '?room=' + encodeURIComponent(Net.roomName || r);
    UP.toast(await copy(link) ? 'Invite link copied. Send it to a friend: it opens the game in your room.' : 'Copy this link: ' + link);
  };
})();
(function quick() {
  const say = $('nSay'), send = $('nSend'); if (!say || !send) return;
  const row = document.createElement('div'); row.id = 'upQuick';
  for (const t of ['👋 Hi!', 'GG', 'Nice one!', 'Race me?', 'Derby?', 'Follow me', 'Wait for me', 'Haha', 'Oops']) {
    const b = document.createElement('button'); b.textContent = t; b.onclick = () => { say.value = t; send.click(); }; row.appendChild(b);
  }
  send.closest('.row').after(row);
})();
// opened from an invite link: join that room once the connection is up
(function fromLink() {
  const m = location.search.match(/[?&]room=([^&#]+)/); if (!m || !Net.join) return;
  let name = ''; try { name = decodeURIComponent(m[1]); } catch (e) { return; }
  name = name.toLowerCase().replace(/[^a-z0-9_.-]/g, '').slice(0, 40); if (!name) return;
  let tries = 0;
  const go = () => {
    if (Net.roomName === name) return;
    if (Net.status === 'online' || Net.status === 'connecting' && tries > 4) { Net.join(name); setTimeout(() => { if (Net.roomName !== name && tries < 12) go(); }, 3000); tries++; return; }
    if (Net.status === 'unavailable' || ++tries > 20) return;
    setTimeout(go, 1000);
  };
  setTimeout(go, 1500);
  // keep the address tidy, so a reload doesn't rejoin after leaving
  try { history.replaceState(null, '', location.pathname + location.hash); } catch (e) {}
})();
