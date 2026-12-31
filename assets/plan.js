// Video styles, the scene plan, and the full prompt built from it.
import { showPrice, wordCount } from '../supabase/functions/_shared/rules.js';
export * from '../supabase/functions/_shared/rules.js';

// Each part: [share of the time, its job, what we see, camera, sound, what they say, words on screen]
export const STYLES = [
  { id: 'talk', name: 'Person talking', blurb: 'One person tells you about it, face to face.', hook: 'Stop. You need to see this.', beats: [
    [.18, 'hook', 'The person holds the phone at arm\'s length and looks right at us, eyebrows up, like they just found something.', 'Selfie, a little shaky', 'Quiet room, phone mic', '{hook}', '{hook}'],
    [.34, 'show it', 'They lift {p} into the picture and turn it slowly so we see every side.', 'Selfie, leans in close', 'Soft tap as they pick it up', 'This little thing right here.', 'LOOK AT THIS'],
    [.30, 'use it', 'They use {p} once, the way it is meant to be used, right in front of the camera.', 'Tilts down to their hands, then back up', 'The real sound of the product', 'Watch. That is all you do.', 'THAT EASY'],
    [.18, 'price', 'They hold {p} next to their face and nod.', 'Holds still', 'Quiet room', '{price}', '{pricetext}']] },
  { id: 'fix', name: 'Problem, then fix', blurb: 'Show the annoying moment, then the fix.', hook: 'Not this again.', beats: [
    [.22, 'the problem', 'A close look at the annoying moment this product is made for. The person lets out a big sigh.', 'Hand-held, moves in close', 'A sigh, normal room noise', '{hook}', '{hook}'],
    [.22, 'try and fail', 'The person tries to deal with it by hand. It goes badly. They stop and look at the camera.', 'Hand-held, wobbles', 'Fumbling, something drops', 'Every single time.', 'EVERY TIME'],
    [.36, 'the fix', 'They grab {p} and use it. The problem is gone. We see it happen in one go.', 'Follows the hands', 'The real sound of the product', 'So I grabbed this. Watch.', 'NOW WATCH'],
    [.20, 'price', 'They hold up {p} and shake their head, smiling.', 'Tilts up to their face', 'A small laugh', '{price}', '{pricetext}']] },
  { id: 'demo', name: 'Product demo', blurb: 'Hands only. See it work up close.', hook: 'Watch what this does.', beats: [
    [.18, 'hook', 'Hands put {p} down on a table, right in the middle of the picture.', 'From above, hand-held', 'A solid tap on the table', '{hook}', '{hook}'],
    [.30, 'part one', 'Hands show the main part of {p} up close and move it.', 'Slowly moves in', 'The real sound of the product', 'See this part?', 'SEE THIS?'],
    [.34, 'it works', 'Hands use {p} for real, start to finish, with no cuts.', 'Close, follows the hands', 'The real sound of the product', 'Just like that.', 'JUST LIKE THAT'],
    [.18, 'price', 'Hands hold {p} up to the camera.', 'Holds still', 'Quiet room', '{price}', '{pricetext}']] },
  { id: 'unbox', name: 'Unboxing', blurb: 'Rip it open and see it for the first time.', hook: 'It finally came.', beats: [
    [.20, 'hook', 'The person drops a plain brown box on the kitchen table. No logos on it.', 'Hand-held, from the front', 'Box thud', '{hook}', '{hook}'],
    [.26, 'open it', 'They tear the tape and pull the box open fast.', 'Moves over the box', 'Tape rip, cardboard', 'Okay, let\'s see it.', 'LET\'S SEE'],
    [.36, 'first look', 'They lift {p} out, turn it around, and try it right away.', 'Close on the hands', 'Paper rustle, the real sound of the product', 'Oh, that is good.', 'OH WOW'],
    [.18, 'price', 'They hold up {p} with the open box behind it.', 'Holds still', 'Quiet room', '{price}', '{pricetext}']] },
  { id: 'funny', name: 'Funny surprise', blurb: 'A normal moment that goes sideways.', hook: 'Don\'t tell my husband.', beats: [
    [.24, 'normal moment', 'A calm, boring home moment. The person talks quietly to the camera like it is a secret.', 'Selfie, whispering close', 'Quiet house, a TV far away', '{hook}', '{hook}'],
    [.28, 'surprise', 'Out of nowhere they pull out {p} from a silly place and act like that is normal.', 'Quick shaky move', 'A goofy thump', 'What? I use it for everything.', 'WAIT, WHAT?'],
    [.30, 'it works', 'They use {p} with a very serious face. It works great. They stare at the camera.', 'Slow move in on their face', 'The real sound of the product', 'You\'re jealous.', 'IT WORKS'],
    [.18, 'price', 'They laugh and hold up {p}.', 'Shakes from laughing', 'Real laughing', '{price}', '{pricetext}']] },
  { id: 'before', name: 'Before and after', blurb: 'Same spot, two looks. Big change.', hook: 'Look at this mess.', beats: [
    [.26, 'before', 'The before: the spot or the moment looks bad. The person points at it.', 'Hand-held, moves across it', 'Normal room noise', '{hook}', '{hook}'],
    [.34, 'use it', 'The person uses {p} in the same spot.', 'Close on the hands', 'The real sound of the product', 'Give it one second.', 'ONE SECOND'],
    [.22, 'after', 'The after: the very same spot from the very same angle, now looking great.', 'Same move as the first shot', 'A happy "huh"', 'Same spot. Look at it now.', 'AFTER'],
    [.18, 'price', 'They set {p} down in the spot, facing us.', 'Holds still', 'Quiet room', '{price}', '{pricetext}']] },
];
export const COPY = { id: 'copy', name: 'Copy a video\'s shape', blurb: 'Add a video you like. We keep the timing, not the words.', hook: 'Your own words here' };
export const styleOf = (id) => STYLES.find((s) => s.id === id) || (id === 'copy' ? COPY : null);

