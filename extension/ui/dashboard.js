// Tabs and memory: a tab manager. The map shows every tab as a block as wide
// as the memory it holds; the table below is filtered, grouped by window and
// worked through with the mouse or the keyboard. Reads every 5 s while the
// page is showing and not at all while it is hidden, so an open dashboard in
// a background tab costs nothing.
import { $, send, el, td, pill, button, whileVisible } from './page.js';
import { faultLine } from './fault.js';
import {
  tabsFound, fmtMb, fmtPct, fmtDelay, siteLabel, stateOf, countStates, statesLine, tabPill, sortTabs, meterPct, weightOf, freeLevel, cpuLevel, WEIGHT_MB, kindRows, reasonRows,
  filterTabs, mapBlocks, groupByWindow, GROUP_COLOURS, sleepSaid,
  countsAsTab, tabsAsked,
} from './pages-logic.js';
import { splitGroupIcon, GROUP_ICONS } from '../tabstats.js';
import { CPU_LIMIT_CHOICES, hostOf } from '../cpulimit.js';
import { rowMenu } from './rowmenu.js';

let sortKey = 'memory';
let sortDesc = true;
let rows = [];
const asked = tabsAsked(location.search); // a link from another page: some tabs, or one
let query = asked.query;
let show = asked.state; // all | awake | frozen | asleep
$('q').value = query;
const picked = new Set();

// Without the helper there are no numbers, but the tabs and their states still show.
function rowsFromTabs(tabs) {
  return tabs.map((t) => ({
    tabId: t.id, windowId: t.windowId, title: t.title || '', url: t.url || '', state: stateOf(t),
    active: !!t.active, audible: !!t.audible, memoryMb: null, cpuPct: null, shared: false,
  }));
}

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const nameOf = (r) => r.title || r.url || 'Untitled';

// What each state means, on the legend's tooltip instead of a paragraph under the table.
const STATE_TIPS = {
  awake: 'Running normally.',
  frozen: 'Keeps its memory, uses no processor time, comes back at once.',
  asleep: 'Gave its memory back; reloads when you open it.',
};

function renderFacts(counts, stats, status) {
  const total = stats.ok ? stats.total : null;
  const free = stats.ok ? stats.systemAvailableMb : status.availableMb;
  const s = status.settings;
  const rule = !s ? ''
    : !s.enabled ? 'Automatic sleep is off'
    : status.delaySecNow < s.delaySec ? `Short on memory: hidden tabs sleep after ${fmtDelay(status.delaySecNow)}`
    : `Hidden tabs sleep after ${fmtDelay(s.delaySec)}`;
  if (!stats.late) $('found').textContent = tabsFound(rows);
  $('line').textContent = [statesLine(counts), rule].filter(Boolean).join(' · ');
  const heavy = rows.filter((r) => r.state === 'awake' && weightOf(r.memoryMb) === 'heavy').length;
  $('fLegend').replaceChildren(
    ...['awake', 'frozen', 'asleep'].map((k) => el('li', { className: k, textContent: `${counts[k]} ${k}`, title: STATE_TIPS[k] })),
    ...(heavy ? [el('li', { className: 'heavy', textContent: `${heavy} heavy (${WEIGHT_MB.heavy} MB+)` })] : []),
  );
  $('fMem').textContent = fmtMb(total?.memoryMb);
  $('fMemSub').textContent = total ? `in ${total.processes} processes` : '';
  $('fCpu').textContent = fmtPct(total?.cpuPct);
  $('fCpu').dataset.level = cpuLevel(total?.cpuPct);
  $('fCpuSub').textContent = total && total.cpuPct === null ? 'measuring…' : 'of one core, last few seconds';
  $('fFree').textContent = fmtMb(free);
  $('fFree').dataset.level = freeLevel(free);
  $('fFreeSub').textContent = '';
}

