(() => {
'use strict';

/* =====================================================================
   Small helpers
   ===================================================================== */
const NS = 'http://www.w3.org/2000/svg';
const $ = (sel, root = document) => root.querySelector(sel);
const PROP_ATTRS = new Set(['value', 'checked', 'disabled', 'selected', 'hidden']);

function appendKids(el, kids) {
  for (const kid of kids.flat(Infinity)) {
    if (kid === undefined || kid === null || kid === false) continue;
    el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
}

// h('div', {class: 'x', onclick: fn}, child, ...) builds DOM nodes. Text is always inserted
// as text (never as HTML), so nothing typed into an entry can run as script.
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  const props = [];
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else if (PROP_ATTRS.has(k)) props.push([k, v]);
      else el.setAttribute(k, v === true ? '' : v);
    }
  }
  appendKids(el, kids);
  for (const [k, v] of props) el[k] = v;   // after children, so <select> values stick
  return el;
}

function s(tag, attrs, ...kids) {
  const el = document.createElementNS(NS, tag);
  if (attrs) for (const [k, v] of Object.entries(attrs)) if (v !== null && v !== undefined) el.setAttribute(k, v);
  appendKids(el, kids);
  return el;
}

const ICONS = {
  plus: 'M12 5v14M5 12h14',
  edit: 'M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z',
  trash: 'M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6',
  clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 2',
  dashboard: 'M3 3h8v8H3zM13 3h8v5h-8zM13 10h8v11h-8zM3 13h8v8H3z',
  list: 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01',
  calendar: 'M3 5h18v16H3zM3 10h18M8 3v4M16 3v4',
  shield: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z',
  left: 'M15 18l-6-6 6-6',
  right: 'M9 6l6 6-6 6',
  download: 'M12 3v12M7 10l5 5 5-5M4 21h16',
  upload: 'M12 15V3M7 8l5-5 5 5M4 21h16',
  check: 'M5 13l4 4L19 7',
  x: 'M6 6l12 12M18 6L6 18',
  folder: 'M3 6h6l2 2h10v11H3z',
  copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
};
function icon(name, size = 18) {
  return s('svg', {
    viewBox: '0 0 24 24', width: size, height: size, fill: 'none', stroke: 'currentColor', 'stroke-width': 2,
    'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', focusable: 'false', class: 'icon',
  }, s('path', { d: ICONS[name] }));
}

/* ----- dates (all "YYYY-MM-DD" strings, computed in local time) ----- */
const pad = n => String(n).padStart(2, '0');
const isoFrom = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;
function todayISO() { const t = new Date(); return isoFrom(t.getFullYear(), t.getMonth() + 1, t.getDate()); }
function dayNum(str) { const [y, m, d] = str.split('-').map(Number); return Math.round(Date.UTC(y, m - 1, d) / 86400000); }
function fromDayNum(n) { const t = new Date(n * 86400000); return isoFrom(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate()); }
function localDate(str) { const [y, m, d] = str.split('-').map(Number); return new Date(y, m - 1, d); }
const fmtLong = str => localDate(str).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const fmtShort = str => localDate(str).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
const fmtDayMonth = str => localDate(str).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
function relDay(str) {
  const diff = dayNum(todayISO()) - dayNum(str);
  return diff === 0 ? 'Today' : diff === 1 ? 'Yesterday' : null;
}
function validISO(str) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(str)) return false;
  const [y, m, d] = str.split('-').map(Number);
  const t = new Date(y, m - 1, d);
  return t.getFullYear() === y && t.getMonth() === m - 1 && t.getDate() === d;
}

/* ----- durations ----- */
function fmtMinutes(min) {
  if (min === null || min === undefined) return '';
  const hrs = Math.floor(min / 60), rest = min % 60;
  if (hrs === 0) return `${rest}m`;
  return rest ? `${hrs}h ${rest}m` : `${hrs}h`;
}
// Accepts: 90, 1h 30m, 1.5h, 1:30, 45m
function parseDuration(text) {
  const t = text.trim().toLowerCase();
  if (!t) return { minutes: null };
  let m, minutes;
  if (/^\d+$/.test(t)) minutes = Number(t);
  else if ((m = t.match(/^(\d+):(\d{1,2})$/))) minutes = Number(m[1]) * 60 + Number(m[2]);
  else if ((m = t.match(/^(?:(\d+(?:\.\d+)?)\s*h[a-z]*)?\s*(?:(\d+)\s*m[a-z]*)?$/)) && (m[1] || m[2])) {
    minutes = Math.round(Number(m[1] || 0) * 60 + Number(m[2] || 0));
  } else return { error: 'Enter time as minutes (90), hours and minutes (1h 30m), or 1:30.' };
  if (minutes > 1440) return { error: 'Time spent can be at most 24 hours per entry.' };
  return { minutes };
}

const STATUS_LABEL = { planned: 'Planned', in_progress: 'In progress', completed: 'Completed' };
const uniqueSorted = arr => [...new Set(arr)].sort((a, b) => a.localeCompare(b));
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const isActive = e => e.status !== 'planned';   // planned work isn't counted as time spent or a study day

/* =====================================================================
   State, API, feedback
   ===================================================================== */
const now = new Date();
const state = {
  entries: [],
  filters: blankFilters(),
  shown: 60,
  cal: { y: now.getFullYear(), m: now.getMonth(), selected: null },
  trendMetric: null,
};
function blankFilters() { return { q: '', from: '', to: '', subject: '', status: '', tag: '' }; }

function setOffline(flag) { $('#offline').hidden = !flag; }

async function api(path, opts = {}) {
  const init = { method: opts.method || 'GET', headers: { 'Content-Type': 'application/json' } };
  if (opts.body !== undefined) init.body = JSON.stringify(opts.body);
  let res;
  try {
    res = await fetch(path, init);
  } catch (err) {
    setOffline(true);
    throw new Error('Can\u2019t reach the Study Log app. Check that its window is still open, then try again.');
  }
  setOffline(false);
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error((data && data.error) || `Something went wrong (error ${res.status}).`);
  return data;
}

function toast(message, kind = 'ok') {
  const t = h('div', { class: `toast ${kind}` }, icon(kind === 'error' ? 'x' : 'check', 16), h('span', null, message));
  $('#toasts').append(t);
  setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 260); }, kind === 'error' ? 8000 : 3200);
}

const entryDialog = $('#entry-dialog');
const confirmDlg = $('#confirm-dialog');

