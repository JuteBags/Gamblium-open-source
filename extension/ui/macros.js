// The macros on Repeat (repeat.js): a draft to name after recording; saved macros with Replay, a live step list while one
// runs, and (under More) Rename, Edit steps, Schedule, Copy for gamblium-cli and Delete.
// Worker messages: macro-list, macro-save, macro-delete, macro-run, macro-run-state, macro-schedule,
// macro-export (background.js, macros backend #26).
import { $, send, el, button, say } from './page.js';
import { faultLine } from './fault.js';
import { stepLabel, missedLine } from '../macro.js';

let tellCount = () => {};
let tellRecording = () => {};
/** Calls back with how many macros are saved, each time they are read. */
export const onMacros = (fn) => { tellCount = fn; };
/** Calls back while a recording is under way. */
export const onRecording = (fn) => { tellRecording = fn; };

const q = new URLSearchParams(location.search);
const demo = q.has('demo');
const DEMO = q.get('demo') || '';
const call = (msg) => (demo ? demoCall(msg) : send(msg));

let macros = [];
let draft = null; // { name, steps } from the recorder, or an existing macro being edited { id, ... }
let open = null; // id whose More row is open
let editing = null; // { id, mode: 'rename' | 'steps' | 'schedule' }
let asking = null; // id whose Delete asks
let run = null; // { id, total, done, state, step?, error? } while or after a replay
let runTimer = null;

const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const siteOf = (steps) => { try { return new URL(steps.find((s) => s.op === 'navigate')?.url || '').hostname.replace(/^www\./, ''); } catch { return ''; } };
function ago(ms) {
  if (!ms) return '';
  const m = Math.round((Date.now() - ms) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  return d === 1 ? 'yesterday' : `${d} days ago`;
}
const scheduleWords = (s) => (!s ? '' : s.every ? (s.every % 1440 === 0 ? `Every ${s.every / 1440 === 1 ? 'day' : `${s.every / 1440} days`}` : s.every % 60 === 0 ? `Every ${s.every / 60 === 1 ? 'hour' : `${s.every / 60} hours`}` : `Every ${s.every} min`) : s.at ? `Daily at ${s.at}` : '');

// ---- Reading --------------------------------------------------------------------------------
async function read() {
  const r = await call({ type: 'macro-list' });
  $('down').hidden = r?.ok !== false;
  if (r?.ok === false || !Array.isArray(r?.macros)) {
    $('downText').textContent = faultLine(r, 'The macros could not be read.');
    macros = [];
  } else macros = r.macros;
  render();
}
async function readDraft() {
  if (demo) { if (DEMO === 'draft') draft = DEMO_DRAFT(); return renderDraft(); }
  const { macroDraft } = await chrome.storage.session.get({ macroDraft: null });
  if (macroDraft?.steps?.length) draft = { name: macroDraft.name, steps: macroDraft.steps, missed: macroDraft.missed };
  renderDraft();
}

// ---- Record from here -----------------------------------------------------------------------
let recTab = null;
let recTimer = null;
async function readRec() {
  clearTimeout(recTimer);
  const r = await call({ type: 'macro-record-state' });
  const on = !!r?.recording;
  $('recForm').hidden = on;
  $('recNow').hidden = !on;
  recTab = r?.tabId ?? null;
  if (!on) return;
  tellRecording();
  $('recSteps').textContent = plural(r.steps, 'step');
  if (!document.hidden) recTimer = setTimeout(readRec, 1000);
}
$('recForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  say($('said'), '', '');
  const r = await call({ type: 'macro-record-open', url: $('recUrl').value });
  if (r?.ok === false) return say($('said'), 'bad', r.error || 'Recording could not start.');
  $('recUrl').value = '';
  readRec();
});
$('recShow').addEventListener('click', () => recTab !== null && chrome.tabs.update(recTab, { active: true }).catch(() => {}));
$('recStop').addEventListener('click', async () => {
  const r = await call({ type: 'macro-record-finish' });
  if (r?.ok === false) say($('said'), 'bad', r.error || 'Recording could not stop.');
  await readRec();
  readDraft();
});

