// The little that code in game/up shares: the message at the bottom of the screen.
UP.toast = t => { const el = document.getElementById('toast'); if (!el) return; el.textContent = t; el.classList.remove('off'); clearTimeout(UP.toastT); UP.toastT = setTimeout(() => el.classList.add('off'), 2400); };
// A paragraph for the settings panel, next to the one about getting out and walking.
UP.help = (t, html) => { const at = [...document.querySelectorAll('p.note')].find(p => p.textContent.startsWith('On foot')); if (!at) return; const p = document.createElement('p'); p.className = 'note'; p.innerHTML = (Array.isArray(html) ? html.join(' ') : html).replace(/<\/?p>/g, ' '); at.after(p); };
