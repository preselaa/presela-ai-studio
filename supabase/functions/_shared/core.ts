// Shared server code: database, private storage, VidLab, and finishing jobs.
import { checkText } from "./rules.js";

const env = (n: string) => Deno.env.get(n) || "";
export const ORIGIN = env("STUDIO_TEST_ORIGIN") || "https://preselaa.github.io";
export const SHOP = env("STUDIO_TEST_SHOP") || "https://shop.presela.com";
const VIDLAB = env("STUDIO_TEST_VIDLAB") || "https://vidlab.ai";
const su = env("SUPABASE_URL");
const PUBLIC_URL = env("STUDIO_TEST_PUBLIC_URL") || su;
const pick = (name: string) => { try { return JSON.parse(env(name) || "{}").default || ""; } catch { return ""; } };
const adminKey = env("SUPABASE_SERVICE_ROLE_KEY") || pick("SUPABASE_SECRET_KEYS");
const publicKey = env("SUPABASE_ANON_KEY") || pick("SUPABASE_PUBLISHABLE_KEYS");
export const BUCKET = "studio-library";
export const TZ = "America/Los_Angeles";
export const STORAGE_CAP = 1_000_000_000; // Supabase free plan: 1 GB.
export const keyReady = () => !!env("VIDLAB_API_KEY");

export type Fail = Error & { status: number; code?: string };
export const fail = (status: number, message: string, code = ""): Fail => Object.assign(new Error(message), { status, code });
export const isUuid = (x: unknown): x is string => typeof x === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
export const text = (v: unknown, max: number) => typeof v === "string" ? v.trim().slice(0, max) : "";
export const now = () => new Date().toISOString();

// ---------- database and storage ----------
function adminHeaders(extra: Record<string, string> = {}) {
  return { apikey: adminKey, ...(adminKey.startsWith("eyJ") ? { Authorization: "Bearer " + adminKey } : {}), ...extra };
}
export async function admin(path: string, init: RequestInit = {}, extra: Record<string, string> = {}, timeout = 30_000) {
  const r = await fetch(su + path, { ...init, headers: adminHeaders(extra), signal: AbortSignal.timeout(timeout) });
  const t = await r.text();
  if (!r.ok) {
    const m = t.match(/studio:([a-z_]+)/);
    if (m) throw fail(409, m[1], m[1]);
    console.error("private call failed", r.status, path.split("?")[0], t.slice(0, 300));
    throw fail(502, "Something went wrong saving that. Try again.");
  }
  return t ? JSON.parse(t) : null;
}
// deno-lint-ignore no-explicit-any
export const db = (table: string, query = "", method = "GET", data?: unknown, prefer = "return=representation"): Promise<any> =>
  admin("/rest/v1/" + table + (query ? "?" + query : ""), { method, ...(data === undefined ? {} : { body: JSON.stringify(data) }) }, { "Content-Type": "application/json", Prefer: prefer });
export const rpc = (name: string, data: unknown) => db("rpc/" + name, "", "POST", data);
export const mine = (uid: string) => "user_id=eq." + uid;

export async function signMany(paths: string[], expiresIn: number): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (let i = 0; i < paths.length; i += 200) {
    const rows = await admin("/storage/v1/object/sign/" + BUCKET, { method: "POST", body: JSON.stringify({ expiresIn, paths: paths.slice(i, i + 200) }) }, { "Content-Type": "application/json" });
    for (const r of rows || []) {
      const u = r?.signedURL ?? r?.signedUrl;
      if (typeof u === "string" && r.path) out[r.path] = u.startsWith("http") ? u : PUBLIC_URL + "/storage/v1" + u;
    }
  }
  return out;
}
export const removeObject = (path: string) => admin("/storage/v1/object/" + BUCKET, { method: "DELETE", body: JSON.stringify({ prefixes: [path] }) }, { "Content-Type": "application/json" });
export async function putObject(path: string, bytes: ArrayBuffer, mime: string) {
  await admin("/storage/v1/object/" + BUCKET + "/" + path, { method: "POST", body: bytes }, { "Content-Type": mime, "x-upsert": "true" }, 90_000);
}
export async function uploadTicket(path: string) {
  const r = await admin("/storage/v1/object/upload/sign/" + BUCKET + "/" + path, { method: "POST", body: "{}" }, { "Content-Type": "application/json" });
  return PUBLIC_URL + "/storage/v1" + r.url;
}
export async function objectInfo(path: string): Promise<{ size: number; mime: string } | null> {
  try {
    const r = await admin("/storage/v1/object/info/" + BUCKET + "/" + path);
    return { size: Number(r?.size ?? r?.metadata?.size ?? 0), mime: String(r?.content_type ?? r?.contentType ?? r?.metadata?.mimetype ?? "") };
  } catch { return null; }
}

