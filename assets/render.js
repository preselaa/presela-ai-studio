// Draws the finished ad. The preview and the export use the same drawing, so what you see is what you get.
export const W = 1080, H = 1920, FPS = 30;
export const clipLen = (c) => Math.max(0, c.end - c.start);
export const clipsLen = (E) => E.clips.reduce((n, c) => n + clipLen(c), 0);
export const total = (E) => clipsLen(E) + (E.card.on ? E.card.seconds : 0);
export function clipAt(E, t) { let at = 0; for (let i = 0; i < E.clips.length; i++) { const n = clipLen(E.clips[i]); if (t < at + n - 1e-6) return { i, clip: E.clips[i], t: E.clips[i].start + (t - at), at }; at += n; } return null; }
export const fonts = () => Promise.all([document.fonts.load('900 80px Montserrat'), document.fonts.load('800 80px Outfit')]).catch(() => {});

function wrap(ctx, text, max) { const out = []; for (const para of text.split('\n')) { let line = ''; for (const w of para.split(/\s+/)) { const next = line ? line + ' ' + w : w; if (line && ctx.measureText(next).width > max) { out.push(line); line = w; } else line = next; } out.push(line); } return out.filter(Boolean); }
const rr = (ctx, x, y, w, h, r) => { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); };
const ease = (x) => 1 - Math.pow(1 - Math.min(1, Math.max(0, x)), 3);
export function cover(ctx, src, sw, sh) { const k = Math.max(W / sw, H / sh), w = sw * k, h = sh * k; ctx.drawImage(src, (W - w) / 2, (H - h) / 2, w, h); }
/** Spots keep clear of the buttons and names TikTok and Reels draw on top. */
const SPOT = { top: 300, middle: 860, low: 1330 };
export function bigText(ctx, text, { spot = 'top', look = 'bold', p = 1 } = {}) {
  let s = 112, lines; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; do { ctx.font = `900 ${s}px Montserrat, sans-serif`; lines = wrap(ctx, text, 900); s -= 6; } while ((lines.length > 3 || lines.some((l) => ctx.measureText(l).width > 920)) && s > 48); s += 6;
  const lh = s * 1.16, k = .86 + .14 * ease(p); ctx.save(); ctx.translate(W / 2, SPOT[spot] ?? SPOT.top); ctx.scale(k, k);
  lines.forEach((l, i) => { const y = i * lh; if (look === 'box') { const w = ctx.measureText(l).width + 56; ctx.fillStyle = '#fff'; rr(ctx, -w / 2, y - lh / 2 + 2, w, lh, 20); ctx.fill(); ctx.fillStyle = '#0b1a38'; ctx.fillText(l, 0, y + 4); } else { ctx.lineJoin = 'round'; ctx.lineWidth = s * .2; ctx.strokeStyle = '#000'; ctx.strokeText(l, 0, y); ctx.fillStyle = look === 'yellow' ? '#ffe14d' : '#fff'; ctx.fillText(l, 0, y); } }); ctx.restore();
}
export function caption(ctx, text) { ctx.font = '800 62px Montserrat, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; const lines = wrap(ctx, text, 840); lines.forEach((l, i) => { const y = 1500 - (lines.length - 1 - i) * 76; ctx.lineJoin = 'round'; ctx.lineWidth = 14; ctx.strokeStyle = 'rgba(0,0,0,.9)'; ctx.strokeText(l, W / 2, y); ctx.fillStyle = '#fff'; ctx.fillText(l, W / 2, y); }); }
export function endCard(ctx, c, img, t) {
  const g = ctx.createLinearGradient(0, 0, W, H); g.addColorStop(0, '#0d1c3c'); g.addColorStop(1, '#2a5ba8'); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H); const p = ease(t / .35); ctx.save(); ctx.globalAlpha = p; ctx.translate(W / 2, 0); ctx.scale(.94 + .06 * p, .94 + .06 * p); ctx.translate(-W / 2, 0); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  let y = 330; if (img) { const s = 780, iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height, k = Math.max(s / iw, s / ih); ctx.save(); rr(ctx, (W - s) / 2, y, s, s, 56); ctx.clip(); ctx.fillStyle = '#fff'; ctx.fillRect((W - s) / 2, y, s, s); ctx.drawImage(img, W / 2 - iw * k / 2, y + s / 2 - ih * k / 2, iw * k, ih * k); ctx.restore(); y += s + 110; } else y = 760;
  if (c.name) { let s = 78; do { ctx.font = `800 ${s}px Outfit, sans-serif`; s -= 4; } while (ctx.measureText(c.name).width > 920 && s > 40); ctx.fillStyle = '#fff'; ctx.fillText(c.name, W / 2, y); y += 150; }
  if (c.price) { ctx.font = '900 190px Montserrat, sans-serif'; const w = ctx.measureText(c.price).width; let ww = 0; if (c.was) { ctx.font = '800 92px Montserrat, sans-serif'; ww = ctx.measureText(c.was).width + 44; const x = W / 2 - (w + ww) / 2 + (ww - 44) / 2; ctx.fillStyle = '#a9c4e8'; ctx.fillText(c.was, x, y + 22); ctx.strokeStyle = '#ff8a7a'; ctx.lineWidth = 10; ctx.beginPath(); ctx.moveTo(x - (ww - 44) / 2 - 8, y + 30); ctx.lineTo(x + (ww - 44) / 2 + 8, y + 12); ctx.stroke(); ctx.font = '900 190px Montserrat, sans-serif'; } ctx.fillStyle = '#ffe14d'; ctx.fillText(c.price, W / 2 + ww / 2, y + 10); y += 180; }
  if (c.line) { let s = 60; do { ctx.font = `700 ${s}px Outfit, sans-serif`; s -= 4; } while (ctx.measureText(c.line).width > 900 && s > 32); ctx.fillStyle = '#c3eafb'; ctx.fillText(c.line, W / 2, y); } ctx.restore();
}
/** Everything on top of the video at second t. */
export function overlay(ctx, E, t, img) {
  const cl = clipsLen(E); if (t >= cl - 1e-6 && E.card.on) return endCard(ctx, E.card, img, t - cl);
  for (const x of E.texts) if (x.text.trim() && t >= x.start && t < x.end) bigText(ctx, x.text, { spot: x.spot, look: x.look, p: x.start === 0 ? 1 : (t - x.start) / .18 });
  if (E.capsOn) { const c = E.caps.find((x) => x.text.trim() && t >= x.start && t < x.end); if (c) caption(ctx, c.text); }
}

