// A pretend internet for tests: VidLab, your store, Supabase login and storage, and the website itself.
// The database (Postgres + PostgREST) and the server functions (Deno) are the real thing.
import http from 'node:http'; import https from 'node:https'; import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto'; import { execFileSync } from 'node:child_process';
const ROOT = path.resolve(import.meta.dirname, '..'), TMP = process.env.STUDIO_TMP || '/tmp/studio-tests';
fs.mkdirSync(TMP, { recursive: true });
const REF = 'ymqlwoacrdrjayotuedj.supabase.co', SITE = 'preselaa.github.io';
const clip = TMP + '/clip.mp4', still = TMP + '/still.jpg', voice = TMP + '/voice.mp3';
const ff = (...a) => execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...a]);
if (!fs.existsSync(clip)) ff('-f', 'lavfi', '-i', 'testsrc2=s=480x854:r=24:d=10', '-f', 'lavfi', '-i', 'sine=f=330:d=10', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-g', '24', '-c:a', 'aac', '-movflags', '+faststart', clip);
if (!fs.existsSync(still)) ff('-f', 'lavfi', '-i', 'gradients=s=900x1200:c0=0x19376A:c1=0x8FD4F3:d=1', '-frames:v', '1', still);
if (!fs.existsSync(voice)) ff('-f', 'lavfi', '-i', 'sine=f=520:d=4', '-c:a', 'libmp3lame', voice);
const read = (req) => new Promise((ok) => { const b = []; req.on('data', (c) => b.push(c)); req.on('end', () => ok(Buffer.concat(b))); });
const send = (res, code, body, h = {}) => { const j = typeof body === 'object' && !Buffer.isBuffer(body); res.writeHead(code, { ...(j ? { 'Content-Type': 'application/json' } : {}), ...h }); res.end(j ? JSON.stringify(body) : body); };
const file = (req, res, p, type, h = {}) => {
  const n = fs.statSync(p).size, r = /bytes=(\d+)-(\d*)/.exec(req.headers.range || ''), a = r ? +r[1] : 0, b = r && r[2] ? Math.min(+r[2], n - 1) : n - 1;
  res.writeHead(r ? 206 : 200, { 'Content-Type': type, 'Content-Length': b - a + 1, 'Accept-Ranges': 'bytes', ...(r ? { 'Content-Range': `bytes ${a}-${b}/${n}` } : {}), ...h }); fs.createReadStream(p, { start: a, end: b }).pipe(res);
};

// ---------- VidLab ----------
export const lab = { mode: 'ok', balance: 25, seconds: 3, gens: new Map(), keys: new Map(), calls: [], chats: new Set(), charged: 0, wan: 'operational', files: true };
const imgs = (max) => ({ max, file: { types: ['image/jpeg', 'image/png', 'image/webp'], mb: 20 } }), R = ['16:9', '9:16', '1:1', '4:3', '3:4', '21:9', 'adaptive'];
const vm = (id, name, maker, prices, extra = {}) => ({ id, name, maker, kind: 'video', unit: 'per_second', description: name, prices, featured: true, routes: 1, status: 'operational', params: { resolution: { values: Object.keys(prices).filter((k) => !k.includes('+')) }, prompt: { required: true, max: 20000 }, images: imgs(50), image_mode: { values: ['first_frame', 'reference'] }, generate_audio: { values: [true, false] }, duration: { min: 2, max: 45, integer: true }, aspect_ratio: { values: R }, ...extra } });
const list = () => [
  { ...vm('wan-4-preview', 'Wan 4 Preview', 'Alibaba', { '480p': .025, '720p': .05, '1080p': .1, '480p+video_input': .025 }), status: lab.wan },
  { ...vm('wan-4-prime', 'Wan 4 Prime', 'Alibaba', { '480p': .058, '720p': .116, '1080p': .231 }), status: lab.wan },
  vm('muse-video-2', 'Muse Video 2', 'Muse', { '720p': .03 }, { duration: { min: 4, max: 30 } }), vm('seedance-2.5', 'Seedance 2.5', 'ByteDance', { '480p': .09, '720p': .21, '1080p': .52 }, { duration: { min: 4, max: 30 } }),
  vm('veo-3.1-fast', 'Veo 3.1 Fast', 'Google', { '720p': .09 }, { duration: { values: [4, 6, 8] }, generate_audio: undefined }),
  vm('silent-1', 'Silent One', 'Test', { '480p': .01 }, { generate_audio: undefined, images: undefined }),
  { id: 'nano-banana-3', name: 'Nano Banana 3', maker: 'Google', kind: 'image', unit: 'per_image', prices: { '1k': .03, '2k': .03, '4k': .04 }, featured: true, status: 'operational', params: { resolution: { values: ['1k', '2k', '4k'] }, prompt: { required: true }, images: imgs(14), aspect_ratio: { values: ['1:1', '16:9', '9:16', '4:3', '3:4'] }, n: { max: 4 } } },
  { id: 'gpt-image-2.6-flare', name: 'GPT Image 2.6 Flare', maker: 'OpenAI', kind: 'image', unit: 'per_image', prices: { '1k': .02, '2k': .02, '4k': .03 }, featured: true, status: 'operational', params: { resolution: { values: ['1k', '2k', '4k'] }, prompt: { required: true }, images: imgs(16), aspect_ratio: { values: ['1:1', '16:9', '9:16'] }, n: { max: 4 } } },
  { id: 'elevenlabs-v4', name: 'ElevenLabs v4', maker: 'ElevenLabs', kind: 'audio', unit: 'per_1k_chars', prices: { '*': .1 }, featured: true, status: 'operational', params: { text: { required: true, max: 5000 }, voice: { note: 'Accepts preset names (e.g. Rachel, Aria, James, Adam) or a custom voice ID' }, extra: {} } },
  { id: 'minimax-speech-2.8', name: 'MiniMax Speech 2.8', maker: 'MiniMax', kind: 'audio', unit: 'per_1k_chars', prices: { hd: .15, turbo: .09 }, status: 'operational', params: { text: { required: true, max: 10000 }, quality: { values: ['hd', 'turbo'] }, voice: { values: ['English_Graceful_Lady', 'English_Trustworthy_Man', 'Chinese_x'] } } },
  { id: 'suno-v6', name: 'Suno', maker: 'Suno', kind: 'audio', unit: 'per_job', prices: { '*': .08 }, status: 'operational', params: { prompt: { required: true }, text: { max: 5000 } } },
  { id: 'gemini-4-neon', name: 'Gemini 4 Neon', kind: 'text', unit: 'per_1m_tokens', prices: { input: .99, output: 4.95 }, status: 'operational', reasoning_efforts: ['low', 'medium', 'high'], input_modalities: ['text', 'image'], accepts: { response_format: ['text', 'json_object'] } },
  { id: 'inkling-2-mini-uncensored', name: 'Inkling', kind: 'text', prices: { input: .348, output: 1.188 }, status: 'operational', input_modalities: ['text'], accepts: { response_format: ['text'] } },
  { id: 'claude-opus-5.5', name: 'Opus', kind: 'text', prices: { input: 1.54, output: 7.7 }, status: 'operational', reasoning_efforts: ['low'], input_modalities: ['text', 'image'], accepts: { response_format: ['text', 'json_object'] } },
];
const oops = (code, message, type = 'invalid_request_error') => ({ error: { code, message, type } });
const cost = (b) => {
  const m = list().find((x) => x.id === b.model), i = b.input || {}; if (!m) return null;
  for (const k of Object.keys(i)) if (!(k in m.params)) return { bad: 'Unknown field ' + k };
  if (m.unit === 'per_second') { const p = m.prices[i.resolution || Object.keys(m.prices)[0]]; return p === undefined ? { bad: 'no price' } : { usd: +(p * i.duration).toFixed(6) }; }
  if (m.unit === 'per_1k_chars') return { usd: +((m.prices['*'] ?? m.prices[i.quality || 'hd']) * i.text.length / 1000).toFixed(6) };
  return { usd: m.prices[i.resolution] ?? Object.values(m.prices)[0] };
};
const held = () => [...lab.gens.values()].filter((g) => ['queued', 'running'].includes(g.status)).reduce((n, g) => n + g.price_usd, 0);
const step = (g) => {
  if (!['queued', 'running'].includes(g.status)) return g;
  const t = (Date.now() - g.t) / 1000, total = g.mode === 'slow' ? 9999 : lab.seconds;
  if (t < total * .2) return g;
  if (t < total) { g.status = 'running'; g.progress = Math.min(99, Math.round(t / total * 100)); if (g.mode === 'slow') g.progress = 12; return g; }
  if (g.mode === 'fail') { g.status = 'failed'; g.error = { code: 'all_routes_failed', message: 'No route could finish', retryable: true }; }
  else if (g.mode === 'blocked') { g.status = 'failed'; g.error = { code: 'content_policy', message: 'Refused', retryable: false }; }
  else { g.status = 'succeeded'; lab.charged += g.price_usd; lab.balance -= g.price_usd; g.outputs = [{ url: 'http://127.0.0.1:54400/out/' + g.id, mime: { video: 'video/mp4', image: 'image/jpeg', audio: 'audio/mpeg' }[g.kind] }]; }
  delete g.progress; g.finished_at = new Date().toISOString();
  if (g.hook) fetch(g.hook.replace('https://' + REF, 'http://127.0.0.1:54321'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ event: 'generation.' + g.status, generation: { id: g.id, status: g.status } }) }).catch(() => {});
  return g;
};
setInterval(() => lab.gens.forEach(step), 400).unref();
const pub = ({ t, mode, hook, kind, ...g }) => g;
const answers = (q) => /10 hooks/.test(q) ? { hooks: ['Stop fishing for lost keys', 'I almost took the seat out', 'Watch where this goes', 'You dropped it again?', 'Dad needs this in his truck', 'This saved my back seat', 'Do not reach down there', 'Your fingers will never fit', 'Nine bucks beats a mechanic', 'It lights up. Seriously. $9.95 launch price'] }
  : /Write the scenes/.test(q) ? { person: 'A woman about 45 in a gray hoodie', room: 'The front seat of a messy family car', scenes: [{ start: 0, end: 3, see: 'She points the phone at the gap by the seat. Keys are down there.', camera: 'Hand-held, moves in close', sound: 'Car interior hum, keys clink', say: q.match(/first spoken line\): (.*)/)?.[1] || 'Look', words: 'KEYS GONE' }, { start: 3, end: 8, see: 'She pulls the tool open and slides it in the gap.', camera: 'Tilts down', sound: 'Metal click', say: 'My hand will not fit. This does.', words: 'WATCH THIS' }, { start: 8, end: 12, see: 'She lifts the keys out and shakes them at the camera.', camera: 'Back to her face', sound: 'Keys jingle', say: 'It is $9.95. Grab one before the next drop. It dies tonight.', words: 'Only $9.95' }] }
  : /detailed video prompt/.test(q) ? { title: 'Keys in seat', prompt: '0-2s: A woman holds up her phone in a car. She says "My keys fell again." 2-6s: She slides the tool down the gap. Metal click. 6-10s: She lifts the keys and grins. "Nine bucks." No text, captions, logos or watermarks in the picture.' }
  : { name: 'Fast fix story', summary: 'Problem, quick try, fix, price', beats: [{ start: 0, end: 2, job: 'hook', shot: 'close hand-held shot' }, { start: 2, end: 6, job: 'show the problem', shot: 'tilt down' }, { start: 6, end: 10, job: 'the fix', shot: 'close up' }] };
