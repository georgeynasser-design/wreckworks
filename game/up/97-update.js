// Upgrades: "a new version is out". The page asks the site which version is current once a minute and whenever you come back
// to the tab; if it isn't the one you're playing, a card in the middle of the screen says so and offers to reload. "Later" puts it
// off for two minutes. The desktop app has its own updater, and a page that wasn't built for the site has nothing to compare.
const meta = document.querySelector('meta[name=wreckworks-version]'), mine = meta && meta.content, EVERY = 60e3, AGAIN = 120e3;
let el = null, next = 0, busy = false, seen = null;
const cur = p => String(p || '').split('+')[0];
function card(m) {
  if (!el) {
    const css = document.createElement('style');
    css.textContent = `#upNew { position: fixed; inset: 0; z-index: 90; display: grid; place-items: center; background: rgba(5,8,11,.55); padding: 14px; box-sizing: border-box; } #upNew[hidden] { display: none; }
#upNew > div { width: min(440px, 100%); box-sizing: border-box; padding: 22px 24px 20px; background: #12171c; border: 1px solid var(--line); border-top: 5px solid var(--amber); border-radius: 6px; box-shadow: 0 18px 60px rgba(0,0,0,.6); color: #eaf2f6; text-align: left; }
#upNew h2 { margin: 0 0 8px; font: 700 26px/1.1 var(--f-disp, var(--f-mono)); color: var(--amber); } #upNew p { margin: 0 0 16px; font: 500 14px/1.5 var(--f-mono); } #upNew .row { display: flex; gap: 10px; flex-wrap: wrap; }`;
    document.head.appendChild(css); el = document.createElement('div'); el.id = 'upNew'; el.hidden = true; el.setAttribute('role', 'alertdialog'); el.setAttribute('aria-label', 'Update available');
    el.innerHTML = '<div><h2>New update is out!</h2><p></p><div class="row"><button class="btn go" type="button">Reload now</button><button class="btn" type="button">Later</button></div></div>';
    const [now, later] = el.querySelectorAll('button');
    now.onclick = () => { try { if (window.__ww && __ww.changed && __ww.app.mode === 'build') __ww.changed(); } catch (e) {} const u = new URL(location.href); u.searchParams.set('v', seen || Date.now()); location.replace(u); };   // a fresh address, so an old copy kept by the browser isn't used
    later.onclick = () => { el.hidden = true; next = Date.now() + AGAIN; }; document.body.appendChild(el);
  }
  seen = m.build; el.querySelector('p').textContent = `Wreckworks ${cur(m.page)} is ready and you're on ${cur(mine)}. Reload to get it. Your build is saved, and you may not see your friends online until you do.`;
  if (el.hidden) { el.hidden = false; if (document.exitPointerLock && document.pointerLockElement) document.exitPointerLock(); }
}
async function look() {
  if (busy || Date.now() < next || (el && !el.hidden)) return; busy = true;
  try { const r = await fetch('version.json?t=' + Date.now(), {cache: 'no-store'}); if (r.ok) { const m = await r.json(); if (m && m.page && m.page !== mine) card(m); } } catch (e) { /* offline: ask again later */ }
  busy = false;
}
if (mine && /^https?:$/.test(location.protocol) && !window.wreckworksHost) { setInterval(look, EVERY); setTimeout(look, 8000); document.addEventListener('visibilitychange', () => { if (!document.hidden) look(); }); }
UP.update = {look, card};
