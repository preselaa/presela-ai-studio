// The studio's private server. Every call needs the owner's login.
import { ACTIVE, admin, advance, authorize, balance, BUCKET, buildInput, db, dispatch, explain, fail, guard, isUuid, keyReady, mine, models, nice, now, objectInfo, ORIGIN, quote, readSpec, removeObject, rpc, SHOP, signMany, putObject, STORAGE_CAP, text, TZ, uploadTicket, type Fail, type Spec, type User } from "../_shared/core.ts";
import { cleanPrices } from "../_shared/rules.js";
import { buildAsk, mostCost, pickWriter, runAsk, writerFail } from "./writer.ts";

// deno-lint-ignore no-explicit-any
type Any = Record<string, any>;
const cors = { "Access-Control-Allow-Origin": ORIGIN, "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Max-Age": "3600", Vary: "Origin", "Cache-Control": "no-store" };
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "video/mp4": "mp4", "audio/mpeg": "mp3", "audio/wav": "wav", "audio/mp4": "m4a" };
const ROLES = ["product", "person", "room", "frame", "export", "voice", "reference"];
const JOB_COLS = "select=id,batch_id,slot,kind,parent_id,product_id,title,hook,style,version,model_id,model_name,spec,status,progress,estimated_seconds,quoted_usd,reserved_usd,charged_usd,error_code,error_message,favorite,hidden,created_at,updated_at,finished_at";
const FILE_COLS = "select=id,role,kind,mime_type,name,size_bytes,seconds,path,permission,product_id,job_id,output_index,favorite,created_at";
const PAID: Record<string, string> = {
  bad_count: "You can make up to 5 at once.", bad_cost: "The price looks wrong. Refresh and try again.",
  too_many: "20 are being made already. Wait for some to finish.", not_failed: "That one didn't fail, so there's nothing to try again.",
  daily_limit: "This would go over your daily limit. You can raise it in Settings.",
};
const money = (n: number) => Math.round(n * 1e6) / 1e6;

async function withUrls(files: Any[]) {
  const signed = files.length ? await signMany(files.map((f) => f.path), 21_600) : {};
  return files.map(({ path, ...f }) => ({ ...f, url: signed[path] || null }));
}
async function listJobs(uid: string, extra = "") {
  return await db("studio_jobs", mine(uid) + "&kind=neq.text&hidden=eq.false&order=created_at.desc&limit=300&" + JOB_COLS + extra);
}
async function meters(u: User) {
  const [spent, used] = await Promise.all([rpc("studio_spent_today", { p_user: u.id, p_tz: TZ }), rpc("studio_storage_used", {})]);
  return { spent_today: Number(spent), daily_limit: u.limit, storage_used: Number(used), storage_cap: STORAGE_CAP };
}
async function boot(u: User) {
  const [jobs, files, products, saved, prompts, settings, old, m] = await Promise.all([
    listJobs(u.id),
    db("studio_files", mine(u.id) + "&deleted_at=is.null&ready=eq.true&role=neq.frame&order=created_at.desc&limit=600&" + FILE_COLS),
    db("studio_products", mine(u.id) + "&hidden=eq.false&order=created_at.desc&limit=300"),
    db("studio_saved", mine(u.id) + "&order=created_at.desc&limit=500"),
    db("studio_prompts", mine(u.id) + "&order=created_at.desc&limit=300"),
    db("studio_settings", mine(u.id)),
    db("studio_generations", mine(u.id) + "&order=created_at.desc&limit=200&select=id,prompt,status,result_urls,created_at,duration_seconds,resolution"),
    meters(u),
  ]);
  return { email: u.email, key_ready: keyReady(), ...m, jobs, files: await withUrls(files), products, saved, prompts, settings: settings[0]?.data || {}, old };
}

