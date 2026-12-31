// The ad rules. One copy, used by both the website and the server.

/** "$9.95" -> "$9". Leaves "$12.50" and "$9" alone. */
export const cleanPrices = (t) => String(t ?? '').replace(/\$\s?(\d{1,3}(?:,\d{3})+|\d+)\.(?:95|99)\b/g, '$$$1');
export const showPrice = (n) => {
  const v = Number(n);
  if (!Number.isFinite(v) || v <= 0) return '';
  const cents = Math.round((v % 1) * 100);
  return '$' + (cents === 0 || cents >= 90 ? Math.floor(v) : v.toFixed(2));
};

const BLOCK = [
  [/launch\s+price/i, 'Take out "launch price".'],
  [/dies?\s+tonight/i, 'Take out "dies tonight".'],
];
const WARN = [
  [/\b(cures?|heals?|treats?|diagnos\w*|prevents?\s+(?:disease|illness|cancer)|clinically|doctor[- ]recommended|fda[- ]approved|relieves?\s+(?:pain|arthritis|anxiety)|pain relief|lose\s+\d+\s*(?:lbs?|pounds)|regrows?\s+hair)\b/i, 'This sounds like a medical claim. Say what it does, not what it fixes in the body.'],
  [/\b(\d[\d,]*\+?\s+(?:happy\s+)?(?:customers|reviews|buyers)|5[- ]?stars?|five[- ]stars?|as seen on|verified (?:buyer|customer)|real customer|customers? (?:say|love|rave)|everyone(?:'s| is) buying)\b/i, 'This sounds like a review or a customer. Only use it if it is real.'],
  [/\b(?:i'?m|i am|as) a (?:doctor|nurse|customer|dermatologist|physio\w*)\b/i, 'This pretends to be a customer or an expert. Change it.'],
];

/** @returns {{level:'block'|'warn', text:string, found:string}[]} */
export function checkText(t) {
  const s = String(t ?? ''), out = [];
  for (const [re, text] of BLOCK) { const m = s.match(re); if (m) out.push({ level: 'block', text, found: m[0] }); }
  for (const [re, text] of WARN) { const m = s.match(re); if (m) out.push({ level: 'warn', text, found: m[0] }); }
  if (/\$\s?\d[\d,]*\.(?:95|99)\b/.test(s)) out.push({ level: 'block', text: 'Write the price without .95, like $9.', found: s.match(/\$\s?\d[\d,]*\.(?:95|99)/)[0] });
  return out;
}
/** Used on everything the prompt helper writes, before you see it. */
export const scrub = (t) => cleanPrices(t)
  .replace(/\b(?:our\s+)?launch\s+price\b/gi, 'price')
  .replace(/[^.!?\n]*\bdies?\s+tonight\b[^.!?\n]*[.!?]?/gi, '').trim();

/** Rough school grade (Flesch-Kincaid). */
export function grade(t) {
  const s = String(t ?? '').trim(), words = s.match(/[a-z0-9$']+/gi) || [];
  if (words.length < 5) return 1;
  const sent = Math.max(1, (s.match(/[.!?\n]+/g) || []).length + (/[.!?]\s*$/.test(s) ? 0 : 1));
  const syl = words.reduce((n, w) => {
    w = w.toLowerCase().replace(/[^a-z]/g, '');
    if (w.length <= 3) return n + 1;
    return n + Math.max(1, (w.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, '').match(/[aeiouy]{1,2}/g) || []).length);
  }, 0);
  return Math.max(1, Math.round(0.39 * (words.length / sent) + 11.8 * (syl / words.length) - 15.59));
}
export const wordCount = (t) => (String(t ?? '').match(/[a-z0-9$']+/gi) || []).length;