function confirmDialog({ title, message, confirmLabel = 'Confirm', danger = false }) {
  return new Promise(resolve => {
    $('#confirm-title').textContent = title;
    $('#confirm-message').textContent = message;
    const ok = $('#confirm-ok'), cancel = $('#confirm-cancel');
    ok.textContent = confirmLabel;
    ok.className = 'btn ' + (danger ? 'btn-danger' : 'btn-primary');
    const cleanup = () => {
      ok.removeEventListener('click', onOk); cancel.removeEventListener('click', onCancel);
      confirmDlg.removeEventListener('close', onClose);
    };
    const onOk = () => { cleanup(); confirmDlg.close(); resolve(true); };
    const onCancel = () => { cleanup(); confirmDlg.close(); resolve(false); };
    const onClose = () => { cleanup(); resolve(false); };   // Esc key
    ok.addEventListener('click', onOk); cancel.addEventListener('click', onCancel);
    confirmDlg.addEventListener('close', onClose);
    confirmDlg.showModal();
    (danger ? cancel : ok).focus();
  });
}

/* =====================================================================
   Entry form (used on the dashboard and inside the New/Edit dialog)
   ===================================================================== */
let formCounter = 0;

function tagCounts() {
  const counts = new Map();
  for (const e of state.entries) for (const t of e.tags) counts.set(t, (counts.get(t) || 0) + 1);
  return counts;
}

function field(id, label, control, { hint, optional } = {}) {
  if (hint) control.setAttribute('aria-describedby', `${id}-hint`);
  return h('div', { class: 'field' },
    h('label', { for: id }, label, optional ? h('span', { class: 'opt' }, ' (optional)') : null),
    control,
    hint ? h('p', { class: 'hint', id: `${id}-hint` }, hint) : null);
}

function entryForm({ entry = null, date = null, compact = false, onSaved, onCancel = null }) {
  const id = `f${++formCounter}`;
  const subjects = uniqueSorted(state.entries.map(e => e.subject).filter(Boolean));

  const dateIn = h('input', { type: 'date', id: `${id}-date`, name: 'date', required: true, value: entry ? entry.date : (date || todayISO()) });
  const titleIn = h('input', { type: 'text', id: `${id}-title`, name: 'title', maxlength: 200, autocomplete: 'off',
    placeholder: 'e.g. Finished regression problem set', value: entry ? entry.title : '' });
  const subjIn = h('input', { type: 'text', id: `${id}-subject`, name: 'subject', maxlength: 100, autocomplete: 'off',
    list: `${id}-subjects`, placeholder: 'Course or project', value: entry ? entry.subject : '' });
  const subjList = h('datalist', { id: `${id}-subjects` }, subjects.map(v => h('option', { value: v })));
  const bodyIn = h('textarea', { id: `${id}-body`, name: 'body', rows: compact ? 4 : 7,
    placeholder: 'What did you work on? What did you finish, learn, or get stuck on?', value: entry ? entry.body : '' });
  const timeIn = h('input', { type: 'text', id: `${id}-time`, name: 'time', autocomplete: 'off', placeholder: '1h 30m',
    value: entry && entry.minutes !== null ? fmtMinutes(entry.minutes) : '' });
  const statusIn = h('select', { id: `${id}-status`, name: 'status', value: entry ? entry.status : '' },
    h('option', { value: '' }, 'Not set'),
    h('option', { value: 'planned' }, 'Planned'),
    h('option', { value: 'in_progress' }, 'In progress'),
    h('option', { value: 'completed' }, 'Completed'));
  const tagsIn = h('input', { type: 'text', id: `${id}-tags`, name: 'tags', autocomplete: 'off', placeholder: 'exam, lab, revision',
    value: entry ? entry.tags.join(', ') : '' });

  const topTags = [...tagCounts().entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 8).map(x => x[0]);
  const suggest = topTags.length ? h('div', { class: 'tag-suggest', 'aria-label': 'Your most used tags' },
    h('span', { class: 'hint' }, 'Used before:'),
    topTags.map(t => h('button', { type: 'button', onclick: () => {
      const cur = tagsIn.value.split(/[,;]/).map(x => x.trim().toLowerCase()).filter(Boolean);
      if (!cur.includes(t)) tagsIn.value = [...cur, t].join(', ');
      tagsIn.focus();
    } }, t))) : null;

  const errBox = h('div', { class: 'form-error', role: 'alert', tabindex: '-1', hidden: true });
  const saveBtn = h('button', { class: 'btn btn-primary', type: 'submit' }, entry ? 'Save changes' : 'Save entry');
  const form = h('form', { class: 'entry-form' + (compact ? ' quick-form' : ''), novalidate: 'novalidate' },
    errBox,
    h('div', { class: 'form-row r-date-title' },
      field(`${id}-date`, 'Date', dateIn),
      field(`${id}-title`, 'Title', titleIn)),
    h('div', { class: 'form-row r-subject' },
      field(`${id}-subject`, 'Subject, course or project', subjIn, { optional: true }), subjList),
    field(`${id}-body`, 'What I worked on', bodyIn, { optional: true, hint: 'Press Ctrl+Enter (or \u2318+Enter) to save.' }),
    h('div', { class: 'form-row r-meta' },
      field(`${id}-time`, 'Time spent', timeIn, { optional: true, hint: 'Like 90, 1h 30m or 1:30' }),
      field(`${id}-status`, 'Status', statusIn, { optional: true }),
      h('div', { class: 'field' },
        h('label', { for: `${id}-tags` }, 'Tags', h('span', { class: 'opt' }, ' (optional)')), tagsIn,
        h('p', { class: 'hint' }, 'Separate with commas.'), suggest)),
    h('div', { class: 'form-actions' }, saveBtn,
      onCancel ? h('button', { class: 'btn btn-secondary', type: 'button', onclick: onCancel }, 'Cancel') : null));

  const controls = [dateIn, titleIn, timeIn];
  for (const c of controls) c.addEventListener('input', () => c.removeAttribute('aria-invalid'));
  form.addEventListener('keydown', ev => {
    if (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey)) { ev.preventDefault(); form.requestSubmit(); }
  });

  function showErrors(list) {
    errBox.replaceChildren(h('strong', null, list.length === 1 ? 'Fix this to save:' : 'Fix these to save:'),
      h('ul', null, list.map(x => h('li', null, x.message || x))));
    errBox.hidden = false;
    errBox.focus();
  }

  form.addEventListener('submit', async ev => {
    ev.preventDefault();
    errBox.hidden = true;
    const problems = [];
    const dateVal = dateIn.value.trim();
    if (!validISO(dateVal)) problems.push({ el: dateIn, message: 'Choose a valid date.' });
    const title = titleIn.value.trim();
    if (!title) problems.push({ el: titleIn, message: 'Add a short title so you can find this entry later.' });
    const dur = parseDuration(timeIn.value);
    if (dur.error) problems.push({ el: timeIn, message: dur.error });
    for (const c of controls) c.removeAttribute('aria-invalid');
    if (problems.length) {
      problems.forEach(p => p.el.setAttribute('aria-invalid', 'true'));
      showErrors(problems);
      problems[0].el.focus();
      return;
    }
    const payload = { date: dateVal, title, subject: subjIn.value.trim(), body: bodyIn.value, minutes: dur.minutes,
      status: statusIn.value, tags: tagsIn.value };
    saveBtn.disabled = true; saveBtn.setAttribute('aria-busy', 'true');
    const label = saveBtn.firstChild.textContent;
    saveBtn.firstChild.textContent = 'Saving\u2026';
    try {
      const saved = entry
        ? await api(`/api/entries/${entry.id}`, { method: 'PUT', body: payload })
        : await api('/api/entries', { method: 'POST', body: payload });
      toast(entry ? 'Changes saved.' : 'Entry saved.');
      await onSaved(saved, form);
    } catch (err) {
      showErrors([`Not saved: ${err.message}`]);
      toast('Entry not saved.', 'error');
    } finally {
      saveBtn.disabled = false; saveBtn.removeAttribute('aria-busy');
      saveBtn.firstChild.textContent = label;
    }
  });

  // Used by the dashboard's quick form to get ready for the next entry.
  form.resetForNext = () => {
    titleIn.value = ''; bodyIn.value = ''; timeIn.value = ''; tagsIn.value = ''; statusIn.value = '';
    errBox.hidden = true;
  };
  return form;
}