// ---------- who is asking ----------
export type User = { id: string; email: string; limit: number };
export async function authorize(req: Request): Promise<User> {
  const bearer = req.headers.get("Authorization") || "";
  if (!bearer.startsWith("Bearer ") || !publicKey || !adminKey) throw fail(401, "Sign in required.");
  const r = await fetch(su + "/auth/v1/user", { headers: { apikey: publicKey, Authorization: bearer }, signal: AbortSignal.timeout(10_000) });
  if (!r.ok) { await r.body?.cancel(); throw fail(401, "Sign in again."); }
  const u = await r.json();
  if (!isUuid(u.id) || !u.email || !u.email_confirmed_at || u.is_anonymous) throw fail(403, "This login is not allowed.");
  const rows = await db("studio_members", "email=eq." + encodeURIComponent(String(u.email).toLowerCase()) + "&active=eq.true");
  if (!rows?.length) throw fail(403, "This login is not allowed.");
  return { id: u.id, email: u.email, limit: Number(rows[0].daily_estimate_limit_usd) };
}

// ---------- VidLab ----------
export type VidError = Error & { http: number; code: string; retryAfter: number; price?: number };
export async function vid(path: string, init: RequestInit & { auth?: boolean; timeout?: number; idem?: string } = {}) {
  const { auth = true, timeout = 30_000, idem, ...rest } = init;
  const key = env("VIDLAB_API_KEY").trim();
  if (auth && !key) throw fail(503, "Add your VidLab key first.", "no_key");
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (auth) headers.Authorization = "Bearer " + key;
  if (idem) headers["Idempotency-Key"] = idem;
  const r = await fetch(VIDLAB + path, { ...rest, headers, redirect: "error", signal: AbortSignal.timeout(timeout) });
  const d = await r.json().catch(() => null);
  if (!r.ok || !d || d.error && !d.id) {
    const e = d?.error;
    throw Object.assign(new Error(String(e?.message || "VidLab returned " + r.status).slice(0, 300)), {
      http: r.ok ? 502 : r.status, code: String(e?.code || (r.status === 401 ? "unauthorized" : "")), retryAfter: Number(r.headers.get("Retry-After") || 0), price: Number(e?.price_usd) || undefined,
    }) as VidError;
  }
  return d;
}
const isVid = (e: unknown): e is VidError => e instanceof Error && "http" in e;

/** Turns a VidLab error into words anyone can read. */
export function plain(code: string, message = ""): string {
  if (/content_policy|moderation|safety/.test(code)) return "VidLab's safety filter said no. Change the words or the photo, then try again.";
  if (/api_wallet_exhausted|insufficient_credit/.test(code)) return "You don't have enough money on VidLab. Add some, then try again.";
  if (/key_spend_limit|key_quota|api_key_budget/.test(code)) return "Your VidLab key hit its own spending limit. Raise it on VidLab, then try again.";
  if (/unauthorized|key_expired|api_key_required|ip_not_allowed|model_not_allowed|developer_access/.test(code)) return "VidLab did not accept your key. Check the key in Supabase.";
  if (/rate_limited|too_many|request_per/.test(code)) return "VidLab is getting too many requests. Wait a minute, then try again.";
  if (/timeout/.test(code)) return "VidLab took too long and gave up. Try again.";
  if (/model_busy|model_unavailable|all_routes_failed|processing_failed|max_wait/.test(code)) return "The video model is too busy right now. Try again in a few minutes, or pick another model.";
  if (/model_not_found|model_retired/.test(code)) return "VidLab took this model down. Pick another model.";
  if (/invalid|unknown_field|variant_unavailable|reference_changed|file_/.test(code)) return "VidLab didn't like one of the settings or photos" + (message ? ": " + message : ". Change it and try again.");
  return message ? "VidLab said: " + message : "VidLab had a problem. Try again.";
}
/** For errors shown right away, like a price check. */
export function explain(e: unknown): Fail {
  if (isVid(e)) return fail(e.http === 401 ? 503 : e.http >= 500 ? 502 : 400, plain(e.code, e.message), e.code || "vidlab");
  if (e instanceof Error && "status" in e) return e as Fail;
  return fail(502, "Couldn't reach VidLab. Check your connection and try again.", "offline");
}

