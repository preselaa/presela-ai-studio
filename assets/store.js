// Everything the screens share: data, prices, jobs, and paid actions.
import { call, callPaid } from './api.js';
import { h, money, sheet, toast, icon, spent, wallet } from './ui.js';
import { bestModel, showPrice } from './plan.js';

export const S = { ready: false, key_ready: false, balance: null, models: {}, jobs: [], files: [], products: [], saved: [], prompts: [], settings: {}, old: [], spent_today: 0, daily_limit: 25, storage_used: 0, storage_cap: 1e9 };
const subs = new Set(); export const listen = (f) => { subs.add(f); return () => subs.delete(f); }; export const changed = (what) => { for (const f of [...subs]) f(what); };
const meters = (d) => { for (const k of ['spent_today', 'daily_limit', 'storage_used', 'storage_cap']) if (d[k] !== undefined) S[k] = d[k]; };
const byId = (list) => new Map(list.map((x) => [x.id, x]));
export const file = (id) => S.files.find((f) => f.id === id);
export const product = (id) => S.products.find((p) => p.id === id);
export const saved = (kind) => S.saved.filter((x) => x.kind === kind);
export const ACTIVE = ['reserved', 'submitting', 'queued', 'running', 'saving'];
export const active = () => S.jobs.filter((j) => ACTIVE.includes(j.status));
export function addFiles(list) { const m = byId(S.files); for (const f of list) { const o = m.get(f.id); f.at = Date.now(); m.set(f.id, o && o.url && Date.now() - o.at < 18_000_000 ? { ...f, url: o.url, at: o.at } : f); } S.files = [...m.values()].sort((a, b) => b.created_at.localeCompare(a.created_at)); }

export async function boot() {
  const d = await call('boot'); S.files = []; const { files, ...rest } = d; Object.assign(S, rest, { ready: true }); addFiles(files); changed('all');
  loadModels('video').catch(() => {}); refreshBalance().catch(() => {});
}
export async function refreshBalance() { const d = await call('balance'); S.key_ready = d.key_ready; S.balance = d.balance; changed('balance'); return d; }
const loading = {};
export function loadModels(kind) { return S.models[kind] && Date.now() - S.models[kind].at < 300_000 ? Promise.resolve(S.models[kind].list) : loading[kind] ||= call('models', { kind }).then((d) => { S.models[kind] = { at: Date.now(), list: d.models }; changed('models'); return d.models; }).finally(() => { delete loading[kind]; }); }
export const videoPick = (pref) => bestModel(S.models.video?.list || [], pref ?? S.settings.model);

function merge(d) {
  const was = byId(S.jobs), m = byId(S.jobs); for (const j of d.jobs || []) m.set(j.id, j);
  S.jobs = [...m.values()].sort((a, b) => b.created_at.localeCompare(a.created_at)); addFiles(d.files || []); meters(d);
  for (const j of d.jobs || []) { const o = was.get(j.id); if (!o || o.status === j.status) continue; if (j.status === 'done') { toast(`"${j.title || 'Your video'}" is ready.`, 'good'); refreshBalance().catch(() => {}); } if (j.status === 'failed') { toast('That one didn\'t work. You were not charged.', 'bad'); refreshBalance().catch(() => {}); } }
  changed('jobs');
}
let syncing = null, last = 0; export const sync = () => syncing ||= call('sync').then(merge).finally(() => { syncing = null; last = Date.now(); });
setInterval(() => { if (S.ready && !document.hidden && active().length && Date.now() - last > 3800) sync().catch(() => {}); }, 1000);
document.addEventListener('visibilitychange', () => { if (!document.hidden && S.ready && active().length) sync().catch(() => {}); });
addEventListener('online', () => S.ready && sync().catch(() => {}));

