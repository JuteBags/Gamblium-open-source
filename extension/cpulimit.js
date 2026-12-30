// Per-site CPU limit for hidden tabs (owner, Dec 18 2026; crates/gamblium/src/procs.rs `cap`).
// A site given a limit has its page process held to that share of one core while none of its
// tabs is showing, and freed the moment one is shown: a hard limit makes sound and video
// stutter, so it is never kept on a tab in view (Fable's advice). With one process per site the
// limit is the site's, not one tab's; a process is limited only when every tab whose page runs
// in it is hidden and limited.

export const CPU_LIMIT_CHOICES = [5, 10, 20, 50];

/** A limit from the UI: percent of one core, 1..100, or null for none. */
export function cpuLimitValue(v) {
  if (v === null || v === undefined || v === '' || v === 'off') return null;
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(100, Math.max(1, n)) : null;
}

export function hostOf(url) {
  try { const u = new URL(url); return /^https?:$/.test(u.protocol) ? u.hostname.replace(/^www\./, '') : ''; } catch { return ''; }
}

/**
 * What each page process should be limited to.
 * tabs: [{id, url, active}], mainPid: {tabId: client id of the tab's main frame},
 * processes: [{pid, client_id}] from the helper, limits: {host: percent}.
 * Returns {pid: percent} for the processes to limit; any other process is not limited.
 */
export function cpuPlan(tabs, mainPid, processes, limits) {
  const pidOf = new Map();
  for (const p of processes || []) if (p.client_id !== null && p.client_id !== undefined) pidOf.set(p.client_id, p.pid);
  const byPid = new Map();
  for (const t of tabs) {
    const pid = pidOf.get(mainPid[t.id]);
    if (pid === undefined) continue;
    if (!byPid.has(pid)) byPid.set(pid, []);
    byPid.get(pid).push(t);
  }
  const plan = {};
  for (const [pid, ts] of byPid) {
    const each = ts.map((t) => (t.active ? null : cpuLimitValue(limits[hostOf(t.url)])));
    if (each.some((x) => x === null)) continue;
    plan[pid] = Math.max(...each); // the most generous of the site's limits
  }
  return plan;
}

/** The helper calls that turn `now` ({pid: percent}) into `want`: [{pids, percent|null}]. */
export function cpuChanges(now, want) {
  const groups = new Map();
  const add = (pct, pid) => { const k = pct === null ? 'off' : String(pct); if (!groups.has(k)) groups.set(k, { pids: [], percent: pct }); groups.get(k).pids.push(Number(pid)); };
  for (const [pid, pct] of Object.entries(want)) if (now[pid] !== pct) add(pct, pid);
  for (const pid of Object.keys(now)) if (!(pid in want)) add(null, pid);
  return [...groups.values()];
}

/**
 * What is limited after one helper call. A limit counts only for the processes the helper names;
 * a lift counts only once the helper has answered, or the page would stay slow with nothing left
 * to say so.
 */
export function cpuAfter(done, change, reply) {
  const next = { ...done };
  if (!reply?.ok) return next;
  for (const pid of change.pids) {
    if (change.percent !== null && (reply.pids || []).includes(pid)) next[pid] = change.percent;
    else delete next[pid];
  }
  return next;
}
