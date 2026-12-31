import { call } from './api.js';
import { ask, btn, fileName, h, icon, money, select, sheet, size, toast, put } from './ui.js';
import { ACTIVE, changed, file, listen, pay, product, S, setMeters, sync } from './store.js';
import { loadPlan, nameIt, thumb } from './make.js';

export const outFile = (j) => S.files.find((f) => f.job_id === j.id && ['result', 'voice'].includes(f.role));
const EXT = { 'video/mp4': 'mp4', 'video/quicktime': 'mov', 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'audio/mpeg': 'mp3', 'audio/wav': 'wav', 'audio/mp4': 'm4a', 'audio/ogg': 'ogg' };
const STEP = { reserved: 'Getting ready', submitting: 'Sending to VidLab', queued: 'Waiting in line', running: 'Making it', saving: 'Saving to your library' };
const ago = (t) => { const m = Math.round((Date.now() - Date.parse(t)) / 60000); return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : m < 1440 ? Math.round(m / 60) + 'h ago' : new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }); };

export const aiReminder = () => sheet({ title: 'Turn on the AI label', body: h('div', {}, h('p', { class: 'lead' }, 'This ad was made with AI, so turn on the label when you post it.'), h('ul', { class: 'facts' }, h('li', {}, h('b', {}, 'TikTok: '), 'More options, then "AI-generated content".'), h('li', {}, h('b', {}, 'Reels and Facebook: '), 'turn on the AI label before you share.'), h('li', {}, h('b', {}, 'Ads: '), 'use the AI label or disclosure setting when you add the video.'))), actions: [{ label: 'Got it', kind: 'main' }] });
export async function download(f, title) {
  toast('Getting your file...'); let r; try { r = await fetch(f.url); if (!r.ok) throw 0; } catch { throw new Error('Couldn\'t get the file. Refresh the page and try again.'); }
  const url = URL.createObjectURL(await r.blob()), a = h('a', { href: url, download: fileName(title || f.name.replace(/\.\w+$/, '')) + '.' + (EXT[f.mime_type] || 'mp4') }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 60000);
  if (f.kind === 'video') await aiReminder();
}
export async function tryAgain(j) { return pay({ retry_of: j.id, what: `Try "${j.title || 'this one'}" again.` }); }
export async function again(j) { if (j.kind === 'video' && j.spec.plan?.draft) { loadPlan(j.spec.plan, { product_id: j.product_id && product(j.product_id) ? j.product_id : null, custom: null }); location.hash = '#make'; } else { sessionStorage.setItem('presela-again', JSON.stringify(j.spec)); location.hash = '#quick/' + { video: 'video', image: 'image', voice: 'voice' }[j.kind]; } }

