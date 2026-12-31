import { onLogout, signedIn, signIn, signOut } from './api.js';
import { $, act, btn, h, icon, size, spent, toast, wallet, put } from './ui.js';
import { active, boot, keyHelp, listen, S, sync } from './store.js';
import { makePage } from './make.js';
import { quickPage } from './quick.js';
import { libraryPage } from './library.js';
import { savedPage, settingsPage } from './saved.js';

const PAGES = { make: ['Make', 'make', makePage], quick: ['Prompt', 'bolt', quickPage], library: ['Library', 'library', libraryPage], saved: ['Saved', 'heart', savedPage], settings: ['Settings', 'gear', settingsPage] };
const app = $('#app'); let page = null, stop = null;

function login() {
  stop?.(); stop = null; page = null; S.ready = false; for (const d of document.querySelectorAll('dialog')) d.close();
  const email = h('input', { type: 'email', name: 'email', autocomplete: 'username', required: true, inputmode: 'email', 'aria-label': 'Email', placeholder: 'Email' }), pass = h('input', { type: 'password', name: 'password', autocomplete: 'current-password', required: true, 'aria-label': 'Password', placeholder: 'Password' });
  const msg = h('p', { class: 'bad', role: 'alert' }), go = h('button', { class: 'btn main big', type: 'submit' }, 'Sign in');
  put(app, h('main', { class: 'login' }, h('img', { src: 'assets/star.svg', alt: '', width: 72, height: 72, class: 'login-star' }), h('h1', {}, 'Presela Studio'), h('p', { class: 'lead' }, 'Video ads that look real.'),
    h('form', { onsubmit: (e) => { e.preventDefault(); msg.textContent = ''; act(go, async () => { try { await signIn(email.value.trim(), pass.value); pass.value = ''; await start(); } catch (x) { if (signedIn()) await signOut(); msg.textContent = x.message; } }); } }, email, pass, msg, go)));
  email.focus();
}
function shell() {
  const nav = (cls) => h('nav', { class: cls, 'aria-label': 'Main' }, Object.entries(PAGES).map(([k, [t, i]]) => h('a', { href: '#' + k, data: { page: k } }, h('span', { class: 'nav-i' }, icon(i, 22), k === 'library' && h('b', { class: 'dot', hidden: true })), h('span', {}, t))));
  const bal = h('button', { class: 'pill', type: 'button', onclick: () => S.key_ready ? open('https://vidlab.ai/credits', '_blank', 'noopener') : keyHelp() }), today = h('a', { class: 'pill quiet', href: '#settings' }), room = h('a', { class: 'pill quiet', href: '#library' });
  put(app, h('div', { class: 'shell' }, h('aside', { class: 'rail' }, h('a', { class: 'logo', href: '#make', 'aria-label': 'Presela Studio' }, h('img', { src: 'assets/star.svg', alt: '', width: 34, height: 34 })), nav('side')),
    h('header', { class: 'top' }, h('a', { class: 'logo small', href: '#make', 'aria-label': 'Presela Studio' }, h('img', { src: 'assets/star.svg', alt: '', width: 28, height: 28 })), h('h1', { id: 'title' }), h('div', { class: 'meters' }, room, today, bal)),
    h('main', { id: 'page', tabindex: '-1' }), nav('bottom')));
  const paint = () => {
    const pct = S.storage_used / S.storage_cap; bal.className = 'pill ' + (S.key_ready ? S.balance && S.balance.available < 1 ? 'warn' : '' : 'main'); put(bal, icon('money', 16), h('span', {}, S.key_ready ? S.balance ? wallet(S.balance.available) : '...' : 'Add key')); bal.setAttribute('aria-label', S.key_ready ? 'VidLab balance. Tap to add money.' : 'Add your VidLab key');
    put(today, h('span', {}, `Today ${spent(S.spent_today)} of ${spent(S.daily_limit)}`)); room.className = 'pill quiet ' + (pct > .8 ? 'warn show' : ''); put(room, icon('disk', 16), h('span', {}, pct > .8 ? `${Math.round(pct * 100)}% full` : `${size(S.storage_used)} used`));
    for (const d of document.querySelectorAll('.dot')) d.hidden = !active().length;
  };
  listen(paint); paint();
}
export function go() {
  if (!S.ready) return; const [k, ...rest] = location.hash.slice(1).split('/'), key = PAGES[k] ? k : k === 'edit' ? 'edit' : 'make';
  stop?.(); stop = null; page = key; for (const a of document.querySelectorAll('nav a')) a.toggleAttribute('data-on', a.dataset.page === (key === 'edit' ? 'library' : key)), a.dataset.page === key ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current');
  $('#title').textContent = key === 'edit' ? 'Edit' : { make: 'Make a video ad', quick: 'Just type a prompt' }[key] || PAGES[key][0]; const el = $('#page'); put(el); el.className = 'page p-' + key; scrollTo(0, 0);
  const off = []; const ctx = { el, listen: (f) => off.push(listen(f)), rest }; stop = () => { off.forEach((f) => f()); ctx.leave?.(); };
  if (key === 'edit') import('./editor.js').then((m) => page === 'edit' && m.editorPage(ctx)).catch(() => toast('The editor didn\'t load. Refresh and try again.', 'bad')); else PAGES[key][2](ctx);
}
async function start() { await boot(); shell(); go(); if (active().length) sync().catch(() => {}); }
export const logout = async () => { await signOut(); login(); };
onLogout.fn = login; addEventListener('hashchange', go); addEventListener('studio-logout', logout);
if (signedIn()) start().catch((e) => { if (!signedIn()) return login(); put(app, h('main', { class: 'login' }, h('img', { src: 'assets/star.svg', alt: '', width: 56, height: 56 }), h('h1', {}, 'Can\'t open right now'), h('p', { class: 'lead' }, e.message), btn('Try again', () => location.reload(), { kind: 'main' }), btn('Sign out', logout, { kind: 'ghost' }))); }); else login();