// ---- The draft ------------------------------------------------------------------------------
function stepsEditor(list, onChange) {
  return list.map((s, i) => el('li', {}, [
    el('span', { className: 'slabel', textContent: stepLabel(s) }),
    Object.assign(button('Remove', () => { list.splice(i, 1); onChange(); }, 'quiet'), { ariaLabel: `Remove step ${i + 1}: ${stepLabel(s)}` }),
  ]));
}
function renderDraft() {
  $('draft').hidden = !draft;
  if (!draft) return;
  if (!$('draftName').value) $('draftName').value = draft.name || 'New macro';
  $('draftCount').textContent = String(draft.steps.length);
  $('draftSteps').replaceChildren(...stepsEditor(draft.steps, renderDraft));
  $('draftSave').disabled = draft.steps.length === 0;
  $('draftMissed').textContent = missedLine(draft.missed);
  $('draftMissed').hidden = !draft.missed?.length;
}
$('draftForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const r = await call({ type: 'macro-save', name: $('draftName').value.trim() || draft.name, steps: draft.steps });
  if (r?.ok === false) return say($('said'), 'bad', r.error || 'The macro could not be saved.');
  say($('said'), 'ok', `"${$('draftName').value.trim() || draft.name}" is saved. Replay runs it in a tab behind this one.`);
  draft = null;
  $('draftName').value = '';
  if (!demo) await chrome.storage.session.remove('macroDraft');
  if (location.hash === '#draft') history.replaceState(null, '', location.pathname + location.search);
  renderDraft();
  read();
});
$('draftDrop').addEventListener('click', async () => {
  draft = null;
  $('draftName').value = '';
  if (!demo) await chrome.storage.session.remove('macroDraft');
  say($('said'), '', 'The recording is discarded.');
  renderDraft();
});

// ---- The list -------------------------------------------------------------------------------
function render() {
  $('count').textContent = macros.length ? String(macros.length) : '';
  $('macroPanel').hidden = !macros.length && $('down').hidden;
  tellCount(macros.length);
  if (document.activeElement?.closest?.('.medit')) return; // someone is typing a name or a time
  $('list').replaceChildren(...macros.map(item));
}
// Saved or cancelled: the form lets go of the keyboard, or render() takes it for still in use.
const letGo = () => document.activeElement?.closest?.('.medit') && document.activeElement.blur();

function item(m) {
  const site = siteOf(m.steps || []);
  const last = m.lastResult ? (m.lastResult.ok ? 'worked' : `stopped at step ${(m.lastResult.step ?? 0) + 1}`) : '';
  const meta = [plural((m.steps || []).length, 'step'), site, m.lastRun ? `Last run ${ago(m.lastRun)}${last ? `, ${last}` : ''}` : 'Never run'];
  const sched = scheduleWords(m.schedule);
  const running = run && run.id === m.id;
  const replay = button(running && run.state === 'running' ? 'Running…' : 'Replay', () => replayIt(m)); // one filled button on the page: the one that starts something
  replay.disabled = !!(run && run.state === 'running');
  const more = button(open === m.id ? 'Less' : 'More', () => { open = open === m.id ? null : m.id; editing = null; asking = null; render(); }, 'quiet');
  more.setAttribute('aria-expanded', String(open === m.id));
  const li = el('li', { className: 'macro' }, [
    el('div', { className: 'mhead' }, [
      el('div', { className: 'mtext' }, [
        el('h3', { textContent: m.name }),
        el('p', { className: 'mmeta' }, meta.map((t, i) => el('span', { className: i === 2 && m.lastResult && !m.lastResult.ok ? 'bad' : '', textContent: t }))),
        ...(sched ? [el('p', { className: 'msched' }, [el('span', { textContent: sched }), el('span', { className: 'hint', textContent: m.schedule.tell ? 'Tells you when the page it ends on changes' : 'Runs while Gamblium is open' })])] : []),
      ]),
      el('div', { className: 'sacts' }, [more, replay]),
    ]),
    ...(open === m.id ? [moreRow(m)] : []),
    ...(running ? [runList(m)] : []),
  ]);
  if (running) li.dataset.state = run.state;
  return li;
}