export function jobCard(j, small) {
  if (ACTIVE.includes(j.status)) {
    const label = h('span', {}), bar = h('i', {}), box = h('article', { class: 'card job', data: { id: j.id } }, h('div', { class: 'row' }, h('b', { class: 'grow' }, j.title || 'New ' + j.kind), h('small', {}, money(j.quoted_usd))), h('div', { class: 'bar', role: 'progressbar', 'aria-label': 'Progress' }, bar), h('div', { class: 'row' }, label, h('small', { class: 'hint' }, 'You can close this page.')));
    const real = Number(j.progress), has = j.status === 'running' && j.progress !== null && Number.isFinite(real), secs = j.estimated_seconds || 120, t0 = Date.parse(j.created_at);
    const paint = () => { const s = (Date.now() - t0) / 1000, pct = j.status === 'saving' ? 98 : has ? Math.max(4, real) : Math.min(90, 3 + 87 * (1 - Math.exp(-s / secs * 1.6))); bar.style.width = pct + '%'; bar.parentNode?.setAttribute('aria-valuenow', Math.round(pct)); label.textContent = (j.error_message && j.status !== 'reserved' ? j.error_message : STEP[j.status]) + (has ? ` ${Math.round(real)}%` : j.status === 'saving' ? '' : `, ${s < 60 ? Math.round(s) + 's' : Math.floor(s / 60) + 'm ' + Math.round(s % 60) + 's'}${s > secs * 2 ? '. Taking longer than normal, but still going' : ''}`); if (!box.isConnected && box.dataset.on) clearInterval(iv); if (box.isConnected) box.dataset.on = 1; }; const iv = setInterval(paint, 1000); paint(); return box;
  }
  if (['failed', 'unknown', 'save_failed'].includes(j.status)) return h('article', { class: 'card job fail', data: { id: j.id } }, h('b', {}, j.title || 'This one'), h('p', {}, icon('warn', 16), h('span', {}, j.error_message || 'It didn\'t work.')), h('small', {}, j.status === 'failed' ? 'You were not charged.' : ''), h('div', { class: 'row' }, j.status === 'failed' && !S.jobs.some((x) => x.parent_id === j.id) ? btn('Try again, ' + money(j.quoted_usd), () => tryAgain(j), { kind: 'main', ico: 'again' }) : null, j.status === 'save_failed' ? btn('Save again, free', async () => { await call('save_again', { id: j.id }, 120_000); await sync(); }, { kind: 'main', ico: 'again' }) : null, btn('Change it', () => again(j), { ico: 'edit' }), small ? null : btn('', () => remove(j), { kind: 'ghost', ico: 'trash', title: 'Delete' })));
  return tile({ id: j.id, job: j, f: outFile(j), title: j.title || 'Untitled', kind: j.kind, fav: j.favorite, at: j.created_at, product_id: j.product_id });
}
async function remove(j) { if (!await ask('Delete this?', 'The file is gone for good. You can\'t get it back.', 'Delete it', 'danger')) return false; setMeters(await call('remove_job', { id: j.id, confirm: true })); S.jobs = S.jobs.filter((x) => x.id !== j.id); S.files = S.files.filter((f) => f.job_id !== j.id); changed('jobs'); toast('Deleted.'); }
function tile(x) {
  const v = x.f?.kind === 'video' ? h('video', { src: x.f.url + '#t=0.1', muted: true, playsinline: true, loop: true, preload: 'metadata' }) : x.f?.kind === 'image' ? h('img', { src: x.f.url, alt: '', loading: 'lazy' }) : h('span', { class: 'none' }, icon(x.kind === 'voice' ? 'mic' : 'film', 34));
  const b = h('button', { type: 'button', class: 'tile', data: { id: x.id }, 'aria-label': 'Open ' + x.title, onclick: () => view(x) }, h('span', { class: 'tile-m' }, v, x.f?.kind === 'video' && h('span', { class: 'tile-p' }, icon('play', 20)), x.done && h('em', {}, 'Finished ad'), x.fav && h('span', { class: 'tile-f' }, icon('heart', 16))), h('b', {}, x.title), h('small', {}, [x.job && x.job.charged_usd !== null ? money(x.job.charged_usd) : '', ago(x.at)].filter(Boolean).join(', ')));
  if (v.tagName === 'VIDEO' && matchMedia('(hover:hover)').matches) { b.addEventListener('pointerenter', () => v.play().catch(() => {})); b.addEventListener('pointerleave', () => v.pause()); } return b;
}
export async function view(x) {
  const { job: j, f } = x; let next = null;
  const fav = btn(x.fav ? 'Favorite' : 'Add to favorites', async (b) => { x.fav = !x.fav; if (j) { await call('update_job', { id: j.id, favorite: x.fav }); j.favorite = x.fav; } else { await call('favorite_file', { id: f.id, favorite: x.fav }); f.favorite = x.fav; } b.toggleAttribute('data-on', x.fav); b.lastChild.textContent = x.fav ? 'Favorite' : 'Add to favorites'; changed('jobs'); }, { ico: 'heart' }); fav.toggleAttribute('data-on', !!x.fav);
  await sheet({ title: x.title, wide: true, cls: 'viewer', body: (close) => {
    const go = (fn) => () => { next = fn; close(); };
    return h('div', { class: 'view' }, h('div', { class: 'view-m' }, f?.kind === 'video' ? h('video', { src: f.url, controls: true, playsinline: true, autoplay: true, loop: true }) : f?.kind === 'image' ? h('img', { src: f.url, alt: x.title }) : f ? h('audio', { src: f.url, controls: true }) : h('p', {}, 'The file is still loading. Close this and try again.')),
      h('div', { class: 'view-a' }, f?.kind === 'video' && !x.done ? btn('Add words, price and export', go(() => { location.hash = '#edit/' + f.id; }), { kind: 'main', ico: 'cut' }) : null, f ? btn('Download', () => download(f, x.title), { kind: x.done ? 'main' : 'soft', ico: 'down' }) : null, j ? btn('Make another like this', go(() => again(j)), { ico: 'again' }) : null, fav,
        j ? btn('Rename', async () => { const n = await nameIt('Rename', j.title); if (n) { await call('update_job', { id: j.id, title: n }); j.title = n; changed('jobs'); close(); } }, { ico: 'edit' }) : null,
        j ? field2('Folder', select([['', 'No folder'], ...S.products.map((p) => [p.id, p.short_name])], j.product_id || '', async (v) => { try { await call('update_job', { id: j.id, product_id: v || null }); j.product_id = v || null; changed('jobs'); } catch (e) { toast(e.message, 'bad'); } })) : null,
        j ? h('details', {}, h('summary', {}, 'See the prompt'), h('pre', {}, j.spec.prompt || j.spec.text || ''), btn('Copy it', async () => { await navigator.clipboard.writeText(j.spec.prompt || j.spec.text || ''); toast('Copied.', 'good'); }, { ico: 'copy' })) : null,
        h('p', { class: 'hint' }, [j?.model_name, j?.spec.settings?.resolution, f && size(f.size_bytes), j?.charged_usd !== null && j ? 'cost ' + money(j.charged_usd) : ''].filter(Boolean).join(', ')),
        btn('Delete', go(async () => { if (j) return remove(j); if (!await ask('Delete this?', 'The file is gone for good. You can\'t get it back.', 'Delete it', 'danger')) return; setMeters(await call('delete_file', { id: f.id, confirm: true })); S.files = S.files.filter((y) => y.id !== f.id); changed('jobs'); toast('Deleted.'); }), { kind: 'ghost', ico: 'trash' })));
  } }); if (next) try { await next(); } catch (e) { toast(e.message, 'bad'); }
}
const field2 = (t, s) => { s.querySelector('select').setAttribute('aria-label', t); return h('div', { class: 'field' }, h('label', {}, t), s); };