/** Moves unfinished videos forward and tells the page what changed. */
async function sync(u: User) {
  if (keyReady()) {
    const active = await db("studio_jobs", mine(u.id) + "&" + ACTIVE + "&order=updated_at.asc&limit=10");
    await Promise.all(active.map((j: Any) => advance(j).catch((e) => console.error("advance", j.id, String(e?.message).slice(0, 200)))));
  }
  const recent = new Date(Date.now() - 86_400_000).toISOString();
  const [jobs, files, m] = await Promise.all([
    listJobs(u.id, "&created_at=gte." + recent),
    db("studio_files", mine(u.id) + "&deleted_at=is.null&ready=eq.true&job_id=not.is.null&created_at=gte." + recent + "&order=created_at.desc&limit=100&" + FILE_COLS), meters(u),
  ]);
  return { jobs, files: await withUrls(files), ...m };
}

async function priceSpecs(specs: Spec[], uid: string) {
  const memo = new Map<string, Promise<Awaited<ReturnType<typeof quote>>>>(), out = [];
  for (const s of specs) {
    const { model, input } = await buildInput(s, uid, false);
    // Letters matter for voice prices. For video and image only the settings do.
    const k = JSON.stringify([s.model, { ...input, prompt: "" }]);
    if (!memo.has(k)) memo.set(k, quote(s.model, input));
    out.push({ model, q: await memo.get(k)! });
  }
  return out;
}
async function specsFrom(b: Any, uid: string): Promise<{ specs: Spec[]; meta: Any[]; parent: Any | null }> {
  if (b.retry_of !== undefined) {
    if (!isUuid(b.retry_of)) throw fail(400, "Try again.");
    const p = (await db("studio_jobs", mine(uid) + "&id=eq." + b.retry_of))[0];
    if (!p) throw fail(404, "That video is gone.");
    return { specs: [readSpec({ ...p.spec, ...(b.model ? { model: b.model } : {}) })], meta: [{ title: p.title, hook: p.hook, style: p.style, version: p.version, product_id: p.product_id, plan: p.spec?.plan }], parent: p };
  }
  const jobs = Array.isArray(b.jobs) ? b.jobs : [];
  if (jobs.length < 1 || jobs.length > 5) throw fail(400, "You can make up to 5 at once.");
  return { specs: jobs.map(readSpec), meta: jobs, parent: null };
}
async function price(b: Any, u: User) {
  const { specs } = await specsFrom(b, u.id);
  const rows = await priceSpecs(specs, u.id), m = await meters(u);
  const quoted = money(rows.reduce((n, r) => n + r.q.quoted, 0)), reserved = money(rows.reduce((n, r) => n + r.q.reserved, 0));
  const available = rows[0].q.available;
  return { quoted, reserved, each: rows.map((r) => r.q.quoted), available, enough: available === null ? null : available + 1e-9 >= reserved && rows.every((r) => r.q.enough !== false), seconds: rows[0].q.seconds, model: nice(rows[0].model.name), ...m };
}