// One block per tab. Clicking a block finds that tab's row in the table.
function renderMap() {
  const web = rows.filter((r) => countsAsTab(r.url)); // the browser's own pages are not tabs here, as in the line above
  const list = mapBlocks(web);
  // The count says what the strip shows: "2 of 7" when tabs without a reading are left out.
  $('fTabs').textContent = list.length < web.length ? `${list.length} of ${web.length}` : String(web.length);
  $('fTabs').title = list.length < web.length ? 'Tabs with no memory reading have no block' : '';
  const blocks = list.map((b) => {
    const r = b.row;
    const label = `${nameOf(r)}, ${r.state}${r.memoryMb === null ? '' : ', ' + fmtMb(r.memoryMb)}`;
    const node = el('button', { type: 'button', className: `block ${r.state}`, title: label });
    node.dataset.weight = weightOf(r.memoryMb);
    node.dataset.tab = String(r.tabId);
    node.setAttribute('role', 'listitem');
    node.setAttribute('aria-label', label);
    node.style.flexGrow = String(b.grow);
    if (b.wide) node.append(el('span', { textContent: nameOf(r) }), el('b', { textContent: fmtMb(r.memoryMb) }));
    node.addEventListener('click', () => find(r.tabId));
    return node;
  });
  $('map').replaceChildren(...blocks);
}

function find(tabId) {
  if (!filterTabs(rows, { query, state: show }).some((r) => r.tabId === tabId)) {
    query = '';
    show = 'all';
    $('q').value = '';
    renderTabs();
  }
  const tr = $('rows').querySelector(`tr[data-tab="${tabId}"]`);
  if (!tr) return;
  tr.scrollIntoView({ block: 'center', behavior: 'smooth' });
  tr.querySelector('a.tablink')?.focus();
}

function renderStates(counts) {
  const options = [['all', 'All', counts.total], ['awake', 'Awake', counts.awake], ['frozen', 'Frozen', counts.frozen], ['asleep', 'Asleep', counts.asleep]];
  $('states').replaceChildren(...options.map(([key, label, n]) => {
    const b = el('button', { type: 'button' }, [label, el('span', { className: 'n', textContent: String(n) })]);
    b.setAttribute('aria-pressed', String(show === key));
    b.addEventListener('click', () => {
      show = key;
      renderTabs();
    });
    return b;
  }));
}

function renderBulk(shown) {
  for (const id of [...picked]) if (!rows.some((r) => r.tabId === id)) picked.delete(id);
  $('bulk').hidden = picked.size === 0;
  $('picked').textContent = `${picked.size} selected`;
  const all = $('pickAll');
  all.checked = shown.length > 0 && shown.every((r) => picked.has(r.tabId));
  all.indeterminate = !all.checked && shown.some((r) => picked.has(r.tabId));
}

// Tabs given their own volume (popup, This site): a word under the name, so a quiet or boosted
// tab is found here (chrome.storage.session "volumes": { tabId: level }).
let volumes = {};
chrome.storage.session?.get({ volumes: {} }).then((v) => { volumes = v.volumes || {}; renderTabs(); }).catch(() => {});
chrome.storage.session?.onChanged?.addListener((c) => { if (c.volumes) { volumes = c.volumes.newValue || {}; renderTabs(); } });
const volumeWord = (level) => (level === 0 ? 'muted here' : `volume ${Math.round(level * 100)}%`);