http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x'), p = u.pathname, raw = await read(req);
  if (p === '/ctl') { const o = JSON.parse(raw); if (o.reset) { lab.gens.clear(); lab.keys.clear(); lab.chats.clear(); lab.calls.length = 0; } Object.assign(lab, o); return send(res, 200, { ok: 1 }); }
  if (p === '/peek') return send(res, 200, { ...lab, gens: [...lab.gens.values()], chats: lab.chats.size, keys: lab.keys.size });
  if (p.startsWith('/out/')) return lab.files ? file(req, res, ({ image: still, audio: voice })[lab.gens.get(p.slice(5))?.kind] || clip, 'application/octet-stream') : send(res, 500, 'x');
  if (p.startsWith('/products/')) { const h = p.match(/products\/(.*)\.json/)?.[1]; return h === 'magnetic-pickup-tool' ? send(res, 200, { product: { title: '4-in-1 Magnetic Pickup Tool with LED Light', body_html: '<p><strong>The $9.95 tool</strong> for tight spots.</p><ul><li>Strong magnetic tip &ndash; picks up screws</li><li>Bright LED light</li></ul>', variants: [{ price: '9.95', compare_at_price: '29.95' }], images: [1, 2, 3, 4].map((n) => ({ src: 'https://cdn.shopify.com/photo-' + n + '.jpg' })) } }) : send(res, 404, 'no'); }
  if (/^\/photo-\d/.test(p)) return file(req, res, still, 'image/jpeg');
  if (lab.mode === 'offline') return req.socket.destroy();
  const authed = req.headers.authorization === 'Bearer vidlab_sk_test';
  if (p === '/v1/models') return send(res, 200, { object: 'list', data: list().filter((m) => m.kind === u.searchParams.get('kind')) });
  const b = raw.length ? JSON.parse(raw) : {};
  if (p === '/v1/estimate') { const c = cost(b); return c?.usd !== undefined ? send(res, 200, { data: { model: b.model, price_usd: c.usd } }) : send(res, 400, oops('invalid_input', c?.bad || 'model')); }
  if (!authed) return send(res, 401, oops('unauthorized', 'Bad key'));
  if (p === '/v1/balance') return send(res, 200, { data: { object: 'balance', available_usd: lab.mode === 'nomoney' ? .01 : +(lab.balance - held()).toFixed(4), held_cents: Math.round(held() * 100), deposits_paused: false } });
  if (p === '/v1/generations/quote') { const c = cost(b); if (c?.usd === undefined) return send(res, 400, oops('invalid_input', c?.bad || 'model')); const a = lab.mode === 'nomoney' ? .01 : lab.balance - held(); return send(res, 200, { data: { quoted_usd: c.usd, reserved_usd: +(c.usd * (lab.markup || 1)).toFixed(6), available_usd: a, enough_credit: a >= c.usd, estimated_seconds: 90 } }); }
  if (p === '/v1/generations' && req.method === 'POST') {
    const k = req.headers['idempotency-key']; lab.calls.push({ k, body: b });
    if (lab.keys.has(k) && lab.mode === 'drop') return req.socket.destroy();
    if (lab.keys.has(k)) return send(res, 202, pub(lab.keys.get(k)));
    if (lab.mode === 'refuse') return send(res, 429, oops('api_wallet_exhausted', 'Not enough credit'));
    if (lab.mode === 'down') return send(res, 503, oops('model_busy', 'busy'));
    const c = cost(b); if (c?.usd === undefined) return send(res, 400, oops('invalid_input', c?.bad || 'model'));
    const g = { id: 'gen_' + crypto.randomBytes(8).toString('hex'), object: 'generation', status: 'queued', model: b.model, price_usd: c.usd, t: Date.now(), mode: lab.mode, hook: b.webhook_url, kind: list().find((m) => m.id === b.model).kind };
    lab.gens.set(g.id, g); lab.keys.set(k, g);
    if (lab.mode === 'drop') return req.socket.destroy(); // VidLab took it, but the answer got lost.
    return send(res, 202, pub(g));
  }
  if (p.startsWith('/v1/generations/')) { const g = lab.gens.get(p.split('/')[3]); return g ? send(res, 200, pub(step(g))) : send(res, 404, oops('generation_not_found', 'gone')); }
  if (p === '/v1/chat/completions') {
    const k = req.headers['idempotency-key']; if (lab.chats.has(k)) return send(res, 409, oops('idempotency_key_used', 'used')); lab.chats.add(k);
    if (lab.mode === 'nomoney') return send(res, 429, oops('api_wallet_exhausted', 'Not enough credit'));
    if (lab.mode === 'badwriter') return send(res, 200, { choices: [{ message: { content: 'sorry' } }], usage: { price_usd: .002 } });
    const c = b.messages.at(-1).content, q = typeof c === 'string' ? c : c[0].text; lab.lastChat = b;
    await new Promise((r) => setTimeout(r, 300)); lab.charged += .0062; lab.balance -= .0062;
    return send(res, 200, { id: 'chatcmpl_1', choices: [{ message: { role: 'assistant', content: JSON.stringify(answers(q)) }, finish_reason: 'stop' }], usage: { price_usd: .0062 } });
  }
  send(res, 404, oops('not_found', p));
}).listen(54400);