function moreRow(m) {
  if (asking === m.id) {
    return el('div', { className: 'mmore ask' }, [
      el('span', { textContent: `Delete "${m.name}"? Its schedule stops too.` }),
      button('Keep it', () => { asking = null; render(); }, 'quiet'),
      button('Delete', () => removeIt(m), 'danger'),
    ]);
  }
  if (editing?.id === m.id) return editor(m);
  return el('div', { className: 'mmore' }, [
    button('Rename…', () => { editing = { id: m.id, mode: 'rename' }; render(); document.querySelector('.medit input')?.select(); }, 'quiet'),
    button('Edit steps…', () => { editing = { id: m.id, mode: 'steps', steps: [...m.steps] }; render(); }, 'quiet'),
    button(m.schedule ? 'Change schedule…' : 'Schedule…', () => { editing = { id: m.id, mode: 'schedule' }; render(); }, 'quiet'),
    button('Copy for gamblium-cli', () => copyIt(m), 'quiet'),
    el('span', { className: 'grow' }),
    button('Delete…', () => { asking = m.id; render(); document.querySelector('.mmore.ask .quiet')?.focus(); }, 'quiet ending'),
  ]);
}

function editor(m) {
  const cancel = button('Cancel', () => { editing = null; letGo(); render(); }, 'quiet');
  if (editing.mode === 'rename') {
    const input = el('input', { type: 'text', value: m.name, maxLength: 80, ariaLabel: `New name for ${m.name}` });
    const form = el('form', { className: 'medit' }, [input, cancel, el('button', { type: 'submit', className: 'primary', textContent: 'Rename' })]);
    form.addEventListener('submit', (e) => { e.preventDefault(); saveIt(m, { name: input.value.trim() || m.name }, `Renamed to "${input.value.trim() || m.name}".`); });
    input.addEventListener('keydown', (e) => { if (e.key === 'Escape') { editing = null; letGo(); render(); } });
    return form;
  }
  if (editing.mode === 'steps') {
    const list = editing.steps;
    const ol = el('ol', { className: 'steps' });
    const draw = () => ol.replaceChildren(...stepsEditor(list, draw));
    draw();
    const form = el('form', { className: 'medit stepsedit' }, [ol, el('div', { className: 'btns' }, [cancel, el('span', { className: 'grow' }), el('button', { type: 'submit', className: 'primary', textContent: 'Save steps' })])]);
    form.addEventListener('submit', (e) => { e.preventDefault(); saveIt(m, { steps: list }, `"${m.name}" now has ${plural(list.length, 'step')}.`); });
    return form;
  }
  // Schedule: off, every N, or daily at a time.
  const s = m.schedule || null;
  const kind = s?.every ? 'every' : s?.at ? 'at' : 'off';
  const radio = (v, label) => el('label', { className: 'check' }, [el('input', { type: 'radio', name: `k-${m.id}`, value: v, checked: kind === v }), ` ${label}`]);
  // Any rate: a number and its unit.
  const unit0 = s?.every && s.every % 1440 === 0 ? 1440 : s?.every && s.every % 60 === 0 ? 60 : 1;
  const count = el('input', { type: 'number', min: '1', max: '999', value: String(s?.every ? s.every / unit0 : 15), ariaLabel: 'How many', className: 'num' });
  const unit = el('select', { ariaLabel: 'Unit' }, [[1, 'minutes'], [60, 'hours'], [1440, 'days']].map(([n, t]) => el('option', { value: String(n), textContent: t, selected: n === unit0 })));
  const tell = el('input', { type: 'checkbox', checked: !!s?.tell });
  const at = el('input', { type: 'time', value: s?.at || '09:00', ariaLabel: 'Time of day' });
  const form = el('form', { className: 'medit sched' }, [
    radio('off', 'Not scheduled'),
    el('div', { className: 'srow' }, [radio('every', 'Run every'), count, unit]),
    el('div', { className: 'srow' }, [radio('at', 'Run daily at'), at]),
    el('label', { className: 'check' }, [tell, ' Tell me when the page it ends on changes']),
    el('p', { className: 'hint', textContent: 'Runs in the background while Gamblium is open. A run that is missed while it is closed is skipped.' }),
    el('div', { className: 'btns' }, [cancel, el('span', { className: 'grow' }), el('button', { type: 'submit', className: 'primary', textContent: 'Save schedule' })]),
  ]);
  for (const c of [count, unit, at]) c.addEventListener('focus', () => { form.querySelector(`input[value=${c === at ? 'at' : 'every'}]`).checked = true; });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const k = form.querySelector(`input[name="k-${m.id}"]:checked`)?.value;
    const schedule = k === 'every' ? { every: Number(count.value) * Number(unit.value), tell: tell.checked } : k === 'at' ? { at: at.value, tell: tell.checked } : null;
    const r = await call({ type: 'macro-schedule', id: m.id, schedule });
    if (r?.ok === false) return say($('said'), 'bad', r.error || 'The schedule could not be set.');
    editing = null;
    letGo();
    say($('said'), 'ok', schedule ? `"${m.name}": ${scheduleWords(schedule).toLowerCase()}, while Gamblium is open.` : `"${m.name}" is not scheduled any more.`);
    read();
  });
  return form;
}