function tabRow(r, max) {
  const p = tabPill(r);
  const check = el('input', { type: 'checkbox', checked: picked.has(r.tabId) });
  check.setAttribute('aria-label', `Select ${nameOf(r)}`);
  check.addEventListener('change', () => {
    if (check.checked) picked.add(r.tabId);
    else picked.delete(r.tabId);
    renderBulk(filterTabs(rows, { query, state: show }));
  });
  const icon = el('img', { className: 'fav', alt: '', width: 16, height: 16, loading: 'lazy' });
  if (/^https?:/.test(r.url)) icon.src = chrome.runtime.getURL(`_favicon/?pageUrl=${encodeURIComponent(r.url)}&size=32`);
  else icon.style.visibility = 'hidden';
  const link = el('a', { className: 'tablink', href: '#', textContent: nameOf(r) });
  link.addEventListener('click', (e) => {
    e.preventDefault();
    go(r);
  });
  const where = [siteLabel(r.url)];
  if (r.poppedOut) where.push('video popped out (its window is counted here)');
  if (r.shared) where.push('shares a process with other tabs');
  const lim = cpu.limits[hostOf(r.url)];
  if (lim) where.push((r.pids || []).some((p) => cpu.capped[p]) ? `held at ${lim}% of a core now` : `limited to ${lim}% while hidden`);
  const vol = volumes[r.tabId];
  if (typeof vol === 'number' && vol !== 1) where.push(volumeWord(vol));
  const mem = r.memoryMb === null ? '–' : el('span', { className: 'mem' }, [el('span', { className: 'meter' }, el('i', { style: `width:${meterPct(r.memoryMb, max)}%` })), el('span', { className: 'amount', textContent: fmtMb(r.memoryMb) })]);
  if (r.memoryMb !== null) mem.dataset.weight = weightOf(r.memoryMb);
  const acts = [];
  if (r.state !== 'asleep' && !r.active) acts.push(button('Sleep', () => sleepTabs([r.tabId]), 'quiet'));
  // The rare and the ending actions live in the row's ⋯ menu (quiet rows).
  acts.push(rowMenu(nameOf(r), () => {
    const host = hostOf(r.url);
    const now = cpu.limits[host] || null;
    const limits = host && cpu.ok ? [
      { heading: `Processor while ${host} is hidden` },
      { label: 'No limit', checked: !now, run: () => setCpu(host, 'off') },
      ...CPU_LIMIT_CHOICES.map((n) => ({ label: pctLabel(n), checked: now === n, run: () => setCpu(host, String(n)) })),
      null,
    ] : [];
    const past = /^https?:/.test(r.url) ? [{ label: 'Show this site in History', run: () => { location.href = `history.html?q=${encodeURIComponent(siteLabel(r.url))}`; } }, null] : [];
    return [...limits, ...past, { label: 'Close tab', danger: true, run: () => act(() => chrome.tabs.remove(r.tabId), 'Tab closed.') }];
  }, `tab:${r.tabId}`));
  const tr = el('tr', {}, [
    td(check, 'fit'),
    td(el('div', { className: 'who' }, [icon, el('div', {}, [link, el('span', { className: 'sub', textContent: where.join(' · ') })])]), 'clip'),
    td(pill(p.text, p.cls), 'fit'),
    td(mem, 'num'),
    td(fmtPct(r.cpuPct), 'num'),
    td(acts, 'actions'),
  ]);
  tr.dataset.tab = String(r.tabId);
  tr.dataset.state = r.state; // asleep and frozen rows show a dimmed icon
  return tr;
}

function renderTabs() {
  const counts = countStates(rows);
  renderStates(counts);
  const shown = filterTabs(rows, { query, state: show });
  const max = Math.max(0, ...rows.map((r) => r.memoryMb || 0));
  const groups = groupByWindow(sortTabs(shown, sortKey, sortDesc));
  const body = [];
  groups.forEach((g, i) => {
    if (groups.length > 1 || new Set(rows.map((r) => r.windowId)).size > 1) {
      const mb = g.rows.reduce((sum, r) => sum + (r.memoryMb || 0), 0);
      const facts = [plural(g.rows.length, 'tab')];
      if (mb) facts.push(fmtMb(mb));
      const head = el('tr', { className: 'group' }, el('th', { colSpan: 6, scope: 'colgroup' }, [`Window ${i + 1}`, el('span', { className: 'sub', textContent: facts.join(' · ') })]));
      body.push(head);
    }
    for (const r of g.rows) body.push(tabRow(r, max));
  });
  $('rows').replaceChildren(...body);
  $('none').hidden = shown.length > 0 || rows.length === 0;
  renderBulk(shown);
  for (const h of document.querySelectorAll('th[data-sort]')) {
    if (h.dataset.sort === sortKey) h.setAttribute('aria-sort', sortDesc ? 'descending' : 'ascending');
    else h.removeAttribute('aria-sort');
  }
}

// Memory and processor per tab group, and a limit for each named group: over it, the group's
// hidden tabs are put to sleep (memory) or frozen (processor) by the minute check.
let limitEditing = null; // the title of the group whose limit is being edited
let iconEditing = null; // the id of the group whose icon is being picked