const upper = (s) => String(s).toUpperCase().replace(/[.!]+$/, '');
export function priceLine(product) { const p = showPrice(product?.price_usd); return { say: p ? `It's ${p}. Go grab one.` : 'Go grab one.', words: p ? `ONLY ${p}` : 'GET YOURS' }; }
function fill(t, { hook, product }) { const pr = priceLine(product), name = product?.short_name ? 'the ' + product.short_name.toLowerCase() : 'the product'; return t.replace('{hook}', hook).replace('{pricetext}', pr.words).replace('{price}', pr.say).replaceAll('{p}', name); }
/** A free ready-to-use plan, before the helper writes a better one. */
export function skeleton(d, product) {
  const secs = d.seconds, hook = d.hook || styleOf(d.style)?.hook || 'Watch this.', ctx = { hook, product };
  if (d.style === 'copy' && d.shape?.beats?.length) {
    const len = d.shape.seconds || d.shape.beats.at(-1).end || secs, last = d.shape.beats.length - 1, pr = priceLine(product);
    return times(d.shape.beats.map((b, i) => ({ share: Math.max(.05, (b.end - b.start) / len), see: fill(i === last ? 'The person holds up {p}.' : i === 0 ? 'The person looks at the camera and starts right away.' : 'The person uses {p}.', ctx), camera: b.shot, sound: 'Phone mic, normal room', say: i === 0 ? hook : i === last ? pr.say : '', words: i === 0 ? upper(hook) : i === last ? pr.words : '', job: b.job })), secs);
  }
  return times((styleOf(d.style)?.beats || STYLES[0].beats).map(([share, job, see, camera, sound, say, words]) => ({ share, job, see: fill(see, ctx), camera, sound, say: fill(say, ctx), words: words === '{hook}' ? upper(hook) : fill(words, ctx) })), secs);
}
export function times(scenes, secs) {
  const total = scenes.reduce((n, s) => n + (s.share ?? (s.end - s.start)), 0) || 1; let at = 0, acc = 0;
  return scenes.map(({ share, ...s }, i) => { const start = at; acc += share ?? (s.end - s.start); at = i === scenes.length - 1 ? secs : Math.max(start + .5, Math.round(acc / total * secs * 2) / 2); return { ...s, start, end: at }; });
}
export const swapHook = (scenes, hook) => scenes.map((s, i) => i ? s : { ...s, say: hook, words: upper(hook) });
export const talkTooLong = (scenes, secs) => wordCount(scenes.map((s) => s.say).join(' ')) > secs * 2.9;