function openEntryDialog(entry, opts = {}) {
  $('#entry-dialog-title').textContent = entry ? 'Edit entry' : 'New entry';
  const close = () => entryDialog.close();
  const form = entryForm({
    entry, date: opts.date, onCancel: close,
    onSaved: async () => { close(); await refresh(); },
  });
  $('#entry-dialog-body').replaceChildren(form);
  entryDialog.showModal();
  $('input[name=title]', form).focus();
}

async function deleteEntry(entry) {
  const ok = await confirmDialog({
    title: 'Delete this entry?',
    message: `\u201C${entry.title}\u201D from ${fmtLong(entry.date)} will be deleted permanently. This can\u2019t be undone.`,
    confirmLabel: 'Delete entry', danger: true,
  });
  if (!ok) return;
  try {
    await api(`/api/entries/${entry.id}`, { method: 'DELETE' });
    toast('Entry deleted.');
    await refresh();
  } catch (err) { toast(err.message, 'error'); }
}

/* =====================================================================
   Shared pieces
   ===================================================================== */
function entryCard(e, { showDate = false } = {}) {
  const long = e.body && (e.body.length > 240 || e.body.split('\n').length > 3);
  const bodyId = `body-${e.id}`;
  const body = e.body ? h('div', { class: 'entry-body' + (long ? ' clamp' : ''), id: bodyId }, e.body) : null;
  const more = long ? h('button', { class: 'link-btn', type: 'button', 'aria-expanded': 'false', 'aria-controls': bodyId,
    onclick: ev => {
      const open = body.classList.toggle('clamp') === false;
      ev.currentTarget.setAttribute('aria-expanded', String(open));
      ev.currentTarget.textContent = open ? 'Show less' : 'Show more';
    } }, 'Show more') : null;
  return h('article', { class: 'entry' },
    h('div', { class: 'entry-top' },
      h('div', null,
        showDate ? h('p', { class: 'entry-date' }, fmtShort(e.date)) : null,
        h('h3', { class: 'entry-title' }, e.title),
        h('div', { class: 'entry-meta' },
          e.subject ? h('span', { class: 'chip' }, e.subject) : null,
          e.status ? h('span', { class: `badge s-${e.status}` }, STATUS_LABEL[e.status]) : null,
          e.minutes !== null ? h('span', { class: 'time' }, icon('clock', 14), fmtMinutes(e.minutes)) : null,
          e.tags.map(t => h('span', { class: 'tag' }, `#${t}`)))),
      h('div', { class: 'entry-actions' },
        h('button', { class: 'icon-btn', type: 'button', 'aria-label': `Edit ${e.title}`, title: 'Edit', onclick: () => openEntryDialog(e) }, icon('edit')),
        h('button', { class: 'icon-btn', type: 'button', 'aria-label': `Delete ${e.title}`, title: 'Delete', onclick: () => deleteEntry(e) }, icon('trash')))),
    body, more);
}

function emptyState(title, text, actions) {
  return h('div', { class: 'panel empty-state' }, h('h2', null, title), h('p', null, text), actions);
}

/* =====================================================================
   Dashboard
   ===================================================================== */
function computeStats() {
  const active = state.entries.filter(isActive);
  const days = [...new Set(active.map(e => dayNum(e.date)))].sort((a, b) => a - b);
  const daySet = new Set(days);
  const today = dayNum(todayISO());

  let longest = 0, longestEnd = null, run = 0;
  days.forEach((d, i) => {
    run = i > 0 && days[i - 1] === d - 1 ? run + 1 : 1;
    if (run > longest) { longest = run; longestEnd = d; }
  });

  let current = 0;
  let cursor = daySet.has(today) ? today : (daySet.has(today - 1) ? today - 1 : null);
  while (cursor !== null && daySet.has(cursor)) { current++; cursor--; }

  const weekStart = today - 6;
  const weekMin = active.filter(e => { const d = dayNum(e.date); return d >= weekStart && d <= today; })
    .reduce((sum, e) => sum + (e.minutes || 0), 0);
  return {
    totalMin: active.reduce((sum, e) => sum + (e.minutes || 0), 0),
    weekMin, studyDays: days.length, firstDay: days.length ? fromDayNum(days[0]) : null,
    current, longest, longestStart: longest ? fromDayNum(longestEnd - longest + 1) : null,
    longestEnd: longestEnd !== null ? fromDayNum(longestEnd) : null,
    todayLogged: daySet.has(today),
    entries: state.entries.length, planned: state.entries.length - active.length,
  };
}

function statItem(label, value, unit, note, cls) {
  return h('div', { class: 'stat' + (cls ? ` ${cls}` : '') },
    h('dt', null, label),
    h('dd', null, h('span', { class: 'num' }, value, unit ? h('small', null, unit) : null), h('span', { class: 'note' }, note)));
}