function iconPicker(g) {
  const pick = async (icon) => {
    const r = await send({ type: 'group-icon-set', groupId: g.groupId, icon });
    if (r?.ok === false) $('did').textContent = faultLine(r, 'That did not work.');
    iconEditing = null;
    read({ keepTable: true });
  };
  const current = splitGroupIcon(g.title).icon;
  const buttons = GROUP_ICONS.map((i) => {
    const b = el('button', { type: 'button', className: 'iconpick' + (i === current ? ' on' : ''), textContent: i, title: i });
    b.addEventListener('click', () => pick(i));
    return b;
  });
  const none = el('button', { type: 'button', className: 'textlink', textContent: 'No icon' });
  none.addEventListener('click', () => pick(''));
  const cancel = el('button', { type: 'button', className: 'textlink', textContent: 'Cancel' });
  cancel.addEventListener('click', () => { iconEditing = null; read({ keepTable: true }); });
  const row = el('div', { className: 'iconpicks', role: 'group', ariaLabel: 'Icon for this group' }, [...buttons, none, cancel]);
  row.addEventListener('keydown', (e) => { if (e.key === 'Escape') { iconEditing = null; read({ keepTable: true }); } });
  setTimeout(() => buttons[0]?.focus(), 0);
  return el('tr', { className: 'limitedit' }, el('td', { colSpan: 4 }, row));
}
function limitEditor(g) {
  const num = (id, value, max, step) => el('input', { type: 'number', id, min: 0, max, step, value: value ?? '', placeholder: 'none', inputMode: 'numeric' });
  const mb = num('limMb', g.limit?.memoryMb, 65536, 50);
  const cpu = num('limCpu', g.limit?.cpuPct, 1200, 5);
  const done = () => { limitEditing = null; read({ keepTable: true }); };
  const save = async (memoryMb, cpuPct) => {
    const r = await send({ type: 'group-limit-set', title: g.title, memoryMb, cpuPct });
    if (r?.ok === false) { $('did').textContent = faultLine(r, 'That did not work.'); return; }
    done();
  };
  const form = el('form', { className: 'limitform' }, [
    el('label', {}, ['Memory ', mb, ' MB']),
    el('label', {}, ['Processor ', cpu, ' % of a core']),
    el('button', { type: 'submit', className: 'primary', textContent: 'Save' }),
    g.limit ? el('button', { type: 'button', className: 'textlink', textContent: 'No limit' }) : '',
    el('button', { type: 'button', className: 'textlink', textContent: 'Cancel' }),
  ]);
  form.addEventListener('submit', (e) => { e.preventDefault(); save(Number(mb.value) || 0, Number(cpu.value) || 0); });
  form.addEventListener('click', (e) => {
    if (e.target.textContent === 'No limit') save(0, 0);
    if (e.target.textContent === 'Cancel') done();
  });
  form.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); done(); } });
  setTimeout(() => mb.focus(), 0);
  return el('tr', { className: 'limitedit' }, el('td', { colSpan: 4 }, form));
}

function renderGroups(stats) {
  // While a limit is being typed, the 5-second refresh leaves the table alone (it would take the focus).
  if ((limitEditing || iconEditing !== null) && $('groups').querySelector('.limitedit')) return;
  const groups = stats.ok ? stats.groups || [] : [];
  $('groupsPanel').hidden = groups.length === 0;
  if (!groups.length) return;
  const head = el('tr', {}, ['Group', 'Memory', 'Processor', 'Limit'].map((t, i) => el('th', { className: i ? 'num' : '', textContent: t, scope: 'col' })));
  const body = groups.map((g) => {
    const limit = el('button', { type: 'button', className: 'quiet', textContent: g.limit ? [g.limit.memoryMb && fmtMb(g.limit.memoryMb), g.limit.cpuPct && `${g.limit.cpuPct}%`].filter(Boolean).join('\n') : 'Set', title: g.title ? 'Memory (MB) and processor (% of a core) this group may use' : 'Name the group to give it a limit', disabled: !g.title });
    limit.setAttribute('aria-expanded', String(limitEditing === g.title));
    limit.addEventListener('click', () => {
      limitEditing = limitEditing === g.title ? null : g.title;
      iconEditing = null;
      $('groups').querySelector('.limitedit')?.remove();
      renderGroups(stats);
    });
    const name = el('span', { className: 'gdot', textContent: g.title || 'Unnamed group' });
    name.style.setProperty('--group', GROUP_COLOURS[g.color] ?? GROUP_COLOURS.grey); // its colour in the tab strip
    const has = splitGroupIcon(g.title).icon;
    const icon = el('button', { type: 'button', className: 'quiet iconbtn', textContent: '+', ariaLabel: 'Group icon', title: has ? "Change this group's icon" : 'Give this group an icon (shown in the tab strip)' });
    icon.setAttribute('aria-expanded', String(iconEditing === g.groupId));
    icon.addEventListener('click', () => {
      iconEditing = iconEditing === g.groupId ? null : g.groupId;
      limitEditing = null;
      $('groups').querySelector('.limitedit')?.remove();
      renderGroups(stats);
    });
    const tr = el('tr', {}, [el('td', { title: g.title || '' }, [el('span', { className: 'gname' }, [name, icon]), el('span', { className: 'gawake', textContent: `${g.awake} of ${g.tabs} awake` })]), td(fmtMb(g.memoryMb), 'num'), td(fmtPct(g.cpuPct), 'num'), td(limit, 'num')]);
    if (iconEditing === g.groupId) return [tr, iconPicker(g)];
    return limitEditing === g.title ? [tr, limitEditor(g)] : [tr];
  }).flat();
  $('groups').replaceChildren(el('div', { className: 'tablewrap' }, el('table', {}, [el('thead', {}, head), el('tbody', {}, body)])));
}