/** "Wan 4 Preview" -> "Wan 4.0". Only the name you see. The id sent to VidLab stays the same. */
export const nice = (n: string) => String(n || "").replace(/^Wan 4\b(?!\.)/, "Wan 4.0").replace(/ Preview$/, "");
const cache = new Map<string, { at: number; v: unknown }>();
// deno-lint-ignore no-explicit-any
export async function models(kind: string): Promise<any[]> {
  const hit = cache.get(kind);
  // deno-lint-ignore no-explicit-any
  if (hit && Date.now() - hit.at < 180_000) return hit.v as any[];
  let d;
  try { d = await vid("/v1/models?kind=" + kind, { auth: false }); } catch (e) { throw explain(e); }
  // deno-lint-ignore no-explicit-any
  const list = (d.data || []).filter((m: any) => m?.id && m.kind === kind);
  cache.set(kind, { at: Date.now(), v: list });
  return list;
}

// ---------- building a request ----------
export type Spec = {
  kind: "video" | "image" | "voice"; model: string; prompt: string; text?: string; voice?: string; file_ids: string[];
  settings: Record<string, string | number | boolean>;
};
export function readSpec(b: Record<string, unknown>): Spec {
  const kind = b?.kind as Spec["kind"];
  if (!["video", "image", "voice"].includes(kind)) throw fail(400, "Pick what to make first.");
  const ids = Array.isArray(b.file_ids) ? b.file_ids : [];
  if (!ids.every(isUuid) || ids.length > 30 || new Set(ids).size !== ids.length) throw fail(400, "One of the photos is not right. Add it again.");
  const settings: Spec["settings"] = {};
  for (const k of ["resolution", "aspect_ratio", "quality"]) { const v = text((b.settings as Record<string, unknown>)?.[k], 20); if (v) settings[k] = v; }
  const s = b.settings as Record<string, unknown> | undefined;
  if (s?.duration !== undefined) settings.duration = Number(s.duration);
  if (typeof s?.generate_audio === "boolean") settings.generate_audio = s.generate_audio;
  return { kind, model: text(b.model, 100), prompt: text(b.prompt, 20000), text: text(b.text, 5000), voice: text(b.voice, 100), file_ids: ids as string[], settings };
}
const KIND: Record<string, string> = { video: "video", image: "image", voice: "audio" };