function statsStrip() {
  const st = computeStats();
  const total = st.totalMin >= 60 ? [String(Math.floor(st.totalMin / 60)), `h ${pad(st.totalMin % 60)}m`] : [String(st.totalMin), 'min'];
  return h('dl', { class: 'stats' },
    statItem('Total time', total[0], total[1], st.weekMin ? `${fmtMinutes(st.weekMin)} in the last 7 days` : 'Nothing logged in the last 7 days'),
    statItem('Study days', String(st.studyDays), st.studyDays === 1 ? 'day' : 'days', st.firstDay ? `Since ${fmtShort(st.firstDay)}` : 'No days yet'),
    statItem('Current streak', String(st.current), st.current === 1 ? 'day' : 'days',
      st.todayLogged ? 'Today is logged' : st.current ? 'Log something today to keep it going' : 'Log today to start one', 'streak'),
    statItem('Longest streak', String(st.longest), st.longest === 1 ? 'day' : 'days',
      st.longest > 1 ? `${fmtDayMonth(st.longestStart)} to ${fmtShort(st.longestEnd)}` : 'Your best run so far'),
    statItem('Entries', String(st.entries), null, st.planned ? `${st.planned} still planned` : 'All logged'));
}

function trendPanel() {
  const N = 14, today = dayNum(todayISO());
  const days = Array.from({ length: N }, (_, i) => fromDayNum(today - (N - 1 - i)));
  const byDay = new Map(days.map(d => [d, { min: 0, n: 0 }]));
  for (const e of state.entries.filter(isActive)) {
    const slot = byDay.get(e.date);
    if (slot) { slot.min += e.minutes || 0; slot.n += 1; }
  }
  const activeDays = days.filter(d => byDay.get(d).n > 0).length;
  const hasTime = days.some(d => byDay.get(d).min > 0);
  const options = hasTime ? ['time', 'entries'] : ['entries'];
  const metric = options.includes(state.trendMetric) ? state.trendMetric : options[0];

  const head = h('div', { class: 'panel-head' },
    h('div', null, h('h2', null, 'Last 14 days'),
      h('p', { class: 'sub' }, `${metric === 'time' ? 'Time logged' : 'Entries logged'} each day, ${fmtDayMonth(days[0])} to ${fmtDayMonth(days[N - 1])}.`)),
    options.length > 1 ? h('div', { class: 'seg', role: 'group', 'aria-label': 'Chart measure' },
      h('button', { type: 'button', 'aria-pressed': String(metric === 'time'), onclick: () => { state.trendMetric = 'time'; renderView(false); } }, 'Time'),
      h('button', { type: 'button', 'aria-pressed': String(metric === 'entries'), onclick: () => { state.trendMetric = 'entries'; renderView(false); } }, 'Entries')) : null);

  if (activeDays < 2) {
    return h('section', { class: 'panel' }, head,
      h('p', { class: 'empty-note' }, activeDays === 0
        ? 'Nothing logged in the last two weeks. Add an entry and this chart will start to fill in.'
        : 'Only one day logged in the last two weeks so far. Once you\u2019ve logged work on a second day, your daily chart appears here.'));
  }

  const val = d => metric === 'time' ? byDay.get(d).min / 60 : byDay.get(d).n;
  const maxV = Math.max(...days.map(val));
  const top = metric === 'time' ? (maxV <= 1 ? 1 : Math.ceil(maxV / 2) * 2) : Math.max(2, Math.ceil(maxV / 2) * 2);
  const ticks = [0, top / 2, top];
  const totalMin = days.reduce((a, d) => a + byDay.get(d).min, 0);
  const totalN = days.reduce((a, d) => a + byDay.get(d).n, 0);
  const summary = metric === 'time'
    ? `${fmtMinutes(totalMin)} across ${plural(activeDays, 'day', 'days')} in the last 14 days`
    : `${plural(totalN, 'entry', 'entries')} across ${plural(activeDays, 'day', 'days')} in the last 14 days`;

  // Built from plain HTML (not SVG) so the labels stay a readable size on every screen width.
  const plot = h('div', { class: 'plot', 'aria-hidden': 'true' },
    ticks.map(t => {
      const g = h('div', { class: 'gl' }, h('span', null, metric === 'time' ? `${+t.toFixed(1)}h` : String(t)));
      g.style.bottom = `${(t / top) * 100}%`;
      return g;
    }),
    h('div', { class: 'cols' }, days.map(d => {
      const v = val(d), info = byDay.get(d);
      const tip = `${fmtShort(d)}: ${info.n ? `${fmtMinutes(info.min) || 'no time recorded'}, ${plural(info.n, 'entry', 'entries')}` : 'nothing logged'}`;
      const bar = h('span', { class: 'bar' });
      bar.style.height = v > 0 ? `${Math.max(2, (v / top) * 100)}%` : '0';
      return h('div', { class: 'col', title: tip }, bar);
    })));
  const labels = h('div', { class: 'xlabels', 'aria-hidden': 'true' }, days.map((d, i) => {
    const dd = Number(d.slice(8));
    return h('span', { class: 'xl' + (d === todayISO() ? ' today' : '') }, String(dd));
  }));
  const chart = h('div', { class: 'chart', role: 'img', 'aria-label': `Bar chart. ${summary}.` }, plot, labels);
  return h('section', { class: 'panel' }, head, h('div', { class: 'chart-wrap' }, chart), h('p', { class: 'footnote' }, summary + '.'));
}

function subjectPanel() {
  const active = state.entries.filter(isActive);
  const groups = new Map();
  for (const e of active) {
    const key = e.subject || 'No subject';
    const g = groups.get(key) || { name: key, min: 0, n: 0 };
    g.min += e.minutes || 0; g.n += 1; groups.set(key, g);
  }
  const all = [...groups.values()];
  const timeBased = all.some(g => g.min > 0);
  const rows = (timeBased ? all.filter(g => g.min > 0) : all).sort((a, b) => timeBased ? b.min - a.min : b.n - a.n);
  const val = g => timeBased ? g.min : g.n;
  const head = h('div', null, h('h2', null, 'By subject'),
    h('p', { class: 'sub' }, timeBased ? 'Share of all time you\u2019ve logged.' : 'Share of all entries logged.'));

  if (rows.length === 0) {
    return h('section', { class: 'panel' }, head, h('p', { class: 'empty-note' }, 'Subjects appear here once you add entries with a subject.'));
  }
  if (rows.length === 1) {
    return h('section', { class: 'panel' }, head, h('p', { class: 'empty-note' },
      `Everything so far is under \u201C${rows[0].name}\u201D. Add a second subject or project to see how your time is split.`));
  }
  let shown = rows.slice(0, 6);
  if (rows.length > 6) {
    const rest = rows.slice(6);
    shown.push({ name: `${rest.length} other subjects`, min: rest.reduce((a, g) => a + g.min, 0), n: rest.reduce((a, g) => a + g.n, 0) });
  }
  const total = rows.reduce((a, g) => a + val(g), 0), max = Math.max(...shown.map(val));
  const noTime = active.filter(e => e.minutes === null).length;
  return h('section', { class: 'panel' }, head,
    h('ul', { class: 'bars' }, shown.map(g => {
      const pct = Math.round((val(g) / total) * 100);
      const fill = h('span', { class: 'fill' });
      fill.style.width = `${Math.max(2, (val(g) / max) * 100)}%`;
      return h('li', null, h('span', { class: 'name', title: g.name }, g.name),
        h('span', { class: 'val' }, timeBased ? `${fmtMinutes(g.min)} \u00B7 ${pct}%` : `${plural(g.n, 'entry', 'entries')} \u00B7 ${pct}%`),
        h('span', { class: 'track' }, fill));
    })),
    timeBased && noTime ? h('p', { class: 'footnote' }, `${plural(noTime, 'entry has', 'entries have')} no time recorded and ${noTime === 1 ? 'isn\u2019t' : 'aren\u2019t'} counted here.`) : null);
}

