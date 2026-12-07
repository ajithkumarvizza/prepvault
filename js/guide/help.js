// Contextual help: a small "?" button next to the heading of every page whose route declares
// `help: '<section>[/<part>]'`. It opens a short help dialog without leaving the page; the full
// guide section is one click away. Guide content is loaded only when the button is used.
import { icons, modal } from '../ui.js';
import { esc } from '../utils.js';
import { navigate } from '../router.js';

export function addHelpChip(view, route) {
  if (!route?.help || route.bare || view.querySelector('.help-chip')) return;
  const h1 = view.querySelector('.page-head h1') || view.querySelector('h1');
  if (!h1) return;
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'help-chip';
  btn.title = 'Help for this page';
  btn.setAttribute('aria-label', `Help: how to use ${route.title}`);
  btn.innerHTML = '<i data-lucide="help-circle"></i>';
  h1.appendChild(btn);
  icons(btn);
  btn.addEventListener('click', () => openHelp(route.help));
}

export async function openHelp(key) {
  const [{ quickHelp }, { block }] = await Promise.all([import('./content.js'), import('./render.js')]);
  const h = quickHelp(key);
  if (!h) { navigate('/guide'); return; }
  const { chapter: c, part } = h;
  const target = `/guide/${c.id}${part && part !== c.parts[0] ? `?part=${encodeURIComponent(part.id)}` : ''}`;
  const body = `<p class="muted" style="margin-top:0">${esc(c.summary)}</p>
    <h3 class="g-help__part">${esc(part.title)}</h3>
    <div class="g-part__body g-help__body">${part.blocks.map(b => String(block(b))).join('')}</div>`;
  const v = await modal({
    title: `Help: ${c.title}`, iconName: 'life-buoy', wide: true, body,
    actions: [{ label: 'Close', value: null }, { label: 'Open the full guide section', value: 'open', kind: 'primary' }],
    onMount: wrap => {
      wrap.classList.add('g-help');
      // links inside the help text navigate; close the dialog so it does not linger over the new page
      wrap.addEventListener('click', e => { if (e.target.closest('.modal__body a[href^="#"]')) wrap.querySelector('[data-close]')?.click(); });
    },
  });
  if (v === 'open') navigate(target);
}