/** Checks every setting against VidLab's live list, so nothing made up is ever sent. */
export async function buildInput(spec: Spec, uid: string, withFiles: boolean) {
  const m = (await models(KIND[spec.kind])).find((x) => x.id === spec.model);
  if (!m) throw fail(400, "VidLab doesn't have this model right now. Pick another one.", "model_not_found");
  if (m.status && !["operational", "degraded"].includes(m.status)) throw fail(400, m.name + " is down right now. Pick another model.", "model_unavailable");
  const p = m.params || {}, input: Record<string, unknown> = {};
  if (spec.kind === "voice") {
    if (!p.text) throw fail(400, "Pick a voice model that reads a script.");
    if (!spec.text) throw fail(400, "Type what the voice should say.");
    if (p.text.max && spec.text.length > p.text.max) throw fail(400, "That script is too long for this voice. Keep it under " + p.text.max + " letters.");
    input.text = spec.text;
    if (p.voice && spec.voice) input.voice = spec.voice;
    if (p.quality?.values?.length) input.quality = p.quality.values.includes(spec.settings.quality) ? spec.settings.quality : p.quality.values.at(-1);
    return { model: m, input };
  }
  if (!spec.prompt) throw fail(400, "Type what you want to see first.");
  if (p.prompt?.max && spec.prompt.length > p.prompt.max) throw fail(400, "Your prompt is too long for " + m.name + ". Keep it under " + p.prompt.max + " letters.");
  input.prompt = spec.prompt;
  for (const k of ["resolution", "aspect_ratio", "quality"]) {
    const v = spec.settings[k];
    if (!p[k]?.values?.length) continue;
    if (v === undefined) continue;
    if (!p[k].values.includes(v)) throw fail(400, m.name + " can't do " + v + ". Pick another option.");
    input[k] = v;
  }
  if (spec.kind === "video" && p.duration) {
    const d = Number(spec.settings.duration), c = p.duration;
    if (!Number.isFinite(d) || (c.values?.length ? !c.values.map(Number).includes(d) : (d < (c.min ?? 1) || d > (c.max ?? 60) || !Number.isInteger(d))))
      throw fail(400, m.name + " can't make a video that long. Change the length.");
    input.duration = d;
  }
  if (p.generate_audio && typeof spec.settings.generate_audio === "boolean") input.generate_audio = spec.settings.generate_audio;
  if (spec.file_ids.length) {
    if (!p.images) throw fail(400, m.name + " can't use photos. Pick another model.");
    const max = Number(p.images.max || 1);
    if (spec.file_ids.length > max) throw fail(400, m.name + " takes up to " + max + " photos. Take some out.");
    const rows = await db("studio_files", mine(uid) + "&deleted_at=is.null&ready=eq.true&id=in.(" + spec.file_ids.join(",") + ")");
    if (rows.length !== spec.file_ids.length) throw fail(400, "One of the photos is gone. Add it again.");
    // deno-lint-ignore no-explicit-any
    const files = spec.file_ids.map((id) => rows.find((x: any) => x.id === id));
    for (const f of files) {
      if (f.kind !== "image") throw fail(400, "Only photos can guide a video. Your clip's footage is never used.");
      if (["person", "reference", "source"].includes(f.role) && !f.permission) throw fail(400, 'Tick "I have permission" for that photo first.', "permission");
      if (p.images.file?.mb && f.size_bytes > p.images.file.mb * 1_000_000) throw fail(400, f.name + " is too big for this model.");
    }
    if (withFiles) {
      const signed = await signMany(files.map((f) => f.path), 86_400);
      input.images = files.map((f) => { if (!signed[f.path]) throw fail(502, "Couldn't open one of your photos. Try again."); return signed[f.path]; });
    } else input.images = files.map((_, i) => "https://example.com/photo-" + (i + 1) + ".jpg");
    // The photo guides the look. It is not the first frame.
    if (p.image_mode?.values?.includes("reference")) input.image_mode = "reference";
  }
  return { model: m, input };
}

export type Quote = { quoted: number; reserved: number; available: number | null; enough: boolean | null; seconds: number | null };
/** The real price from VidLab. Free, and it holds nothing. */
export async function quote(model: string, input: Record<string, unknown>): Promise<Quote> {
  const body = JSON.stringify({ model, input });
  try {
    const d = (await vid(keyReady() ? "/v1/generations/quote" : "/v1/estimate", { method: "POST", body, auth: keyReady() })).data;
    const quoted = Number(d.quoted_usd ?? d.price_usd), reserved = Math.max(quoted, Number(d.reserved_usd ?? d.up_to_usd ?? quoted));
    if (!Number.isFinite(quoted) || !Number.isFinite(reserved) || quoted < 0) throw fail(502, "VidLab didn't give a price. Try again.");
    return { quoted, reserved, available: d.available_usd ?? null, enough: d.enough_credit ?? null, seconds: Number(d.estimated_seconds) || null };
  } catch (e) { throw explain(e); }
}
export async function balance() {
  if (!keyReady()) return null;
  try { const d = (await vid("/v1/balance")).data; return { available: Number(d.available_usd), held: Number(d.held_cents || 0) / 100, paused: d.deposits_paused === true }; }
  catch (e) { throw explain(e); }
}