function viewDashboard(root) {
  const quick = h('section', { class: 'panel quick' }, h('h2', null, 'Log your work'));
  quick.append(entryForm({
    compact: true,
    onSaved: async () => { await refresh(); const t = $('.quick-form input[name=title]'); if (t) t.focus(); },
  }));
  root.append(quick);

  if (state.entries.length === 0) {
    root.append(emptyState('Your log starts with one line', 'A title is enough. Add what you worked on today and your dashboard, streaks and calendar fill in as you go.'));
    return;
  }
  root.append(statsStrip(),
    h('div', { class: 'grid-2' }, trendPanel(), subjectPanel()),
    h('section', { class: 'panel' },
      h('div', { class: 'panel-head' },
        h('div', null, h('h2', null, 'Recent activity'), h('p', { class: 'sub' }, 'Your latest entries.')),
        h('a', { class: 'btn btn-ghost btn-sm', href: '#/entries' }, 'See all entries')),
      h('div', { class: 'entry-list' }, state.entries.slice(0, 5).map(e => entryCard(e, { showDate: true })))),
    h('p', { class: 'footnote' }, 'Planned entries aren\u2019t counted in time, streaks or study days until you mark them in progress or completed.'));
}

/* =====================================================================
   Entries
   ===================================================================== */
function filterEntries() {
  const f = state.filters;
  const tokens = f.q.toLowerCase().split(/\s+/).filter(Boolean);
  return state.entries.filter(e => {
    if (f.from && e.date < f.from) return false;
    if (f.to && e.date > f.to) return false;
    if (f.subject === '__none' ? e.subject : (f.subject && e.subject !== f.subject)) return false;
    if (f.status && e.status !== f.status) return false;
    if (f.tag && !e.tags.includes(f.tag)) return false;
    if (tokens.length) {
      const hay = `${e.title}\n${e.subject}\n${e.body}\n${e.tags.join(' ')}`.toLowerCase();
      if (!tokens.every(t => hay.includes(t))) return false;
    }
    return true;
  });
}

function viewEntries(root) {
  const f = state.filters;
  if (state.entries.length === 0) {
    root.append(emptyState('No entries yet', 'Add your first entry and it will show up here, newest first.',
      h('button', { class: 'btn btn-primary', type: 'button', onclick: () => openEntryDialog(null) }, icon('plus'), 'New entry')));
    return;
  }
  const subjects = uniqueSorted(state.entries.map(e => e.subject).filter(Boolean));
  const tags = uniqueSorted(state.entries.flatMap(e => e.tags));
  const list = h('div', { class: 'entry-list' });
  const count = h('p', { class: 'result-count', role: 'status' });
  const clearBtn = h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => {
    state.filters = blankFilters(); state.shown = 60; renderView(false);
  } }, 'Clear filters');

  const control = (key, el) => {
    el.addEventListener(key === 'q' ? 'input' : 'change', () => { state.filters[key] = el.value; state.shown = 60; update(); });
    return el;
  };
  const sel = (id, key, first, opts) => control(key, h('select', { id, value: f[key] },
    h('option', { value: '' }, first), opts.map(([v, l]) => h('option', { value: v }, l))));

  const bar = h('form', { class: 'panel filters', role: 'search', onsubmit: ev => ev.preventDefault() },
    h('div', { class: 'field f-search' }, h('label', { for: 'flt-q' }, 'Search'),
      control('q', h('input', { type: 'search', id: 'flt-q', placeholder: 'Search titles, notes, subjects and tags', value: f.q, autocomplete: 'off' }))),
    h('div', { class: 'field' }, h('label', { for: 'flt-from' }, 'From'), control('from', h('input', { type: 'date', id: 'flt-from', value: f.from }))),
    h('div', { class: 'field' }, h('label', { for: 'flt-to' }, 'To'), control('to', h('input', { type: 'date', id: 'flt-to', value: f.to }))),
    h('div', { class: 'field' }, h('label', { for: 'flt-subject' }, 'Subject'),
      sel('flt-subject', 'subject', 'All subjects', [...subjects.map(v => [v, v]), ['__none', 'No subject']])),
    h('div', { class: 'field' }, h('label', { for: 'flt-status' }, 'Status'),
      sel('flt-status', 'status', 'Any status', [['planned', 'Planned'], ['in_progress', 'In progress'], ['completed', 'Completed']])),
    h('div', { class: 'field' }, h('label', { for: 'flt-tag' }, 'Tag'), sel('flt-tag', 'tag', 'All tags', tags.map(t => [t, `#${t}`]))));

  function update() {
    const matches = filterEntries();
    const filtered = Object.values(state.filters).some(Boolean);
    clearBtn.hidden = !filtered;
    count.textContent = filtered ? `${matches.length} of ${plural(state.entries.length, 'entry', 'entries')} match` : plural(state.entries.length, 'entry', 'entries');
    list.replaceChildren();
    if (matches.length === 0) {
      list.append(h('div', { class: 'panel empty-state' }, h('h2', null, 'Nothing matches these filters'),
        h('p', null, 'Try a different word, widen the date range, or clear the filters.'),
        h('button', { class: 'btn btn-secondary', type: 'button', onclick: () => clearBtn.click() }, 'Clear filters')));
      return;
    }
    const slice = matches.slice(0, state.shown);
    let lastDate = null, group = null;
    for (const e of slice) {
      if (e.date !== lastDate) {
        lastDate = e.date;
        const rel = relDay(e.date);
        group = h('section', { class: 'day-group' }, h('h2', { class: 'day-head' }, fmtLong(e.date), rel ? h('span', { class: 'rel' }, rel) : null));
        list.append(group);
      }
      group.append(entryCard(e));
    }
    if (matches.length > slice.length) {
      list.append(h('button', { class: 'btn btn-secondary', type: 'button', onclick: () => { state.shown += 60; update(); } },
        `Show more (${matches.length - slice.length} left)`));
    }
  }
  root.append(bar, h('div', { class: 'filters-foot' }, count, clearBtn), list);
  update();
}

/* =====================================================================
   Calendar
   ===================================================================== */
