// Small building blocks used by every screen.
export const $ = (s, r = document) => r.querySelector(s);
export function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'class') e.className = v;
    else if (k === 'data') Object.assign(e.dataset, v);
    else if (k === 'vars') for (const [a, b] of Object.entries(v)) e.style.setProperty(a, b);
    else if (k in e && !['list', 'form', 'type', 'role'].includes(k) && typeof v !== 'string' || ['value', 'checked', 'muted'].includes(k)) e[k] = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...kids.flat(9).filter((x) => x !== null && x !== undefined && x !== false));
  return e;
}
/** Swaps what's inside an element. Skips empty bits. */
export const put = (e, ...kids) => e.replaceChildren(...kids.flat(9).filter((x) => x !== null && x !== undefined && x !== false));
const P = {
  make: 'M12 3v18M3 12h18', bolt: 'M13 2 4 14h7l-1 8 9-12h-7l1-8Z', library: 'M4 5h16v14H4zM9 5v14M4 10h5M4 14h5', heart: 'M12 20s-7.500-4.600-9-9.200C2 7.500 4 5 7 5c2 0 3.700 1.100 5 3 1.300-1.900 3-3 5-3 3 0 5 2.500 4 5.800C19.500 15.400 12 20 12 20Z', gear: 'M12 8.500a3.500 3.500 0 1 0 0 7 3.500 3.500 0 0 0 0-7ZM19 12l2-1.500-2-3.500-2.400 1a7 7 0 0 0-1.700-1L14.500 4h-5l-.4 3a7 7 0 0 0-1.700 1L5 7 3 10.500 5 12l-2 1.500L5 17l2.400-1a7 7 0 0 0 1.700 1l.4 3h5l.4-3a7 7 0 0 0 1.700-1l2.400 1 2-3.500L19 12Z',
  check: 'm5 12.500 4.500 4.500L19 7.500', x: 'M6 6l12 12M18 6 6 18', down: 'M12 4v11m-5-4.500 5 5 5-5M5 20h14', edit: 'M4 20h4L19 9l-4-4L4 16v4ZM13.500 6.500l4 4', trash: 'M5 7h14M9 7V4h6v3m-8 0 1 13h8l1-13', again: 'M20 11a8 8 0 1 0-2.300 6.300M20 5v6h-6', play: 'M8 5v14l11-7-11-7Z', pause: 'M8 5v14M16 5v14', plus: 'M12 5v14M5 12h14', link: 'M10 14a4 4 0 0 0 5.700 0l3-3a4 4 0 0 0-5.700-5.700l-1 1M14 10a4 4 0 0 0-5.700 0l-3 3A4 4 0 0 0 11 18.700l1-1', photo: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15.500 9.500h.01', wand: 'M5 19 15 9M14 4v3M19 9h3M17.500 5.500l1.500-1.500M12.500 6.500l5 5', mic: 'M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3ZM6 11a6 6 0 0 0 12 0M12 17v4', film: 'M4 5h16v14H4zM8 5v14M16 5v14M4 9.500h4M4 14.500h4M16 9.500h4M16 14.500h4', out: 'M14 5H5v14h9M10 12h11m-3.500-3.500L21 12l-3.500 3.500', search: 'M11 5a6 6 0 1 0 0 12 6 6 0 0 0 0-12ZM15.500 15.500 20 20', cut: 'M6.500 4a2.500 2.500 0 1 0 0 5 2.500 2.500 0 0 0 0-5ZM6.500 15a2.500 2.500 0 1 0 0 5 2.500 2.500 0 0 0 0-5ZM8.500 8l11 9M8.500 16l11-9', up: 'm6 15 6-6 6 6', dn: 'm6 9 6 6 6-6', text: 'M5 6h14M12 6v13', user: 'M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM4.500 20c1-4 4-6 7.500-6s6.500 2 7.500 6', back: 'M15 5l-7 7 7 7', copy: 'M9 9h11v11H9zM5 15H4V4h11v1', warn: 'M12 4 2.500 20h19L12 4ZM12 10v4M12 17h.01', money: 'M3 6h18v12H3zM12 9.500a2.500 2.500 0 1 0 0 5 2.500 2.500 0 0 0 0-5Z', disk: 'M4 7c0-1.700 3.600-3 8-3s8 1.300 8 3-3.600 3-8 3-8-1.300-8-3ZM4 7v10c0 1.700 3.600 3 8 3s8-1.300 8-3V7M4 12c0 1.700 3.600 3 8 3s8-1.300 8-3',
};
export function icon(name, size = 20) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', width: size, height: size, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', class: 'i i-' + name })) s.setAttribute(k, v);
  p.setAttribute('d', P[name] || P.x); s.append(p); return s;
}
/** $0.25, or cents when it is under a dime. */
export function money(n) {
  n = Number(n) || 0;
  if (n > 0 && n < 0.1) { const c = n * 100; return (c < 0.1 ? 'under 0.1' : c < 1 ? c.toFixed(1) : (Math.round(c * 10) / 10).toString()) + '¢'; }
  const d = Math.round(n * 1000) % 10 ? 3 : 2;
  return '$' + n.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
}
export const spent = (n) => '$' + (Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** Money you have. Rounds down, so it never shows more than there is. */
export const wallet = (n) => '$' + (Math.floor((Number(n) || 0) * 100 + 1e-6) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const size = (b) => b >= 1e9 ? (b / 1e9).toFixed(b % 1e9 ? 2 : 0) + ' GB' : Math.max(b ? 1 : 0, Math.round(b / 1e6)) + ' MB';
export function toast(text, kind = '', ms = 5200) {
  const box = $('#toasts'); for (const t of [...box.children]) if (t.textContent === text) t.remove();
  const t = h('div', { class: 'toast ' + kind, role: kind === 'bad' ? 'alert' : 'status' }, text);
  box.append(t); setTimeout(() => { t.classList.add('bye'); setTimeout(() => t.remove(), 250); }, ms);
}
/** Runs a button's work once at a time. Shows a spinner, and plain words if it fails. */
export async function act(btn, fn) {
  if (btn?.dataset.busy) return; if (btn) { btn.dataset.busy = '1'; btn.disabled = true; }
  try { return await fn(); } catch (e) { toast(e.message || 'That didn\'t work. Try again.', 'bad'); if (!e.shown && !e.status) console.error(e); }
  finally { if (btn) { delete btn.dataset.busy; btn.disabled = false; } }
}
export function btn(label, fn, { kind = 'soft', ico, title, ...rest } = {}) {
  const b = h('button', { type: 'button', class: 'btn ' + kind, title, 'aria-label': title && !label ? title : undefined, ...rest }, ico && icon(ico, 18), label && h('span', {}, label));
  b.addEventListener('click', () => act(b, () => fn(b))); return b;
}
/** A pop-up. Returns the picked value, or null when closed. */
export function sheet({ title, body, actions = [], wide, cls = '' }) {
  return new Promise((ok) => {
    const d = h('dialog', { class: 'sheet ' + (wide ? 'wide ' : '') + cls, 'aria-label': title }); let v = null;
    const close = (x = null) => { v = x; d.close(); };
    d.append(h('div', { class: 'sheet-in' }, h('header', {}, h('h2', {}, title), btn('', () => close(), { kind: 'ghost', ico: 'x', title: 'Close' })),
      h('div', { class: 'sheet-body' }, typeof body === 'function' ? body(close) : body),
      actions.length ? h('footer', {}, actions.map((a) => btn(a.label, async () => { const r = a.run ? await a.run() : a.value; if (r !== false) close(r ?? a.value ?? true); }, { kind: a.kind || 'soft', ico: a.ico }))) : null));
    d.addEventListener('click', (e) => { if (e.target === d) close(); });
    d.addEventListener('close', () => { for (const m of d.querySelectorAll('video,audio')) { m.pause(); m.removeAttribute('src'); } d.remove(); ok(v); });
    document.body.append(d); d.showModal();
  });
}
export const ask = (title, text, yes, kind = 'main') => sheet({ title, body: h('p', { class: 'lead' }, text), actions: [{ label: 'Not now', value: null, run: () => null }, { label: yes, kind, value: true }] }).then((v) => v === true);
export function field(label, input, hint) { const id = 'f' + Math.random().toString(36).slice(2, 9); (input.matches?.('input,textarea,select') ? input : input.querySelector?.('input,textarea,select'))?.setAttribute('id', id); return h('div', { class: 'field' }, h('label', { for: id }, label), input, hint && h('small', {}, hint)); }
export function select(options, value, onchange, props = {}) { const s = h('select', { ...props, onchange: () => onchange(s.value) }, options.map(([v, t]) => h('option', { value: v }, t))); s.value = value; return h('div', { class: 'select' }, s, icon('dn', 16)); }
export function area(value, oninput, props = {}) {
  const t = h('textarea', { rows: 1, ...props, value, oninput: () => { fit(); oninput(t.value); } }); const fit = () => { t.style.height = 'auto'; t.style.height = Math.min(t.scrollHeight + 2, 520) + 'px'; };
  new ResizeObserver(([e], o) => { if (!t.isConnected && t.dataset.on) return o.disconnect(); t.dataset.on = 1; if (e.contentRect.width !== t._w) { t._w = e.contentRect.width; fit(); } }).observe(t); return t;
}
export const tabs = (items, on, pick, label) => h('div', { class: 'tabs', role: 'tablist', 'aria-label': label }, items.map(([k, t]) => h('button', { type: 'button', role: 'tab', 'aria-selected': String(k === on), onclick: () => pick(k) }, t)));
export function toggle(label, on, fn, hint) { const c = h('input', { type: 'checkbox', role: 'switch', checked: on, onchange: () => fn(c.checked) }); return h('label', { class: 'toggle' }, h('span', {}, h('b', {}, label), hint && h('small', {}, hint)), c, h('i', { 'aria-hidden': 'true' })); }
export function dropzone(text, accept, multiple, onfiles) {
  const inp = h('input', { type: 'file', accept, multiple, 'aria-label': text, onchange: () => { const f = [...inp.files]; inp.value = ''; if (f.length) onfiles(f); } });
  const z = h('label', { class: 'drop' }, icon('photo', 24), h('span', {}, text), inp);
  for (const n of ['dragenter', 'dragover']) z.addEventListener(n, (e) => { e.preventDefault(); z.classList.add('over'); });
  z.addEventListener('dragleave', () => z.classList.remove('over')); z.addEventListener('drop', (e) => { e.preventDefault(); z.classList.remove('over'); const f = [...e.dataTransfer.files]; if (f.length) onfiles(multiple ? f : f.slice(0, 1)); });
  return z;
}
export const fileName = (s) => String(s || 'Presela').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').replace(/[. ]+$/, '').trim().slice(0, 120) || 'Presela';