async function make(b: Any, u: User) {
  if (b.confirm !== true || !isUuid(b.batch_id)) throw fail(400, "Tap Yes to say the price is OK first.");
  if (!keyReady()) throw fail(503, "Add your VidLab key first.", "no_key");
  // Same tap sent twice? Give back the first one. Nothing new is made.
  const before = await db("studio_jobs", mine(u.id) + "&batch_id=eq." + b.batch_id + "&order=slot");
  if (before.length) { await Promise.all(before.map((j: Any) => dispatch(j))); return await sync(u); }
  const { specs, meta, parent } = await specsFrom(b, u.id);
  specs.forEach((s, i) => guard(s.prompt, s.text, meta[i].hook, ...(Array.isArray(meta[i].plan?.scenes) ? meta[i].plan.scenes.flatMap((x: Any) => [x.say, x.words]) : [])));
  const rows = await priceSpecs(specs, u.id);
  const reserved = money(rows.reduce((n, r) => n + r.q.reserved, 0)), ok = Number(b.max_usd);
  if (!Number.isFinite(ok) || reserved > ok + 0.00001) throw fail(409, "The price changed. Look at the new price, then tap Make again.", "price_changed");
  const available = rows[0].q.available;
  if (available !== null && available + 1e-9 < reserved || rows.some((r) => r.q.enough === false)) throw fail(402, "You don't have enough money on VidLab. Add some, then try again.", "no_money");
  if (specs[0].kind === "video" && Number(await rpc("studio_storage_used", {})) > STORAGE_CAP * 0.97) throw fail(409, "Your storage is full, so a new video couldn't be saved. Delete some old ones in Library first.", "storage_full");
  const products = [...new Set(meta.map((m) => m.product_id).filter(isUuid))];
  if (products.length && (await db("studio_products", mine(u.id) + "&id=in.(" + products.join(",") + ")&select=id")).length !== products.length) throw fail(400, "That product is gone. Pick it again.");
  const p_jobs = specs.map((s, i) => ({
    kind: s.kind, parent_id: parent?.id ?? null, product_id: isUuid(meta[i].product_id) ? meta[i].product_id : null, title: text(meta[i].title, 180), hook: text(meta[i].hook, 300), style: text(meta[i].style, 80),
    version: Math.max(1, Math.min(999, Math.round(Number(meta[i].version) || 1))), model_id: s.model, model_name: nice(rows[i].model.name) || s.model, estimated_seconds: rows[i].q.seconds ? Math.round(rows[i].q.seconds!) : null,
    quoted_usd: money(rows[i].q.quoted), reserved_usd: money(rows[i].q.reserved),
    spec: { ...s, plan: meta[i].plan && JSON.stringify(meta[i].plan).length < 40_000 ? meta[i].plan : undefined },
  }));
  let booked;
  try { booked = await rpc("studio_reserve_jobs", { p_user: u.id, p_batch: b.batch_id, p_jobs, p_daily_limit: u.limit, p_tz: TZ }); }
  catch (e) { const c = (e as Fail).code || ""; throw PAID[c] ? fail(409, PAID[c], c) : e; }
  await Promise.all(booked.map((j: Any) => dispatch(j)));
  return await sync(u);
}

async function framesFor(b: Any, uid: string) {
  if (b.task !== "structure") return { paths: [] as string[], urls: [] as string[], ids: [] as string[] };
  if (b.permission !== true) throw fail(400, 'Tick "I have permission" first.', "permission");
  const ids = Array.isArray(b.frame_ids) ? b.frame_ids : [];
  if (!ids.length || ids.length > 10 || !ids.every(isUuid)) throw fail(400, "Couldn't read that video. Try another one.");
  const rows = await db("studio_files", mine(uid) + "&role=eq.frame&ready=eq.true&deleted_at=is.null&id=in.(" + ids.join(",") + ")");
  if (rows.length !== ids.length) throw fail(400, "Couldn't read that video. Try again.");
  const paths = ids.map((id: string) => rows.find((r: Any) => r.id === id).path), signed = await signMany(paths, 900);
  return { paths, urls: paths.map((p: string) => signed[p]), ids };
}
async function write(b: Any, u: User) {
  if (b.confirm !== true || !isUuid(b.request_id)) throw fail(400, "Tap the button again.");
  if (!keyReady()) throw fail(503, "Add your VidLab key first.", "no_key");
  const had = (await db("studio_jobs", mine(u.id) + "&batch_id=eq." + b.request_id))[0];
  const again = (j: Any) => {
    if (j.status === "done") return { ...j.result, cost: Number(j.charged_usd) };
    throw fail(409, j.status === "running" ? "Still writing. Give it a few seconds." : j.error_message || "That didn't work. Try again.", j.status === "running" ? "still_writing" : "failed");
  };
  if (had) return again(had);
  const f = await framesFor(b, u.id), ask = buildAsk(b, f.urls), m = await pickWriter(f.urls.length > 0), most = mostCost(m, ask);
  if (!(Number(b.max_usd) + 0.00001 >= most)) throw fail(409, "The price changed. Look at the new price, then tap again.", "price_changed");
  let job;
  try {
    const rows = await rpc("studio_reserve_jobs", { p_user: u.id, p_batch: b.request_id, p_daily_limit: u.limit, p_tz: TZ, p_jobs: [{ kind: "text", model_id: m.id, model_name: m.name, title: "Writing: " + b.task, quoted_usd: most, reserved_usd: most, spec: { kind: "text", task: b.task } }] });
    job = (await db("studio_jobs", "id=eq." + rows[0].id + "&status=eq.reserved", "PATCH", { status: "running", updated_at: now() }))[0];
    if (!job) return again((await db("studio_jobs", "id=eq." + rows[0].id))[0]);
  } catch (e) { const c = (e as Fail).code || ""; throw PAID[c] ? fail(409, PAID[c], c) : e; }
  const done = (patch: Any) => db("studio_jobs", "id=eq." + job.id, "PATCH", { ...patch, updated_at: now(), finished_at: now() });
  try {
    const { out, cost } = await runAsk(m, ask, job.id, Number(b.seconds) || 12);
    await done({ status: "done", charged_usd: cost, result: out });
    if (f.ids.length) await dropFiles(f.ids, u.id).catch(() => {});
    return { ...out, cost, model: m.name };
  } catch (e) {
    const w = writerFail(e);
    await done({ status: w.sure ? "failed" : "unknown", charged_usd: w.cost ?? (w.sure ? 0 : null), error_message: w.error.message });
    throw w.error;
  }
}