function renderSide(stats, status) {
  renderGroups(stats);
  renderCpu();
  if (stats.ok) {
    const body = kindRows(stats.kinds).map((k) => el('tr', {}, [td(k.name), td(String(k.processes), 'num'), td(fmtMb(k.memoryMb), 'num'), td(fmtPct(k.cpuPct), 'num')]));
    const head = el('tr', {}, [el('th', { textContent: 'Part', scope: 'col' }), el('th', { className: 'num', textContent: 'Processes', scope: 'col' }), el('th', { className: 'num', textContent: 'Memory', scope: 'col' }), el('th', { className: 'num', textContent: 'Processor', scope: 'col' })]);
    $('kinds').classList.remove('muted');
    $('kinds').replaceChildren(el('div', { className: 'tablewrap' }, el('table', {}, [el('thead', {}, head), el('tbody', {}, body)])));
  } else {
    $('kinds').classList.add('muted');
    $('kinds').textContent = stats.late ? 'Reading…' : 'Needs the Gamblium helper.';
  }
  $('reasons').replaceChildren(
    ...reasonRows(status.reasons).map((r) => el('li', {}, [el('span', { textContent: r.label }), el('span', { className: 'num', textContent: String(r.count) })])),
  );
}

// The figures come from the helper, the tabs from the browser. The tabs never wait for the figures:
// a helper that is slow to start left this page on "Reading…" with no tab in it.
let drawn = false;
const within = (answer, ms) => Promise.race([answer, new Promise((r) => { setTimeout(() => r({ ok: false, late: true }), ms); })]);
async function read({ keepTable = false } = {}) {
  const asked = [send({ type: 'tab-stats' }), send({ type: 'cpu-limit-get' })];
  const first = !drawn;
  const ms = first ? 700 : 8000;
  const [stats, status, tabs, lim] = await Promise.all([within(asked[0], ms), send({ type: 'status' }), chrome.tabs.query({}), within(asked[1], ms)]);
  drawn = true;
  if (first && stats.late) Promise.all(asked).then(() => read({ keepTable: true }));
  cpu = lim?.ok ? { ok: true, limits: lim.limits || {}, capped: lim.capped || {} } : { ok: false, limits: {}, capped: {}, error: lim?.error };
  rows = stats.ok ? stats.tabs : rowsFromTabs(tabs);
  $('helperNote').hidden = !!stats.ok || (first && !!stats.late);
  if (stats.late) $('helperNote').textContent = 'Memory and processor figures are taking longer than usual. The tabs below are right.';
  else if (!stats.ok) $('helperNote').textContent = `Memory and processor figures are missing. ${faultLine(stats, '')}`.trim();
  renderFacts(countStates(rows), stats, status);
  renderMap();
  // Do not pull a row out from under someone who is working in the table.
  const busy = $('rows').contains(document.activeElement) || document.activeElement === $('q');
  if (!(keepTable && busy)) renderTabs();
  if (asked.tab) { find(asked.tab); asked.tab = null; }
  renderSide(stats, status);
}