function viewCalendar(root) {
  const { y, m } = state.cal;
  const first = new Date(y, m, 1);
  const lead = (first.getDay() + 6) % 7;              // weeks start on Monday
  const dim = new Date(y, m + 1, 0).getDate();
  const byDate = new Map();
  for (const e of state.entries) { if (!byDate.has(e.date)) byDate.set(e.date, []); byDate.get(e.date).push(e); }
  const today = todayISO();
  const monthKey = `${y}-${pad(m + 1)}`;
  if (state.cal.selected && !state.cal.selected.startsWith(monthKey)) state.cal.selected = null;
  if (!state.cal.selected && today.startsWith(monthKey)) state.cal.selected = today;

  const monthEntries = state.entries.filter(e => e.date.startsWith(monthKey) && isActive(e));
  const monthDays = new Set(monthEntries.map(e => e.date)).size;
  const monthMin = monthEntries.reduce((a, e) => a + (e.minutes || 0), 0);

  const shift = delta => { const d = new Date(y, m + delta, 1); state.cal = { y: d.getFullYear(), m: d.getMonth(), selected: null }; renderView(false); };
  const title = first.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });

  const select = (iso, focus) => {
    state.cal.selected = iso; renderView(false).then(() => { if (focus) { const b = $(`[data-date="${iso}"]`); if (b) b.focus(); } });
  };
  const rovingDate = state.cal.selected || (today.startsWith(monthKey) ? today : `${monthKey}-01`);

  const grid = h('div', { class: 'cal-grid', role: 'group', 'aria-label': `Days in ${title}` },
    ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(d => h('div', { class: 'cal-dow' }, d)),
    Array.from({ length: lead }, () => h('div', { class: 'cal-blank', 'aria-hidden': 'true' })));
  for (let d = 1; d <= dim; d++) {
    const iso = `${monthKey}-${pad(d)}`;
    const list = byDate.get(iso) || [];
    const act = list.filter(isActive);
    const min = act.reduce((a, e) => a + (e.minutes || 0), 0);
    let level = 0;
    if (act.length) {
      level = min >= 180 ? 4 : min >= 90 ? 3 : min >= 30 ? 2 : 1;
      if (act.length >= 3) level = Math.max(level, 2);
    }
    const label = list.length
      ? `${fmtLong(iso)}. ${plural(list.length, 'entry', 'entries')}${min ? `, ${fmtMinutes(min)}` : ''}${act.length === 0 ? ', planned only' : ''}`
      : `${fmtLong(iso)}. No entries`;
    const text = act.length ? (min ? fmtMinutes(min) : plural(act.length, 'entry', 'entries')) : list.length ? 'Planned' : '';
    const btn = h('button', {
      type: 'button', class: ['cal-day', level ? `l${level}` : '', list.length && !act.length ? 'planned-only' : '', iso === today ? 'today' : ''].filter(Boolean).join(' '),
      'data-date': iso, 'aria-label': label, 'aria-pressed': String(state.cal.selected === iso), tabindex: iso === rovingDate ? '0' : '-1',
      onclick: () => select(iso, true),
      onkeydown: ev => {
        const delta = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[ev.key];
        if (!delta) return;
        ev.preventDefault();
        const nd = d + delta;
        if (nd < 1 || nd > dim) return;
        const next = $(`[data-date="${monthKey}-${pad(nd)}"]`);
        if (next) { $$('.cal-day').forEach(b => b.setAttribute('tabindex', '-1')); next.setAttribute('tabindex', '0'); next.focus(); }
      },
    }, h('span', { class: 'd' }, String(d)), h('span', { class: 't' }, text));
    grid.append(btn);
  }

  const sel = state.cal.selected;
  const selList = sel ? (byDate.get(sel) || []) : [];
  const dayPanel = h('section', { class: 'panel day-panel', 'aria-live': 'polite' },
    sel ? [
      h('div', { class: 'panel-head' }, h('h2', null, fmtLong(sel)),
        h('button', { class: 'btn btn-secondary btn-sm', type: 'button', onclick: () => openEntryDialog(null, { date: sel }) }, icon('plus', 16), 'Add entry for this day')),
      selList.length ? h('div', { class: 'entry-list' }, selList.map(e => entryCard(e)))
        : h('p', { class: 'empty-note', style: null }, 'Nothing logged on this day yet.'),
    ] : h('p', { class: 'muted' }, 'Choose a day to see what you logged.'));

  root.append(
    h('section', { class: 'panel' },
      h('div', { class: 'cal-head' }, h('h2', null, title),
        h('button', { class: 'btn btn-secondary btn-sm', type: 'button', 'aria-label': 'Previous month', onclick: () => shift(-1) }, icon('left', 16)),
        h('button', { class: 'btn btn-secondary btn-sm', type: 'button', onclick: () => { const t = new Date(); state.cal = { y: t.getFullYear(), m: t.getMonth(), selected: todayISO() }; renderView(false); } }, 'Today'),
        h('button', { class: 'btn btn-secondary btn-sm', type: 'button', 'aria-label': 'Next month', onclick: () => shift(1) }, icon('right', 16))),
      h('p', { class: 'cal-summary' }, monthDays
        ? `${plural(monthDays, 'study day', 'study days')} this month${monthMin ? `, ${fmtMinutes(monthMin)} logged` : ''}.`
        : 'No study days recorded this month yet.'),
      h('div', { style: null, class: 'cal-wrap' }, grid),
      h('div', { class: 'cal-legend' }, h('span', null, 'Less'),
        [1, 2, 3, 4].map(l => h('span', { class: 'sw', style: null, 'data-l': l })), h('span', null, 'More time'),
        h('span', null, 'Dashed outline: only planned entries'))),
    dayPanel);
  // Legend swatches take their colours from the same variables as the grid.
  $$('.cal-legend .sw', root).forEach(sw => { sw.style.background = `var(--lvl${sw.dataset.l})`; });
  if (state.entries.length === 0) {
    root.prepend(h('p', { class: 'empty-note' }, 'No entries yet. Days you log work on are shaded here, darker for more time.'));
  }
}
function $$(sel, root = document) { return [...root.querySelectorAll(sel)]; }

/* =====================================================================
   Backup & settings
   ===================================================================== */