async function saveIt(m, change, done) {
  const r = await call({ type: 'macro-save', id: m.id, name: change.name ?? m.name, steps: change.steps ?? m.steps });
  if (r?.ok === false) return say($('said'), 'bad', r.error || 'Not saved.');
  editing = null;
  letGo();
  say($('said'), 'ok', done);
  read();
}
async function removeIt(m) {
  const r = await call({ type: 'macro-delete', id: m.id });
  asking = null;
  open = null;
  say($('said'), r?.ok === false ? 'bad' : '', r?.ok === false ? (r.error || 'Not deleted.') : `"${m.name}" is deleted.`);
  read();
}
async function copyIt(m) {
  const r = await call({ type: 'macro-export', id: m.id });
  if (r?.ok === false) return say($('said'), 'bad', r.error || 'Could not copy.');
  const ok = await navigator.clipboard.writeText(r.json).then(() => true, () => false);
  say($('said'), ok ? 'ok' : 'bad', ok ? `"${m.name}" is copied as JSON: hand it to gamblium-cli or keep it as a file.` : 'The clipboard refused. Try again with this page in front.');
}

// ---- Replay: the steps, ticked as they go ---------------------------------------------------
function runList(m) {
  const steps = m.steps || [];
  const failed = run.state === 'failed';
  const ol = el('ol', { className: 'steps runsteps' }, steps.map((s, i) => {
    const st = i < run.done ? 'done' : failed && i === run.step ? 'failed' : run.state === 'running' && i === run.done ? 'now' : 'todo';
    const li = el('li', { className: st }, [el('i', { className: 'mark', ariaHidden: 'true' }), el('span', { className: 'slabel', textContent: stepLabel(s) })]);
    if (st === 'failed') li.append(el('p', { className: 'serr', textContent: faultLine(run.error, 'This step did not work.') }));
    return li;
  }));
  const line = run.state === 'running' ? `Step ${Math.min(run.done + 1, steps.length)} of ${steps.length}…` : run.state === 'done' ? `Done: all ${plural(steps.length, 'step')} worked.` : `Stopped at step ${(run.step ?? 0) + 1}.`;
  return el('div', { className: 'run', role: 'status' }, [
    el('p', { className: `runline ${run.state}`, textContent: line }),
    ol,
    el('div', { className: 'btns' }, [
      ...(run.tab ? [button('Show the tab', () => chrome.tabs?.update(run.tab, { active: true }).catch(() => {}), 'quiet')] : []),
      el('span', { className: 'grow' }),
      ...(run.state !== 'running' ? [button('Close', () => { run = null; render(); }, 'quiet')] : []),
      ...(failed ? [button('Retry', () => replayIt(m), 'primary')] : []),
    ]),
  ]);
}
async function replayIt(m) {
  run = { id: m.id, total: (m.steps || []).length, done: 0, state: 'running' };
  open = null;
  render();
  pollRun();
  const r = await call({ type: 'macro-run', id: m.id });
  clearTimeout(runTimer);
  run = r?.ok === false ? { id: m.id, total: run.total, done: r.step ?? 0, step: r.step ?? 0, state: 'failed', error: r.error, tab: r.tab } : { id: m.id, total: run.total, done: run.total, state: 'done', tab: r?.tab };
  render();
  read();
}
async function pollRun() {
  clearTimeout(runTimer);
  const r = await call({ type: 'macro-run-state' });
  const now = r?.run;
  if (run && run.state === 'running' && now && now.id === run.id && now.state === 'running') {
    run = { ...run, done: now.done ?? run.done, tab: now.tab };
    render();
  }
  if (run && run.state === 'running') runTimer = setTimeout(pollRun, 600);
}

