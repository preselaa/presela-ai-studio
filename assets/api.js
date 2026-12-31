// Talks to the private server. The only key here is Supabase's public one, which is safe to show.
export const BASE = 'https://ymqlwoacrdrjayotuedj.supabase.co';
const PUBLIC = 'sb_publishable_78GSWcES0HwB7LzCP_hIgA_K2e2vr9f', KEY = 'presela-studio-login';
let session = null; try { session = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { /* first visit */ }
const keep = (s) => { session = s; try { s ? localStorage.setItem(KEY, JSON.stringify(s)) : localStorage.removeItem(KEY); } catch { /* private window */ } };
export const signedIn = () => !!session;
const err = (message, status = 0, code = '') => Object.assign(new Error(message), { status, code });
export const uuid = () => crypto.randomUUID();
const OFFLINE = 'No connection. Check your internet, then try again.';

async function auth(grant, data) {
  let r; try { r = await fetch(BASE + '/auth/v1/token?grant_type=' + grant, { method: 'POST', headers: { apikey: PUBLIC, 'Content-Type': 'application/json' }, body: JSON.stringify(data) }); } catch { throw err(OFFLINE, 0, 'offline'); }
  const d = await r.json().catch(() => ({}));
  if (!r.ok || !d.access_token) { if (r.status >= 500) throw err('Login is waking up. Wait 30 seconds, then try again.', r.status); if (r.status === 429) throw err('Too many tries. Wait a few minutes.', 429); throw err('Wrong email or password.', 401, 'login'); }
  keep({ access_token: d.access_token, refresh_token: d.refresh_token, expires_at: d.expires_at || Math.floor(Date.now() / 1000) + d.expires_in });
}
export const signIn = (email, password) => auth('password', { email, password });
export async function signOut() { const t = session?.access_token; keep(null); if (t) await fetch(BASE + '/auth/v1/logout?scope=local', { method: 'POST', headers: { apikey: PUBLIC, Authorization: 'Bearer ' + t } }).catch(() => {}); }
let renewing = null; export const onLogout = { fn: () => {} };
const renew = () => renewing ||= auth('refresh_token', { refresh_token: session.refresh_token }).finally(() => { renewing = null; });

export async function call(action, body = {}, timeout = 60_000) {
  if (!session) throw err('Sign in first.', 401);
  try { if (session.expires_at < Date.now() / 1000 + 60) await renew(); } catch (e) { if (e.code === 'login') { keep(null); onLogout.fn(); throw err('You were signed out. Sign in again.', 401); } throw e; }
  let r; try { r = await fetch(BASE + '/functions/v1/studio-api', { method: 'POST', headers: { apikey: PUBLIC, Authorization: 'Bearer ' + session.access_token, 'Content-Type': 'application/json' }, body: JSON.stringify({ action, ...body }), signal: AbortSignal.timeout(timeout) }); }
  catch (e) { throw err(e.name === 'TimeoutError' ? 'That took too long. Check your internet, then try again.' : OFFLINE, 0, 'offline'); }
  const d = await r.json().catch(() => ({}));
  if (r.status === 401) { keep(null); onLogout.fn(); throw err('You were signed out. Sign in again.', 401); }
  if (!r.ok) throw err(d.error || 'The server had a problem. Try again.', r.status, d.code);
  return d;
}
/** Sends something that costs money. If the connection drops, it sends the very same order again.
 *  The server knows the order number, so it can only ever be charged once. */
export async function callPaid(action, body, idField) {
  const mark = 'presela-order-' + action, hash = JSON.stringify({ ...body, max_usd: 0 });
  let old = null; try { old = JSON.parse(localStorage.getItem(mark) || 'null'); } catch { /* fine */ }
  const id = old && old.hash === hash && Date.now() - old.at < 3_600_000 ? old.id : uuid();
  try { localStorage.setItem(mark, JSON.stringify({ id, hash, at: Date.now() })); } catch { /* fine */ }
  const done = () => { try { localStorage.removeItem(mark); } catch { /* fine */ } };
  for (let i = 0; ; i++) {
    try { const d = await call(action, { ...body, [idField]: id, confirm: true }, 120_000); done(); return { ...d, order: id }; }
    catch (e) {
      const unsure = e.code === 'offline' || e.code === 'still_writing' || e.status >= 500 && !e.code;
      if (!unsure) { done(); throw e; }
      if (i >= 4) throw err('Bad connection. Tap again when you\'re back online. You won\'t be charged twice.', 0, 'offline');
      await new Promise((r) => setTimeout(r, 1200 * (i + 1)));
    }
  }
}
export async function upload(file, role, extra = {}, onpct) {
  const mime = mimeOf(file); if (!mime) throw err('Use a JPG, PNG, WEBP, MP4, MP3, WAV or M4A file.', 400);
  const t = await call('upload_start', { name: file.name || 'File', mime, size: file.size, role, ...extra });
  await new Promise((ok, no) => {
    const x = new XMLHttpRequest(); x.open('PUT', t.url); x.setRequestHeader('Content-Type', mime); x.setRequestHeader('x-upsert', 'true');
    x.upload.onprogress = (e) => e.lengthComputable && onpct?.(e.loaded / e.total); x.onload = () => x.status < 300 ? ok() : no(err('The upload didn\'t go through. Try again.', x.status)); x.onerror = () => no(err(OFFLINE, 0, 'offline')); x.send(file);
  });
  return (await call('upload_done', { id: t.id })).file;
}
const EXT = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', mp4: 'video/mp4', mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4' };
export const mimeOf = (f) => { const t = { 'audio/x-m4a': 'audio/mp4', 'audio/x-wav': 'audio/wav', 'audio/mp3': 'audio/mpeg' }[f.type] || f.type; return Object.values(EXT).includes(t) ? t : EXT[(f.name || '').split('.').pop().toLowerCase()]; };