/** Makes the MP4 on this device. Free, 1080x1920, no watermark. */
export async function exportMp4(E, blobs, img, onpct, signal) {
  const mb = await import('./vendor/mediabunny.min.js'); await fonts();
  const { Output, Mp4OutputFormat, BufferTarget, CanvasSource, AudioBufferSource, Input, BlobSource, ALL_FORMATS, CanvasSink, AudioBufferSink, canEncodeVideo, canEncodeAudio } = mb;
  if (!await canEncodeVideo('avc', { width: W, height: H, bitrate: 6_500_000 }).catch(() => false)) throw new Error('This browser can\'t make MP4 videos. Open the studio in Chrome, on your phone or computer.');
  if (!await canEncodeAudio('aac', { numberOfChannels: 2, sampleRate: 48000, bitrate: 160_000 }).catch(() => false)) (await import('./vendor/aac-encoder.min.js')).registerAacEncoder();
  const len = total(E), n = Math.round(len * FPS), stop = () => { if (signal?.aborted) throw Object.assign(new Error('Export stopped.'), { stopped: true }); }; if (n < 1) throw new Error('Add a clip first.');
  const inputs = new Map(), open = async (id) => { if (!inputs.has(id)) { const i = new Input({ source: new BlobSource(blobs.get(id)), formats: ALL_FORMATS }); inputs.set(id, { i, v: await i.getPrimaryVideoTrack().catch(() => null), a: await i.getPrimaryAudioTrack().catch(() => null) }); } return inputs.get(id); };
  // ---- sound first
  const mix = new OfflineAudioContext(2, Math.ceil(len * 48000), 48000), lay = async (id, from, to, at, vol) => { const { a } = await open(id); if (!a || vol <= 0 || !await a.canDecode()) return; const gain = mix.createGain(); gain.gain.value = vol; gain.connect(mix.destination); for await (const { buffer, timestamp } of new AudioBufferSink(a).buffers(from, to)) { stop(); const skip = Math.max(0, from - timestamp), left = Math.min(buffer.duration, to - timestamp) - skip; if (left <= 0) continue; const s = mix.createBufferSource(); s.buffer = buffer; s.connect(gain); s.start(at + timestamp + skip - from, skip, left); } };
  let at = 0; for (const c of E.clips) { await lay(c.file_id, c.start, c.end, at, c.vol); at += clipLen(c); } if (E.voice?.file_id) await lay(E.voice.file_id, 0, Math.max(.1, len - E.voice.at), E.voice.at, E.voice.vol);
  const sound = await mix.startRendering(); onpct(.06);
  // ---- picture
  const canvas = Object.assign(document.createElement('canvas'), { width: W, height: H }), ctx = canvas.getContext('2d', { alpha: false }), out = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() }), vs = new CanvasSource(canvas, { codec: 'avc', bitrate: 6_500_000, keyFrameInterval: 2 }), as = new AudioBufferSource({ codec: 'aac', bitrate: 160_000 });
  out.addVideoTrack(vs, { frameRate: FPS }); out.addAudioTrack(as); await out.start();
  try {
    await as.add(sound); as.close(); let f = 0;
    for (let ci = 0, base = 0; ci < E.clips.length; ci++) {
      const c = E.clips[ci], end = base + clipLen(c), list = []; while (f + list.length < n && (f + list.length) / FPS < end - 1e-6) list.push(c.start + (f + list.length) / FPS - base); const { v } = await open(c.file_id); if (!v || !await v.canDecode()) throw new Error('This browser can\'t open one of the clips. Try Chrome.');
      for await (const w of new CanvasSink(v, { width: W, height: H, fit: 'cover', poolSize: 2 }).canvasesAtTimestamps(list)) { stop(); if (w) ctx.drawImage(w.canvas, 0, 0, W, H); overlay(ctx, E, f / FPS, img); await vs.add(f / FPS, 1 / FPS); f++; if (f % 6 === 0) { onpct(.06 + .92 * f / n); await new Promise((r) => setTimeout(r)); } } base = end;
    }
    for (; f < n; f++) { stop(); overlay(ctx, E, f / FPS, img); await vs.add(f / FPS, 1 / FPS); if (f % 6 === 0) onpct(.06 + .92 * f / n); }
    vs.close(); await out.finalize(); onpct(1); return new Blob([out.target.buffer], { type: 'video/mp4' });
  } catch (e) { await out.cancel().catch(() => {}); throw e; } finally { for (const { i } of inputs.values()) i.dispose?.(); }
}