// ---- Processor limit per site -------------------------------------------------------------
let cpu = { ok: true, limits: {}, capped: {} };
const pctLabel = (n) => `${n}% of a core`;
function pctSelect(value, label) {
  const sel = el('select', { ariaLabel: label }, [...CPU_LIMIT_CHOICES.map((n) => el('option', { value: String(n), textContent: pctLabel(n) })), el('option', { value: 'off', textContent: 'No limit' })]);
  if (value && !CPU_LIMIT_CHOICES.includes(value)) sel.prepend(el('option', { value: String(value), textContent: pctLabel(value) }));
  sel.value = value ? String(value) : 'off';
  return sel;
}
function renderCpu() {
  const hosts = Object.keys(cpu.limits).sort();
  const pidsOf = (h) => rows.filter((r) => hostOf(r.url) === h).flatMap((r) => r.pids || []);
  const showing = (h) => rows.some((r) => hostOf(r.url) === h && r.active);
  if (document.activeElement?.closest?.('#cpuPanel')) return; // someone is choosing
  $('cpuRows').replaceChildren(...hosts.map((h) => {
    const sel = pctSelect(cpu.limits[h], `Limit for ${h}`);
    sel.addEventListener('change', () => setCpu(h, sel.value));
    const held = pidsOf(h).some((p) => cpu.capped[p]);
    const open = rows.some((r) => hostOf(r.url) === h);
    const state = held ? 'Held now' : showing(h) ? 'Showing: not held' : open ? 'Not held yet' : 'No tab open';
    const li = el('li', { className: 'cpurow' }, [
      el('span', { className: 'chost', textContent: h, title: h }),
      el('span', { className: `cstate${held ? ' on' : ''}`, textContent: state }),
      sel,
    ]);
    return li;
  }));
  $('cpuNone').hidden = true;
  // Sites of the open tabs not limited yet, most tabs first.
  const count = new Map();
  for (const r of rows) { const h = hostOf(r.url); if (h && !cpu.limits[h]) count.set(h, (count.get(h) || 0) + 1); }
  const offer = [...count.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const keep = $('cpuHost').value;
  $('cpuHost').replaceChildren(...offer.map(([h, n]) => el('option', { value: h, textContent: n > 1 ? `${h} (${n} tabs)` : h })));
  if (offer.some(([h]) => h === keep)) $('cpuHost').value = keep;
  if (!$('cpuPct').options.length) $('cpuPct').replaceChildren(...CPU_LIMIT_CHOICES.map((n) => el('option', { value: String(n), textContent: pctLabel(n) })));
  if (!$('cpuPct').dataset.set) { $('cpuPct').value = '10'; $('cpuPct').dataset.set = '1'; }
  // Limits are set from a tab's ⋯ menu; this card only lists the sites that have one.
  $('cpuAdd').hidden = true;
  $('cpuPanel').hidden = cpu.ok && hosts.length === 0;
  if (!cpu.ok) { $('cpuSaid').hidden = false; $('cpuSaid').className = 'notice bad'; $('cpuSaid').textContent = `Processor limits need Gamblium's helper. ${cpu.error || ''}`.trim(); }
}
async function setCpu(host, value) {
  const r = await send({ type: 'cpu-limit-set', host, percent: value === 'off' ? null : Number(value) });
  $('cpuSaid').hidden = false;
  $('cpuSaid').className = `notice ${r?.ok === false ? 'bad' : 'ok'}`;
  $('cpuSaid').textContent = r?.ok === false ? faultLine(r, 'The limit could not be set.') : r?.limit ? `${host} is held to ${r.limit}% of a core while none of its tabs is showing.` : `${host} has no limit now.`;
  document.activeElement?.blur();
  refresh();
}
$('cpuAdd').addEventListener('submit', (e) => {
  e.preventDefault();
  if ($('cpuHost').value) setCpu($('cpuHost').value, $('cpuPct').value);
});

async function go(r) {
  try {
    await chrome.tabs.update(r.tabId, { active: true });
    await chrome.windows.update(r.windowId, { focused: true });
  } catch {
    refresh(); // the tab is gone
  }
}

// Sleep goes through the extension, which looks at each tab first: one already asleep counts
// as done instead of "Cannot discard tab with id: N".
async function sleepTabs(ids) {
  const r = await send({ type: 'sleep-tabs', tabIds: ids });
  if (!r || r.ok === false) $('did').textContent = faultLine(r, 'Could not put that to sleep.');
  else $('did').textContent = sleepSaid(r);
  refresh();
}

async function act(fn, done) {
  try {
    await fn();
    $('did').textContent = done;
  } catch (e) {
    $('did').textContent = String(e?.message ?? e);
  }
  refresh();
}

for (const h of document.querySelectorAll('th[data-sort]')) {
  h.querySelector('button').addEventListener('click', () => {
    if (sortKey === h.dataset.sort) sortDesc = !sortDesc;
    else {
      sortKey = h.dataset.sort;
      sortDesc = sortKey !== 'title';
    }
    renderTabs();
  });
}

$('q').addEventListener('input', () => {
  query = $('q').value;
  renderTabs();
});
$('reset').addEventListener('click', () => {
  query = '';
  show = 'all';
  $('q').value = '';
  renderTabs();
});
$('pickAll').addEventListener('change', () => {
  const shown = filterTabs(rows, { query, state: show });
  for (const r of shown) {
    if ($('pickAll').checked) picked.add(r.tabId);
    else picked.delete(r.tabId);
  }
  renderTabs();
});
$('clearPicked').addEventListener('click', () => {
  picked.clear();
  renderTabs();
});
$('sleepPicked').addEventListener('click', () => {
  const ids = rows.filter((r) => picked.has(r.tabId) && r.state !== 'asleep' && !r.active).map((r) => r.tabId);
  picked.clear();
  if (ids.length) sleepTabs(ids);
  else $('did').textContent = 'Those tabs are showing or already asleep.';
});
$('closePicked').addEventListener('click', () => {
  const ids = [...picked];
  picked.clear();
  act(() => chrome.tabs.remove(ids), `${plural(ids.length, 'tab')} closed.`);
});

// "/" goes to the filter from anywhere; Escape clears it.
document.addEventListener('keydown', (e) => {
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '');
  if (e.key === '/' && !typing) {
    e.preventDefault();
    $('q').focus();
  } else if (e.key === 'Escape' && document.activeElement === $('q') && query) {
    query = '';
    $('q').value = '';
    renderTabs();
  }
});