// ---------- sending and finishing jobs ----------
// deno-lint-ignore no-explicit-any
type Job = Record<string, any>;
const patchJob = async (id: string, where: string, data: Record<string, unknown>): Promise<Job | null> =>
  (await db("studio_jobs", "id=eq." + id + (where ? "&" + where : ""), "PATCH", { ...data, updated_at: now() }))?.[0] ?? null;

/** Sends one job. The key is tied to the job, so sending it again can never charge twice. */
async function send(job: Job): Promise<Job> {
  const sig = await rpc("studio_hook_sig", { p: job.id });
  const body = { ...job.request, webhook_url: PUBLIC_URL + "/functions/v1/studio-hook?job=" + job.id + "&sig=" + sig };
  try {
    const d = await vid("/v1/generations", { method: "POST", body: JSON.stringify(body), idem: "presela-" + job.id, timeout: 45_000 });
    const g = d.id ? d : d.data;
    if (!g?.id) throw new Error("no id");
    return await patchJob(job.id, "provider_id=is.null", { provider_id: g.id, status: "queued", tries: 0, error_message: null }) ?? job;
  } catch (e) {
    const sure = isVid(e) && e.http >= 400 && e.http < 500 && e.http !== 408 && !/in_progress/.test(e.code);
    if (sure) {
      const v = e as VidError;
      return await patchJob(job.id, "status=eq.submitting", { status: "failed", charged_usd: 0, error_code: v.code || String(v.http), error_message: plain(v.code, v.message), finished_at: now() }) ?? job;
    }
    // We don't know if VidLab got it. Send the same one again later, with the same key.
    const tries = Number(job.tries || 0) + 1;
    return await patchJob(job.id, "status=eq.submitting", tries >= 15
      ? { status: "unknown", tries, error_code: "no_answer", error_message: "VidLab never answered, so we can't tell if this one ran. Look at your list on vidlab.ai before you make it again.", finished_at: now() }
      : { tries, error_message: "Slow connection to VidLab. Trying again by itself. You won't be charged twice." }) ?? job;
  }
}

/** Takes booked jobs and sends them. Only one caller can win each job. */
export async function dispatch(job: Job): Promise<Job> {
  if (job.status !== "reserved") return job;
  let request;
  try {
    const built = await buildInput(job.spec as Spec, job.user_id, true);
    request = { model: built.model.id, input: built.input };
  } catch (e) {
    const x = explain(e);
    return await patchJob(job.id, "status=eq.reserved", { status: "failed", charged_usd: 0, error_code: x.code || "settings", error_message: x.message, finished_at: now() }) ?? job;
  }
  const won = await patchJob(job.id, "status=eq.reserved", { status: "submitting", request });
  return won ? await send(won) : job;
}

