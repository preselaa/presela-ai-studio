// VidLab calls this when a video is done, and the database calls it once a minute.
// There is no login here, so every call must carry a signature only our database can make.
// It never reads anything from the caller except which job to look at.
import { ACTIVE, advance, db, isUuid, rpc } from "../_shared/core.ts";

function same(a: string, b: string) {
  if (!a || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method !== "POST") return reply(405, { error: "Use POST." });
  try {
    const q = new URL(req.url).searchParams, id = q.get("job");
    const subject = id ? (isUuid(id) ? id : "") : "cron";
    if (!subject) return reply(401, { error: "Not allowed." });
    const sig = id ? q.get("sig") || "" : req.headers.get("x-studio-sig") || "";
    if (!/^[0-9a-f]{64}$/.test(sig) || !same(sig, String(await rpc("studio_hook_sig", { p: subject })))) return reply(401, { error: "Not allowed." });
    const jobs = await db("studio_jobs", (id ? "id=eq." + id : ACTIVE) + "&order=updated_at.asc&limit=" + (id ? 1 : 6));
    for (const j of jobs) { try { await advance(j); } catch (e) { console.error("advance", j.id, String((e as Error)?.message).slice(0, 200)); } }
    return reply(200, { ok: true });
  } catch (e) {
    console.error("hook", String((e as Error)?.message).slice(0, 200));
    return reply(500, { error: "Try again." });
  }
});