// ---------- Supabase login, storage, and the website ----------
const store = new Map(), OWNER = { id: '11111111-1111-4111-8111-111111111111', email: 'owner@test.dev', email_confirmed_at: '2026-01-01', is_anonymous: false };
const users = { 'token-owner': OWNER, 'token-stranger': { ...OWNER, id: '22222222-2222-4222-8222-222222222222', email: 'evil@x.com' } };
const sql = (q) => execFileSync('psql', ['-h', '/tmp', '-p', '55432', '-U', 'postgres', '-d', 'studio', '-qAt', '-c', q]).toString();
const JWT = process.env.STUDIO_JWT, b64 = (x) => Buffer.from(JSON.stringify(x)).toString('base64url');
export const serviceKey = (() => { const h = b64({ alg: 'HS256', typ: 'JWT' }) + '.' + b64({ role: 'service_role', exp: 4e9 }); return h + '.' + crypto.createHmac('sha256', JWT).update(h).digest('base64url'); })();
const C = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*', 'Access-Control-Expose-Headers': '*' };
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript', css: 'text/css', woff2: 'font/woff2', svg: 'image/svg+xml', json: 'application/json', png: 'image/png' };
const proxy = async (req, res, base, raw) => {
  const h = { ...req.headers }; delete h.host; delete h['content-length']; delete h.connection;
  try { const r = await fetch(base, { method: req.method, headers: h, body: raw.length ? raw : undefined }); const o = Object.fromEntries(r.headers); delete o['content-encoding']; delete o['transfer-encoding']; delete o['content-length']; send(res, r.status, Buffer.from(await r.arrayBuffer()), o); } catch (e) { send(res, 502, { error: String(e) }); }
};
export const site = { dropFn: 0, delay: 0 };
const supa = async (req, res) => {
  const u = new URL(req.url, 'https://' + REF), p = u.pathname, raw = await read(req);
  if (p === '/ctl') { Object.assign(site, JSON.parse(raw)); return send(res, 200, {}); }
  if (p.startsWith('/functions/v1/')) {
    const hook = p.startsWith('/functions/v1/studio-hook');
    if (!hook && req.method === 'POST' && site.dropFn && raw.includes('"action":"' + site.dropFn + '"')) { site.dropFn = 0; proxy(req, { writeHead() {}, end() {} }, 'http://127.0.0.1:54501' + p.replace('/functions/v1', '') + u.search, raw); return setTimeout(() => req.socket.destroy(), 1500); }
    // The real gateway refuses calls without a login before our code even runs.
    if (!hook && req.method === 'POST' && !req.headers.authorization) return send(res, 401, { code: 401, message: 'Missing authorization header' }, C);
    return proxy(req, res, `http://127.0.0.1:${hook ? 54502 : 54501}` + p.replace('/functions/v1', '') + u.search, raw);
  }
  if (req.method === 'OPTIONS') return send(res, 204, '', C);
  if (p.startsWith('/rest/v1/')) return proxy(req, res, 'http://127.0.0.1:54301/' + p.slice(9) + u.search, raw);
  if (p === '/auth/v1/token') { const b = JSON.parse(raw); return u.searchParams.get('grant_type') === 'refresh_token' || b.password === 'right-password' ? send(res, 200, { access_token: b.email === 'evil@x.com' ? 'token-stranger' : 'token-owner', refresh_token: 'r', expires_in: 3600, user: OWNER }, C) : send(res, 400, { error_code: 'invalid_credentials', msg: 'Invalid login credentials' }, C); }
  if (p === '/auth/v1/user') { const x = users[(req.headers.authorization || '').replace('Bearer ', '')]; return x ? send(res, 200, x, C) : send(res, 401, { msg: 'bad' }, C); }
  if (p === '/auth/v1/logout') return send(res, 204, '', C);
  if (p.startsWith('/storage/v1/object')) {
    const rest = decodeURIComponent(p.slice('/storage/v1/object'.length)), admin = req.headers.authorization === 'Bearer ' + serviceKey, sig = (x) => crypto.createHash('sha1').update('s' + x).digest('hex');
    const put = (key, buf, mime) => { store.set(key, { buf, mime }); fs.writeFileSync(TMP + '/' + sig(key), buf); const [bkt, ...n] = key.slice(1).split('/'); sql(`insert into storage.objects(bucket_id,name,metadata) values('${bkt}','${n.join('/')}','{"size":${buf.length}}') on conflict(bucket_id,name) do update set metadata=excluded.metadata`); };
    let m;
    if ((m = rest.match(/^\/upload\/sign(\/.+)/))) { if (req.method === 'PUT') return u.searchParams.get('token') === sig(m[1]) ? (put(m[1], raw, req.headers['content-type']), send(res, 200, { Key: m[1] }, C)) : send(res, 400, { error: 'bad token' }, C); return admin ? send(res, 200, { url: '/object/upload/sign' + m[1] + '?token=' + sig(m[1]) }) : send(res, 403, {}, C); }
    if ((m = rest.match(/^\/sign(\/.+)/))) {
      if (req.method === 'POST') return admin ? send(res, 200, JSON.parse(raw).paths.map((x) => ({ path: x, signedURL: '/object/sign' + m[1] + '/' + x + '?token=' + sig(m[1] + '/' + x) }))) : send(res, 403, {}, C);
      const f = store.get(m[1]); return f && u.searchParams.get('token') === sig(m[1]) ? file(req, res, TMP + '/' + sig(m[1]), f.mime, C) : send(res, 400, { error: 'InvalidSignature' }, C);
    }
    if (!admin) return send(res, 400, { error: 'Unauthorized' }, C);
    if ((m = rest.match(/^\/info(\/.+)/))) { const f = store.get(m[1]); return f ? send(res, 200, { size: f.buf.length, content_type: f.mime }) : send(res, 404, {}); }
    if (req.method === 'DELETE') { for (const x of JSON.parse(raw).prefixes) { store.delete(rest + '/' + x); sql(`delete from storage.objects where name='${x}'`); } return send(res, 200, []); }
    if (req.method === 'POST') { put(rest, raw, req.headers['content-type']); return send(res, 200, { Key: rest }); }
  }
  send(res, 404, { p }, C);
};
const handler = (req, res) => {
  const host = (req.headers.host || '').split(':')[0];
  if (host === SITE) { let f = decodeURIComponent(new URL(req.url, 'http://x').pathname).replace('/presela-ai-studio', ''); if (f.endsWith('/')) f += 'index.html'; f = path.join(ROOT, f); return f.startsWith(ROOT) && fs.existsSync(f) && fs.statSync(f).isFile() ? file(req, res, f, TYPES[f.split('.').pop()] || 'text/plain', { 'Cache-Control': 'no-store' }) : send(res, 404, 'not found'); }
  if (/shopify|presela\.com/.test(host)) return file(req, res, still, 'image/jpeg');
  return supa(req, res);
};
if (!fs.existsSync(TMP + '/k.pem')) execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', TMP + '/k.pem', '-out', TMP + '/c.pem', '-days', '30', '-subj', '/CN=test'], { stdio: 'ignore' });
https.createServer({ key: fs.readFileSync(TMP + '/k.pem'), cert: fs.readFileSync(TMP + '/c.pem') }, handler).listen(8443);
http.createServer(handler).listen(54321);
console.log('SERVICE_KEY=' + serviceKey);