export const keyHelp = () => sheet({ title: 'Add your VidLab key', body: h('div', { class: 'steps' }, h('p', { class: 'lead' }, 'Your key turns on video making. It stays in Supabase, never on this page.'), h('ol', {}, h('li', {}, 'Make a key on ', h('a', { href: 'https://vidlab.ai/api-keys', target: '_blank', rel: 'noopener' }, 'vidlab.ai/api-keys'), '.'), h('li', {}, 'Open ', h('a', { href: 'https://supabase.com/dashboard/project/ymqlwoacrdrjayotuedj/functions/secrets', target: '_blank', rel: 'noopener' }, 'Supabase secrets'), '.'), h('li', {}, 'Name: ', h('code', {}, 'VIDLAB_API_KEY'), '. Value: your key. Tap Save.'), h('li', {}, 'Come back and tap Check again.'))), actions: [{ label: 'Check again', kind: 'main', run: async () => { const d = await refreshBalance(); if (!d.key_ready) { toast('No key there yet. It can take a minute.', 'bad'); return false; } toast('Your key works.', 'good'); return true; } }] });

/** Shows the price, waits for a yes, then sends the order. This is the only way anything gets made. */
export async function pay({ jobs, retry_of, model, what }) {
  if (!S.key_ready) { if (!await keyHelp()) return null; }
  const body = retry_of ? { retry_of, ...(model ? { model } : {}) } : { jobs }, p = await call('price', body);
  const over = p.spent_today + p.reserved > p.daily_limit + 1e-9, poor = p.enough === false;
  const ok = await sheet({ title: poor ? 'Not enough money' : over ? 'Over your daily limit' : `Pay ${money(p.quoted)}?`, cls: 'pay', body: h('div', {},
    h('div', { class: 'bigprice' }, money(p.quoted)), h('p', { class: 'lead' }, what + (p.each.length > 1 ? ` ${p.each.length} at ${money(p.each[0])} each.` : '')),
    h('ul', { class: 'facts' }, h('li', {}, 'Made with ', h('b', {}, p.model)), p.reserved > p.quoted + 1e-6 && h('li', {}, 'Usually ', h('b', {}, money(p.quoted)), '. If VidLab is busy it may use a backup that costs more, but never over ', h('b', {}, money(p.reserved))), h('li', {}, 'If it fails, you pay nothing'), p.available !== null && h('li', { class: poor ? 'bad' : '' }, 'Your balance: ', h('b', {}, wallet(p.available))), h('li', { class: over ? 'bad' : '' }, 'Spent today: ', h('b', {}, `${spent(p.spent_today)} of ${spent(p.daily_limit)}`))),
    poor && h('a', { class: 'btn main', href: 'https://vidlab.ai/credits', target: '_blank', rel: 'noopener' }, icon('money', 18), h('span', {}, 'Add money on VidLab')), over && !poor && h('a', { class: 'btn soft', href: '#settings', onclick: (e) => e.target.closest('dialog').close() }, 'Change my limit')),
    actions: poor || over ? [{ label: 'Close', value: null, run: () => null }] : [{ label: 'Not now', value: null, run: () => null }, { label: `Yes, pay ${money(p.quoted)}`, kind: 'main', run: async () => { const d = await callPaid('make', { ...body, max_usd: p.reserved }, 'batch_id'); merge(d); refreshBalance().catch(() => {}); return d.order; } }] });
  if (ok) toast(jobs?.length > 1 ? `Making ${jobs.length}. You can close this page.` : 'Making it now. You can close this page.', 'good');
  return ok;
}

/** The writing helper. The button shows the most it can cost, and tapping it is the yes. */
export async function writeCost(body) { try { return (await call('write_price', body)).most; } catch { return null; } }
export async function write(body) {
  if (!S.key_ready) { if (!await keyHelp()) return null; }
  const { most } = await call('write_price', body);
  const d = await callPaid('write', { ...body, max_usd: most }, 'request_id'); toast(`Done. That cost ${money(d.cost)}.`, 'good'); S.spent_today += d.cost; refreshBalance().catch(() => {}); return d;
}
export async function saveItem(kind, name, data = {}, id) { const { item } = await call('save_item', { kind, name, data, id }); S.saved = [item, ...S.saved.filter((x) => x.id !== item.id)]; changed('saved'); return item; }
export async function dropItem(id) { await call('delete_item', { id }); S.saved = S.saved.filter((x) => x.id !== id); changed('saved'); }
export const setMeters = (d) => { meters(d); changed('meters'); };
export async function saveSettings(patch) { S.settings = { ...S.settings, ...patch }; await call('save_settings', { data: S.settings }); changed('settings'); }
export const facts = (p) => p ? { name: p.name, price: showPrice(p.price_usd), details: p.details } : null;