// ---------- products ----------
const strip = (h: string) => h.replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ").replace(/<\/(p|li|h\d|div)>|<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&#39;|&rsquo;/g, "'").replace(/&quot;/g, '"').replace(/&[a-z]+;|&#\d+;/g, " ").replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n").trim();
async function importProduct(b: Any, u: User) {
  let link: URL;
  try { link = new URL(/^https?:/i.test(text(b.url, 500)) ? text(b.url, 500) : "https://" + text(b.url, 500)); } catch { throw fail(400, "Paste a product link from shop.presela.com."); }
  const handle = link.pathname.match(/\/products\/([A-Za-z0-9_-]+)/)?.[1];
  if (link.hostname !== "shop.presela.com" || !handle) throw fail(400, "Paste a product link from shop.presela.com.");
  let p: Any;
  try {
    const r = await fetch(`${SHOP}/products/${handle}.json`, { headers: { Accept: "application/json", "User-Agent": "Presela Studio" }, redirect: "error", signal: AbortSignal.timeout(15_000) });
    if (r.status === 404) { await r.body?.cancel(); throw fail(404, "Your store doesn't have that product. Check the link."); }
    if (!r.ok) { await r.body?.cancel(); throw new Error("shop " + r.status); }
    p = (await r.json()).product;
  } catch (e) { if ((e as Fail).status) throw e; throw fail(502, "Your store didn't answer. Try again, or add the photos yourself."); }
  if (!p?.title) throw fail(502, "Couldn't read that product. Add the photos yourself.");
  const v = p.variants?.[0] || {}, imgs = (p.images || []).map((i: Any) => i?.src).filter((s: unknown) => typeof s === "string").slice(0, 12);
  return { name: text(p.title, 150), price_usd: Number(v.price) || null, compare_usd: Number(v.compare_at_price) || null, details: cleanPrices(strip(String(p.body_html || ""))).slice(0, 4000), url: "https://shop.presela.com/products/" + handle, images: imgs.map((s: string) => sized(s, 300)), handle };
}
const sized = (src: string, w: number) => { const x = new URL(src); x.searchParams.set("width", String(w)); return x.href; };
/** Copies the chosen store photos into private storage. */
async function copyPhotos(b: Any, u: User) {
  const urls = (Array.isArray(b.urls) ? b.urls : []).slice(0, 8);
  const out: Any[] = [];
  for (const s of urls) {
    let x: URL; try { x = new URL(String(s)); } catch { continue; }
    if (x.protocol !== "https:" || x.hostname !== "cdn.shopify.com") continue;
    if (SHOP !== "https://shop.presela.com") x = new URL(SHOP + x.pathname); // tests only
    const r = await fetch(sized(x.href, 1400), { headers: { Accept: "image/jpeg,image/png,image/webp" }, redirect: "error", signal: AbortSignal.timeout(20_000) }).catch(() => null);
    if (!r?.ok) continue;
    const mime = (r.headers.get("Content-Type") || "").split(";")[0], bytes = await r.arrayBuffer();
    if (!/^image\//.test(mime) || !TYPES[mime] || !bytes.byteLength || bytes.byteLength > 15_000_000) continue;
    const id = crypto.randomUUID(), path = `${u.id}/uploads/${id}.${TYPES[mime]}`;
    await putObject(path, bytes, mime);
    out.push((await db("studio_files", "", "POST", { id, user_id: u.id, role: "product", kind: "image", mime_type: mime, name: "Store photo", size_bytes: bytes.byteLength, path, ready: true, permission: true }))[0]);
  }
  if (!out.length) throw fail(502, "Couldn't copy the photos. Add them yourself.");
  return { files: await withUrls(out) };
}
async function saveProduct(b: Any, u: User) {
  const name = text(b.name, 150); if (!name) throw fail(400, "Give the product a name.");
  const num = (x: unknown) => x === null || x === "" || x === undefined ? null : Number(x);
  const price = num(b.price_usd), compare = num(b.compare_usd);
  if ([price, compare].some((n) => n !== null && (!Number.isFinite(n) || n < 0 || n > 100000))) throw fail(400, "Type the price as a number, like 9.");
  const ids = (Array.isArray(b.file_ids) ? b.file_ids : []).filter(isUuid).slice(0, 12);
  if (ids.length && (await db("studio_files", mine(u.id) + "&deleted_at=is.null&id=in.(" + ids.join(",") + ")&select=id")).length !== new Set(ids).size) throw fail(400, "One of the photos is gone. Add it again.");
  const row = { name, short_name: text(b.short_name, 60) || name.slice(0, 60), price_usd: price, compare_usd: compare, url: text(b.url, 500) || null, details: text(b.details, 6000), file_ids: ids, favorite: b.favorite === true, updated_at: now() };
  const saved = isUuid(b.id) ? await db("studio_products", mine(u.id) + "&id=eq." + b.id, "PATCH", row) : await db("studio_products", "", "POST", { ...row, user_id: u.id });
  if (!saved[0]) throw fail(404, "That product is gone.");
  if (ids.length) await db("studio_files", mine(u.id) + "&role=eq.product&product_id=is.null&id=in.(" + ids.join(",") + ")", "PATCH", { product_id: saved[0].id }, "return=minimal");
  return { product: saved[0] };
}

// ---------- files ----------
async function startUpload(b: Any, u: User) {
  const mime = text(b.mime, 40), size = Number(b.size), role = text(b.role, 20);
  if (!TYPES[mime] || !ROLES.includes(role)) throw fail(400, "Use a JPG, PNG, WEBP, MP4, MP3, WAV or M4A file.");
  if (!Number.isFinite(size) || size < 1 || size > (mime.startsWith("image/") ? 20_000_000 : 50_000_000)) throw fail(413, mime.startsWith("image/") ? "That photo is over 20 MB. Use a smaller one." : "That file is over 50 MB. Make it shorter.");
  if (["person", "reference", "frame"].includes(role) && b.permission !== true) throw fail(400, 'Tick "I have permission" first.', "permission");
  if (Number(await rpc("studio_storage_used", {})) + size > STORAGE_CAP) throw fail(409, "Your storage is full. Delete some old videos in Library first.", "storage_full");
  const id = crypto.randomUUID(), path = `${u.id}/uploads/${id}.${TYPES[mime]}`;
  await db("studio_files", "", "POST", { id, user_id: u.id, role, kind: mime.split("/")[0], mime_type: mime, name: text(b.name, 200) || "File", size_bytes: size, seconds: Math.max(0, Math.min(3600, Number(b.seconds) || 0)), path, permission: b.permission === true || ["product", "room", "export", "voice"].includes(role), product_id: isUuid(b.product_id) ? b.product_id : null }, "return=minimal");
  return { id, url: await uploadTicket(path) };
}
async function finishUpload(b: Any, u: User) {
  if (!isUuid(b.id)) throw fail(400, "Try that upload again.");
  const f = (await db("studio_files", mine(u.id) + "&id=eq." + b.id))[0]; if (!f) throw fail(404, "Try that upload again.");
  const info = await objectInfo(f.path);
  if (!info?.size) throw fail(409, "The upload didn't finish. Try again.");
  const row = (await db("studio_files", "id=eq." + f.id, "PATCH", { ready: true, size_bytes: info.size }))[0];
  const { user_id: _u, ready: _r, deleted_at: _d, ...file } = (await withUrls([row]))[0] as Any;
  return { file };
}
async function dropFiles(ids: string[], uid: string) {
  const rows = await db("studio_files", mine(uid) + "&deleted_at=is.null&id=in.(" + ids.join(",") + ")");
  for (const f of rows) { await removeObject(f.path); await db("studio_files", "id=eq." + f.id, "PATCH", { deleted_at: now() }, "return=minimal"); }
  return rows.length;
}

const SAVED = ["hook", "style", "cast", "edit"];
async function saveItem(b: Any, u: User) {
  if (!SAVED.includes(b.kind)) throw fail(400, "Can't save that.");
  const name = text(b.name, 200), data = b.data && typeof b.data === "object" ? b.data : {};
  if (!name) throw fail(400, "Give it a name.");
  if (JSON.stringify(data).length > 60_000) throw fail(413, "That's too big to save.");
  if (b.kind === "hook") {
    const twin = (await db("studio_saved", mine(u.id) + "&kind=eq.hook&name=eq." + encodeURIComponent(name)))[0];
    if (twin) return { item: twin };
  }
  const rows = isUuid(b.id) ? await db("studio_saved", mine(u.id) + "&id=eq." + b.id, "PATCH", { name, data, updated_at: now() }) : await db("studio_saved", "", "POST", { user_id: u.id, kind: b.kind, name, data });
  if (!rows[0]) throw fail(404, "That one is gone.");
  return { item: rows[0] };
}
async function savePrompt(b: Any, u: User) {
  const name = text(b.name, 80), prompt = text(b.prompt, 20000);
  if (!name || !prompt) throw fail(400, "Give it a name and a prompt.");
  // The first table holds 4,000 letters. Longer prompts keep the whole text in full_prompt.
  return { prompt: (await db("studio_prompts", "", "POST", { user_id: u.id, name, prompt: prompt.slice(0, 4000), full_prompt: prompt.length > 4000 ? prompt : null }))[0] };
}
async function updateJob(b: Any, u: User) {
  if (!isUuid(b.id)) throw fail(400, "Try again.");
  const d: Any = { updated_at: now() };
  if (typeof b.favorite === "boolean") d.favorite = b.favorite;
  if (typeof b.title === "string") { d.title = text(b.title, 180); if (!d.title) throw fail(400, "Give it a name."); }
  if (b.product_id === null || isUuid(b.product_id)) d.product_id = b.product_id;
  const rows = await db("studio_jobs", mine(u.id) + "&id=eq." + b.id + "&status=in.(done,failed,unknown,save_failed)", "PATCH", d);
  if (!rows[0]) throw fail(409, "Wait until it's done.");
  return { ok: true };
}
async function removeJob(b: Any, u: User) {
  if (!isUuid(b.id) || b.confirm !== true) throw fail(400, "Try again.");
  const j = (await db("studio_jobs", mine(u.id) + "&id=eq." + b.id))[0];
  if (!j) throw fail(404, "That one is gone.");
  if (["reserved", "submitting", "queued", "running", "saving"].includes(j.status)) throw fail(409, "Wait until it's done.");
  const files = await db("studio_files", mine(u.id) + "&job_id=eq." + j.id + "&deleted_at=is.null&select=id");
  if (files.length) await dropFiles(files.map((f: Any) => f.id), u.id);
  // The row stays, so today's spending is still counted right.
  await db("studio_jobs", "id=eq." + j.id, "PATCH", { hidden: true, updated_at: now() }, "return=minimal");
  return await meters(u);
}

function slim(m: Any) {
  return { id: m.id, name: nice(m.name), maker: m.maker, description: m.description, unit: m.unit, prices: m.prices, params: m.params, featured: m.featured === true, status: m.status || "operational", limits: m.limits };
}

const ACTIONS: Record<string, (b: Any, u: User) => Promise<unknown>> = {
  boot: (_b, u) => boot(u), sync: (_b, u) => sync(u), price, make, write,
  balance: async () => ({ balance: await balance(), key_ready: keyReady() }),
  models: async (b) => { if (!["video", "image", "audio"].includes(b.kind)) throw fail(400, "Pick a kind."); return { models: (await models(b.kind)).map(slim) }; },
  write_price: async (b, _u) => { const imgs = b.task === "structure" ? 8 : 0; const ask = buildAsk(b, Array(imgs).fill("")); const m = await pickWriter(imgs > 0); return { most: mostCost(m, ask), model: m.name }; },
  save_again: async (b, u) => { const j = isUuid(b.id) && (await db("studio_jobs", mine(u.id) + "&id=eq." + b.id + "&status=eq.save_failed"))[0]; if (!j) throw fail(409, "Nothing to save."); await advance({ ...j, tries: 0 }, true); return await sync(u); },
  import_product: importProduct, copy_photos: copyPhotos, save_product: saveProduct,
  hide_product: async (b, u) => { if (!isUuid(b.id)) throw fail(400, "Try again."); await db("studio_products", mine(u.id) + "&id=eq." + b.id, "PATCH", { hidden: true, updated_at: now() }); return { ok: true }; },
  upload_start: startUpload, upload_done: finishUpload,
  delete_file: async (b, u) => { if (!isUuid(b.id) || b.confirm !== true) throw fail(400, "Try again."); await dropFiles([b.id], u.id); return await meters(u); },
  favorite_file: async (b, u) => { if (!isUuid(b.id)) throw fail(400, "Try again."); await db("studio_files", mine(u.id) + "&id=eq." + b.id, "PATCH", { favorite: b.favorite === true }); return { ok: true }; },
  save_item: saveItem,
  delete_item: async (b, u) => { if (!isUuid(b.id)) throw fail(400, "Try again."); await db("studio_saved", mine(u.id) + "&id=eq." + b.id, "DELETE"); return { ok: true }; },
  save_prompt: savePrompt,
  delete_prompt: async (b, u) => { if (!isUuid(b.id)) throw fail(400, "Try again."); await db("studio_prompts", mine(u.id) + "&id=eq." + b.id, "DELETE"); return { ok: true }; },
  update_job: updateJob, remove_job: removeJob,
  set_limit: async (b, u) => {
    const n = Math.round(Number(b.limit) * 100) / 100;
    if (!Number.isFinite(n) || n < 1 || n > 1000) throw fail(400, "Pick a daily limit from $1 to $1,000.");
    await db("studio_members", "email=eq." + encodeURIComponent(u.email.toLowerCase()), "PATCH", { daily_estimate_limit_usd: n });
    return await meters({ ...u, limit: n });
  },
  save_settings: async (b, u) => {
    const data = b.data && typeof b.data === "object" ? b.data : {};
    if (JSON.stringify(data).length > 20_000) throw fail(413, "Too much to save.");
    await db("studio_settings", "on_conflict=user_id", "POST", { user_id: u.id, data, updated_at: now() }, "resolution=merge-duplicates,return=minimal");
    return { ok: true };
  },
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return reply(405, { error: "Use POST." });
  const origin = req.headers.get("Origin");
  if (origin && origin !== ORIGIN) return reply(403, { error: "This site isn't allowed." });
  try {
    const user = await authorize(req);
    const raw = await req.text();
    if (raw.length > 400_000) throw fail(413, "That's too much at once.");
    let body: Any; try { body = JSON.parse(raw); } catch { throw fail(400, "Bad request."); }
    const run = Object.hasOwn(ACTIONS, String(body?.action)) ? ACTIONS[body.action] : null;
    if (!run) throw fail(400, "Unknown action.");
    return reply(200, await run(body, user));
  } catch (e) {
    const f = e as Fail;
    if (f?.status) return reply(f.status, { error: f.message, code: f.code || undefined });
    if (e instanceof Error && "http" in e) { const x = explain(e); return reply(x.status, { error: x.message, code: x.code }); }
    console.error("studio-api", String(f?.message).slice(0, 300));
    return reply(500, { error: "Something went wrong. Try again." });
  }
});