$('retry').addEventListener('click', read);
document.addEventListener('visibilitychange', () => { if (document.hidden) return; readRec(); if (!(run && run.state === 'running')) { readDraft(); read(); } });

// ---- ?demo ---------------------------------------------------------------------------------
const T = Date.now();
let demoMacros = DEMO === 'empty' ? [] : [
  { id: 'm1', name: 'Check the build page', steps: [{ op: 'navigate', url: 'https://github.com/JuteBags/Gamblium-open-source/actions' }, { op: 'click', text: 'release' }, { op: 'wait', text: 'Completed' }], createdAt: T - 864e5 * 3, lastRun: T - 36e5 * 2, lastResult: { ok: true }, schedule: { every: 60 } },
  { id: 'm2', name: 'Library: renew my books', steps: [{ op: 'navigate', url: 'https://library.example.org/account' }, { op: 'login' }, { op: 'click', text: 'My loans' }, { op: 'click', text: 'Renew all' }, { op: 'press', key: 'Enter' }], createdAt: T - 864e5 * 9, lastRun: T - 864e5, lastResult: DEMO === 'fail' ? null : { ok: false, step: 3, error: 'Could not find "Renew all" on the page.' }, schedule: { at: '08:30' } },
  { id: 'm3', name: 'example.com, 4 steps', steps: [{ op: 'navigate', url: 'https://example.com/' }, { op: 'click', text: 'More information...' }, { op: 'fill', selector: '#q', label: 'Search', value: 'books' }, { op: 'press', key: 'Enter' }], createdAt: T - 6e5, lastRun: null, lastResult: null, schedule: null },
];
function DEMO_DRAFT() { return { name: 'shop.example.com, 6 steps', steps: [{ op: 'navigate', url: 'https://shop.example.com/' }, { op: 'click', text: 'Sign in' }, { op: 'login' }, { op: 'fill', selector: '#search', label: 'Search', value: 'usb-c cable 2 m' }, { op: 'press', key: 'Enter' }, { op: 'click', text: 'Add to basket' }] }; }
let demoRun = null;
async function demoCall(msg) {
  await new Promise((r) => setTimeout(r, 120));
  switch (msg.type) {
    case 'macro-list': return { ok: true, macros: demoMacros };
    case 'macro-save': { if (msg.id) demoMacros = demoMacros.map((m) => (m.id === msg.id ? { ...m, name: msg.name, steps: msg.steps } : m)); else demoMacros = [{ id: `m${T}`, name: msg.name, steps: msg.steps, createdAt: Date.now(), lastRun: null, lastResult: null, schedule: null }, ...demoMacros]; return { ok: true }; }
    case 'macro-delete': demoMacros = demoMacros.filter((m) => m.id !== msg.id); return { ok: true };
    case 'macro-schedule': demoMacros = demoMacros.map((m) => (m.id === msg.id ? { ...m, schedule: msg.schedule } : m)); return { ok: true, schedule: msg.schedule };
    case 'macro-export': return { ok: true, name: 'x', json: '{"steps":[]}' };
    case 'macro-run-state': return { ok: true, run: demoRun };
    case 'macro-run': {
      const m = demoMacros.find((x) => x.id === msg.id);
      const failAt = DEMO === 'fail' ? 3 : -1;
      for (let i = 0; i < m.steps.length; i++) {
        demoRun = { id: m.id, total: m.steps.length, done: i, state: 'running', tab: 1 };
        if (DEMO === 'run' && i === 2) return new Promise(() => {}); // hold mid-run for the picture
        await new Promise((r) => setTimeout(r, 500));
        if (i === failAt) { demoRun = { ...demoRun, state: 'failed', step: i, error: 'Could not find "Renew all" on the page.' }; return { ok: false, step: i, error: demoRun.error, tab: 1 }; }
      }
      demoRun = { id: m.id, total: m.steps.length, done: m.steps.length, state: 'done', tab: 1 };
      return { ok: true, steps: m.steps.length, tab: 1 };
    }
    default: return { ok: true };
  }
}

readRec();
readDraft();
read();
if (demo && (DEMO === 'run' || DEMO === 'fail')) setTimeout(() => { const m = demoMacros.find((x) => x.id === (DEMO === 'run' ? 'm3' : 'm2')); replayIt(m); }, 300);