const fmtBytes = n => n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`;

function errorBox(message) { return h('div', { class: 'form-error', role: 'alert' }, message); }

function importPanel() {
  const out = h('div', { class: 'import-out', 'aria-live': 'polite' });
  const fileIn = h('input', { type: 'file', id: 'import-file', accept: '.json,.csv,application/json,text/csv' });

  fileIn.addEventListener('change', async () => {
    out.replaceChildren();
    const file = fileIn.files[0];
    if (!file) return;
    if (file.size > 20 * 1024 * 1024) { out.append(errorBox('That file is over 20 MB, so it can\u2019t be a Study Log backup.')); return; }
    out.append(h('p', { class: 'muted' }, 'Checking the file\u2026'));
    try {
      const content = await file.text();
      const pv = await api('/api/import/preview', { method: 'POST', body: { filename: file.name, content } });
      renderPreview(pv, file.name, content);
    } catch (err) { out.replaceChildren(errorBox(err.message)); }
  });

  function renderPreview(pv, filename, content) {
    let mode = 'skip';
    const apply = h('button', { class: 'btn btn-primary', type: 'button' });
    const optionBox = h('div');
    const replaceBox = h('input', { type: 'checkbox', id: 'imp-replace' });

    const addCount = () => mode === 'replace_all' ? pv.new + pv.same + pv.conflicts : mode === 'overwrite' ? pv.new + pv.conflicts : pv.new;
    const refreshApply = () => {
      const n = addCount();
      apply.disabled = n === 0 && !(mode === 'overwrite' && pv.conflicts);
      apply.textContent = mode === 'replace_all' ? `Replace everything with ${plural(n, 'entry', 'entries')}`
        : n === 0 ? 'Nothing new to import' : `Import ${plural(n, 'entry', 'entries')}`;
      apply.className = 'btn ' + (mode === 'replace_all' ? 'btn-danger' : 'btn-primary');
    };
    const radio = (value, label, hint) => h('label', { class: 'radio' },
      h('input', { type: 'radio', name: 'imp-mode', value, checked: value === 'skip', onchange: () => { mode = value; refreshApply(); } }),
      h('span', null, label, h('span', { class: 'hint' }, hint)));

    if (pv.conflicts > 0) {
      optionBox.append(h('fieldset', { style: null, class: 'field' },
        h('legend', { class: 'label' }, `${plural(pv.conflicts, 'entry exists', 'entries exist')} in both places with different content`),
        radio('skip', 'Keep my current versions', 'Entries already in your log stay exactly as they are.'),
        radio('overwrite', 'Use the versions from the file', 'The file\u2019s version replaces your current one for these entries only.')));
      if (pv.conflict_sample.length) {
        optionBox.append(h('ul', { class: 'small-list' }, pv.conflict_sample.map(c =>
          h('li', null, `${fmtShort(c.date)}: \u201C${c.title}\u201D (yours: \u201C${c.existing_title}\u201D)`))));
      }
    }
    replaceBox.addEventListener('change', () => {
      mode = replaceBox.checked ? 'replace_all' : ($('input[name=imp-mode]:checked') ? $('input[name=imp-mode]:checked').value : 'skip');
      $$('input[name=imp-mode]').forEach(r => { r.disabled = replaceBox.checked; });
      refreshApply();
    });

    const summary = h('div', { class: 'preview-grid' },
      h('div', null, h('b', null, String(pv.new)), h('span', null, 'New entries')),
      h('div', null, h('b', null, String(pv.same)), h('span', null, 'Already in your log')),
      h('div', null, h('b', null, String(pv.conflicts)), h('span', null, 'Differ from yours')),
      h('div', null, h('b', null, String(pv.invalid)), h('span', null, 'Skipped (problems)')));

    apply.addEventListener('click', async () => {
      const n = addCount();
      const lines = {
        skip: `${plural(pv.new, 'new entry', 'new entries')} will be added. Nothing you already have will be changed.`,
        overwrite: `${plural(pv.new, 'new entry', 'new entries')} will be added and ${plural(pv.conflicts, 'existing entry', 'existing entries')} will be overwritten with the file\u2019s version.`,
        replace_all: `All ${plural(pv.existing_count, 'current entry', 'current entries')} will be deleted and replaced by the ${plural(n, 'entry', 'entries')} in this file.`,
      };
      const ok = await confirmDialog({
        title: mode === 'replace_all' ? 'Replace your whole log?' : 'Import these entries?',
        message: `${lines[mode]}\n\nA safety copy of your database is saved first, so you can undo this from the backups folder.`,
        confirmLabel: mode === 'replace_all' ? 'Replace everything' : 'Import', danger: mode !== 'skip',
      });
      if (!ok) return;
      apply.disabled = true; apply.setAttribute('aria-busy', 'true');
      try {
        const r = await api('/api/import/apply', { method: 'POST', body: { filename, content, mode, confirm_replace: mode === 'replace_all' } });
        const bits = [`${plural(r.added, 'entry', 'entries')} added`];
        if (r.updated) bits.push(`${r.updated} overwritten`);
        if (r.unchanged) bits.push(`${r.unchanged} already there`);
        if (r.kept_current) bits.push(`${r.kept_current} kept as yours`);
        if (r.invalid) bits.push(`${r.invalid} skipped`);
        toast(`Import finished: ${bits.join(', ')}.`);
        out.replaceChildren(h('p', null, `Import finished: ${bits.join(', ')}.`,
          r.backup ? ` Your previous data was copied to backups/${r.backup} first.` : ''));
        fileIn.value = '';
        await refresh();
      } catch (err) {
        out.append(errorBox(`Import failed. Nothing was changed. ${err.message}`));
        apply.disabled = false; apply.removeAttribute('aria-busy');
      }
    });

    out.replaceChildren(...[
      h('p', null, h('strong', null, filename), ` has ${plural(pv.total_rows, 'row', 'rows')}.`), summary,
      pv.invalid ? h('div', { class: 'warn' }, h('strong', null, 'These rows will be skipped:'),
        h('ul', { class: 'small-list' }, pv.problems.map(p => h('li', null, `Row ${p.row}: ${p.error}`))),
        pv.invalid > pv.problems.length ? h('p', { class: 'hint' }, `\u2026and ${pv.invalid - pv.problems.length} more.`) : null) : null,
      optionBox,
      h('label', { class: 'radio' }, replaceBox, h('span', null, 'Replace my entire log with this file instead',
        h('span', { class: 'hint' }, `Deletes your ${plural(pv.existing_count, 'current entry', 'current entries')} first. Use this to restore a full backup onto a fresh start.`))),
      h('div', { class: 'btn-row' }, apply)].filter(Boolean));
    refreshApply();
  }

  return h('div', null,
    h('div', { class: 'field' }, h('label', { for: 'import-file' }, 'Choose a Study Log JSON or CSV file'), fileIn,
      h('p', { class: 'hint' }, 'You\u2019ll see a summary and choose what happens before anything is changed.')),
    out);
}

async function viewBackup(root) {
  const [info, backups] = await Promise.all([api('/api/info'), api('/api/backups')]);
  const copy = text => navigator.clipboard.writeText(text).then(() => toast('Path copied.'), () => toast('Couldn\u2019t copy. Select the path and copy it by hand.', 'error'));

  root.append(
    h('section', { class: 'panel' }, h('h2', null, 'Where your data is stored'),
      h('p', { class: 'sub' }, 'Everything lives in one database file on this computer. Nothing is sent over the internet, and there are no accounts or analytics.'),
      h('dl', { class: 'kv' },
        h('dt', null, 'Database'), h('dd', null, h('span', { class: 'path' }, info.db_path)),
        h('dt', null, 'Backups folder'), h('dd', null, h('span', { class: 'path' }, info.backup_dir)),
        h('dt', null, 'Size'), h('dd', null, `${fmtBytes(info.db_size)}, ${plural(info.entry_count, 'entry', 'entries')}`)),
      h('div', { class: 'btn-row' },
        h('button', { class: 'btn btn-secondary btn-sm', type: 'button', onclick: async () => {
          try { await api('/api/open-folder', { method: 'POST', body: {} }); } catch (err) { toast(err.message, 'error'); } } }, icon('folder', 16), 'Open data folder'),
        h('button', { class: 'btn btn-secondary btn-sm', type: 'button', onclick: () => copy(info.db_path) }, icon('copy', 16), 'Copy database path'))),

    h('section', { class: 'panel' }, h('h2', null, 'Back up your data'),
      h('p', { class: 'sub' }, 'A copy of your database is saved automatically once a day when you open the app (the latest 14 are kept). You can also export or save one whenever you like.'),
      h('div', { class: 'btn-row' },
        h('a', { class: 'btn btn-secondary', href: '/api/export?format=json', download: '' }, icon('download', 16), 'Export JSON'),
        h('a', { class: 'btn btn-secondary', href: '/api/export?format=csv', download: '' }, icon('download', 16), 'Export CSV'),
        h('a', { class: 'btn btn-secondary', href: '/api/db', download: '' }, icon('download', 16), 'Download database copy'),
        h('button', { class: 'btn btn-primary', type: 'button', onclick: async ev => {
          const b = ev.currentTarget; b.disabled = true;
          try { const r = await api('/api/backups', { method: 'POST', body: {} }); toast(`Backup saved as ${r.name}.`); await renderView(false); }
          catch (err) { toast(err.message, 'error'); b.disabled = false; } } }, 'Save a backup now')),
      h('p', { class: 'footnote' }, 'JSON keeps everything and is the best format for restoring. CSV opens in Excel or Google Sheets. For safekeeping, copy exports or the backups folder to a USB drive or another disk.'),
      backups.backups.length ? h('ul', { class: 'backup-list', 'aria-label': 'Recent backups' }, backups.backups.slice(0, 6).map(b =>
        h('li', null, h('span', { class: 'path' }, b.name), h('span', { class: 'muted' }, `${new Date(b.modified).toLocaleString()} \u00B7 ${fmtBytes(b.size)}`)))) : null),

    h('section', { class: 'panel' }, h('h2', null, 'Import or restore'),
      h('p', { class: 'sub' }, 'Bring entries in from a Study Log JSON or CSV file. Entries are matched by their id, so importing the same backup twice never creates duplicates.'),
      importPanel(),
      h('p', { class: 'footnote' }, 'To go back to a whole database copy: close the app, replace tracker.db in the data folder with the copy (renamed to tracker.db), and start the app again.')),

    h('section', { class: 'panel' }, h('h2', null, 'About'),
      h('p', { class: 'sub' }, `Study Log ${info.version}. Runs only on this computer (Python ${info.python}, SQLite ${info.sqlite}). Shortcuts: N adds an entry, Esc closes a dialog, Ctrl+Enter saves a form.`)));
}

/* =====================================================================
   Router
   ===================================================================== */
const routes = {
  dashboard: { title: 'Dashboard', icon: 'dashboard', render: viewDashboard },
  entries: { title: 'Entries', icon: 'list', render: viewEntries },
  calendar: { title: 'Calendar', icon: 'calendar', render: viewCalendar },
  backup: { title: 'Backup', icon: 'shield', render: viewBackup },
};
const currentRoute = () => { const k = location.hash.replace(/^#\/?/, '').split('?')[0]; return routes[k] ? k : 'dashboard'; };

function buildNav() {
  $('#nav').replaceChildren(...Object.entries(routes).map(([key, r]) =>
    h('a', { href: `#/${key}`, 'data-route': key }, icon(r.icon, 20), h('span', null, r.title))));
  $('#new-btn').replaceChildren(icon('plus', 18), h('span', { class: 'btn-label' }, 'New entry'));
}

