'use strict';
(() => {
const APP = 'DisplayCase', VERSION = '2.1', PAGE = 150;
/* Public app key from Dropbox. It is not a secret. With no key, syncing is hidden. */
const DROPBOX_KEY = 'nocfoy25ptg4c9m', SITE = 'https://thecritterpup.github.io/DisplayCase/', FILE = '/displaycase.json';
/* Ready-made categories offered on first launch, with the extra fields each one starts with. */
const READY = {
  'Music': ['Artist', 'Genre', 'Format', 'Year'], 'Movies': ['Genre', 'Format', 'Year'], 'Books': ['Author', 'Series', 'Genre', 'Format'],
  'Video games': ['Platform', 'Genre', 'Publisher'], 'Board games': ['Genre', 'Publisher', 'Players'], 'Card games': ['Genre', 'Publisher', 'Set'], 'Tabletop games': ['System', 'Genre', 'Publisher'],
  'Clothing': ['Brand', 'Size'], 'Coins': ['Country', 'Year', 'Condition'], 'Stamps': ['Country', 'Year', 'Face value', 'Condition'],
  'Action figures': ['Maker', 'Line', 'Size', 'Accessories'], 'Statues': ['Maker', 'Line', 'Size', 'Material', 'Switch-outs'], 'Miscellaneous collectibles': ['Maker', 'Year'], 'On the way': []
};
/* Ready-made categories that are only ever extra ones. */
const EXTRA = ['On the way'];
const $ = i => document.getElementById(i), view = $('view');
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 9);
const norm = s => String(s ?? '').trim();
const same = (a, b) => norm(a).toLowerCase() === norm(b).toLowerCase();
/* A to Z, passing over A, An and The at the start of a name. */
const collate = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' }), bare = n => n.replace(/^(?:(?:a|an|the)\s+(?=\S)|['"‘“]+)/i, '');
const az = (a, b) => collate.compare(bare(a.name), bare(b.name)) || collate.compare(a.name, b.name);
/* Anything can be typed as a link. It becomes clickable when it looks like a web address. */
const webAddress = s => { s = norm(s); return /^https?:\/\/\S+$/i.test(s) ? s : /^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}(:\d+)?([/?#]\S*)?$/i.test(s) ? 'https://' + s : null; };
/* How an item was obtained. Kept with the extra fields under fixed names, so older copies of the app pass them along untouched. */
const GOT = [['@date', 'Date obtained'], ['@how', 'Where or how you got it'], ['@from', 'Who it came from'], ['@gone', 'What happened to it']];
/* Why something is no longer here. Kept as plain words under @gone, and only counts while the item is not marked owned. */
const WENT = ['Given away', 'Sold', 'Traded', 'Lost', 'No longer have it'];
const goneOf = i => i.owned ? '' : norm(i.extra?.['@gone']);
const setHave = (i, v, why) => { i.owned = v; const x = { ...(i.extra || {}) }; delete x['@gone']; if (!v && why) x['@gone'] = why; i.extra = x; };
const shows = (i, v) => v === 'all' || v === 'own' && !!i.owned || v === 'gone' && !!goneOf(i) || v === 'not' && !i.owned && !goneOf(i);
const wentOptions = (now, none) => [...(none ? [['', none]] : []), ...WENT, ...(now && !WENT.includes(now) ? [now] : [])];
const hidden = k => k.startsWith('@');
/* A date is a day (2026-12-28), a year (2015), or whatever someone typed. */
const isDay = v => /^\d{4}-\d\d-\d\d$/.test(v || ''), isYear = v => /^\d{4}$/.test(v || '');
const dateText = v => isDay(v) ? new Date(v + 'T12:00').toLocaleDateString([], { dateStyle: 'long' }) : v;
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
let sayTimer;
function say(t) { clearTimeout(sayTimer); $('msg').textContent = ''; setTimeout(() => { $('msg').textContent = t; }, 80); sayTimer = setTimeout(() => { $('msg').textContent = ''; }, 8000); }

/* ---------- storage ---------- */
const empty = () => ({ app: 'displaycase', version: 2, started: false, cats: [], items: [], removed: {} });
let db, state = empty();
const openDb = () => new Promise((ok, no) => {
  const r = indexedDB.open('displaycase', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('kv');
  r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
});
/* Reads the newest saved copy and changes it in one step, so two open windows can't overwrite each other. */
function step(fn) {
  return new Promise((ok, no) => {
    const tx = db.transaction('kv', fn ? 'readwrite' : 'readonly'), s = tx.objectStore('kv'), g = s.get('state');
    let next, err;
    g.onsuccess = () => { try { next = g.result || empty(); if (fn) { fn(next); s.put(next, 'state'); } } catch (e) { err = e; tx.abort(); } };
    tx.oncomplete = () => ok(next); tx.onerror = tx.onabort = () => no(err || tx.error);
  });
}
const chan = 'BroadcastChannel' in window ? new BroadcastChannel('displaycase') : null;
let changes = 0;
async function change(fn) {
  try { state = await step(fn); changes++; chan?.postMessage(1); soon(); return true; }
  catch (e) { say('That could not be saved. ' + (e?.message || '')); return false; }
}
/* Photos and sounds live in their own store on this device, one record each: { type, data }. A file never changes once it is added.
   Each item keeps its list in extra['@files'] as text, so older copies of the app pass it along untouched. */
let shelf;
const openShelf = () => shelf ||= new Promise((ok, no) => { const q = indexedDB.open('displaycase-files', 1); q.onupgradeneeded = () => q.result.createObjectStore('files'); q.onsuccess = () => ok(q.result); q.onerror = () => { shelf = null; no(q.error); }; });
const shelfDo = async (mode, fn) => { const d = await openShelf(); return new Promise((ok, no) => { const tx = d.transaction('files', mode), g = fn(tx.objectStore('files')); tx.oncomplete = () => ok(g?.result); tx.onerror = tx.onabort = () => no(tx.error); }); };
const getFile = async id => { const f = await shelfDo('readonly', s => s.get(id)); return f ? new Blob([f.data], { type: f.type }) : null; };
const putFile = async (id, blob) => { const data = await blob.arrayBuffer(); await shelfDo('readwrite', s => s.put({ type: blob.type, data }, id)); };
const fileIds = () => shelfDo('readonly', s => s.getAllKeys());
const filesOf = i => { try { const a = JSON.parse(i?.extra?.['@files'] || '[]'); return Array.isArray(a) ? a.filter(f => f && /^[\w-]+$/.test(f.id) && (f.kind === 'photo' || f.kind === 'sound')) : []; } catch { return []; } };
const usedFiles = () => new Map(state.items.flatMap(i => filesOf(i).map(f => [f.id, f])));
const touch = x => { x.updated = Date.now(); return x; };
const catOf = (id, s = state) => s.cats.find(c => c.id === id);
const itemOf = (id, s = state) => s.items.find(i => i.id === id);
const kids = (id, s = state) => s.cats.filter(c => (c.parent || null) === (id || null)).sort(az);
function line(c, s = state) { const a = []; for (let n = 0; c && n < 50; n++) { a.unshift(c); c = catOf(c.parent, s); } return a; }
const path = (c, s) => line(c, s).map(x => x.name).join(', ');
function inside(id, s = state) { const all = new Set([id]); for (let grew = true; grew;) { grew = false; for (const c of s.cats) if (!all.has(c.id) && all.has(c.parent)) { all.add(c.id); grew = true; } } return all; }
const wordFor = c => [...line(c)].reverse().find(x => x.word)?.word || 'Owned';
const status = i => { const w = wordFor(catOf(i.cat)).toLowerCase(); return i.owned ? w : goneOf(i).toLowerCase() || 'not ' + w; };
/* Where an item is. Every item has one main category (cat). Any others are kept as text in extra['@also'], a list of category ids,
   so older copies of the app pass them along untouched. A category marked "second" is only used as an extra one. */
const alsoIds = i => { const v = i?.extra?.['@also']; if (!v) return []; try { const a = JSON.parse(v); return Array.isArray(a) ? a.filter(x => typeof x === 'string') : []; } catch { return []; } };
const setAlso = (i, ids) => { const a = [...new Set(ids)].filter(x => x && x !== i.cat), x = { ...(i.extra || {}) }; delete x['@also']; if (a.length) x['@also'] = JSON.stringify(a); i.extra = x; };
const placesOf = (i, s = state) => [...new Set([i.cat, ...alsoIds(i)])].filter(id => catOf(id, s));
const isIn = (i, set) => set.has(i.cat) || alsoIds(i).some(id => set.has(id));
const secondOnly = (c, s = state) => !!c && line(c, s).some(x => x.second);
const extraNames = (i, here) => placesOf(i).filter(id => id !== i.cat && id !== here && secondOnly(catOf(id))).map(id => catOf(id).name).join(', ');
/* Takes items out of some places. An item whose main category goes gets another one. False means it has nowhere left to be. */
function rehome(i, s, gone) {
  const left = [i.cat, ...alsoIds(i)].filter(id => !gone.has(id) && catOf(id, s)); if (!left.length) return false;
  if (gone.has(i.cat)) i.cat = left.find(id => !secondOnly(catOf(id, s), s)) || ensure(s, null, ['Unsorted'], []);
  setAlso(i, left); return true;
}
/* Deletes categories. Items stay if they are also somewhere else. */
function dropCats(s, set, dead = () => false) {
  const t = Date.now(); for (const id of set) s.removed[id] = t; s.cats = s.cats.filter(x => !set.has(x.id));
  s.items = s.items.filter(i => { if (!dead(i)) { if (!isIn(i, set)) return true; if (rehome(i, s, set)) { touch(i); return true; } } s.removed[i.id] = t; return false; });
}
const onlyIn = (i, set) => placesOf(i).every(id => set.has(id));
const fieldsAt = ids => { const a = []; for (const id of ids) for (const f of fieldsFor(catOf(id))) if (!a.some(y => same(y, f))) a.push(f); return a; };
const fieldsFor = c => { const a = []; for (const x of line(c)) for (const f of x.fields || []) if (!a.some(y => same(y, f))) a.push(f); return a; };
/* Finds or makes nested categories, so "DC\McFarlane" makes DC with McFarlane inside it. */
function ensure(s, parent, names, fields) {
  let at = parent || null;
  for (const n of names) {
    let c = s.cats.find(x => (x.parent || null) === at && same(x.name, n));
    if (!c) { c = touch({ id: uid(), name: n, parent: at, fields: at ? [] : [...(fields || READY[Object.keys(READY).find(k => same(k, n))] || [])] }); if (!at && EXTRA.some(k => same(k, n))) c.second = true; s.cats.push(c); }
    at = c.id;
  }
  return at;
}
const split = t => t.split(/[\\>]/).map(norm).filter(Boolean);

/* ---------- page helpers ---------- */
function el(tag, props = {}, ...kid) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) k in e ? e[k] = v : e.setAttribute(k, v);
  e.append(...kid.filter(x => x != null)); return e;
}
let fid = 0;
function field(label, value = '', opt = {}) {
  const id = 'f' + (++fid);
  const input = opt.options ? el('select', { id }, ...opt.options.map(o => { const [v, t] = Array.isArray(o) ? o : [o, o]; return el('option', { value: v, textContent: t }); }))
    : opt.long ? el('textarea', { id, rows: 3 }) : el('input', { id, type: opt.type || 'text', autocomplete: 'off' });
  input.value = value ?? '';
  return { wrap: el('div', { className: 'f' }, el('label', { htmlFor: id, textContent: label }), input), input, get value() { return norm(input.value); } };
}
const btn = (t, fn, main) => el('button', { type: 'button', textContent: t, className: main ? 'main' : '', onclick: fn });
const sub = t => el('button', { type: 'submit', className: 'main', textContent: t }), submit = sub;
const link = (t, h, cls = 'btn', id) => { const a = el('a', { href: h, textContent: t, className: cls }); if (id) a.id = id; return a; };
const row = (...a) => el('div', { className: 'row' }, ...a);
const ul = a => { const u = el('ul', {}, ...a.map(x => el('li', {}, x))); u.setAttribute('role', 'list'); return u; };
const form = (fn, ...a) => el('form', { onsubmit: e => { e.preventDefault(); fn(e); } }, ...a);
const h2 = t => el('h2', { textContent: t });
let focusNext = null, came = null;
/* Things that must stop when the page changes: sounds, recordings and picture addresses. */
let leave = [], visit = 0;
function page(id, title, ...a) {
  visit++; const done = leave; leave = []; done.forEach(f => f());
  document.title = title === APP ? APP : title + ' - ' + APP;
  const h = el('h1', { textContent: title, tabIndex: -1 });
  a = a.filter(Boolean);
  // Every page but the first starts with Home, then Back when there is somewhere closer to go back to.
  const back = a.find(x => x.classList.contains('back'));
  const nav = id === 'home' ? null : el('nav', { 'aria-label': 'Main' }, row(link('Home', '#/'), back));
  view.replaceChildren(...[nav, h, ...a.filter(x => x !== back)].filter(Boolean));
  const t = $(focusNext) || (came && came !== id && $('l-' + came)); focusNext = null; came = id;
  if (!t) scrollTo(0, 0);
  (t || h).focus();
}
const go = h => { if (location.hash === h) route(); else location.hash = h; };
const addBtn = c => btn('Add item', () => go('#/add' + (c ? '/' + c.id : '')), true);
const catHash = id => id ? '#/c/' + id : '#/';
const backTo = c => c ? link('Back to ' + c.name, catHash(c.id), 'btn back') : null;
const opened = {};
function paged(all, make, box, key) {
  let n = opened[key] || PAGE;
  const draw = first => {
    const parts = [ul(all.slice(0, n).map(make))];
    if (all.length > n) parts.push(btn(`Show more, ${all.length - n} left`, () => { const at = n; n += PAGE; if (key) opened[key] = n; draw(at); }));
    box.replaceChildren(...parts);
    if (first) box.querySelectorAll('li')[first]?.querySelector('a,input')?.focus();
  };
  draw(); return box;
}
/* What Show is set to on the first page. It carries through every category until it is changed or the app is closed. */
let showing = 'all';
const SHOWN = { own: 'owned', not: 'not owned', gone: 'you used to have' };
const STATUS = [['all', 'Everything'], ['own', 'Owned'], ['not', 'Not owned'], ['gone', 'Used to have']];
const visible = list => { if (showing === 'all') return list; const has = new Set(); for (const i of state.items) if (shows(i, showing)) for (const id of placesOf(i)) for (const c of line(catOf(id))) has.add(c.id); return list.filter(c => has.has(c.id)); };
const showNote = () => showing === 'all' ? null : el('div', {}, el('p', { textContent: `Showing only ${showing === 'gone' ? 'what ' : ''}${SHOWN[showing]}.` }), row(btn('Show everything', () => { showing = 'all'; route(); say('Showing everything.'); })));
function catLink(c) {
  const all = inside(c.id), n = state.items.filter(i => isIn(i, all) && shows(i, showing)).length;
  return link(`${c.name}, ${showing === 'all' ? plural(n, 'item') : n + ' ' + SHOWN[showing]}`, '#/c/' + c.id, 'big', 'l-' + c.id);
}
const itemLink = (i, here) => link([i.name, status(i), extraNames(i, here)].filter(Boolean).join(', '), '#/i/' + i.id, 'big', 'l-' + i.id);
async function setOwned(id, box) {
  const v = box.checked;
  if (!await change(s => { const x = itemOf(id, s); if (!x) throw Error('That item was removed.'); setHave(x, v); touch(x); })) box.checked = !v;
}

/* ---------- first launch ---------- */
function welcome() {
  const boxes = Object.keys(READY).map(n => [n, el('input', { type: 'checkbox' })]);
  const done = async names => { if (await change(s => { s.started = true; for (const n of names) ensure(s, null, [n]); })) { route(); if (names.length) say(plural(names.length, 'category').replace('categorys', 'categories') + ' added.'); } };
  page('home', 'Ahh, shiny and empty. So... what\'s going in here?',
    el('p', { textContent: 'Choose as many as you like. I tried to cover as many bases as I could, but some I\'ve never even heard of might have slipped through the cracks. You can add your own or remove ones you won\'t use at any time.' }),
    form(() => done(boxes.filter(b => b[1].checked).map(b => b[0])),
      ul(boxes.map(([n, b]) => el('label', { className: 'check' }, b, n))),
      row(sub('Start'), btn('Skip', () => done([])))),
    h2('Moving your stuff here? I do that a lot too.'), row(DROPBOX_KEY ? link('Sync with Dropbox', '#/sync') : null, link('Import a list or backup', '#/import')));
}

/* ---------- main pages ---------- */
function home() {
  if (!state.started && !state.cats.length) return welcome();
  const top = kids(null);
  page('home', APP,
    row(addBtn(), state.items.length ? link('Search', '#/search') : null, state.items.length ? link('Filter', '#/filter') : null, link('Manage', '#/manage')), ...browse(top));
}
/* The Show box. Only the list under it is redrawn, so focus stays in the box. */
function browse(top) {
  const show = field('Show', showing, { options: STATUS }), list = el('div'); show.input.id = 'show'; show.wrap.querySelector('label').htmlFor = 'show';
  const draw = () => {
    const v = views(), cats = visible(top);
    list.replaceChildren(...[v.length ? h2('Saved filters') : null, v.length ? ul(v.map(x => link(`${x.name}, ${plural(matches(x.f).length, 'item')}`, '#/f/' + x.id, 'big', 'l-f-' + x.id))) : null,
      h2('Categories'), cats.length ? ul(cats.map(catLink)) : el('p', { textContent: top.length ? 'Nothing to show here.' : 'No categories yet. You can add them from manage.' })].filter(Boolean));
  };
  show.input.onchange = () => { showing = show.input.value; draw(); const n = state.items.filter(i => shows(i, showing)).length; say(showing === 'all' ? `Everything, ${plural(n, 'item')}.` : `${plural(n, 'item')} ${SHOWN[showing]}.`); };
  draw(); return [state.items.length ? show.wrap : null, list];
}

/* ---------- filters ----------
   A filter is { types: [main category ids], sub: name, status, fields: [[name, value]], sort }. Saved ones sync with everything else. */
const blank = () => ({ types: [], sub: '', status: 'all', fields: [], sort: 'cat' });
const cleanFilter = f => ({ types: Array.isArray(f?.types) ? f.types.map(norm).filter(Boolean) : [], sub: norm(f?.sub), status: norm(f?.status) || 'all', fields: Array.isArray(f?.fields) ? f.fields.filter(Array.isArray).map(x => [norm(x[0]), norm(x[1])]).filter(x => x[0] && x[1]) : [], sort: norm(f?.sort) || 'cat' });
const views = () => [...(state.views || [])].sort(az);
let filter = blank();
const SORTS = [['cat', 'Category'], ['az', 'Name'], ['new', 'Newest first'], ['high', 'Price, highest first'], ['low', 'Price, lowest first'], ['got', 'Date obtained, newest first']];
const priceOf = i => { const m = /\d[\d,]*(\.\d+)?/.exec(i.price || ''); return m ? +m[0].replace(/,/g, '') : null; };
const valueOf = (i, f) => { const k = Object.keys(i.extra || {}).find(x => same(x, f)); return k ? i.extra[k] : ''; };
const inTypes = ids => { const a = new Set(); for (const id of ids) if (catOf(id)) inside(id).forEach(x => a.add(x)); return a; };
const last2 = (a, b, x, y) => x == null || x === '' ? (y == null || y === '' ? az(a, b) : 1) : y == null || y === '' ? -1 : 0; // blanks go last
/* A detail can list several things, like "Kindle, Audiobook". Any one of them counts. */
const holds = (have, want) => same(have, want) || have.split(',').some(x => same(norm(x), want));
function matches(f) {
  const types = f.types.filter(id => catOf(id)), within = types.length ? inTypes(types) : null, extra = f.status.startsWith('in:') ? f.status.slice(3) : null;
  const named = f.sub ? new Set(state.cats.filter(c => line(c).slice(1).some(x => same(x.name, f.sub))).map(c => c.id)) : null;
  const a = state.items.filter(i => (!within || isIn(i, within)) && (extra ? placesOf(i).includes(extra) : shows(i, f.status)) && (!named || isIn(i, named)) && f.fields.every(([k, v]) => holds(valueOf(i, k), v)));
  if (f.sort === 'new') return a.sort((x, y) => (y.added || 0) - (x.added || 0));
  if (f.sort === 'high' || f.sort === 'low') return a.sort((x, y) => { const p = priceOf(x), q = priceOf(y); return last2(x, y, p, q) || (f.sort === 'high' ? q - p : p - q) || az(x, y); });
  if (f.sort === 'got') { const d = i => { const v = i.extra?.['@date']; return isDay(v) || isYear(v) ? v : ''; }; return a.sort((x, y) => last2(x, y, d(x), d(y)) || (d(y) > d(x) ? 1 : d(y) < d(x) ? -1 : az(x, y))); }
  return a.sort(az);
}
const statusName = s => s.startsWith('in:') ? catOf(s.slice(3))?.name || '' : STATUS.find(x => x[0] === s)?.[1] || '';
const describe = f => { const n = f.types.map(id => catOf(id)?.name).filter(Boolean); return [n.length ? n.length > 1 ? n.slice(0, -1).join(', ') + ' and ' + n[n.length - 1] : n[0] : 'All categories', f.status === 'all' ? '' : statusName(f.status), f.sub, ...f.fields.map(([k, v]) => `${k}: ${v}`)].filter(Boolean).join('; '); };
function filterPage() {
  const f = filter, tops2 = kids(null).filter(c => !secondOnly(c));
  const boxes = tops2.map(c => { const b = el('input', { type: 'checkbox', checked: f.types.includes(c.id) }); b.onchange = () => { redo(); }; return [c.id, b, el('label', { className: 'check' }, b, c.name)]; });
  const picked = () => boxes.filter(x => x[1].checked).map(x => x[0]);
  const extras = state.cats.filter(c => secondOnly(c)).sort(az).map(c => ['in:' + c.id, c.name]);
  const status = field('Status', f.status, { options: [...STATUS, ...extras] }), sub = field('Subcategory', '', { options: [['', 'Any']] }), sort = field('Sort by', f.sort, { options: SORTS });
  const rows = el('div'); let conds = [];
  const pool = () => matches(cleanFilter({ types: picked(), sub: sub.value, status: status.value }));
  const uniq = a => { const m = new Map(); for (const v of a) if (norm(v) && !m.has(norm(v).toLowerCase())) m.set(norm(v).toLowerCase(), norm(v)); return [...m.values()].sort((x, y) => x.localeCompare(y, undefined, { numeric: true, sensitivity: 'base' })); };
  const fill = (s, list, first, keep) => { if (keep && !list.some(x => same(x, keep))) list = [keep, ...list]; s.replaceChildren(...[['', first], ...list.map(x => [x, x])].map(([v, n]) => el('option', { value: v, textContent: n }))); s.value = list.find(x => same(x, keep)) || ''; };
  const names = () => uniq(pool().flatMap(i => Object.keys(i.extra || {}).filter(k => !hidden(k))));
  function addCond(k, v) {
    const n = conds.length ? ' ' + (conds.length + 1) : '', a = field('Detail' + n, '', { options: [] }), b = field('Value', '', { options: [] });
    const values = keep => { b.wrap.hidden = !a.value; b.wrap.querySelector('label').textContent = a.value || 'Value'; fill(b.input, uniq(pool().map(i => valueOf(i, a.value))), 'Any', keep); };
    a.input.onchange = () => values(''); fill(a.input, names(), 'Any', k); values(v); conds.push({ a, b, values }); rows.append(a.wrap, b.wrap); return a;
  }
  function redo(first) {
    const w = picked().length ? inTypes(picked()) : null; fill(sub.input, uniq(state.cats.filter(c => c.parent && !secondOnly(c) && (!w || w.has(c.id))).map(c => c.name)), 'Any', first ? f.sub : sub.value);
    if (!first) for (const c of conds) { fill(c.a.input, names(), 'Any', c.a.value); c.values(c.b.value); }
  }
  redo(true); (f.fields.length ? f.fields : [['', '']]).forEach(x => addCond(x[0], x[1])); status.input.onchange = sub.input.onchange = () => redo();
  page('filter', 'Filter', form(() => {
    filter = cleanFilter({ types: picked(), sub: sub.value, status: status.input.value, fields: conds.map(c => [c.a.value, c.b.value]), sort: sort.input.value }); delete opened.results; go('#/results');
  }, el('details', { open: f.types.length > 0 }, el('summary', { textContent: 'Categories' }), el('p', { textContent: 'Check the ones to look in. With none checked, it looks in all of them.' }), ul(boxes.map(x => x[2]))),
    status.wrap, sub.wrap, rows, row(btn('Add another detail', () => addCond('', '').input.focus())), sort.wrap, row(submit('Show results'), btn('Clear', () => { filter = blank(); route(); say('Filter cleared.'); }))));
}
let listed = null; // the results page an item was opened from: { hash, name }
function results(view) {
  const f = view ? cleanFilter(view.f) : filter, found = matches(f), id = view ? 'f-' + view.id : 'results', many = f.types.length !== 1;
  listed = { hash: view ? '#/f/' + view.id : '#/results', name: view?.name || 'results', id };
  const sorted = i => f.sort === 'high' || f.sort === 'low' ? (/[$£€¥]?\s?\d[\d,]*(\.\d+)?/.exec(i.price || '')?.[0] || 'no price') : f.sort === 'got' ? dateText(i.extra?.['@date'] || '') : '';
  const make = i => link([i.name, sorted(i), f.status === 'all' || f.status === 'gone' || f.status.startsWith('in:') ? status(i) : '', f.sort === 'cat' || !many ? '' : line(catOf(i.cat))[0]?.name, f.status.startsWith('in:') ? '' : extraNames(i)].filter(Boolean).join(', '), '#/i/' + i.id, 'big', 'l-' + i.id);
  const list = f.sort !== 'cat' ? [paged(found, make, el('div'), id)] : tree().map(([k, name]) => [name, found.filter(i => i.cat === k), k]).filter(g => g[1].length).flatMap(([name, g, k]) => [h2(name), paged(g, make, el('div'), id + k)]);
  const name = field('Name for this filter');
  page(id, view ? view.name : 'Results', el('p', { textContent: `${describe(f)}. ${plural(found.length, 'item')}.` }),
    row(btn('Change filter', () => { filter = f; go('#/filter'); }), view ? btn('Remove this saved filter', async () => {
      if (!confirm(`Remove the saved filter ${view.name}? Nothing in your collection changes.`)) return;
      if (await change(s => { s.views = (s.views || []).filter(x => x.id !== view.id); s.removed[view.id] = Date.now(); })) { go('#/'); say(view.name + ' removed.'); }
    }) : btn('Clear filter', () => { filter = blank(); go('#/'); say('Filter cleared.'); })),
    view ? null : el('details', {}, el('summary', { textContent: 'Save this filter' }), form(async () => {
      if (!name.value) { say('You gotta name it first!'); return name.input.focus(); }
      const old = views().find(x => same(x.name, name.value)); if (old && !confirm(`Replace the saved filter ${old.name}?`)) return;
      const k = old?.id || uid();
      if (await change(s => { s.views = [...(s.views || []).filter(x => x.id !== k), touch({ id: k, name: name.value, f })]; })) { focusNext = 'l-f-' + k; go('#/'); say(name.value + ' saved.'); }
    }, name.wrap, el('button', { type: 'submit', textContent: 'Save' }))),
    ...(found.length ? list : [el('p', { textContent: 'Nothing matches that filter.' })]));
}
let checking = null;
function category(c) {
  const p = catOf(c.parent), below = visible(kids(c.id)), items = state.items.filter(i => placesOf(i).includes(c.id) && shows(i, showing)).sort(az);
  // A category that is mostly one or more numbered series reads in series order.
  const num = i => parseFloat(valueOf(i, 'Book number')), head = i => valueOf(i, 'Series') || i.name;
  if (items.filter(i => num(i) >= 0).length * 2 > items.length) items.sort((a, b) => collate.compare(bare(head(a)), bare(head(b))) || (num(a) || 1e9) - (num(b) || 1e9) || az(a, b));
  if (c.sort === 'new') items.sort((a, b) => (b.added || 0) - (a.added || 0));
  if (checking !== c.id) checking = null;
  const word = wordFor(c), on = checking === c.id;
  const list = el('div'), many = items.length ? btn(on ? 'Done checking off' : 'Check off items', () => { checking = on ? null : c.id; focusNext = 'many'; route(); }) : null;
  if (many) many.id = 'many';
  if (items.length) paged(items, on ? i => { const b = el('input', { type: 'checkbox', checked: !!i.owned }); b.onchange = () => setOwned(i.id, b); return el('label', { className: 'check' }, b, i.name); } : i => itemLink(i, c.id), list, c.id);
  page(c.id, c.name, backTo(p),
    p ? el('p', { className: 'path', textContent: 'In ' + path(p) }) : null,
    row(addBtn(c), link('Search', '#/search/' + c.id), link('Manage', `#/c/${c.id}/manage`)), showNote(),
    below.length ? h2('Subcategories') : null, below.length ? ul(below.map(catLink)) : null,
    items.length || !below.length ? h2('Items') : null, many, on ? el('p', { textContent: same(word, 'Owned') ? 'If you\'ve checked it, you have it.' : `Checked means ${word.toLowerCase()}.` }) : null,
    items.length ? list : below.length ? null : el('p', { textContent: showing === 'all' ? 'Nothing yet. Lots of space!' : 'Nothing to show here.' }),
    items.length ? row(addBtn(c)) : null);
}
let via = null; // which category an item was opened from, so Back and Remove return there
function item(i) {
  const places = placesOf(i); if (places.includes(came)) via = [i.id, came]; else if (listed && came === listed.id) via = [i.id, listed]; else if (came === 'home' || came === 'search') via = null;
  const res = via?.[0] === i.id && via[1]?.hash ? via[1] : null, from = catOf(via?.[0] === i.id && places.includes(via[1]) ? via[1] : i.cat);
  const c = catOf(i.cat), w = wordFor(c), own = el('input', { type: 'checkbox', checked: !!i.owned }), d = el('dl');
  own.onchange = async () => { await setOwned(i.id, own); if (own.checked && went) went.forEach(x => x.remove()); };
  const put = (k, v) => { if (v) d.append(el('dt', { textContent: k }), el('dd', {}, v)); };
  put('Category', path(c));
  if (places.length > 1) d.append(el('dt', { textContent: 'Also in' }), ...places.slice(1).map(id => el('dd', { textContent: path(catOf(id)) })));
  const names = fieldsAt(places);
  for (const f of [...names, ...Object.keys(i.extra || {}).filter(k => !hidden(k) && !names.some(n => same(n, k)))]) put(f, i.extra?.[Object.keys(i.extra).find(k => same(k, f))]);
  for (const [k, l] of GOT) if (k !== '@gone') put(l, k === '@date' ? dateText(i.extra?.[k]) : i.extra?.[k]);
  let went = null; if (goneOf(i)) { put('What happened to it', goneOf(i)); went = [...d.children].slice(-2); }
  put('Price', i.price); put('Description', i.description); put('Notes', i.notes);
  const web = webAddress(i.link); if (!web) put('Link', i.link); else put('Link', el('a', { href: web, target: '_blank', rel: 'noopener', textContent: 'Take a look at ' + i.name }));
  const files = filesOf(i), media = el('div');
  const out = places.slice(1).map(id => catOf(id)).filter(x => secondOnly(x)).map(x => btn('Take out of ' + x.name, async () => { if (await change(s => { const n = itemOf(i.id, s); if (!n) throw Error('That item was removed.'); setAlso(n, alsoIds(n).filter(id => id !== x.id)); touch(n); })) { route(); say(`${i.name} taken out of ${x.name}.`); } }));
  page(i.id, i.name, res ? link('Back to ' + res.name, res.hash, 'btn back') : backTo(from), el('label', { className: 'check' }, own, w), out.length ? row(...out) : null, d, files.length ? h2('Photos and sounds') : null, media,
    row(link('Edit', `#/i/${i.id}/edit`), btn('Remove', async () => {
      if (!confirm(`Remove ${i.name}?`)) return;
      if (await change(s => { s.items = s.items.filter(x => x.id !== i.id); s.removed[i.id] = Date.now(); })) { go(res ? res.hash : catHash(from.id)); say(i.name + ' removed.'); }
    }), btn('Add item', () => go('#/add/' + from.id))));
  if (files.length) showFiles(files, media);
}
/* ---------- photos and sounds ---------- */
const addressFor = blob => { const u = URL.createObjectURL(blob); leave.push(() => URL.revokeObjectURL(u)); return u; };
function player(name, blob) {
  const a = new Audio(addressFor(blob)), b = btn('Play ' + name, () => { if (!a.paused) return stop(); document.dispatchEvent(new Event('hush')); a.currentTime = 0; a.play().then(() => { b.textContent = 'Stop ' + name; }, () => say('This device can\'t play that sound.')); });
  const stop = () => { a.pause(); b.textContent = 'Play ' + name; };
  a.onended = stop; document.addEventListener('hush', stop); leave.push(() => { a.pause(); document.removeEventListener('hush', stop); }); return b;
}
async function showFiles(files, out) {
  const here = visit; let p = 0, n = 0;
  for (const f of files) {
    const name = f.text || (f.kind === 'photo' ? `Photo ${++p}, no description` : 'Sound ' + ++n), slot = el('div', { className: 'media' }, el('p', { textContent: `Loading ${name}.` })); out.append(slot);
    (async () => {
      let blob = null, why = '';
      try { blob = await getFile(f.id) || await pullFile(f); if (!blob) why = box?.refresh ? 'It hasn\'t reached Dropbox yet.' : 'It is on another device. Sync with Dropbox to see it here.'; } catch (e) { why = 'It could not be loaded right now.'; }
      if (here !== visit) return;
      if (!blob) return slot.replaceChildren(el('p', { textContent: `${name}. ${why}` }));
      slot.replaceChildren(...(f.kind === 'sound' ? [player(name, blob)] : [el('img', { src: addressFor(blob), alt: name }), f.text ? el('p', { textContent: f.text, 'aria-hidden': 'true' }) : null].filter(Boolean)));
    })();
  }
}
/* Makes a photo at most 1600 pixels on its longest side. This also drops hidden details such as where it was taken. */
async function shrink(file) {
  let pic; const u = URL.createObjectURL(file);
  try { pic = new Image(); pic.src = u; await pic.decode(); } catch { throw Error('That photo can\'t be read. Try saving it as a JPEG first.'); } finally { setTimeout(() => URL.revokeObjectURL(u), 10000); }
  const k = Math.min(1, 1600 / Math.max(pic.naturalWidth, pic.naturalHeight)), c = el('canvas', { width: Math.max(1, Math.round(pic.naturalWidth * k)), height: Math.max(1, Math.round(pic.naturalHeight * k)) }), g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(pic, 0, 0, c.width, c.height);
  const b = await new Promise(ok => c.toBlob(ok, 'image/jpeg', 0.82)); if (!b) throw Error('That photo can\'t be read. Try saving it as a JPEG first.'); return b;
}
const EXT = { mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', flac: 'audio/flac', webm: 'audio/webm' }, MOST = 10 * 1024 * 1024;
/* The "Photos and sounds" part of the form. Files are kept as soon as they are added; the item gets them when it is saved. */
function filePart(start) {
  const files = start.map(f => ({ ...f })), list = el('div'); let working = 0, rec = null;
  const pick = el('input', { type: 'file', id: 'add-files', multiple: true, accept: 'image/*,audio/*,.mp3,.m4a,.wav,.ogg,.flac,.aac' });
  const fold = el('details', { open: files.length > 0 }, el('summary', { textContent: 'Photos and sounds' }), el('div', { className: 'f' }, el('label', { htmlFor: 'add-files', textContent: 'Add photos or sounds' }), pick), list);
  const nameOf = f => (f.kind === 'photo' ? 'photo ' : 'sound ') + (files.filter(x => x.kind === f.kind).indexOf(f) + 1);
  function draw(focus) {
    list.replaceChildren(ul(files.map(f => {
      const n = nameOf(f), t = field(f.kind === 'photo' ? `Description of ${n}` : `Title of ${n}`, f.text, { long: f.kind === 'photo' }), spot = el('div', { className: 'media' });
      t.input.oninput = () => { f.text = t.value; }; if (focus === f) setTimeout(() => t.input.focus());
      const here = visit; getFile(f.id).then(b => b || pullFile(f)).then(b => { if (b && here === visit) spot.replaceChildren(f.kind === 'photo' ? el('img', { src: addressFor(b), alt: '', className: 'small' }) : player(n, b)); }).catch(() => {});
      return el('div', {}, t.wrap, spot, row(btn('Remove ' + n, () => { files.splice(files.indexOf(f), 1); document.dispatchEvent(new Event('hush')); draw(); pick.focus(); say(n + ' removed.'); })));
    })));
    if (!files.length) list.replaceChildren();
  }
  const keep = async (blob, kind, text) => { const f = { id: uid(), kind, text, type: blob.type }; try { await putFile(f.id, blob); } catch { throw Error('There is no room left on this device for that.'); } files.push(f); return f; };
  pick.onchange = async () => {
    const chosen = [...pick.files]; pick.value = ''; if (!chosen.length) return; working++; say('Adding.'); let first = null, added = 0, bad = '';
    for (const x of chosen) try {
      const type = EXT[x.name.split('.').pop().toLowerCase()] || '';
      let f; if (x.type.startsWith('image/')) f = await keep(await shrink(x), 'photo', '');
      else if (x.type.startsWith('audio/') || type) { if (x.size > MOST) throw Error(`${x.name} is too big. Sounds can be up to 10 megabytes.`); f = await keep(new Blob([x], { type: x.type.startsWith('audio/') ? x.type : type }), 'sound', x.name.replace(/\.\w+$/, '')); }
      else throw Error(`${x.name} isn't a photo or a sound.`);
      first ||= f; added++;
    } catch (e) { bad = e.message; }
    working--; if (added) draw(first); say([added ? plural(added, 'file') + ' added.' : '', bad].filter(Boolean).join(' '));
  };
  if (navigator.mediaDevices?.getUserMedia && window.MediaRecorder) {
    const b = btn('Record a sound', () => rec ? rec.stop() : record());
    async function record() {
      // iPhones send all sound, VoiceOver included, to the quiet earpiece while a page has the microphone with echo cancellation off.
      const apple = navigator.audioSession, session = t => { try { if (apple) apple.type = t; } catch {} };
      let mic = null, m = null, limit = 0, over = false, gone = false; const parts = [];
      document.dispatchEvent(new Event('hush'));
      let ctx = null; try { ctx = new (window.AudioContext || window.webkitAudioContext)(); ctx.resume(); } catch {}
      const wait = ms => new Promise(ok => setTimeout(ok, ms));
      const beep = async pitches => { for (const p of pitches) { if (ctx) try { const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime; o.frequency.value = p; g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.3, t + 0.02); g.gain.linearRampToValueAtTime(0.0001, t + 0.16); o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + 0.18); } catch {} await wait(200); } };
      // Lets go of the microphone and puts the sound back to normal, so VoiceOver is heard again.
      const release = async tones => { clearTimeout(limit); mic?.getTracks().forEach(t => t.stop()); mic = null; if (tones) await beep(tones); await ctx?.close().catch(() => {}); ctx = null; session('playback'); await wait(400); session('auto'); };
      const reset = () => { if (rec === me) rec = null; b.textContent = 'Record a sound'; };
      const me = rec = { stop() { if (over) return; over = true; if (m?.state === 'recording') m.stop(); else { reset(); release(); say('Recording canceled.'); } } };
      leave.push(() => { gone = true; if (!over) { over = true; if (m?.state === 'recording') m.stop(); else release(); } if (rec === me) rec = null; });
      b.textContent = 'Stop recording'; say('Recording after the beep. Use the same button to stop.');
      await wait(3000); if (over) return; // spoken before the microphone opens, while VoiceOver is still loud
      session('play-and-record');
      try { mic = await navigator.mediaDevices.getUserMedia({ audio: apple ? { echoCancellation: true, channelCount: 1 } : { echoCancellation: false, noiseSuppression: false, channelCount: 1 } }); }
      catch { if (!over) { over = true; reset(); await release(); say('DisplayCase needs permission to use the microphone.'); } return; }
      if (over) return release();
      await beep([880]); if (over) return release();
      const type = ['audio/mp4;codecs=mp4a.40.2', 'audio/mp4', 'audio/webm;codecs=opus'].find(t => MediaRecorder.isTypeSupported(t));
      // Mixes to one channel. A phone can hand over stereo with one side empty, which would play in one ear only.
      let input = mic;
      if (ctx?.state === 'running') try {
        const from = ctx.createMediaStreamSource(mic), mix = ctx.createGain(), to = ctx.createMediaStreamDestination();
        for (const n of [mix, to]) { n.channelCount = 1; n.channelCountMode = 'explicit'; n.channelInterpretation = 'speakers'; }
        mix.gain.value = from.channelCount > 1 && mic.getAudioTracks()[0].getSettings().channelCount > 1 ? 1.6 : 1; from.connect(mix).connect(to); input = to.stream;
      } catch { input = mic; }
      m = new MediaRecorder(input, { ...(type ? { mimeType: type } : {}), audioBitsPerSecond: 96000 });
      m.ondataavailable = e => { if (e.data.size) parts.push(e.data); };
      m.onstop = async () => {
        over = true; reset(); if (gone) return release(); working++; await release([880, 660]);
        try { const f = await keep(new Blob(parts, { type: (m.mimeType || type || 'audio/webm').split(';')[0] }), 'sound', 'Recording'); if (!gone) { draw(f); say('Recording added.'); } } catch (e) { say(e.message); } working--;
      };
      m.start(); limit = setTimeout(() => me.stop(), 600000);
    }
    list.before(row(b));
  }
  return { wrap: fold, draw, ready() { if (rec) { say('Stop the recording first.'); return false; } if (working) { say('Still adding your files. Try again in a moment.'); return false; } return true; }, get text() { return files.length ? JSON.stringify(files) : ''; } };
}
/* Files nothing uses any more are cleared after 30 days, which leaves time for Undo and for other devices to catch up. */
async function tidyFiles() {
  const used = usedFiles(), old = await kv('orphans') || {}, cloud = await kv('cloud') || {}, now = {};
  for (const id of new Set([...await fileIds(), ...Object.keys(cloud)])) {
    if (used.has(id)) continue; now[id] = old[id] || Date.now(); if (Date.now() - now[id] < 30 * 864e5) continue;
    if (cloud[id]) { if (!box?.refresh) continue; const q = await call('https://api.dropboxapi.com/2/files/delete_v2', null, JSON.stringify({ path: cloud[id] })); if (!q.ok && !/not_found/.test(await q.text())) continue; delete cloud[id]; await kv('cloud', cloud); }
    await shelfDo('readwrite', s => s.delete(id)); delete now[id];
  }
  await kv('orphans', now);
}

const tree = (skip = new Set()) => { const out = [], walk = p => { for (const c of kids(p)) if (!skip.has(c.id)) { out.push([c.id, path(c)]); walk(c.id); } }; walk(null); return out; };
let lastCat = null;
/* The "How you got it" part of the form. It stays folded up until someone opens it or it has something in it. */
function gotPart(x) {
  const v = x['@date'] || '', kind = field('Date obtained', !v ? '' : isDay(v) ? 'day' : isYear(v) ? 'year' : 'own', { options: [['', 'No date'], ['day', 'Exact day'], ['year', 'Just the year'], ['own', 'In my own words']] });
  const day = field('Day obtained', isDay(v) ? v : '', { type: 'date' }), year = field('Year obtained', isYear(v) ? v : ''), own = field('When you got it', v && !isDay(v) && !isYear(v) ? v : '');
  year.input.inputMode = 'numeric'; const parts = { day, year, own };
  const show = () => { for (const k in parts) parts[k].wrap.hidden = kind.input.value !== k; }; kind.input.onchange = show; show();
  const how = field('Where or how you got it', x['@how'], { long: true }), from = field('Who it came from', x['@from']);
  const fold = el('details', { open: !!(v || x['@how'] || x['@from']) }, el('summary', { textContent: 'How you got it' }), kind.wrap, day.wrap, year.wrap, own.wrap, how.wrap, from.wrap);
  return { wrap: fold, how, from, date() {
    const k = kind.input.value; if (!k) return '';
    const t = parts[k].value; if (k === 'day' && parts.day.input.validity.badInput || k === 'year' && t && !isYear(t)) { fold.open = true; say(k === 'year' ? 'Please type the year as four numbers.' : 'Please finish the date, or choose Just the year.'); parts[k].input.focus(); return null; }
    return t;
  } };
}
function itemForm(i, start) {
  const every = tree(), opts = every.filter(([id]) => id === i?.cat || !secondOnly(catOf(id)));
  if (!opts.length) { focusNext = 'new-cat'; go('#/manage'); return say('You need a category to put this in.'); }
  const typed = { ...(i?.extra || {}) };
  const name = field('Name', i?.name), cat = field('Category', i?.cat || [start, lastCat].find(id => opts.some(o => o[0] === id)) || opts[0][0], { options: opts });
  // The extra categories. The main one is left out of the list.
  const ticks = every.map(([id, p]) => { const b = el('input', { type: 'checkbox', checked: i ? alsoIds(i).includes(id) : id === start && secondOnly(catOf(id)) }); b.onchange = () => draw(); return { id, b, li: el('label', { className: 'check' }, b, p) }; });
  const also = () => ticks.filter(x => x.b.checked && x.id !== cat.input.value).map(x => x.id);
  const alsoWrap = el('details', { open: ticks.some(x => x.b.checked) }, el('summary', { textContent: 'Also in' }), ul(ticks.map(x => x.li)));
  const label = el('span'), own = el('input', { type: 'checkbox', checked: !!i?.owned }), box = el('div');
  let extra = [];
  const draw = () => {
    for (const [f, x] of extra) typed[f] = x.value;
    const c = catOf(cat.input.value); label.textContent = wordFor(c);
    for (const x of ticks) x.li.parentNode.hidden = x.id === cat.input.value; alsoWrap.hidden = every.length < 2;
    const mine = fieldsAt([c.id, ...also()]); for (const k of Object.keys(i?.extra || {})) if (!hidden(k) && !mine.some(f => same(f, k))) mine.push(k);
    extra = mine.map(f => [f, field(f, typed[Object.keys(typed).find(k => same(k, f))])]); box.replaceChildren(...extra.map(x => x[1].wrap));
  };
  cat.input.onchange = draw; draw();
  const went = field('If you no longer have it', i ? goneOf(i) : '', { options: wentOptions(i ? goneOf(i) : '', 'Doesn\'t apply') });
  own.onchange = () => { if (own.checked) went.input.value = ''; }; went.input.onchange = () => { if (went.value) own.checked = false; };
  const got = gotPart(i?.extra || {}), files = filePart(filesOf(i));
  const price = field('Price', i?.price), desc = field('Description', i?.description, { long: true }), notes = field('Notes', i?.notes, { long: true }), url = field('Link', i?.link);
  const more = i ? null : el('button', { type: 'submit', value: 'more', textContent: 'Add and start another' });
  page(i ? i.id + '-edit' : 'add', i ? 'Edit ' + i.name : 'Add item', form(async e => {
    if (!name.value) { say('You gotta name it first!'); return name.input.focus(); }
    if (!files.ready()) return;
    const when = got.date(); if (when === null) return;
    for (const [f, x] of extra) typed[f] = x.value;
    typed['@date'] = when; typed['@how'] = got.how.value; typed['@from'] = got.from.value; typed['@files'] = files.text; typed['@gone'] = own.checked ? '' : went.value; const more2 = also(); typed['@also'] = more2.length ? JSON.stringify(more2) : '';
    const id = i?.id || uid(), k = cat.input.value, keep = Object.fromEntries(Object.entries(typed).filter(([, v]) => v));
    if (!await change(s => {
      if (!catOf(k, s)) throw Error('That category was removed.');
      let x = itemOf(id, s); if (!x) s.items.push(x = { id, added: Date.now() });
      Object.assign(x, { cat: k, name: name.value, owned: own.checked, price: price.value, description: desc.value, notes: notes.value, link: url.value, extra: keep }); touch(x);
    })) return;
    lastCat = k; const seen = more2.includes(start) ? start : k;
    if (i) { go('#/i/' + id); say('Saved.'); }
    else if (e.submitter?.value === 'more') { itemForm(null, seen); view.querySelector('input').focus(); say(name.value + ' added. Ready for the next one.'); }
    else { focusNext = 'l-' + id; go(catHash(seen)); say(name.value + ' added.'); }
  }, name.wrap, cat.wrap, alsoWrap, el('label', { className: 'check' }, own, label), went.wrap, box, got.wrap, files.wrap, price.wrap, desc.wrap, notes.wrap, url.wrap,
    row(sub(i ? 'Save' : 'Add item'), more, link('Cancel', i ? '#/i/' + i.id : catHash(start)))));
  files.draw();
}
const last = {};
function search(c) {
  const key = c?.id || 'all', F = last[key] ||= { q: '', show: 'all' }, scope = c ? inside(c.id) : null, w = c ? wordFor(c) : 'Owned';
  const q = field('Search for', F.q, { type: 'search' }), out = el('div');
  const draw = tell => {
    const words = F.q.toLowerCase().split(/\s+/).filter(Boolean);
    const hits = state.items.filter(i => (!scope || isIn(i, scope)) && shows(i, F.show)
      && (!words.length || (t => words.every(x => t.includes(x)))([i.name, ...placesOf(i).map(id => path(catOf(id))), i.description, i.notes, ...Object.entries(i.extra || {}).filter(x => x[0] !== '@files' && x[0] !== '@also').map(x => x[1]), ...filesOf(i).map(f => f.text)].join(' ').toLowerCase())));
    const parts = []; let left = PAGE * 2;
    for (const [id, p] of tree()) {
      const g = hits.filter(i => i.cat === id).sort(az); if (!g.length || left <= 0) continue;
      parts.push(h2(p), ul(g.slice(0, left).map(i => itemLink(i)))); left -= g.length;
    }
    if (!hits.length) parts.push(el('p', { textContent: 'Nothing found.' }));
    if (left < 0) parts.push(el('p', { textContent: `Showing the first ${PAGE * 2} of ${hits.length}.` }));
    out.replaceChildren(...parts); if (tell) say(plural(hits.length, 'item') + ' found.');
  };
  let t; q.input.oninput = () => { clearTimeout(t); t = setTimeout(() => { F.q = q.value; draw(true); }, 500); };
  const show = el('fieldset', {}, el('legend', { textContent: 'Show' }), el('div', { className: 'opts' }, ...[['all', 'Everything'], ['not', 'Not ' + w.toLowerCase()], ['own', w], ['gone', 'Used to have']].map(([v, n]) =>
    el('label', {}, el('input', { type: 'radio', name: 'show', checked: F.show === v, onchange: () => { F.show = v; draw(true); } }), n))));
  draw();
  page('search', c ? 'Search ' + c.name : 'Search', backTo(c), q.wrap, show, out);
}

/* ---------- managing ---------- */
const addCatForm = (parent, word) => {
  const n = field('New ' + word + ' name'); n.input.id = 'new-cat'; n.wrap.firstChild.htmlFor = 'new-cat';
  return form(async () => {
    const names = split(n.value); if (!names.length) return n.input.focus();
    let first; const old = kids(parent).some(x => same(x.name, names[0])) && names.length === 1; if (old) return say(names[0] + ' is already there.');
    if (await change(s => { s.started = true; first = ensure(s, parent, names); })) { focusNext = 'new-cat'; route(); say(names.join(', ') + ' added.'); }
  }, n.wrap, el('button', { type: 'submit', textContent: 'Add ' + word }));
};
function manageHome() {
  const left = Object.keys(READY).filter(n => !kids(null).some(c => same(c.name, n)));
  const pick = field('Ready-made category', left[0], { options: left });
  page('manage', 'Organizing the case', backTo(null), state.cats.length ? row(link('Bulk edit', '#/bulk')) : null,
    h2('Add a category'), addCatForm(null, 'category'), el('p', { textContent: 'To make several levels at once, put a backslash between them, like Statues\\Marvel\\Diamond Select\\Premier Collection. (Fun fact, my first statue line, begun with Classic Iron Man.)' }),
    left.length ? form(async () => { const n = pick.input.value; if (await change(s => { s.started = true; ensure(s, null, [n]); })) { focusNext = 'new-cat'; route(); say(n + ' added.'); } }, pick.wrap, el('button', { type: 'submit', textContent: 'Add ready-made category' })) : null,
    h2('Your data'), el('p', { textContent: box?.refresh ? 'You\'re now set. Everything is here or in Dropbox.' : 'Everything is local. If you want cross-platform usage, you can sync with Dropbox, or export a backup file.' }),
    row(DROPBOX_KEY ? link('Sync with Dropbox', '#/sync') : null, btn('Save a backup file', backup), link('Import a list or backup', '#/import'), state.items.length ? btn('Export as a spreadsheet file', () => exportCsv(null)) : null),
    el('p', { textContent: 'DisplayCase version ' + VERSION }));
}
function manage(c) {
  const edit = async (fn, msg, focus) => { if (await change(s => { const x = catOf(c.id, s); if (!x) throw Error('That category was removed.'); fn(x, s); touch(x); })) { focusNext = focus; route(); say(msg); } };
  const within = inside(c.id), name = field('Name', c.name), word = field('Checkbox label, such as Owned, Read or Watched', wordFor(c));
  const where = field('Keep inside', c.parent || '', { options: [['', 'Nothing, make it a main category'], ...tree(within)] }), sort = field('Order of items', c.sort || 'az', { options: [['az', 'A to Z'], ['new', 'Newest first']] });
  const own = c.fields || [], got = fieldsFor(catOf(c.parent)), nf = field('New field name'); nf.input.id = 'new-field'; nf.wrap.firstChild.htmlFor = 'new-field';
  const names = line(c).map(x => x.name.toLowerCase()).reverse(), kind = field('Use the fields from a ready-made category', Object.keys(READY).find(k => READY[k].length && names.includes(k.toLowerCase())) || Object.keys(READY)[0], { options: Object.keys(READY).filter(k => READY[k].length) });
  const each = (s, f) => s.items.forEach(i => { if (isIn(i, within) && i.extra) f(i); });
  // True when a category outside this one uses the same field on that item, so its text has to stay.
  const shared = (i, f) => fieldsAt(placesOf(i).filter(id => !within.has(id))).some(y => same(y, f));
  const second = el('input', { type: 'checkbox', checked: secondOnly(c), disabled: secondOnly(catOf(c.parent)) });
  page(c.id + '-manage', 'Manage ' + c.name, backTo(c), within.size > 1 || state.items.some(i => placesOf(i).includes(c.id)) ? row(link('Bulk edit', '#/bulk/' + c.id)) : null,
    h2('Add a subcategory'), addCatForm(c.id, 'subcategory'),
    h2('Settings'), form(() => {
      if (!name.value || !word.value) return say('The name and checkbox label can\'t be blank.');
      const to = where.input.value || null;
      if (twinAt(state, to, name.value, c.id)) { focusNext = null; return say(name.value + ' is already here. To combine them, use Bulk edit.'); }
      const main = state.items.filter(i => within.has(i.cat)).length;
      if (main && (second.checked && !secondOnly(c) || secondOnly(catOf(to)))) { focusNext = null; say(`${plural(main, 'item')} would be left without a main category. Move ${main === 1 ? 'it' : 'them'} somewhere else first.`); return second.focus(); }
      edit((x, s) => { if (!second.disabled) x.second = second.checked; if (to && inside(c.id, s).has(to)) throw Error('You can\'t put a category inside itself. Have portable holes and bags of holding taught you nothing?'); x.name = name.value; if (word.value !== wordFor(c)) x.word = word.value; if (to !== (x.parent || null)) moveCat(s, x.id, to); x.sort = sort.input.value; }, 'Saved.', 'save-set');
    }, name.wrap, where.wrap, word.wrap, sort.wrap, el('label', { className: 'check' }, second, 'Only use this as an extra category'), el('button', { type: 'submit', id: 'save-set', textContent: 'Save settings' })),
    h2('Extra fields'), el('p', { textContent: (got.length ? `The category above has you covered. The following fields already exist: ${got.join(', ')}. ` : '') + 'Every item has further fields for how you got it, its price, description, notes, and a link to find it if you don\'t already have one.' }),
    own.length ? ul(own.map(f => el('div', {}, el('strong', { textContent: f }), row(
      btn('Rename ' + f, () => { const v = norm(prompt('New name for ' + f, f)); if (!v || v === f) return; if (fieldsFor(c).some(y => y !== f && same(y, v))) return say(v + ' is already there.'); edit((x, s) => { x.fields[x.fields.indexOf(f)] = v; each(s, i => { if (f in i.extra) { i.extra[v] = i.extra[f]; if (!shared(i, f)) delete i.extra[f]; touch(i); } }); }, 'Renamed to ' + v + '.', 'new-field'); }),
      btn('Delete ' + f, () => { if (confirm(`Delete the field ${f}, and what is typed in it on every item here?`)) edit((x, s) => { x.fields = x.fields.filter(y => y !== f); each(s, i => { if (f in i.extra && !shared(i, f)) { delete i.extra[f]; touch(i); } }); }, f + ' deleted.', 'new-field'); }))))) : null,
    form(() => { const n = kind.input.value, add = READY[n].filter(f => !fieldsFor(c).some(y => same(y, f))); if (!add.length) return say('Nothing to add. Those fields are already here.'); edit(x => { (x.fields ||= []).push(...add); }, add.join(', ') + ' added.', 'new-field'); }, kind.wrap, el('button', { type: 'submit', textContent: 'Add its fields' })),
    form(() => { const v = nf.value.replace(/^@+/, ''); if (!v) return nf.input.focus(); if (fieldsFor(c).some(y => same(y, v))) return say(v + ' is already there.'); edit(x => { (x.fields ||= []).push(v); }, v + ' added.', 'new-field'); }, nf.wrap, el('button', { type: 'submit', textContent: 'Add field' })),
    h2('Import, export or delete'), row(link('Import into ' + c.name, '#/import/' + c.id), btn('Export as a spreadsheet file', () => exportCsv(c)), btn('Delete ' + c.name, async () => {
      const n = state.items.filter(i => onlyIn(i, within)).length, k = within.size - 1, stay = state.items.filter(i => isIn(i, within)).length - n;
      if (!confirm(`Delete ${c.name}${k || n ? `, with ${k ? (k === 1 ? '1 subcategory' : k + ' subcategories') + ' and ' : ''}${plural(n, 'item')}` : ''}?${stay ? ` ${plural(stay, 'item')} will stay in other categories.` : ''} This can't be undone.`)) return;
      if (await change(s => { dropCats(s, inside(c.id, s)); })) { go(catHash(c.parent)); say(c.name + ' deleted.'); }
    })));
}

/* ---------- bulk edit ---------- */
const twinAt = (s, to, name, not) => s.cats.find(x => x.id !== not && (x.parent || null) === (to || null) && same(x.name, name));
const addFields = (c, list) => { let grew = false; for (const f of list || []) if (!(c.fields ||= []).some(y => same(y, f))) { c.fields.push(f); grew = true; } return grew; };
const under = (s, id, top) => { for (let c = catOf(id, s), n = 0; c && n < 50; c = catOf(c.parent, s), n++) if (c.id === top) return true; return false; };
const fieldsIn = (c, s) => { const a = []; for (const x of line(c, s)) for (const f of x.fields || []) if (!a.some(y => same(y, f))) a.push(f); return a; };
/* Puts everything from one category into another, then removes the empty one. */
function absorb(s, from, into) {
  const a = catOf(from, s), b = catOf(into, s); if (!a || !b || from === into) return;
  const had = fieldsIn(a, s).filter(f => s.items.some(i => isIn(i, new Set([from])) && Object.keys(i.extra || {}).some(k => same(k, f)))), has = fieldsIn(b, s);
  addFields(b, had.filter(f => !has.some(y => same(y, f)))); addFields(b, (a.fields || []).filter(f => !fieldsIn(b, s).some(y => same(y, f)))); touch(b);
  if (secondOnly(b, s) && s.items.some(i => i.cat === from)) delete b.second;
  for (const i of s.items) if (isIn(i, new Set([from]))) { const ids = alsoIds(i).map(id => id === from ? into : id); if (i.cat === from) i.cat = into; setAlso(i, ids); touch(i); }
  for (const k of kids(from, s)) moveCat(s, k.id, into);
  s.cats = s.cats.filter(x => x.id !== from); s.removed[from] = Date.now();
  for (const v of s.views || []) if (v.f.types.includes(from)) { v.f.types = [...new Set(v.f.types.map(id => id === from ? into : id))]; touch(v); }
}
/* Moves a category. If one with the same name is already there, the two are combined. Fields and labels in use come along. */
function moveCat(s, id, to) {
  const c = catOf(id, s); if (!c || (c.parent || null) === (to || null)) return;
  const twin = twinAt(s, to, c.name, id); if (twin) return absorb(s, id, twin.id);
  const all = inside(id, s), before = fieldsIn(c, s), word = [...line(c, s)].reverse().find(x => x.word)?.word || 'Owned';
  c.parent = to || null;
  const now = fieldsIn(c, s), used = new Set(s.items.filter(i => isIn(i, all)).flatMap(i => Object.keys(i.extra || {}).map(k => k.toLowerCase())));
  addFields(c, before.filter(f => used.has(f.toLowerCase()) && !now.some(y => same(y, f))));
  if (([...line(c, s)].reverse().find(x => x.word)?.word || 'Owned') !== word) c.word = word;
  touch(c);
}
function copyCats(s, ids, to) {
  const src = ids.map(id => { const all = inside(id, s); return { id, cats: s.cats.filter(c => all.has(c.id)).map(c => ({ ...c, fields: [...(c.fields || [])] })), items: s.items.filter(i => all.has(i.cat)).map(i => ({ ...i, extra: { ...i.extra } })), fields: fieldsIn(catOf(id, s), s), word: [...line(catOf(id, s), s)].reverse().find(x => x.word)?.word }; });
  for (const g of src) {
    const map = new Map(g.cats.map(c => [c.id, uid()])), here = to ? fieldsIn(catOf(to, s), s) : [];
    for (const c of g.cats) {
      const n = { ...c, id: map.get(c.id), parent: c.id === g.id ? to || null : map.get(c.parent) };
      if (c.id === g.id) { n.fields = g.fields.filter(f => !here.some(y => same(y, f))); if (g.word) n.word = g.word; const base = c.name; for (let k = 1; twinAt(s, to, n.name); k++) n.name = base + ' copy' + (k > 1 ? ' ' + k : ''); }
      s.cats.push(touch(n));
    }
    // Items that only have this as an extra category aren't copied. They become part of the copy too.
    for (const i of s.items) if (!map.has(i.cat) && isIn(i, map)) { setAlso(i, [...alsoIds(i), ...alsoIds(i).map(id => map.get(id))]); touch(i); }
    g.items.forEach((i, k) => { const n = touch({ ...i, id: uid(), cat: map.get(i.cat), added: Date.now() + k }); setAlso(n, alsoIds(i).map(id => map.get(id) || id)); s.items.push(n); });
  }
}
function mergeCats(s, ids, root) {
  // If the one being kept sits inside another being merged, bring it out first.
  for (const id of ids) if (id !== root && catOf(id, s) && under(s, root, id)) { const c = catOf(root, s); c.parent = catOf(id, s).parent || null; touch(c); }
  for (const id of ids) if (id !== root) absorb(s, id, root);
  const c = catOf(root, s), base = c.name; for (let n = 2; twinAt(s, c.parent, c.name, c.id); n++) c.name = base + ' ' + n;
}
/* Drops anything already covered by a chosen category above it. */
const tops = (s, ids) => ids.filter(id => !ids.some(o => o !== id && under(s, id, o)));
let undo = null; // { text, before, at }
const countOf = (cats, items) => [cats ? (cats === 1 ? '1 category' : cats + ' categories') : '', items ? plural(items, 'item') : ''].filter(Boolean).join(' and ');
function bulk(c) {
  const all = c ? inside(c.id) : null, cats = tree().filter(([id]) => !c || all.has(id) && id !== c.id).map(([id, p]) => [id, c ? line(catOf(id)).slice(line(c).length).map(x => x.name).join(', ') : p]);
  const items = c ? state.items.filter(i => placesOf(i).includes(c.id)).sort(az) : [], pickC = new Set(), pickI = new Set();
  const count = el('p', { textContent: 'Nothing selected.' });
  const act = field('Action', 'move', { options: [['move', 'Move'], ['copy', 'Copy'], ['also', 'Also add to'], ['out', 'Take out of'], ['merge', 'Merge categories'], ['delete', 'Delete'], ['own', 'Mark as owned'], ['not', 'Mark as not owned'], ['gone', 'Mark as no longer here']] });
  const which = field('Which category', c?.id || '', { options: [['', 'Choose one'], ...tree()] });
  const why = field('What happened to it', WENT[0], { options: WENT });
  const to = field('Move or copy to', '', { options: [['', 'Main categories'], ...tree()] }), root = field('Category to keep', '', { options: [] });
  const shape = () => {
    const a = act.input.value; to.wrap.hidden = a !== 'move' && a !== 'copy'; root.wrap.hidden = a !== 'merge'; why.wrap.hidden = a !== 'gone'; which.wrap.hidden = a !== 'also' && a !== 'out';
    const n = countOf(pickC.size, pickI.size); count.textContent = n ? n + ' selected.' : 'Nothing selected.';
    const was = root.input.value; root.input.replaceChildren(...cats.filter(([id]) => pickC.has(id)).map(([id, p]) => el('option', { value: id, textContent: p }))); if (pickC.has(was)) root.input.value = was;
  };
  act.input.onchange = shape; shape();
  function part(title, rows, set) {
    const box = el('div'), draw = () => paged(rows, ([id, p]) => { const b = el('input', { type: 'checkbox', checked: set.has(id) }); b.onchange = () => { b.checked ? set.add(id) : set.delete(id); toggle.textContent = label(); shape(); }; return el('label', { className: 'check' }, b, p); }, box);
    const label = () => (set.size === rows.length ? 'Unselect all ' : 'Select all ') + title.toLowerCase();
    const toggle = btn(label(), () => { const on = set.size !== rows.length; set.clear(); if (on) rows.forEach(x => set.add(x[0])); box.querySelectorAll('input').forEach(b => { b.checked = on; }); toggle.textContent = label(); shape(); say(on ? `${rows.length} selected.` : 'Nothing selected.'); });
    draw(); return [h2(title), row(toggle), box];
  }
  async function apply() {
    const a = act.input.value, C = [...pickC], I = [...pickI], dest = to.input.value || null, keep = root.input.value, n = countOf(C.length, I.length), where = dest ? path(catOf(dest)) : 'the main categories';
    if (!n) return say('Select something first.');
    const T = tops(state, C); let ask = '', done = '', job;
    const inC = new Set(T.flatMap(id => [...inside(id)])), home = state.items.some(i => inC.has(i.cat)), other = which.input.value;
    const full = () => { say(`${where} is only used as an extra category. Use Also add to instead.`); act.input.focus(); };
    if (a === 'move' || a === 'copy') {
      if (I.length && !dest) { say('Items need to go in a category. Choose one under Move or copy to.'); return to.input.focus(); }
      if (a === 'move' && T.some(id => under(state, dest, id))) { say('You can\'t put a category inside itself. Have portable holes and bags of holding taught you nothing?'); return to.input.focus(); }
      if (secondOnly(catOf(dest)) && (home || I.some(id => a === 'copy' || itemOf(id).cat === c.id))) return full();
    }
    if (a === 'move') {
      const clash = T.filter(id => (catOf(id).parent || null) !== dest && (twinAt(state, dest, catOf(id).name, id) || T.some(o => o < id && same(catOf(o).name, catOf(id).name)))).map(id => catOf(id).name);
      ask = `Move ${n} to ${where}?` + (clash.length ? ` Categories with the same name will be combined: ${[...new Set(clash)].join(', ')}.` : ''); done = `Moved ${n} to ${where}.`;
      job = s => { for (const id of tops(s, C)) moveCat(s, id, dest); for (const i of s.items) if (pickI.has(i.id)) { const ids = alsoIds(i); if (i.cat === c.id) { i.cat = dest; setAlso(i, ids); } else setAlso(i, ids.map(id => id === c.id ? dest : id)); touch(i); } };
    } else if (a === 'copy') {
      ask = `Copy ${n} to ${where}?`; done = `Copied ${n} to ${where}.`;
      job = s => { const list = s.items.filter(i => pickI.has(i.id)); copyCats(s, tops(s, C), dest); list.forEach((i, k) => { const n = touch({ ...i, id: uid(), cat: dest, added: Date.now() + k }); setAlso(n, []); s.items.push(n); }); };
    } else if (a === 'also' || a === 'out') {
      if (!other) { say('Choose a category first.'); return which.input.focus(); }
      const at = path(catOf(other)), one = new Set([other]), hit = i => (isIn(i, inC) || pickI.has(i.id)) && placesOf(i).includes(other) === (a === 'out');
      // The main category can only be taken away when there is another one to be the main one.
      const can = i => a === 'also' || i.cat !== other || placesOf(i).some(id => id !== other && !secondOnly(catOf(id)));
      const all = state.items.filter(hit), ok = all.filter(can).length, stuck = all.length - ok;
      const note = stuck ? ` ${plural(stuck, 'item')} ${stuck === 1 ? 'has' : 'have'} no other main category, so ${stuck === 1 ? 'it' : 'they'} will stay.` : '';
      if (!ok) return say(stuck ? note.trim() : a === 'also' ? `Everything you selected is already in ${at}.` : `Nothing you selected is in ${at}.`);
      ask = (a === 'also' ? `Also add ${plural(ok, 'item')} to ${at}?` : `Take ${plural(ok, 'item')} out of ${at}?`) + note; done = a === 'also' ? `Added ${plural(ok, 'item')} to ${at}.` : `Took ${plural(ok, 'item')} out of ${at}.`;
      const pick = new Set(all.filter(can).map(i => i.id));
      job = s => { for (const i of s.items) if (pick.has(i.id)) { if (a === 'also') setAlso(i, [...alsoIds(i), other]); else rehome(i, s, one); touch(i); } };
    } else if (a === 'merge') {
      if (I.length) return say('Only categories can be merged. Unselect the items first.');
      if (C.length < 2) return say('Select at least two categories to merge.');
      if (secondOnly(catOf(keep)) && state.items.some(i => inC.has(i.cat) && i.cat !== keep)) { say(`${path(catOf(keep))} is only used as an extra category, so it can't be the one to keep.`); return root.input.focus(); }
      ask = `Merge ${n} into ${path(catOf(keep))}? The others will be removed, and everything in them will move into it.`; done = `Merged ${n} into ${path(catOf(keep))}.`;
      job = s => mergeCats(s, C.filter(id => catOf(id, s)), keep);
    } else if (a === 'delete') {
      const dead = i => pickI.has(i.id) || onlyIn(i, inC), k = state.items.filter(dead).length, stay = state.items.filter(i => isIn(i, inC) && !dead(i)).length, wide = I.some(id => placesOf(itemOf(id)).length > 1);
      ask = `Delete ${countOf(inC.size, k)}? This includes everything inside the categories you selected.` + (stay ? ` ${plural(stay, 'item')} will stay in other categories.` : '') + (wide ? ' Items will be deleted from every category they are in. To keep them, use Take out of instead.' : ''); done = `Deleted ${countOf(inC.size, k)}.`;
      job = s => dropCats(s, new Set(C.flatMap(id => catOf(id, s) ? [...inside(id, s)] : [])), i => pickI.has(i.id));
    } else {
      const g = new Set(C.flatMap(id => [...inside(id)])), v = a === 'own', hit = i => isIn(i, g) || pickI.has(i.id), k = plural(state.items.filter(hit).length, 'item'), reason = a === 'gone' ? why.value : '', w = v ? 'owned' : reason ? reason.toLowerCase() : 'not owned';
      ask = `Mark ${k} as ${w}?` + (C.length ? ' This includes everything inside the categories you selected.' : ''); done = `Marked ${k} as ${w}.`;
      job = s => { for (const i of s.items) if (hit(i) && (!!i.owned !== v || goneOf(i) !== reason)) { setHave(i, v, reason); touch(i); } };
    }
    if (!confirm(ask)) return;
    const before = JSON.parse(JSON.stringify(state));
    if (await change(job)) { undo = { text: done, before, at: changes }; route(); say(done); }
  }
  const back = c ? link('Back to ' + c.name, '#/c/' + c.id, 'btn back') : link('Back to Manage', '#/manage', 'btn back');
  page('bulk', c ? 'Bulk edit ' + c.name : 'Bulk edit categories', back,
    undo && undo.at === changes ? el('div', {}, el('p', { textContent: undo.text }), row(btn('Undo', takeBack))) : null,
    ...(cats.length ? part(c ? 'Subcategories' : 'Categories', cats, pickC) : []), ...(items.length ? part('Items', items.map(i => [i.id, `${i.name}, ${status(i)}`]), pickI) : []),
    cats.length || items.length ? el('section', {}, h2('With what you selected'), count, act.wrap, to.wrap, which.wrap, root.wrap, why.wrap, row(btn('Apply', apply, true))) : el('p', { textContent: 'There is nothing here to edit.' }));
}
async function takeBack() {
  const u = undo; if (!u || u.at !== changes) return say('That can no longer be undone.');
  if (await change(s => {
    for (const key of ['cats', 'items']) {
      const old = new Map(u.before[key].map(x => [x.id, x])), t = Date.now();
      for (const x of s[key]) if (!old.has(x.id)) s.removed[x.id] = t;
      const now = new Map(s[key].map(x => [x.id, x]));
      s[key] = u.before[key].map(x => { delete s.removed[x.id]; return JSON.stringify(now.get(x.id)) === JSON.stringify(x) ? x : { ...x, updated: t + 1 }; });
    }
  })) { undo = null; route(); say('Undone.'); }
}

/* ---------- files in and out ---------- */
function download(name, text, type) {
  const a = el('a', { href: URL.createObjectURL(new Blob([text], { type })) }); a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
async function backup() {
  say('Getting your backup ready.'); const parts = [JSON.stringify(state).slice(0, -1), ',"files":{']; let n = 0, lost = 0;
  for (const [id, f] of usedFiles()) {
    const blob = await getFile(id).catch(() => null) || await pullFile(f).catch(() => null); if (!blob) { lost++; continue; }
    const url = await new Promise((ok, no) => { const q = new FileReader(); q.onload = () => ok(q.result); q.onerror = no; q.readAsDataURL(blob); });
    parts.push(`${n++ ? ',' : ''}${JSON.stringify(id)}:${JSON.stringify({ type: blob.type, data: url.slice(url.indexOf(',') + 1) })}`);
  }
  parts.push('}}'); download(`DisplayCase backup ${new Date().toLocaleDateString('en-CA')}.json`, new Blob(parts), 'application/json');
  say('Backup file saved.' + (lost ? ` ${plural(lost, 'photo or sound').replace('photo or sounds', 'photos or sounds')} couldn't be included.` : ''));
}
async function restoreFiles(files) {
  const have = new Set(await fileIds());
  for (const [id, f] of Object.entries(files || {})) {
    if (have.has(id) || !/^[\w-]+$/.test(id) || !/^(image\/jpeg|audio\/[\w.+-]+)$/.test(f?.type) || typeof f.data !== 'string') continue;
    await putFile(id, new Blob([Uint8Array.from(atob(f.data), c => c.charCodeAt(0))], { type: f.type }));
  }
}
function exportCsv(c) {
  const all = c ? inside(c.id) : null, items = state.items.filter(i => !all || isIn(i, all)), f = [];
  for (const i of items) for (const k of [...fieldsAt(placesOf(i)), ...Object.keys(i.extra || {})]) if (!hidden(k) && !f.some(y => same(y, k))) f.push(k);
  const cell = v => /[",\r\n]/.test(v = String(v ?? '')) ? `"${v.replace(/"/g, '""')}"` : v;
  const get = (i, k) => i.extra?.[Object.keys(i.extra).find(y => same(y, k))];
  const rows = [['Name', 'Category', 'Also in', 'Owned', ...f, ...GOT.map(g => g[1]), 'Price', 'Description', 'Notes', 'Link']];
  for (const [id, ] of tree()) for (const i of items.filter(x => x.cat === id).sort(az)) rows.push([i.name, line(catOf(id)).map(x => x.name).join('\\'), placesOf(i).slice(1).map(k => line(catOf(k)).map(x => x.name).join('\\')).join('; '), i.owned ? 'Yes' : 'No', ...f.map(k => get(i, k)), ...GOT.map(g => i.extra?.[g[0]]), i.price, i.description, i.notes, i.link]);
  download((c ? c.name.replace(/[^\p{L}\p{N} _-]/gu, '') : APP) + '.csv', '\ufeff' + rows.map(r => r.map(cell).join(',')).join('\r\n'), 'text/csv'); say('Spreadsheet file saved.');
}
function parseCsv(t) {
  const rows = []; let r = [], v = '', q = false; t = t.replace(/^\ufeff/, '');
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (q) { if (ch === '"') { if (t[i + 1] === '"') { v += '"'; i++; } else q = false; } else v += ch; }
    else if (ch === '"' && v === '') q = true; else if (ch === ',') { r.push(v); v = ''; }
    else if (ch === '\n') { r.push(v.replace(/\r$/, '')); rows.push(r); r = []; v = ''; } else v += ch;
  }
  if (v || r.length) { r.push(v.replace(/\r$/, '')); rows.push(r); }
  return rows.filter(x => x.some(norm));
}
const STD = ['name', 'category', 'owned', 'price', 'description', 'notes', 'link'];
const ALIAS = { 'also in': 'also', title: 'name', item: 'name', url: 'link', have: 'owned', read: 'owned', watched: 'owned', summary: 'description', 'date acquired': '@date', 'date purchased': '@date', 'purchase date': '@date', 'gift from': '@from' };
function fromCsv(t, assume) {
  const [head, ...rows] = parseCsv(t), used = new Set();
  const map = (head || []).map(h => { const l = norm(h).toLowerCase(), k = STD.includes(l) ? l : ALIAS[l] || GOT.find(g => same(g[1], l))?.[0]; if (!k || used.has(k)) return null; used.add(k); return k; });
  if (!used.has('name')) throw Error('The first line needs a name or title column.');
  return { fields: head.map(norm).filter((h, n) => h && !map[n] && rows.some(r => norm(r[n]))), items: rows.map(r => {
    const i = { owned: assume, extra: {} };
    r.forEach((v, n) => { v = norm(v); if (map[n] === 'owned') i.owned = /^(yes|true|1|x|y|owned|read|watched)$/i.test(v); else if (map[n]?.startsWith('@')) { if (v) i.extra[map[n]] = v; } else if (map[n]) i[map[n]] = v; else if (v && norm(head[n])) i.extra[norm(head[n])] = v; });
    return i;
  }).filter(i => i.name) };
}
const clean = i => ({ id: norm(i.id) || uid(), cat: i.cat, name: norm(i.name), owned: i.owned === true, price: norm(i.price), description: norm(i.description), notes: norm(i.notes), link: norm(i.link), extra: Object.fromEntries(Object.entries(i.extra || {}).map(([k, v]) => [k, norm(v)]).filter(x => x[1])), added: +i.added || Date.now(), updated: +i.updated || Date.now() });
/* Puts a plain list into a category. Its own Category column becomes subcategories. */
function addList(s, to, list) {
  const c = catOf(to, s); for (const f of list.fields || []) if (!line(c, s).some(x => (x.fields || []).some(y => same(y, f)))) (c.fields ||= []).push(f);
  touch(c); list.items.forEach((i, n) => {
    const x = clean({ ...i, id: '', added: Date.now() + n, cat: ensure(s, to, split(norm(i.category))) });
    // Extra categories are written as full paths. One that isn't here yet is made.
    if (norm(i.also)) setAlso(x, norm(i.also).split(';').map(split).filter(a => a.length).map(a => ensure(s, null, a)));
    s.items.push(x);
  });
}
/* Same text for the same content, whatever order it was saved in. */
const canon = x => JSON.stringify(x, (k, v) => v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map(y => [y, v[y]])) : v);
const content = s => canon([[...(s.views || [])].sort((a, b) => a.id < b.id ? -1 : 1), [...s.cats].sort((a, b) => a.id < b.id ? -1 : 1), [...s.items].sort((a, b) => a.id < b.id ? -1 : 1), s.removed || {}]);
/* Joins another copy into this one. The newer version of each thing wins and removals carry over.
   Every device must reach the same answer from the same two copies, so ties are settled by content, not by which side is "ours". */
function merge(s, from) {
  s.started = true;
  for (const [id, t] of Object.entries(from.removed || {})) s.removed[id] = Math.max(s.removed[id] || 0, +t || 0);
  const join = (mine, theirs) => {
    const at = new Map(mine.map((x, n) => [x.id, n]));
    for (const n of theirs) {
      if (!at.has(n.id)) { at.set(n.id, mine.length); mine.push(n); continue; }
      const o = mine[at.get(n.id)], d = n.updated - (o.updated || 0);
      const keep = d === 0 && (o.second || n.second); // versions before 1.9 drop this setting without changing the date
      if (d > 0 || d === 0 && canon(n) > canon(o)) mine[at.get(n.id)] = n;
      if (keep) mine[at.get(n.id)].second = true;
    }
  };
  const cleanCat = c => ({ id: norm(c.id), name: norm(c.name), parent: c.parent ? norm(c.parent) : null, fields: (c.fields || []).map(norm).filter(Boolean), word: norm(c.word), sort: c.sort === 'new' ? 'new' : 'az', ...(c.second === true ? { second: true } : {}), updated: +c.updated || 0 });
  const cleanView = v => ({ id: norm(v.id), name: norm(v.name), f: cleanFilter(v.f), updated: +v.updated || 0 });
  s.cats = s.cats.map(cleanCat); s.items = s.items.map(clean);
  join(s.cats, from.cats.filter(c => c && norm(c.id) && norm(c.name)).map(cleanCat));
  join(s.items, from.items.filter(i => i && norm(i.name)).map(clean));
  s.views = (s.views || []).map(cleanView); join(s.views, (Array.isArray(from.views) ? from.views : []).filter(v => v && norm(v.id) && norm(v.name)).map(cleanView));
  const alive = x => !(s.removed[x.id] && s.removed[x.id] >= (x.updated || 0));
  s.cats = s.cats.filter(alive); s.items = s.items.filter(alive); s.views = s.views.filter(alive);
  const ids = new Map(s.cats.map(c => [c.id, c]));
  for (const c of [...s.cats].sort((a, b) => a.id < b.id ? -1 : 1)) {
    if (c.parent && !ids.has(c.parent)) c.parent = null;
    const seen = new Set([c.id]); for (let p = ids.get(c.parent); p; p = ids.get(p.parent)) { if (seen.has(p.id)) { c.parent = null; break; } seen.add(p.id); }
  }
  const twins = () => { // the same category made separately on two devices becomes one
    const swap = {}, walk = p => {
      const by = new Map();
      for (const c of s.cats.filter(x => x.parent === p)) { const k = c.name.toLowerCase(); by.has(k) ? by.get(k).push(c) : by.set(k, [c]); }
      for (const g of by.values()) {
        g.sort((a, b) => a.id < b.id ? -1 : 1); const keep = g[0];
        for (const o of g.slice(1)) {
          for (const x of s.cats) if (x.parent === o.id) x.parent = keep.id;
          swap[o.id] = keep.id; let grew = false; if (!o.second) delete keep.second;
          for (const f of o.fields) if (!keep.fields.some(y => same(y, f))) { keep.fields.push(f); grew = true; }
          if (grew) keep.updated = Math.max(keep.updated, o.updated) + 1;
        }
        s.cats = s.cats.filter(x => !swap[x.id]); walk(keep.id);
      }
    };
    walk(null); for (const v of s.views) v.f.types = [...new Set(v.f.types.map(id => swap[id] || id))];
    for (const i of s.items) { i.cat = swap[i.cat] || i.cat; if (i.extra?.['@also']) setAlso(i, alsoIds(i).map(id => swap[id] || id)); }
  };
  twins();
  const have = new Set(s.cats.map(c => c.id));
  for (const i of s.items) { // an extra category that is gone is dropped, and one can step in for a missing main one
    const ids = alsoIds(i).filter(id => have.has(id)); if (!have.has(i.cat)) i.cat = ids.find(id => !secondOnly(catOf(id, s), s)) || i.cat; if (i.extra?.['@also']) setAlso(i, ids);
  }
  const lost = s.items.filter(i => !have.has(i.cat));
  if (lost.length) { const id = ensure(s, null, ['Unsorted'], []); lost.forEach(i => { i.cat = id; }); }
}
/* Backups from the first version, which had collections with one level of categories. */
function upgrade(o) {
  const n = { cats: [], items: [], removed: o.removed || {} };
  for (const c of o.collections) {
    n.cats.push({ id: c.id, name: c.name, parent: null, fields: c.fields, word: c.word, updated: c.updated });
    const at = k => { const id = c.id + '-' + norm(k).toLowerCase(); if (!n.cats.some(x => x.id === id)) n.cats.push({ id, name: k, parent: c.id, fields: [], updated: c.updated }); return id; };
    (c.categories || []).forEach(at); for (const i of c.items) n.items.push({ ...i, cat: norm(i.category) ? at(i.category) : c.id });
  }
  return n;
}
function importPage(c) {
  const file = el('input', { type: 'file', id: 'file', accept: '.json,.csv,application/json,text/csv' }), own = el('input', { type: 'checkbox' });
  const to = field('Put a list into', c?.id || '', { options: [['', 'A new category named after the file'], ...tree().filter(([id]) => !secondOnly(catOf(id)))] });
  page('import', 'Import', backTo(c), el('p', { textContent: 'You can import a DisplayCase backup file here, or you can import a CSV file. Extra columns are for the needed fields, and a category column will be read as such.' }), form(async () => {
    const x = file.files[0]; if (!x) { say('Choose a file first.'); return file.focus(); }
    try {
      const t = await x.text(), name = x.name.replace(/\.\w+$/, ''); let list, whole;
      if (/\.csv$/i.test(x.name)) list = fromCsv(t, own.checked);
      else {
        const j = JSON.parse(t);
        if (j?.app === 'displaycase' && Array.isArray(j.cats) && Array.isArray(j.items)) { await restoreFiles(j.files); whole = j; }
        else if (j?.app === 'my-collections' && Array.isArray(j.collections) && j.collections.every(k => Array.isArray(k?.items))) whole = upgrade(j);
        else if (Array.isArray(j?.items)) list = { items: j.items.filter(i => i && norm(i.name)) };
        else throw Error('It\'s not a DisplayCase backup.');
      }
      let id = to.input.value;
      if (await change(s => { if (whole) return merge(s, whole); s.started = true; id ||= ensure(s, null, [name]); addList(s, id, list); })) { go(whole ? '#/' : catHash(id)); say(whole ? 'Backup imported.' : plural(list.items.length, 'item') + ' imported.'); }
    } catch (e) { say('There\'s something wrong with that file. ' + (e instanceof SyntaxError ? 'DisplayCase can\'t read the list.' : e.message)); }
  }, el('div', { className: 'f' }, el('label', { htmlFor: 'file', textContent: 'File' }), file), to.wrap, el('label', { className: 'check' }, own, 'If a spreadsheet has no Owned column, mark everything as owned'), row(sub('Import'), link('Cancel', catHash(c?.id)))));
}

/* ---------- Dropbox: one file in the app's own folder, joined with the copy on this device ---------- */
const kv = (k, v) => new Promise((ok, no) => { const tx = db.transaction('kv', v === undefined ? 'readonly' : 'readwrite'), s = tx.objectStore('kv'), g = v === undefined ? s.get(k) : s.put(v, k); tx.oncomplete = () => ok(g.result); tx.onerror = tx.onabort = () => no(tx.error); });
const NOT_IN = 'Dropbox couldn\'t connect';
let box = null, timer, syncing = null, again = false; // box: { refresh, access, until, last, problem }
const saveBox = async v => { box = v; await kv('dropbox', v); };
const b64 = u => btoa(String.fromCharCode(...u)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
async function askDropbox(back) {
  const verifier = b64(crypto.getRandomValues(new Uint8Array(48))), check = b64(crypto.getRandomValues(new Uint8Array(12)));
  await kv('login', { verifier, check });
  const q = new URLSearchParams({ client_id: DROPBOX_KEY, response_type: 'code', token_access_type: 'offline', code_challenge_method: 'S256', code_challenge: b64(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)))) });
  if (back) { q.set('redirect_uri', SITE); q.set('state', check); }
  return 'https://www.dropbox.com/oauth2/authorize?' + q;
}
class Gone extends Error {}
async function token(args) {
  const r = await fetch('https://api.dropboxapi.com/oauth2/token', { method: 'POST', body: new URLSearchParams({ client_id: DROPBOX_KEY, ...args }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw r.status === 400 || r.status === 401 ? new Gone(j.error_description || 'Dropbox didn\'t take it.') : Error('Dropbox\'s lines are busy.');
  return j;
}
async function finishLogin(code, back) {
  const { verifier } = await kv('login') || {}; if (!verifier) throw Error('You\'ll have to start over. Please start connecting again.');
  const j = await token({ grant_type: 'authorization_code', code, code_verifier: verifier, ...(back ? { redirect_uri: SITE } : {}) });
  await kv('login', null); await kv('cloud', {}); await saveBox({ refresh: j.refresh_token, access: j.access_token, until: Date.now() + (j.expires_in - 120) * 1000 });
}
async function call(url, arg, body) {
  for (let n = 0; ; n++) {
    if (!box?.refresh) throw new Gone('Dropbox still isn\'t connected.');
    if (n || !(box.until > Date.now())) { const j = await token({ grant_type: 'refresh_token', refresh_token: box.refresh }); await saveBox({ ...box, access: j.access_token, until: Date.now() + (j.expires_in - 120) * 1000 }); }
    const h = { Authorization: 'Bearer ' + box.access }; if (arg) h['Dropbox-API-Arg'] = JSON.stringify(arg); if (body !== undefined) h['Content-Type'] = arg ? 'application/octet-stream' : 'application/json';
    const r = await fetch(url, { method: 'POST', headers: h, body, cache: 'no-store' });
    if (r.status === 401 && !n) continue;
    if (r.ok || r.status === 409) return r;
    if (r.status === 429) throw Error('Dropbox will try again shortly.');
    throw Error(r.status === 401 || r.status === 400 ? 'Dropbox said no. There may be a missing permission.' : 'Dropbox\'s lines are busy.');
  }
}
const cloudPath = f => `/files/${f.id}.${Object.keys(EXT).find(k => EXT[k] === f.type) || (f.kind === 'photo' ? 'jpg' : 'audio')}`;
/* Sends photos and sounds that Dropbox doesn't have yet. */
async function pushFiles() {
  const cloud = await kv('cloud') || {}, here = new Set(await fileIds());
  for (const [id, f] of usedFiles()) {
    if (cloud[id] || !here.has(id)) continue; const blob = await getFile(id), path = cloudPath(f);
    const u = await call('https://content.dropboxapi.com/2/files/upload', { path, mode: 'overwrite', mute: true }, new Blob([blob])); if (!u.ok) throw Error('There was a problem saving a photo or sound. Is your Dropbox too full?');
    cloud[id] = path; await kv('cloud', cloud);
  }
}
/* Gets one photo or sound from Dropbox the first time this device needs it. */
async function pullFile(f) {
  if (!box?.refresh) return null;
  const path = cloudPath(f), q = await call('https://content.dropboxapi.com/2/files/download', { path }); if (!q.ok) return null;
  const blob = new Blob([await q.arrayBuffer()], { type: f.kind === 'photo' ? 'image/jpeg' : /^audio\//.test(f.type) ? f.type : 'audio/mpeg' });
  await putFile(f.id, blob).catch(() => {}); const cloud = await kv('cloud') || {}; cloud[f.id] = path; await kv('cloud', cloud); return blob;
}
async function syncOnce() {
  for (let n = 0; n < 5; n++) {
    const r = await call('https://content.dropboxapi.com/2/files/download', { path: FILE }); let theirs = null, mode = 'add';
    if (r.ok) {
      const rev = JSON.parse(r.headers.get('dropbox-api-result')).rev; theirs = JSON.parse(await r.text());
      if (theirs?.app !== 'displaycase' || !Array.isArray(theirs.cats) || !Array.isArray(theirs.items)) throw Error('DisplayCase ignored the file in Dropbox as it is damaged.');
      mode = { '.tag': 'update', update: rev };
    } else if (!/not_found/.test(await r.text())) throw Error('The DisplayCase file in your Dropbox couldn\'t be opened.');
    const before = content(state); state = await step(s => { if (theirs) merge(s, theirs); });
    if (content(state) !== before) { chan?.postMessage(1); refresh(); }
    if (theirs && content(theirs) === content(state)) return;
    const { started, ...rest } = state;
    const u = await call('https://content.dropboxapi.com/2/files/upload', { path: FILE, mode, autorename: false, mute: true }, new Blob([JSON.stringify(rest)]));
    if (u.ok) return;
    if (!/conflict/.test(await u.text())) throw Error('There was a problem saving the file. Is your Dropbox too full?');
  }
  throw Error('Too many simultaneous edits on another device. We\'ll keep waiting.');
}
function sync() {
  if (!box?.refresh || !DROPBOX_KEY) return Promise.resolve(false);
  if (syncing) { again = true; return syncing; }
  clearTimeout(timer);
  const job = async () => {
    let late = null;
    try { do { again = false; late = null; await pushFiles().catch(e => { if (e instanceof Gone || e instanceof TypeError) throw e; late = e; }); await syncOnce(); } while (again); if (late) throw late; tidyFiles().catch(() => {}); await saveBox({ ...box, last: Date.now(), problem: '' }); return true; }
    catch (e) {
      if (e instanceof Gone && box) { await saveBox({ problem: 'You\'ll have to reconnect.' }); say('You\'ll have to reconnect. Your list is still safe here.'); }
      else if (box) await saveBox({ ...box, problem: e instanceof TypeError ? 'There was an issue reaching Dropbox. Your list is still safe here and will sync once Dropbox picks up.' : e.message });
      return false;
    }
  };
  syncing = (navigator.locks ? navigator.locks.request('displaycase-sync', job) : job()).finally(() => { syncing = null; });
  return syncing;
}
function soon() { if (!box?.refresh) return; if (syncing) again = true; clearTimeout(timer); timer = setTimeout(sync, 2500); }
/* Shows changes from elsewhere without moving the person, and never while they are typing. */
const busyPage = () => /#\/(add|import|manage|search|sync|bulk|i\/.*\/edit|c\/.*\/manage)/.test(location.hash);
function refresh() {
  if (busyPage()) return;
  const f = document.activeElement, y = scrollY; focusNext = f?.id || null; const kept = came; came = null;
  const same = !f?.id && f && view.contains(f) ? [f.tagName, f.textContent || f.labels?.[0]?.textContent] : null;
  route(); came ??= kept;
  if (same) [...view.querySelectorAll(same[0])].find(x => (x.textContent || x.labels?.[0]?.textContent) === same[1])?.focus({ preventScroll: true });
  scrollTo(0, y);
}
function syncPage() {
  const on = !!box?.refresh, when = box?.last ? new Date(box.last).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : null;
  const code = field('Drop Box for the Dropbox code.');
  page('sync', 'Sync with Dropbox', link('Back to Manage', '#/manage', 'btn back'),
    box?.problem ? el('p', { textContent: box.problem }) : null,
    ...(on ? [
      el('p', { textContent: when ? `Connected. Last synced ${when}.` : 'Connected.' }),
      el('p', { textContent: 'Dropbox will sync each time you open DisplayCase and each time you make a change within it. If you don\'t have access to the Internet, you can still make collection edits on this device, but any other devices also connected to the Dropbox won\'t see those changes.' }),
      row(btn('Sync now', async () => { say('Syncing.'); const ok = await sync(); syncPage(); say(ok ? 'Synced.' : box?.problem || 'Something\'s gone wrong.'); }, true),
        btn('Disconnect Dropbox', async () => {
          if (!confirm('Disconnect? Nothing will be deleted except the connection.')) return;
          const t = box.access; clearTimeout(timer); await saveBox(null); fetch('https://api.dropboxapi.com/2/auth/token/revoke', { method: 'POST', headers: { Authorization: 'Bearer ' + t } }).catch(() => {}); syncPage(); say('Dropbox disconnected.');
        }))
    ] : [
      el('p', { textContent: 'You can use Dropbox to keep track across your various platforms. DisplayCase only cares about itself, so it can only see its own folder.' }),
      row(btn('Connect Dropbox', async () => { location.href = await askDropbox(true); }, true)),
      h2('If Dropbox doesn\'t redirect you to this page'), el('p', { textContent: 'Press Get a code, and Dropbox will give you one. Bring it back here and paste it into the box below. Or... should I say... drop it in the box...' }),
      row(btn('Get a code', async () => { const w = open('', '_blank'); const u = await askDropbox(false); if (w) { w.opener = null; w.location = u; } else location.href = u; })),
      form(async () => { if (!code.value) return code.input.focus(); try { await finishLogin(code.value, false); say('Connected. Syncing.'); const ok = await sync(); syncPage(); say(ok ? 'Connected and synced.' : box?.problem); } catch (e) { say('That\'s the wrong code, or it didn\'t work. ' + e.message); } }, code.wrap, el('button', { type: 'submit', textContent: 'Connect with this code' }))
    ]));
}

/* ---------- moving between pages ---------- */
function route() {
  const [, a, id, act] = location.hash.split('/'), c = catOf(id), i = itemOf(id);
  if (a !== 'c') checking = null;
  if (a === 'c' && c) return act === 'manage' ? manage(c) : category(c);
  if (a === 'i' && i) return act === 'edit' ? itemForm(i) : item(i);
  if (a === 'add') return itemForm(null, c?.id);
  if (a === 'search') return search(c);
  if (a === 'filter') return filterPage();
  if (a === 'results') return results();
  if (a === 'f') { const v = (state.views || []).find(x => x.id === id); if (v) return results(v); }
  if (a === 'manage') return manageHome();
  if (a === 'bulk') return bulk(c);
  if (a === 'sync' && DROPBOX_KEY) return syncPage();
  if (a === 'import') return importPage(c);
  home();
}
(async () => {
  try { db = await openDb(); state = await step(); box = await kv('dropbox') || null; }
  catch (e) { return page('home', APP, el('p', { textContent: 'This browser is not letting DisplayCase save anything, so it can\'t run. Private browsing can cause this.' })); }
  addEventListener('hashchange', route);
  if (chan) chan.onmessage = async () => { state = await step(); box = await kv('dropbox') || null; if (!document.hasFocus()) refresh(); };
  const back = new URLSearchParams(location.search);
  if (back.has('code') || back.has('error')) {
    history.replaceState(null, '', location.pathname + '#/sync');
    try {
      if (back.has('error')) throw Error(NOT_IN);
      if (back.get('state') !== (await kv('login'))?.check) throw Error('Try, try connecting again.');
      await finishLogin(back.get('code'), true); say('Dropbox connected. Syncing.'); route(); const ok = await sync(); route(); say(ok ? 'Dropbox connected and synced.' : box?.problem);
    } catch (e) { route(); say(e.message === NOT_IN ? NOT_IN : 'Dropbox couldn\'t connect. ' + e.message); }
  } else { route(); sync(); }
  if (!box?.refresh) tidyFiles().catch(() => {});
  addEventListener('online', () => sync());
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' || box?.refresh && timer) sync(); });
  setInterval(() => { if (document.visibilityState === 'visible') sync(); }, 300000);
  navigator.storage?.persist?.().catch(() => {});
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
})();