$('sleepAll').addEventListener('click', async () => {
  const r = await send({ type: 'sleep-now', scope: 'all' });
  $('did').textContent = r.ok === false ? faultLine(r, 'Nothing was put to sleep.') : r.slept ? `${plural(r.slept, 'tab')} put to sleep.` : 'Nothing to put to sleep: every hidden tab is asleep, pinned, playing or on your never-sleep list.';
  refresh();
});

let first = true;
const refresh = whileVisible(async () => {
  await read({ keepTable: !first });
  first = false;
}, 5000);
// Processor use needs two readings; take the second one soon after the first.
setTimeout(() => document.visibilityState === 'visible' && read({ keepTable: true }), 1500);

// ---- Pointing at a tab lights it in the tab strip (owner, Nov 14 2026) ----------------------
// The tab is added to the window's selection, which the strip draws lit, while this page stays
// the one shown. A selection is what Ctrl+W closes, so the light goes the moment Ctrl (or any
// key) is pressed, and when the pointer leaves, the page loses focus or is hidden. Only tabs in
// this page's window can be lit.
// Unlighting only takes that one tab out of the selection, and never a tab that is now the one
// shown (the user may have clicked it): selecting this page again would bring it back to front.
let lit = null;
async function light(tabId) {
  if (tabId === lit) return;
  const before = lit;
  lit = tabId;
  try {
    if (before) {
      const b = await chrome.tabs.get(before).catch(() => null);
      if (b && b.highlighted && !b.active) await chrome.tabs.update(before, { highlighted: false });
    }
    if (!tabId || document.visibilityState !== 'visible') return;
    const me = await chrome.tabs.getCurrent();
    const t = await chrome.tabs.get(tabId).catch(() => null);
    if (!me || !me.active || !t || t.id === me.id || t.windowId !== me.windowId) return;
    if (lit !== tabId) return; // pointed somewhere else meanwhile
    await chrome.tabs.highlight({ windowId: me.windowId, tabs: [me.index, t.index] });
  } catch { /* the tab went away */ }
}
const unlight = () => { if (lit !== null) light(null); };
// The page lights the same tab where it shows it twice: its row and its memory block, together.
function markLit(id) {
  for (const n of document.querySelectorAll('.lit')) if (Number(n.dataset.tab) !== id) n.classList.remove('lit');
  if (id) for (const n of document.querySelectorAll(`#rows [data-tab="${id}"], #map [data-tab="${id}"]`)) n.classList.add('lit');
}
for (const box of [$('rows'), $('map')]) {
  box.addEventListener('pointerover', (e) => {
    const id = Number(e.target.closest('[data-tab]')?.dataset.tab);
    markLit(id || 0);
    if (id) light(id); else unlight();
  });
  box.addEventListener('pointerleave', () => { markLit(0); unlight(); });
}
addEventListener('keydown', unlight, true);
addEventListener('blur', unlight);
addEventListener('pagehide', unlight);
document.addEventListener('visibilitychange', unlight);
