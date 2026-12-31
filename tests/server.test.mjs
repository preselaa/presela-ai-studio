// Money, privacy and failure tests against the real server functions, with a fake VidLab.
import assert from 'node:assert/strict'; import crypto from 'node:crypto'; import { execFileSync } from 'node:child_process';
const API = 'http://127.0.0.1:54321/functions/v1/', LAB = 'http://127.0.0.1:54400/', uid = () => crypto.randomUUID(), wait = (ms) => new Promise((r) => setTimeout(r, ms));
const raw = (body, token = 'token-owner', h = {}) => fetch(API + 'studio-api', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://preselaa.github.io', ...(token ? { Authorization: 'Bearer ' + token } : {}), ...h }, body: JSON.stringify(body) });
const api = async (action, b = {}) => { const r = await raw({ action, ...b }); return { s: r.status, ...(await r.json()) }; };
const ctl = (o) => fetch(LAB + 'ctl', { method: 'POST', body: JSON.stringify(o) }), peek = () => fetch(LAB + 'peek').then((r) => r.json());
const sql = (q) => execFileSync('psql', ['-h', '/tmp', '-p', '55432', '-U', 'postgres', '-d', 'studio', '-qAt', '-c', q]).toString().trim();
const spec = (o = {}) => ({ kind: 'video', model: 'wan-4-preview', prompt: 'A woman shows a tool', file_ids: [], settings: { resolution: '480p', aspect_ratio: '9:16', duration: 10, generate_audio: true }, title: 'Pickup Tool - Keys in Seat - V1', hook: 'Keys in Seat', ...o });
const until = async (f, ms = 15000) => { const t = Date.now(); for (;;) { const v = await f(); if (v) return v; if (Date.now() - t > ms) throw Error('timed out'); await wait(400); } };
let n = 0; const t = async (name, f) => { await f(); console.log('ok', ++n, name); };
const job = async (id) => (await api('sync')).jobs.find((j) => j.id === id);
const makeOne = async (o = {}, extra = {}) => { const batch_id = uid(), r = await api('make', { confirm: true, batch_id, max_usd: .25, jobs: [spec(o)], ...extra }); return { r, batch_id, j: r.jobs?.find((x) => x.batch_id === batch_id) }; };

await t('nobody gets in without the login', async () => {
  for (const a of ['boot', 'make', 'price', 'write', 'balance', 'upload_start', 'delete_file']) assert.equal((await raw({ action: a }, null)).status, 401);
  assert.equal((await raw({ action: 'boot' }, 'made-up')).status, 401);
  assert.equal((await raw({ action: 'boot' }, 'token-stranger')).status, 403);
  assert.equal((await raw({ action: 'boot' }, 'token-owner', { Origin: 'https://evil.com' })).status, 403);
  for (const [q, h] of [['', {}], ['', { 'x-studio-sig': 'a'.repeat(64) }], ['?job=' + uid(), {}], ['?job=' + uid() + '&sig=' + 'b'.repeat(64), {}], ['?job=x', {}]]) assert.equal((await fetch(API + 'studio-hook' + q, { method: 'POST', headers: h })).status, 401);
});
await t('tables and files are closed to the browser', async () => {
  for (const x of ['studio_jobs', 'studio_files', 'studio_products', 'studio_saved', 'studio_settings', 'studio_prompts', 'studio_members']) assert.ok((await fetch('http://127.0.0.1:54301/' + x)).status >= 400);
  for (const f of ['studio_reserve_jobs', 'studio_hook_sig', 'studio_storage_used', 'studio_spent_today']) assert.ok((await fetch('http://127.0.0.1:54301/rpc/' + f, { method: 'POST', body: '{}', headers: { 'Content-Type': 'application/json' } })).status >= 400);
});
await t('boot, models and balance load live', async () => {
  const b = await api('boot'); assert.equal(b.key_ready, true); assert.equal(b.daily_limit, 25);
  assert.ok((await api('models', { kind: 'video' })).models.some((m) => m.id === 'wan-4-preview')); assert.equal((await api('balance')).balance.available, 25);
});
await t('the real price shows before anything is made', async () => {
  const p = await api('price', { jobs: [spec(), spec(), spec()] }); assert.equal(p.quoted, .75); assert.equal(p.each[0], .25); assert.equal((await peek()).calls.length, 0);
});
await t('nothing is made without a yes, or at a price you did not see', async () => {
  assert.equal((await api('make', { batch_id: uid(), max_usd: 9, jobs: [spec()] })).s, 400);
  assert.equal((await api('make', { confirm: true, batch_id: uid(), max_usd: .1, jobs: [spec()] })).code, 'price_changed'); assert.equal((await peek()).calls.length, 0);
});
await t('made up models and settings are refused', async () => {
  assert.equal((await api('price', { jobs: [spec({ model: 'nope' })] })).code, 'model_not_found');
  assert.equal((await api('price', { jobs: [spec({ settings: { resolution: '8k', duration: 10 } })] })).s, 400);
  assert.equal((await api('price', { jobs: [spec({ settings: { resolution: '480p', duration: 90 } })] })).s, 400);
});
await t('five taps at once make one video and one charge', async () => {
  const batch_id = uid(), b = { confirm: true, batch_id, max_usd: .25, jobs: [spec()] };
  const rs = await Promise.all([1, 2, 3, 4, 5].map(() => api('make', b))); for (const r of rs) assert.equal(r.s, 200);
  assert.equal((await peek()).gens.length, 1); assert.equal((await peek()).calls.length, 1);
  const id = rs[0].jobs[0].id, j = await until(async () => { const x = await job(id); return x.status === 'done' && x; }); assert.equal(j.charged_usd, .25);
  const s = await api('sync'), f = s.files.find((x) => x.job_id === id); assert.ok(f.size_bytes > 10000); assert.equal(f.name, 'Pickup Tool - Keys in Seat - V1.mp4'); assert.equal(s.spent_today, .25);
  await api('make', b); assert.equal((await peek()).gens.length, 1);
  assert.equal(sql("select count(*) from storage.objects where name like '%/results/%'"), '1');
});
await t('page closed: VidLab\'s call finishes and saves it', async () => {
  const { j } = await makeOne(); await until(() => sql(`select status from studio_jobs where id='${j.id}'`) === 'done'); assert.equal(sql(`select count(*) from studio_files where job_id='${j.id}'`), '1');
});
await t('page closed and VidLab\'s call lost: the once-a-minute check finishes it', async () => {
  const { j } = await makeOne(); sql(`update studio_jobs set status='running' where id='${j.id}'`);
  await fetch(LAB + 'ctl', { method: 'POST', body: '{}' }); const sig = sql("select studio_hook_sig('cron')");
  await until(async () => { await fetch(API + 'studio-hook', { method: 'POST', headers: { 'x-studio-sig': sig } }); return sql(`select status from studio_jobs where id='${j.id}'`) === 'done'; });
  assert.equal((await fetch(API + 'studio-hook?job=' + j.id + '&sig=' + sig, { method: 'POST' })).status, 401);
});
await t('lost connection to VidLab: sent again with the same key, charged once', async () => {
  const before = (await peek()).gens.length; await ctl({ mode: 'drop' }); const { j } = await makeOne(); assert.equal(j.status, 'submitting'); assert.match(j.error_message, /won't be charged twice/);
  await ctl({ mode: 'ok' }); sql(`update studio_jobs set updated_at=now()-interval '1 minute' where id='${j.id}'`);
  await until(async () => (await job(j.id)).status === 'done' || (sql(`update studio_jobs set updated_at=updated_at-interval '1 minute' where id='${j.id}' and status='submitting'`), false)); assert.equal((await peek()).gens.length, before + 1);
});
await t('a failed video costs nothing, says why, and Try Again works once', async () => {
  const spent = (await api('boot')).spent_today; await ctl({ mode: 'fail' }); const { j } = await makeOne();
  const f = await until(async () => { const x = await job(j.id); return x.status === 'failed' && x; }); assert.match(f.error_message, /too busy/); assert.equal(f.charged_usd, 0); assert.equal((await api('sync')).spent_today, spent);
  await ctl({ mode: 'ok' }); const g = (await peek()).gens.length, again = () => api('make', { confirm: true, batch_id: uid(), max_usd: .25, retry_of: j.id }); await Promise.all([again(), again(), again()]);
  assert.equal((await peek()).gens.length, g + 1); assert.equal((await api('price', { retry_of: j.id })).quoted, .25);
});
await t('safety filter and slow videos', async () => {
  await ctl({ mode: 'blocked' }); let { j } = await makeOne(); assert.match((await until(async () => { const x = await job(j.id); return x.status === 'failed' && x; })).error_message, /safety filter/);
  await ctl({ mode: 'slow' }); ({ j } = await makeOne()); await wait(300); sql(`select 1`); await ctl({ mode: 'ok' }); assert.ok(['queued', 'running'].includes((await job(j.id)).status)); sql(`update studio_jobs set status='failed', charged_usd=0 where id='${j.id}'`);
});
await t('out of money: no video, no charge, plain words', async () => {
  await ctl({ mode: 'nomoney' }); const g = (await peek()).gens.length; assert.equal((await api('price', { jobs: [spec()] })).enough, false); const { r } = await makeOne(); assert.equal(r.code, 'no_money'); assert.match(r.error, /enough money/); assert.equal((await peek()).gens.length, g);
  await ctl({ mode: 'refuse' }); const x = await makeOne(); assert.equal(x.j.status, 'failed'); assert.match(x.j.error_message, /enough money/); assert.equal(x.j.charged_usd, 0); await ctl({ mode: 'ok' });
});
await t('daily limit holds, even with taps at the same time, and you can change it', async () => {
  const s = await api('sync'); await api('set_limit', { limit: 1 }); const left = 1 - s.spent_today; await api('set_limit', { limit: Math.ceil((s.spent_today + .3) * 100) / 100 });
  const rs = await Promise.all([makeOne(), makeOne(), makeOne()]); assert.equal(rs.filter((x) => x.r.s === 200).length, 1, String(left)); assert.match(rs.find((x) => x.r.s !== 200).r.error, /daily limit/);
  assert.equal((await api('set_limit', { limit: 0 })).s, 400); assert.equal((await api('set_limit', { limit: 25 })).daily_limit, 25);
});
await t('done but not saved: tries again, never pays again', async () => {
  await ctl({ files: false }); const { j } = await makeOne(); const p = await until(async () => { const x = await job(j.id); return /saving/.test(x.error_message || '') && x; }); assert.equal(p.charged_usd, .25);
  sql(`update studio_jobs set status='save_failed' where id='${j.id}'`); await ctl({ files: true }); await api('save_again', { id: j.id }); assert.equal((await job(j.id)).status, 'done');
});
await t('storage full stops new videos before you pay', async () => {
  sql(`insert into storage.objects(bucket_id,name,metadata) values('x','big','{"size":990000000}')`); assert.equal((await makeOne()).r.code, 'storage_full'); sql("delete from storage.objects where name='big'");
});
await t('ad rules are checked on the server too', async () => {
  for (const x of ['Our launch price is here', 'The sale dies tonight', 'Only $9.95']) assert.equal((await makeOne({ prompt: x })).r.code, 'rules');
});
let file;
await t('store link import copies photos in privately', async () => {
  const p = await api('import_product', { url: 'https://shop.presela.com/products/magnetic-pickup-tool?variant=1' }); assert.equal(p.name, '4-in-1 Magnetic Pickup Tool with LED Light'); assert.equal(p.price_usd, 9.95); assert.match(p.details, /The \$9 tool/); assert.equal(p.images.length, 4);
  for (const url of ['https://evil.com/products/x', 'http://169.254.169.254/products/x', 'hello', 'https://shop.presela.com/']) assert.equal((await api('import_product', { url })).s, 400); assert.equal((await api('import_product', { url: 'https://shop.presela.com/products/none' })).s, 404);
  assert.equal((await api('copy_photos', { urls: ['http://169.254.169.254/x.jpg', 'https://evil.com/a.jpg'] })).s, 502); const c = await api('copy_photos', { urls: p.images.slice(0, 2) }); assert.equal(c.files.length, 2); file = c.files[0].id;
  const s = await api('save_product', { name: p.name, short_name: 'Pickup Tool', price_usd: 9.95, file_ids: c.files.map((f) => f.id) }); assert.equal(s.product.short_name, 'Pickup Tool'); assert.equal((await api('boot')).products.length, 1);
});
await t('photos go to VidLab as guides, in order, with short-lived private links', async () => {
  await makeOne({ file_ids: [file] }); const b = (await peek()).calls.at(-1).body; assert.equal(b.input.image_mode, 'reference'); assert.equal(b.input.images.length, 1); assert.match(b.input.images[0], /token=/); assert.equal(b.input.duration, 10);
});
await t('other people\'s photos need the permission tick', async () => {
  assert.equal((await api('upload_start', { name: 'a.jpg', mime: 'image/jpeg', size: 10, role: 'person' })).code, 'permission');
  const u = await api('upload_start', { name: 'a.jpg', mime: 'image/jpeg', size: 10, role: 'person', permission: true }); assert.equal((await api('upload_done', { id: u.id })).s, 409);
  await fetch(u.url.replace('https://ymqlwoacrdrjayotuedj.supabase.co', 'http://127.0.0.1:54321'), { method: 'PUT', body: 'abcdef', headers: { 'Content-Type': 'image/jpeg' } }); assert.equal((await api('upload_done', { id: u.id })).file.size_bytes, 6);
  sql(`update studio_files set permission=false where id='${u.id}'`); assert.equal((await api('price', { jobs: [spec({ file_ids: [u.id] })] })).code, 'permission');
  assert.equal((await api('upload_start', { name: 'a.exe', mime: 'application/x', size: 10, role: 'product' })).s, 400); assert.equal((await api('write', { confirm: true, request_id: uid(), task: 'structure', max_usd: 1, frame_ids: [file] })).code, 'permission');
});
await t('the writer uses the cheapest fitting model, follows the rules, and charges once', async () => {
  const b = { task: 'hooks', product: { name: 'Pickup Tool', price: '$9' }, style: 'Problem' }, p = await api('write_price', b); assert.equal(p.model, 'Gemini 4 Neon'); assert.ok(p.most < .03 && p.most > 0);
  const request_id = uid(), go = () => api('write', { ...b, confirm: true, request_id, max_usd: p.most }), [x] = await Promise.all([go(), go()]), ok = x.hooks ? x : await go(); assert.equal(ok.hooks.length, 10); assert.ok(!/launch price|\.95/.test(ok.hooks.join())); assert.equal(ok.cost, .0062); assert.equal((await peek()).chats, 1);
  assert.equal((await api('write', { ...b, confirm: true, request_id: uid(), max_usd: .0001 })).code, 'price_changed');
  const s = { task: 'script', seconds: 12, hook: 'Keys gone', product: b.product, beats: [] }, sp = await api('write_price', s), sc = await api('write', { ...s, confirm: true, request_id: uid(), max_usd: sp.most }); assert.equal(sc.scenes.length, 3); assert.ok(!/9\.95|dies tonight/i.test(JSON.stringify(sc.scenes)), JSON.stringify(sc.scenes));
  await ctl({ mode: 'badwriter' }); const bad = await api('write', { ...b, confirm: true, request_id: uid(), max_usd: p.most }); assert.match(bad.error, /broken answer/); await ctl({ mode: 'ok' });
});
await t('saved things, long prompts, images and voices', async () => {
  const h = await api('save_item', { kind: 'hook', name: 'Keys gone?' }); assert.equal((await api('save_item', { kind: 'hook', name: 'Keys gone?' })).item.id, h.item.id); assert.equal((await api('delete_item', { id: h.item.id })).ok, true);
  const p = await api('save_prompt', { name: 'Long', prompt: 'a'.repeat(9000) }); assert.equal(p.prompt.full_prompt.length, 9000); await api('save_settings', { data: { a: 1 } }); await api('save_settings', { data: { a: 2 } }); assert.equal((await api('boot')).settings.a, 2);
  const im = await api('make', { confirm: true, batch_id: uid(), max_usd: .03, jobs: [{ kind: 'image', model: 'gpt-image-2.6-flare', prompt: 'x', settings: { resolution: '1k', aspect_ratio: '9:16' }, file_ids: [] }] }); assert.equal(im.s, 200, im.error);
  const v = await api('make', { confirm: true, batch_id: uid(), max_usd: .03, jobs: [{ kind: 'voice', model: 'elevenlabs-v4', text: 'Hello there', voice: 'Rachel', file_ids: [] }] }); assert.equal(v.s, 200, v.error); await until(async () => !(await api('sync')).jobs.some((j) => ['voice', 'image'].includes(j.kind) && j.status !== 'done'));
  const s = await api('sync'); assert.ok(s.files.some((f) => f.role === 'voice' && f.kind === 'audio')); const j = s.jobs.find((x) => x.kind === 'voice'); await api('update_job', { id: j.id, favorite: true }); const used = s.storage_used; assert.ok((await api('remove_job', { id: j.id, confirm: true })).storage_used < used); assert.equal((await api('sync')).spent_today >= .5, true);
});
await t('VidLab down', async () => { await ctl({ mode: 'offline' }); const r = await api('price', { jobs: [spec()] }); assert.match(r.error, /Couldn't reach VidLab/); await ctl({ mode: 'ok' }); });
console.log('\nall', n, 'server tests passed'); process.exit(0);