const EXT: Record<string, string> = { "video/mp4": "mp4", "video/quicktime": "mov", "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "audio/mpeg": "mp3", "audio/mp3": "mp3", "audio/wav": "wav", "audio/x-wav": "wav", "audio/mp4": "m4a", "audio/ogg": "ogg" };
const MIME: Record<string, string> = { "audio/mp3": "audio/mpeg", "audio/x-wav": "audio/wav" };

async function save(job: Job, g: Job): Promise<Job> {
  const stale = new Date(Date.now() - 180_000).toISOString();
  const charged = Number(g.price_usd ?? job.quoted_usd);
  const claim = { status: "saving", progress: 100, charged_usd: Math.max(0, charged) };
  // Two plain steps on purpose: with an "or" filter the database API updates the row but reports nothing back.
  const mineNow = await patchJob(job.id, "status=in.(queued,running,submitting,save_failed)", claim) ??
    await patchJob(job.id, "status=eq.saving&updated_at=lt." + encodeURIComponent(stale), claim);
  if (!mineNow) return job;
  try {
    const outs = (g.outputs || []).filter((o: Job) => typeof o?.url === "string");
    if (!outs.length) throw new Error("VidLab sent no file");
    for (let i = 0; i < outs.length && i < 8; i++) {
      const url = new URL(outs[i].url);
      if (url.protocol !== "https:" && !env("STUDIO_TEST_VIDLAB")) throw new Error("bad file link");
      const r = await fetch(url, { signal: AbortSignal.timeout(90_000) });
      if (!r.ok) throw new Error("file " + r.status);
      let mime = String(outs[i].mime || r.headers.get("Content-Type") || "").split(";")[0].toLowerCase();
      mime = MIME[mime] || mime;
      if (!EXT[mime]) throw new Error("file type " + mime);
      const bytes = await r.arrayBuffer();
      if (!bytes.byteLength) throw new Error("empty file");
      if (bytes.byteLength > 50_000_000) throw fail(413, "too big");
      const path = `${job.user_id}/results/${job.id}-${i}.${EXT[mime]}`;
      await putObject(path, bytes, mime);
      const kind = mime.split("/")[0];
      await db("studio_files", "on_conflict=job_id,output_index", "POST", {
        user_id: job.user_id, role: job.kind === "voice" ? "voice" : "result", kind, mime_type: mime, name: ((job.title || "Presela").slice(0, 180) + "." + EXT[mime]),
        size_bytes: bytes.byteLength, seconds: Number(job.spec?.settings?.duration || 0), path, ready: true, permission: true, product_id: job.product_id, job_id: job.id, output_index: i,
      }, "resolution=merge-duplicates,return=minimal");
    }
    return await patchJob(job.id, "status=eq.saving", { status: "done", error_code: null, error_message: null, finished_at: now(), tries: 0 }) ?? job;
  } catch (e) {
    const big = (e as Fail)?.status === 413, tries = Number(job.tries || 0) + 1;
    console.error("save failed", job.id, String((e as Error)?.message).slice(0, 200));
    return await patchJob(job.id, "status=eq.saving", big || tries >= 40
      ? { status: "save_failed", tries, error_code: "save", error_message: big ? "It's done, but it's over 50 MB, so your storage can't hold it. Download it from vidlab.ai within 30 days." : "It's done and paid for, but it couldn't be saved. Make room in your library, then tap Save again. VidLab keeps it for 30 days." }
      : { status: "running", tries, error_message: "It's done. Still saving it." }) ?? job;
  }
}

/** Looks at one job and moves it forward. Safe to call at the same time from anywhere. */
export async function advance(job: Job, force = false): Promise<Job> {
  const age = Date.now() - Date.parse(job.updated_at);
  if (job.status === "reserved") return age > 20_000 || force ? dispatch(job) : job;
  if (job.status === "submitting") {
    if (!job.request || age < 15_000 && !force) return job;
    const again = await patchJob(job.id, "status=eq.submitting&updated_at=eq." + encodeURIComponent(job.updated_at), {});
    return again ? send(again) : job;
  }
  if (!job.provider_id || !["queued", "running", "saving", "save_failed"].includes(job.status)) return job;
  if (job.status === "saving" && age < 180_000) return job;
  if (job.status === "save_failed" && !force) return job;
  let g: Job;
  try { const d = await vid("/v1/generations/" + encodeURIComponent(job.provider_id)); g = d.id ? d : d.data; }
  catch (e) {
    if (isVid(e) && /generation_not_found/.test(e.code)) return await patchJob(job.id, "", { status: "failed", charged_usd: 0, error_code: e.code, error_message: "VidLab lost this one. Try again.", finished_at: now() }) ?? job;
    return job; // VidLab didn't answer. Keep what we know and look again soon.
  }
  if (g.status === "succeeded") return save(job, g);
  if (g.status === "failed") return await patchJob(job.id, "status=in.(queued,running)", {
    status: "failed", charged_usd: 0, progress: null, error_code: String(g.error?.code || "failed"), error_message: plain(String(g.error?.code || ""), text(g.error?.message, 200)), finished_at: now(),
  }) ?? job;
  const progress = Number.isFinite(g.progress) && g.progress >= 0 && g.progress <= 100 ? g.progress : null;
  return await patchJob(job.id, "status=in.(queued,running)", { status: g.status === "running" ? "running" : "queued", progress }) ?? job;
}
export const ACTIVE = "status=in.(reserved,submitting,queued,running,saving)&kind=neq.text";

export function guard(...parts: unknown[]) {
  const bad = checkText(parts.filter((x) => typeof x === "string").join("\n")).find((x) => x.level === "block");
  if (bad) throw fail(400, bad.text, "rules");
}