let renderToken = 0;
async function renderView(moveFocus) {
  const key = currentRoute(), route = routes[key], token = ++renderToken;
  $$('#nav a').forEach(a => { if (a.dataset.route === key) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  $('#page-title').textContent = route.title;
  document.title = `${route.title} \u2013 Study Log`;
  const view = h('div', { class: `view view-${key}` });
  const scrollY = window.scrollY;
  try { await route.render(view); }
  catch (err) { view.replaceChildren(h('div', { class: 'panel' }, h('h2', null, 'This page couldn\u2019t load'), errorBox(err.message),
    h('div', { class: 'btn-row' }, h('button', { class: 'btn btn-secondary', type: 'button', onclick: () => refresh() }, 'Try again')))); }
  if (token !== renderToken) return;
  $('#main').replaceChildren(view);
  if (moveFocus) { $('#page-title').focus({ preventScroll: true }); window.scrollTo(0, 0); } else window.scrollTo(0, scrollY);
}

async function refresh() {
  const data = await api('/api/entries');
  state.entries = data.entries;
  await renderView(false);
}

/* =====================================================================
   Start
   ===================================================================== */
async function init() {
  buildNav();
  $('#entry-dialog-close').replaceChildren(icon('x', 20));
  $('#entry-dialog-close').addEventListener('click', () => entryDialog.close());
  entryDialog.addEventListener('click', ev => { if (ev.target === entryDialog) entryDialog.close(); });
  $('#new-btn').addEventListener('click', () => openEntryDialog(null));
  window.addEventListener('hashchange', () => renderView(true));
  document.addEventListener('keydown', ev => {
    if (ev.key.toLowerCase() !== 'n' || ev.ctrlKey || ev.metaKey || ev.altKey) return;
    const t = ev.target;
    if (t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable)) return;
    if (document.querySelector('dialog[open]')) return;
    ev.preventDefault(); openEntryDialog(null);
  });
  try { await refresh(); }
  catch (err) {
    $('#main').replaceChildren(h('div', { class: 'panel' }, h('h2', null, 'Couldn\u2019t load your entries'), errorBox(err.message),
      h('div', { class: 'btn-row' }, h('button', { class: 'btn btn-secondary', type: 'button', onclick: () => location.reload() }, 'Reload'))));
  }
}
init();
})();