const list = (a, b) => a === b ? `picture ${a}` : `pictures ${a} to ${b}`;
export const LOOK = 'A real person filmed this on an iPhone at home. Hand-held with small natural shakes. Normal room light. Everyday clothes, real skin, a lived-in home. Phone-mic sound. It is not a movie and not a studio: no filters, no slow motion, no background music, no perfect lighting.';
/** Everything VidLab gets, in order: product photos, then the person, then the room. */
export function buildPrompt({ product, scenes, seconds, person, room, photos = 0, personPic, roomPic, sound = true }) {
  let n = photos; const out = [`Vertical 9:16 phone video, ${seconds} seconds long. ${LOOK}`];
  if (product) out.push(`THE PRODUCT: ${product.name}. ${photos ? `It must look exactly like it does in ${list(1, photos)}: same shape, same color, same size, same parts, same printing. Never change it, never add parts to it, never swap it for another one. Use the pictures only to see the product, not as a frame of the video.` : ''}`.trim());
  if (person || personPic) out.push(`THE PERSON: ${person || 'One normal person.'}${personPic ? ` ${list(++n, n)[0].toUpperCase() + list(n, n).slice(1)} shows this person.` : ''} The same face, hair and clothes in every second.`);
  if (room || roomPic) out.push(`THE ROOM: ${room || 'One normal room.'}${roomPic ? ` ${list(++n, n)[0].toUpperCase() + list(n, n).slice(1)} shows this room.` : ''} The same room and the same light in every second.`);
  out.push('SECOND BY SECOND');
  for (const s of scenes) out.push([`${s.start}s to ${s.end}s: ${s.see}`, s.camera && `Camera: ${s.camera}.`, sound && s.sound && `Sound: ${s.sound}.`, sound && (s.say ? `Spoken out loud, in a normal voice: "${s.say}"` : 'Nobody talks.')].filter(Boolean).join(' ').replace(/\.\./g, '.'));
  out.push(`RULES: ${sound ? 'Only the lines above are spoken, word for word, and the mouth matches the words. ' : ''}Hands have five fingers and hold the product the right way. No text, captions, subtitles, logos, stickers or watermarks anywhere in the picture.`);
  return out.join('\n\n');
}
const cap = (w, i) => i && /^(in|on|at|for|with|or|by|up)$/i.test(w) ? w.toLowerCase() : w[0].toUpperCase() + w.slice(1);
const DROP = /^(the|a|an|my|your|this|that|is|are|i|it|to|do|did|of|and)$/i;
export function hookName(hook) { const w = String(hook || '').replace(/[^\w\s$'-]/g, ' ').split(/\s+/).filter(Boolean); const k = w.filter((x) => !DROP.test(x)); return (k.length >= 2 ? k : w).slice(0, 4).map(cap).join(' ') || 'Video'; }
export function shortName(t) { const w = String(t || '').split(/\s[-–|]\s|\swith\s|\(|,/i)[0].replace(/\b\d+[- ]in[- ]\d+\b/gi, '').replace(/\s+/g, ' ').trim().split(' '); return (w.length > 3 ? w.slice(-3) : w).join(' ') || 'Product'; }
export const videoTitle = (product, hook, v) => `${product?.short_name || 'Video'} - ${hookName(hook)} - V${v}`;
/** The lengths a model can do. Some only do set lengths, like 4, 6 or 8 seconds. */
export function lengths(m) { const d = m?.params?.duration || {}, v = d.values?.map(Number).sort((a, b) => a - b); return v?.length ? { min: v[0], max: v.at(-1), snap: (s) => v.reduce((a, b) => Math.abs(b - s) < Math.abs(a - s) ? b : a) } : { min: Math.max(4, d.min || 4), max: Math.min(45, d.max || 45), snap(s) { return Math.min(this.max, Math.max(this.min, Math.round(s))); } }; }
/** Best model right now: Wan 4 first, then the cheapest good one. */
export function bestModel(models, pref) {
  const up = models.filter((m) => m.status === 'operational' && m.params?.duration && m.params.prompt), fits = (m) => m.params.aspect_ratio?.values?.includes('9:16') && m.params.images && m.params.generate_audio && (m.params.duration.max ?? 0) >= 10;
  const low = (m) => Math.min(...Object.entries(m.prices || {}).filter(([k]) => !k.includes('+')).map(([, v]) => +v).filter((v) => v > 0));
  const by = (a, b) => low(a) - low(b), mine = pref && up.find((m) => m.id === pref); if (mine) return { model: mine, why: 'yours' };
  const wan = up.filter((m) => /^wan[- ]?4/i.test(m.id) && fits(m)).sort(by)[0]; if (wan) return { model: wan, why: 'wan' };
  const good = up.filter(fits).sort((a, b) => (b.featured - a.featured) || by(a, b)); return { model: good[0] || up.sort(by)[0] || null, why: 'fallback' };
}