let F = { q: '', folder: '', kind: '', fav: false };
export function libraryPage(ctx) {
  const list = h('div', { class: 'grid' }), work = h('div', { class: 'jobs-row' }), folders = h('div', { class: 'folders' }), meter = h('div', { class: 'card storage' });
  const q = h('input', { type: 'search', placeholder: 'Search', 'aria-label': 'Search your library', value: F.q, oninput: () => { F.q = q.value; paint(); } }), fav = h('button', { type: 'button', class: 'chip', 'aria-pressed': String(F.fav), onclick: () => { F.fav = !F.fav; fav.setAttribute('aria-pressed', String(F.fav)); paint(); } }, icon('heart', 16), 'Favorites');
  ctx.el.append(h('div', { class: 'tools' }, h('div', { class: 'linkbox' }, icon('search'), q), select([['', 'Everything'], ['done', 'Finished ads'], ['video', 'Videos'], ['image', 'Pictures'], ['voice', 'Voice-overs']], F.kind, (v) => { F.kind = v; paint(); }, { 'aria-label': 'Show' }), fav), folders, work, list, meter);
  const items = () => [...S.jobs.filter((j) => j.status === 'done').map((j) => ({ id: j.id, job: j, f: outFile(j), title: j.title || 'Untitled', kind: j.kind, fav: j.favorite, at: j.created_at, product_id: j.product_id, words: [j.hook, j.style, j.spec.prompt, j.spec.text].join(' ') })), ...S.files.filter((f) => f.role === 'export').map((f) => ({ id: f.id, f, title: f.name.replace(/\.\w+$/, ''), kind: 'video', done: true, fav: f.favorite, at: f.created_at, product_id: f.product_id }))].sort((a, b) => b.at.localeCompare(a.at));
  function paint() {
    const all = items(), s = F.q.trim().toLowerCase(), folder = (id) => all.filter((x) => (x.product_id || 'none') === id).length;
    const chips = [['', 'All', all.length], ...S.products.map((p) => [p.id, p.short_name, folder(p.id), p]).filter((x) => x[2]), ...(folder('none') && S.products.length ? [['none', 'No folder', folder('none')]] : [])];
    put(folders, ...(chips.length > 1 ? chips.map(([id, t, n, p]) => h('button', { type: 'button', class: 'folder', 'aria-pressed': String(F.folder === id), onclick: () => { F.folder = id; paint(); } }, p ? thumb(file(p.file_ids[0])) : icon('library', 20), h('b', {}, t), h('small', {}, String(n)))) : []));
    const show = all.filter((x) => (!F.folder || (x.product_id || 'none') === F.folder) && (!F.kind || (F.kind === 'done' ? x.done : x.kind === F.kind && !x.done)) && (!F.fav || x.fav) && (!s || (x.title + ' ' + (x.words || '')).toLowerCase().includes(s)));
    const busy = S.jobs.filter((j) => j.status !== 'done' && !(j.status === 'failed' && S.jobs.some((x) => x.parent_id === j.id))).slice(0, 12); put(work, ...busy.map((j) => jobCard(j)));
    put(list, ...show.map(tile)); if (!show.length) put(list, h('div', { class: 'empty' }, h('img', { src: 'assets/star.svg', alt: '', width: 44, height: 44 }), h('b', {}, all.length ? 'Nothing matches' : 'No videos yet'), all.length ? btn('Show everything', () => { F = { q: '', folder: '', kind: '', fav: false }; put(ctx.el); libraryPage(ctx); }) : h('a', { class: 'btn main', href: '#make' }, 'Make your first ad')));
    const pct = S.storage_used / S.storage_cap; meter.className = 'card storage ' + (pct > .8 ? 'full' : ''); put(meter, h('div', { class: 'row' }, icon('disk'), h('b', { class: 'grow' }, `${size(S.storage_used)} of ${size(S.storage_cap)} used`), h('small', {}, `room for about ${Math.max(0, Math.floor((S.storage_cap - S.storage_used) / 14e6))} more ads`)), h('div', { class: 'bar' }, h('i', { vars: { width: Math.max(1, Math.min(100, pct * 100)) + '%' } })), pct > .8 ? h('p', { class: 'bad' }, pct > .97 ? 'Full. Delete old videos before you make new ones.' : 'Almost full. Download the ones you like, then delete old ones.') : null, S.old.length ? h('small', {}, `${S.old.length} older videos from before VidLab are kept in your history.`) : null);
  }
  ctx.listen((w) => ['jobs', 'all', 'products', 'meters', 'files'].includes(w) && paint()); paint(); sync().catch(() => {});
}
