import { discardTab, inSplit, markSplitShown, onScreen } from "./discard.js";
import { helperCaller } from "./nativecall.js";
import { attachBook } from "./attachbook.js";
import { volumeLevel, volumeInPage, volumeAfterClose } from "./volume.js";
import { mediaSite, hasSignIn } from "./mediasite.js";
import { cleanSteps, replaySteps, macroName, macroError, exportSteps, schedulePlan, MACRO_MAX_STEPS } from "./macro.js";
import { needsRoute, withRoute } from "./netroute.js";
import { cpuLimitValue, cpuPlan, cpuChanges, cpuAfter, hostOf as siteOf } from "./cpulimit.js";
import { WATCH_MAX, dueWatches, makeWatch, afterCheck, watchPeriod, watchMinutes } from "./watch.js";
import { webAddress } from "./webaddress.js";
import { STREAM_PATTERNS, addStream, streamCandidates } from "./streams.js";
import {
  DEFAULTS, effectiveDelaySec, freezeReason, hostOf, isAllowlisted, keepReason, lightSiteMatches, menuInkOfTheme, schemeOfTheme, tabsToFreeze, nextFreezeDue, holdForLoading,
  sleepPlan, tabsToSleep, tabsToWake, tempOf, MAX_TEMP, trimPlan, trimWaiting, restoredToSleep, untitled,
} from "./rules.js";
import { DOWNLOAD_DEFAULTS, OWN_DEFAULTS, isBrowserDownloadsPage, isTorrent, routedFilename, splitPath, stayReason } from "./download-rules.js";
import { showDownloadCard } from "./dl-card.js";
import { pipMain, pipCloseMain } from "./pipwin.js";
import { lyricsControl, lyricsWatch, ytCaptionLines, ytChapters } from "./lyrics.js";
import { bangRules, bangTarget, coveredByRules } from "./bangs.js";
import { linkColours, beforeDarkening } from "./darklinks.js";
import { CODE_STAMP } from "./code-stamp.js";
import { siteScheme, flipSiteScheme, schemeHost, markdownLink, countsAsTab } from "./ui/pages-logic.js";

// The browser keeps this extension's background code from a profile's first start and runs that
// copy ever after: new files, a new version and restarts do not replace it (measured Nov 14 2026;
// the owner's profile ran 1.0.0-era code under 1.0.5, so no bangs, Peek, command bar or update
// banner). `gamblium install` stamps the files (code-stamp.js); when the stamp on disk is not the
// one this code was built with, the extension is reloaded, which makes the browser take the code
// on disk, and the browser is restarted (tabs come back): after a reload this browser runs no
// background code for us until it starts again (measured). Once per stamp, never in a loop.
(async () => {
  try {
    const text = await fetch(chrome.runtime.getURL("code-stamp.js"), { cache: "no-store" }).then((r) => r.text());
    const onDisk = /CODE_STAMP\s*=\s*"([^"]*)"/.exec(text)?.[1];
    // Running the code on disk: the launcher is told (codestamp.rs), so after the next install it
    // can take the new code in a hidden start before the window opens.
    if (onDisk && onDisk === CODE_STAMP) return void native({ type: "code-stamp", stamp: CODE_STAMP }).catch(() => {});
    if (!onDisk) return;
    const { codeReloadFor } = await chrome.storage.local.get({ codeReloadFor: null });
    if (codeReloadFor === onDisk) return;
    await chrome.storage.local.set({ codeReloadFor: onDisk, codeReloadFrom: CODE_STAMP });
    // The helper's restart closes the browser 0.7 s after it answers; the reload goes first.
    // Only with the restart promised: Chromium 158 (Brave 1.100) switches off an extension loaded
    // from a folder when it reloads itself, until the browser starts again through the launcher.
    // With no helper to restart (owner, Nov 20 2026: Defender had stopped it), the reload left Work
    // without Gamblium for hours. So no answer, no reload: tried again at the worker's next start.
    const r = await native({ type: "restart" }).catch(() => null);
    // { restarting: true }, or { prestart: true } in the launcher's hidden start (closed by it).
    if (!r || r.ok === false || !(r.restarting || r.prestart)) {
      await chrome.storage.local.remove(["codeReloadFor", "codeReloadFrom"]);
      return;
    }
    chrome.runtime.reload();
  } catch { /* nothing to compare: carry on */ }
})();
import { applyEvent, emptyState, listRecords, toCurl } from "./capture.js";
import {
  capturePage, cleanName, isValidSession, placement, restorePage, snapshot, summaries, withSession, withoutSession,
  findInSessions, sessionsByUrl, matchSession,
} from "./sessions.js";
import { attribute, proxyConfig, proxySummary, groupTotals, groupLimitPlan, withGroupIcon, splitGroupIcon } from "./tabstats.js";
import { makeNet } from "./agentnet.js";
import { adoptIds, consoleWatch, emptyIdMaps, firstId, makeCtl, noteReplaced, recordingTabReplaced } from "./agent.js";
import { pack, unpack } from "./pack.js";
import { freeColour, listSpaces, nextSpace, switchPlan } from "./spaces.js";
import { saveShot, screenshot, withDebugger } from "./shot.js";

const ALARM = "gamblium-sleep-check";

async function settings() {
  return { ...DEFAULTS, ...(await chrome.storage.local.get(DEFAULTS)) };
}

async function sleep(tabs) {
  let n = 0;
  const calls = await callTabIds();
  for (const t of tabs) {
    if (calls.has(t.id)) continue; // in a call or sharing: never put to sleep by a rule
    try {
      await discardTab(t.id);
      n++;
    } catch {
      // The tab closed or became active in the meantime.
    }
  }
  return n;
}

// RAM the system can still hand out, in MB, or null if the browser will not say.
async function availableMb() {
  try {
    return (await chrome.system.memory.getInfo()).availableCapacity / (1024 * 1024);
  } catch {
    return null;
  }
}

// `timed`: run by the freeze timer (every few seconds while tabs load), not
// by the once-a-minute alarm. The slow sweep for frozen tabs still loading
// runs on the alarm only.
// What keeps a tab from being frozen or put to sleep, gathered once for every rule that asks:
// its video popped out, a call, the "Keep this tab awake" mark, an upload, a download it makes.
async function keepContext(tabs) {
  return {
    pipTabs: await videoOutTabs(tabs),
    callTabs: await callTabsNow(tabs),
    awakeTabs: await awakeTabs(),
    busyTabs: [...new Set([...busyTabs(), ...(await pageDownloadTabs(tabs))])],
    domReady: Object.fromEntries(domReady),
  };
}

async function check(timed = false) {
  checkIsTimed = timed;
  // The browser runs this extension's process at idle priority; the helper
  // raises it, at start and once a minute in case the browser resets it.
  if (!timed) { liftSoon(); mirrorIfPending(); }
  const s = await settings();
  const tabs = await allTabs();
  const now = Date.now();
  const ctx = await keepContext(tabs);
  // In an agent's browser "hidden" means: the agent has left the tab alone.
  if (IS_AGENT_BUILD) {
    const { agentTouched } = await chrome.storage.session.get({ agentTouched: {} });
    for (const t of tabs) if (agentTouched[t.id]) t.lastAccessed = Math.max(t.lastAccessed ?? 0, agentTouched[t.id]);
    // Our New Tab page draws a clock and a background without pause. Behind
    // an agent's tabs, with nobody to see it, it is put to sleep (it cost an
    // idle session 3% of one core, half of it in the graphics process).
    for (const t of tabs) {
      // Taken to an empty page, not discarded: a discard of our own page ends the extension's
      // process and its worker with it (discard.js).
      if (!t.active && !t.discarded && /^chrome:\/\/newtab\//.test(t.url || "")) chrome.tabs.update(t.id, { url: "about:blank" }).catch(() => {});
    }
    if (NO_WINDOW) for (const t of tabs) t.active = false;
    s.freezeDelaySec = Math.max(s.freezeDelaySec, AGENT_IDLE_SEC);
  }
  await syncLaunchScheme();
  if (!IS_AGENT_BUILD && (await automationActive())) {
    await freezeLog({ ran: false, why: "another program is driving this browser (a debugger is attached to a tab): no freezing or sleeping until 10 minutes after it lets go" });
    return 0;
  }
  await freezeCheck(tabs, s, now, ctx);
  planFreeze();
  loadNext();
  const available = await availableMb();
  // Short on memory: what each tab holds decides which ones sleep first.
  let memoryByTab = null;
  if (available !== null && available < s.lowMemoryMb) {
    const stats = await tabStats().catch(() => null);
    if (stats && stats.ok && Array.isArray(stats.tabs)) memoryByTab = Object.fromEntries(stats.tabs.filter((t) => t.memoryMb > 0).map((t) => [t.tabId, t.memoryMb]));
  }
  return sleep(sleepPlan(tabs, s, now, available, ctx, memoryByTab));
}

// ---- Freezing ("0 Kelvin") ---------------------------------------------------
// A hidden tab is stopped completely after 30 s: no processor time, memory
// kept, back at once when shown. The browser's own freezer cannot make
// exceptions per tab (measured), so the extension freezes tabs itself: a
// debugger is attached to the tab for one command and detached again. The
// launcher starts the browser so that this shows no warning bar, and tells us
// through the helper that it did; without that we leave tabs alone.
// Never frozen: the tab showing in each window, tabs playing sound, tabs with
// an upload in flight (when we may see requests), tabs marked "keep awake" and
// sites on the always-awake list.

// A download the page itself is making (a file put together by its script,
// as Mega and some archive sites do) lives in the tab: put the tab to sleep
// and the download is lost. An ordinary download belongs to the browser and
// goes on without its tab. Such a download's address starts with "blob:"
// and names the site it came from.
async function pageDownloadTabs(tabs) {
  if (!chrome.downloads) return [];
  const running = await chrome.downloads.search({ state: "in_progress" }).catch(() => []);
  const origins = new Set();
  for (const d of running) {
    const m = /^blob:(https?:\/\/[^/]+)/i.exec(d.url || d.finalUrl || "");
    if (m) origins.add(m[1].toLowerCase());
  }
  if (!origins.size) return [];
  return tabs.filter((t) => { try { return origins.has(new URL(t.url).origin.toLowerCase()); } catch { return false; } }).map((t) => t.id);
}

// An agent's browser: a tab the agent has not sent a command to for this
// long is frozen; the next command for it wakes it.
const AGENT_IDLE_SEC = 120;
// With no window nothing is "showing": the front tab is left alone only
// while the agent works with it, like any other.
const NO_WINDOW = /Headless/.test(navigator.userAgent);

// A Cloudflare check seen with no window leaves state in the profile, and the same site then
// failed the check even after `set NAME window=on`, where a fresh session passes (tester,
// Nov 13 2026; again Nov 14 on stackoverflow.com: dropping only its cf_* cookies and cache
// was not enough). So the moment a hidden session meets the check, everything that site keeps
// in this session is dropped (cookies, storage, cache): the next try, in a window, is a fresh
// visit. A login to that site in this session goes too; it could not be used past the check.
async function forgetCloudflareCheck(url) {
  let origin;
  try { origin = new URL(url).origin; } catch { return; }
  const host = new URL(origin).hostname;
  const site = mediaSite(origin); // "x.co.uk", not "co.uk": that took every British site's cookies
  // The check itself runs in a frame from challenges.cloudflare.com, which keeps its own cookies
  // and storage (tester, Nov 14 2026: a window try after a hidden one still failed 0/4).
  const said = [];
  for (const domain of [site, "challenges.cloudflare.com"]) {
    for (const c of await chrome.cookies.getAll({ domain }).catch((e) => (said.push(`cookies ${domain}: ${e.message}`), []))) {
      const scheme = c.secure ? "https://" : "http://";
      await chrome.cookies.remove({ url: scheme + c.domain.replace(/^\./, "") + c.path, name: c.name, storeId: c.storeId }).catch((e) => said.push(`cookie ${c.name}: ${e.message}`));
    }
  }
  if (chrome.browsingData) {
    const origins = [...new Set([origin, "https://" + site, "https://www." + site, "https://challenges.cloudflare.com"])];
    await chrome.browsingData.remove({ origins }, { cache: true, cacheStorage: true, cookies: true, fileSystems: true, indexedDB: true, localStorage: true, serviceWorkers: true }).catch((e) => said.push(`browsingData: ${e.message}`));
  }
  if (said.length) console.warn("forgetCloudflareCheck:", said.join("; "));
  return { forgot: origin, errors: said };
}

// Stops a tab now (a check for people an agent cannot pass).
async function parkTab(tabId) {
  if (!chrome.debugger || !(await setLifecycle(tabId, "frozen"))) return;
  const frozen = await frozenByUs();
  frozen[tabId] = Date.now();
  await chrome.storage.session.set({ frozenTabs: frozen });
}

// ---- An agent with no window: load, then stop (owner, Nov 12 2026) ----------------
// "If a bot is controlling it, why is it redrawing? Once the page is loaded,
// stop." A page an agent works with is frozen as soon as it has loaded and
// settled; each command wakes it, acts, and it is frozen again. Nothing
// runs, animates or is drawn between commands. Pictures are off (`lean`);
// `full-reload` loads one page as a person would get it and leaves it
// running until the next command. Windows people use are not touched.
const AGENT_SETTLE_MS = 1500;
const restTimers = new Map();
function agentRest(tabId) {
  if (!IS_AGENT_BUILD || !NO_WINDOW || !chrome.debugger) return;
  clearTimeout(restTimers.get(tabId));
  const mine = setTimeout(async () => {
    // Loading still: wait for it (20 s at most), then let it settle once more.
    for (let i = 0; i < 80; i++) {
      const t = await chrome.tabs.get(tabId).catch(() => null);
      if (!t || t.discarded) return restTimers.delete(tabId);
      if (t.status === "complete") break;
      await new Promise((r) => setTimeout(r, 250));
    }
    await new Promise((r) => setTimeout(r, AGENT_SETTLE_MS));
    // A newer command took the tab meanwhile: its own rest will follow.
    if (restTimers.get(tabId) !== mine) return;
    restTimers.delete(tabId);
    const t = await chrome.tabs.get(tabId).catch(() => null);
    if (t && !t.discarded && !t.audible && /^https?:/.test(t.url || "")) await parkTab(tabId);
  }, AGENT_SETTLE_MS);
  restTimers.set(tabId, mine);
}

// Pictures off for every page of the profile, or back to the browser's own rule.
async function agentLean(on) {
  if (!chrome.contentSettings) return { ok: false, error: "this copy of the extension cannot change content settings" };
  if (on) await chrome.contentSettings.images.set({ primaryPattern: "<all_urls>", setting: "block" });
  else await chrome.contentSettings.images.clear({});
  await chrome.storage.session.set({ agentLean: !!on });
  return { ok: true, lean: !!on };
}

// One page as a person would get it: pictures allowed for its site, loaded again.
async function agentFullReload(tab) {
  // The rule goes by the picture's own address, and a page's pictures come
  // from anywhere (seen: allowing the page's site brought back 3 of 12). So
  // the block is lifted while this page loads and put back a little after.
  const { agentLean: lean } = await chrome.storage.session.get({ agentLean: false });
  if (lean && chrome.contentSettings) await chrome.contentSettings.images.clear({});
  clearTimeout(restTimers.get(tab.id));
  restTimers.delete(tab.id);
  if ((await frozenByUs())[tab.id]) await thaw(tab.id);
  await chrome.tabs.reload(tab.id);
  if (lean && chrome.contentSettings) {
    (async () => {
      for (let i = 0; i < 80; i++) {
        const t = await chrome.tabs.get(tab.id).catch(() => null);
        if (!t || t.status === "complete") break;
        await new Promise((r) => setTimeout(r, 250));
      }
      await new Promise((r) => setTimeout(r, 3000));
      const { agentLean: still } = await chrome.storage.session.get({ agentLean: false });
      if (still) await chrome.contentSettings.images.set({ primaryPattern: "<all_urls>", setting: "block" });
    })();
  }
}

// Commands that mean the front tab when they name none.
const FRONT_TAB_OPS = new Set(["navigate", "reload", "back", "forward", "full-reload", "screenshot"]);

// `tabId` null: a command that reads or acts on a page without naming one
// means the front tab. Returns the tab the command is for, if any.
async function agentTouch(tabId, group, op) {
  if (typeof tabId !== "number" && (group === "read" || group === "act" || FRONT_TAB_OPS.has(op))) {
    const [front] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    tabId = front ? front.id : null;
  }
  if (typeof tabId !== "number") return null;
  clearTimeout(restTimers.get(tabId));
  restTimers.delete(tabId);
  await noteTouch(tabId);
  return tabId;
}

async function noteTouch(tabId) {
  const { agentTouched } = await chrome.storage.session.get({ agentTouched: {} });
  agentTouched[tabId] = Date.now();
  await chrome.storage.session.set({ agentTouched });
  if ((await frozenByUs())[tabId]) await thaw(tabId);
}

async function awakeTabs() {
  return (await chrome.storage.session.get({ awakeTabs: [] })).awakeTabs;
}

// Uploads in flight, by request. Filled only when the user allowed us to see
// requests ("protect uploads" in Settings, or while request capture is on).
const uploads = new Map();
const busyTabs = () => [...new Set(uploads.values())];
// An upload carries a body of at least this size. Pages send small POSTs all
// the time (statistics, long-polls); counted as uploads, they kept tabs such
// as Stack Overflow and Google Maps from ever being frozen.
const UPLOAD_MIN_BYTES = 32 * 1024;
function bodyBytes(body) {
  if (!body) return 0;
  if (body.raw) return body.raw.reduce((n, p) => n + (p.bytes ? p.bytes.byteLength : p.file ? UPLOAD_MIN_BYTES : 0), 0);
  return 0; // form fields only: no file in it
}
function trackUpload(kind, d) {
  if (kind === "before") {
    if (d.tabId >= 0 && /^(POST|PUT|PATCH)$/.test(d.method) && bodyBytes(d.requestBody) >= UPLOAD_MIN_BYTES) uploads.set(d.requestId, d.tabId);
  } else if (kind === "completed" || kind === "error") uploads.delete(d.requestId);
}

// Another program driving this browser (Claude in Chrome, Playwright, DevTools: anything holding a
// debugger on a tab): no freezing and no putting tabs to sleep until 10 minutes after it was last
// seen (owner, Nov 16 2026: an agent in Claude in Chrome lost its tabs, whose ids changed when they
// slept, and could not read frozen pages). Ours attaches for one command only; one seen during
// that moment only pauses the freezer briefly.
const AUTOMATION_HOLD_MS = 10 * 60 * 1000;
async function automationActive() {
  const now = Date.now();
  let seen = false;
  if (chrome.debugger && chrome.debugger.getTargets) {
    const targets = await chrome.debugger.getTargets().catch(() => []);
    seen = targets.some((t) => t.attached && t.type === "page" && typeof t.tabId === "number" && !ourDebugger.ours(t.tabId) && !agentHolds.has(t.tabId));
  }
  if (seen) {
    await chrome.storage.session.set({ automationAt: now }).catch(() => {});
    return true;
  }
  const { automationAt = 0 } = await chrome.storage.session.get({ automationAt: 0 }).catch(() => ({ automationAt: 0 }));
  return now - automationAt < AUTOMATION_HOLD_MS;
}
// Tabs our own code is attached to at this moment (attachbook.js), not another program.
let ourDebugger = { ours: () => false };
// Tabs an agent's rules, trace or video keep attached (agentnet.js). A tab takes one attachment, so
// whoever wants it for a moment meanwhile works through that one.
const agentHolds = new Set();
let rawDebugger = null;
let agentNet = null;
if (chrome.debugger) {
  const attach = chrome.debugger.attach.bind(chrome.debugger);
  const detach = chrome.debugger.detach.bind(chrome.debugger);
  rawDebugger = { attach, detach };
  ourDebugger = attachBook({ attach, detach });
  chrome.debugger.attach = (target, version) => {
    if (agentHolds.has(target && target.tabId)) return Promise.resolve();
    return ourDebugger.attach(target, version);
  };
  chrome.debugger.detach = (target) => agentHolds.has(target && target.tabId) ? Promise.resolve(agentNet.returned(target.tabId)) : ourDebugger.detach(target);
}

async function freezeAllowed(s) {
  if (!s.freezeEnabled || !chrome.debugger) return false;
  if (await automationActive()) return false;
  const { launchFreeze } = await chrome.storage.local.get({ launchFreeze: null });
  return launchFreeze === true;
}

// state: "frozen" or "active". True if the tab took it.
let lastFreezeError = null; // why the last attempt failed, for the log
async function setLifecycle(tabId, state) {
  // A tab in a call or sharing is never frozen, whichever rule asked (owner, Nov 24 2026).
  if (state === "frozen" && (await inCall(tabId))) return false;
  if (state === "frozen" && agentNet?.keepAwake(tabId)) return false; // being filmed
  const target = { tabId };
  try {
    await chrome.debugger.attach(target, "1.3");
  } catch (e) {
    lastFreezeError = "attach: " + String(e && e.message ? e.message : e); // DevTools is open on it, or the tab is gone
    return false;
  }
  try {
    // A tab frozen while it is still loading never finishes, and its
    // spinner in the tab strip turns for good: 8 such tabs cost 6% of one
    // core in the browser process and 7.7% in the graphics process, with
    // the pages themselves at 0. So what is still coming in is stopped first.
    // The page itself must say "stopped", and a frozen page cannot: so the
    // freeze waits until the tab no longer counts as loading (a fixed half
    // second was too short with 45 tabs loading at once: theverge, imdb,
    // espn, weather.com and timesofindia were frozen while loading; tester).
    if (state === "frozen") await stopAndWait(target, tabId);
    await chrome.debugger.sendCommand(target, "Page.setWebLifecycleState", { state });
    return true;
  } catch (e) {
    lastFreezeError = "freeze: " + String(e && e.message ? e.message : e);
    return false;
  } finally {
    await chrome.debugger.detach(target).catch(() => {});
  }
}

// With the debugger attached: stops what a tab is still loading and waits,
// 2 s at most, until the tab says so. True if it is not loading any more.
async function stopAndWait(target, tabId) {
  const loading = async () => ((await chrome.tabs.get(tabId).catch(() => null)) || {}).status === "loading";
  if (!(await loading())) return true;
  for (let i = 0; i < 20; i++) {
    // Asked again once a second: a heavy page starts the next thing when one is stopped.
    if (i % 10 === 0) await chrome.debugger.sendCommand(target, "Page.stopLoading").catch(() => {});
    await new Promise((r) => setTimeout(r, 100));
    if (!(await loading())) return true;
  }
  return false;
}

// A tab that is frozen and still loading: woken, stopped, frozen again.
async function stopLoading(tabId) {
  const target = { tabId };
  try {
    await chrome.debugger.attach(target, "1.3");
  } catch {
    return false;
  }
  try {
    await chrome.debugger.sendCommand(target, "Page.setWebLifecycleState", { state: "active" });
    const stopped = await stopAndWait(target, tabId);
    await chrome.debugger.sendCommand(target, "Page.setWebLifecycleState", { state: "frozen" });
    return stopped;
  } catch {
    return false;
  } finally {
    await chrome.debugger.detach(target).catch(() => {});
  }
}

// Tabs we froze, with the time of the freeze or of the last short wake-up.
async function frozenByUs() {
  return (await chrome.storage.session.get({ frozenTabs: {} })).frozenTabs;
}

function mark(tabId, on) {
  chrome.action.setBadgeText({ tabId, text: on ? "ON" : "" }).catch(() => {});
  if (on) chrome.action.setBadgeBackgroundColor({ tabId, color: "#1FC98A" }).catch(() => {});
  chrome.action.setTitle({ tabId, title: on ? "Gamblium menu: this tab is kept awake" : "Gamblium menu" }).catch(() => {});
}

// Split view (two tabs side by side in one window): both are on screen, but only one is
// "active". The other must count as shown, or it would be frozen and put to sleep in plain
// sight. Every list of tabs the planners see goes through here.
async function allTabs() {
  return markSplitShown(await chrome.tabs.query({}));
}

async function wakeBriefly(tabId, seconds) {
  if (!(await setLifecycle(tabId, "active"))) return;
  await new Promise((r) => setTimeout(r, Math.min(20, Math.max(1, seconds)) * 1000));
  const t = await chrome.tabs.get(tabId).catch(() => null);
  if (t && !(await onScreen(t)) && !t.audible && !t.discarded) await setLifecycle(tabId, "frozen");
}

// What the last check did, readable from our pages and by the tester:
// chrome.storage.local "freezeLog".
async function freezeLog(entry) {
  // The log stays on disk: nothing of a private window goes into it (freezeCheck leaves them out).
  await chrome.storage.local.set({ freezeLog: { at: new Date().toISOString(), ...entry } });
}

async function freezeCheck(tabs, s, now, ctx) {
  if (!(await freezeAllowed(s))) {
    const { launchFreeze } = await chrome.storage.local.get({ launchFreeze: null });
    await freezeLog({
      ran: false,
      why: !s.freezeEnabled ? "freezing is switched off in Settings"
        : !chrome.debugger ? "this copy of the extension has no debugger permission"
        : launchFreeze === null ? "the helper did not answer, so we do not know how the browser was started"
        : "the browser was not started by gamblium launch with a freezing preset",
    });
    return 0;
  }
  // First sight of each tab, for tabs that carry no "last shown" time.
  const { firstSeen } = await chrome.storage.session.get({ firstSeen: {} });
  for (const t of tabs) firstSeen[t.id] ??= now;
  for (const id of Object.keys(firstSeen)) if (!tabs.some((t) => t.id === Number(id))) delete firstSeen[id];
  await chrome.storage.session.set({ firstSeen });
  ctx = { ...ctx, firstSeen };
  const reasons = {};
  const leftAwake = []; // hidden tabs neither frozen nor asleep, with the reason
  const failed = [];
  let frozen = await frozenByUs();
  const touched = new Set(); // frozen or woken by this check
  const before = Object.keys(frozen);
  const open = new Set(tabs.map((t) => t.id));
  for (const id of Object.keys(frozen)) if (!open.has(Number(id))) delete frozen[id];
  // The browser thaws a tab when it is shown; forget those.
  for (const t of tabs) if (t.active && frozen[t.id]) delete frozen[t.id];
  const dropped = before.filter((id) => !(id in frozen));
  const seen = tabs.map((t) => ({ ...t, frozen: (!t.discarded && !!t.frozen) || !!frozen[t.id] }));

  for (const t of tabsToWake(seen, s, now, frozen, ctx)) {
    frozen[t.id] = now;
    touched.add(t.id);
    wakeBriefly(t.id, t.wakeForSec);
  }
  let n = 0;
  const due = [];
  for (const t of seen) {
    const why = freezeReason(t, s, now, ctx);
    if (why === "kept awake") mark(t.id, true);
    const key = (why ?? "frozen now").replace(/hidden only .*/, "hidden, waiting");
    if (why !== null) {
      reasons[key] = (reasons[key] || 0) + 1;
      if (!t.active && !t.discarded && !t.frozen && !t.incognito && leftAwake.length < 60) leftAwake.push({ site: hostOf(t.url) || (t.url || "").slice(0, 40), why });
      continue;
    }
    due.push(t);
  }
  // Four at a time: a tab still loading can take up to 2 s to stop, and with
  // 45 tabs one after the other a check took most of a minute.
  const freezeOne = async (t) => {
    if (await setLifecycle(t.id, "frozen")) {
      frozen[t.id] = now;
      touched.add(t.id);
      n++;
      reasons["frozen now"] = (reasons["frozen now"] || 0) + 1;
    } else {
      failed.push({ tab: t.id, url: t.incognito ? "(private window)" : (t.url || "").slice(0, 80), error: lastFreezeError });
    }
  };
  for (let i = 0; i < due.length; i += 4) await Promise.all(due.slice(i, i + 4).map(freezeOne));
  // Freezing takes seconds with many tabs, and tabs are opened and woken meanwhile: what is noted
  // now is brought in line, not written over with the list from before.
  const nowFrozen = await frozenByUs();
  for (const id of dropped) delete nowFrozen[id];
  const shown = new Set((await chrome.tabs.query({ active: true }).catch(() => [])).map((t) => t.id));
  for (const id of touched) if (!shown.has(id)) nowFrozen[id] = frozen[id];
  frozen = nowFrozen;
  await chrome.storage.session.set({ frozenTabs: frozen });
  frozenNow.clear();
  for (const id of Object.keys(frozen)) frozenNow.add(Number(id));
  // A tab that is frozen and still counts as loading (frozen by the browser
  // itself, or it began something new in the instant before our freeze):
  // its spinner turns for good. Stopped where it stands, at most 8 a check.
  // Once a minute, and once per tab: run on every timed check it woke the
  // same pages again and again (tester, 45 tabs: browser 88, graphics 36
  // core-seconds while loading).
  let stopped = 0, tried = 0;
  for (const t of checkIsTimed ? [] : seen) {
    if (tried >= 6) break;
    if (t.status !== "loading" || !t.frozen || t.active || t.discarded || !/^https?:/.test(t.url || "")) continue;
    if (stoppedOnce.has(t.id)) continue;
    stoppedOnce.add(t.id);
    tried++;
    if (await stopLoading(t.id)) stopped++;
  }
  // What this check saw still loading, for the log (to tell a spinner that
  // turns for good from one the check never sees).
  const loadingSeen = seen.filter((t) => t.status === "loading" && !t.incognito).slice(0, 12).map((t) => ({
    site: hostOf(t.url) || (t.pendingUrl || t.url || "").slice(0, 40), frozen: !!t.frozen, byUs: !!frozen[t.id], front: !!t.active, asleep: !!t.discarded,
  }));
  const after = await chrome.tabs.query({ status: "loading" }).catch(() => []);
  if (tried) reasons["frozen while loading"] = tried;
  if (stopped) reasons["loading stopped"] = stopped;
  const trim = await trimCheck(tabs, s, now, frozen);
  await freezeLog({
    ran: true, tabs: tabs.length, frozenNow: n, frozenInAll: Object.keys(frozen).length, reasons, failed: failed.slice(0, 10),
    trimmedNow: trim.pids, trimmedInAll: trim.tabs, trimNote: trim.note, leftAwake, loadingSeen, loadingAfter: after.length,
  });
  return n;
}

// Level 2 of the freeze engine: a tab that has stayed frozen has the memory
// of its page process moved out of RAM by the helper. The page keeps
// everything (it is the tab's own memory, on disk) and takes it back as it
// touches it when shown. Returns what was done, for the log.
async function trimCheck(tabs, s, now, frozen) {
  const { trimmedTabs } = await chrome.storage.session.get({ trimmedTabs: {} });
  for (const id of Object.keys(trimmedTabs)) if (frozen[id] === undefined) delete trimmedTabs[id];
  const done = { pids: 0, tabs: Object.keys(trimmedTabs).length, note: null };
  // Always, whatever the free memory (owner, Nov 14 2026: the saving must not depend on how
  // full the machine is). Trimming 1 minute after the freeze cost 45 points of CPU while 45
  // tabs loaded (tester: 343% against 298%); at 5 minutes hidden the pages have loaded.
  if (trimWaiting(frozen, trimmedTabs, now, s)) {
    const reading = await native({ type: "stats" });
    if (!reading || !reading.ok) {
      done.note = "the helper did not answer";
    } else {
      const framesByTab = {};
      await Promise.all(tabs.filter((t) => !t.discarded).map(async (t) => {
        const frames = await chrome.webNavigation.getAllFrames({ tabId: t.id }).catch(() => null);
        if (frames) framesByTab[t.id] = frames.map((f) => f.processId);
      }));
      const plan = trimPlan(frozen, trimmedTabs, framesByTab, reading.processes, now, s);
      if (plan.pids.length) {
        const r = await native({ type: "trim", pids: plan.pids });
        done.pids = r && r.ok && Array.isArray(r.pids) ? r.pids.length : 0;
        if (!r || !r.ok) done.note = (r && r.error) || "trim failed";
      }
      for (const id of plan.tabs) trimmedTabs[id] = frozen[id];
      done.tabs = Object.keys(trimmedTabs).length;
    }
  }
  await chrome.storage.session.set({ trimmedTabs });
  return done;
}

async function thaw(tabId) {
  const frozen = await frozenByUs();
  if (frozen[tabId]) {
    delete frozen[tabId];
    await chrome.storage.session.set({ frozenTabs: frozen });
  }
  await setLifecycle(tabId, "active");
}

// What the popup and the right-click menu show for one tab.
async function awakeGet(tabId) {
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  if (!tab) return { ok: false, error: "that tab is gone" };
  const s = await settings();
  const host = /^https?:/.test(tab.url || "") ? hostOf(tab.url) : "";
  return {
    ok: true, host, tab: (await awakeTabs()).includes(tabId), site: !!host && tempOf({ id: -1, url: tab.url }, s) >= MAX_TEMP,
    // The site's background level in kelvin, leaving this tab's own mark aside.
    temp: host ? tempOf({ id: -1, url: tab.url }, s) : null,
    freezing: await freezeAllowed(s), frozen: (!tab.discarded && !!tab.frozen) || !!(await frozenByUs())[tabId],
  };
}

// { tabId, tab: true|false } and/or { tabId, site: true|false }
/** Every tab of the group is on the keep-awake list. */
async function groupAwake(groupId) {
  const awake = new Set(await awakeTabs());
  const ids = (await chrome.tabs.query({ groupId }).catch(() => [])).map((t) => t.id);
  return ids.length > 0 && ids.every((id) => awake.has(id));
}
async function awakeSet(msg) {
  const tab = await chrome.tabs.get(msg.tabId).catch(() => null);
  if (!tab) return { ok: false, error: "that tab is gone" };
  if (typeof msg.tab === "boolean") {
    const list = (await awakeTabs()).filter((id) => id !== tab.id);
    if (msg.tab) list.push(tab.id);
    await chrome.storage.session.set({ awakeTabs: list });
  }
  if (typeof msg.site === "boolean") {
    const host = /^https?:/.test(tab.url || "") ? hostOf(tab.url) : "";
    if (!host) return { ok: false, error: "this is not a web page" };
    const s = await settings();
    const rest = s.awakeHosts.filter((e) => !(host === e || host.endsWith("." + e)));
    const siteTemps = { ...s.siteTemps };
    delete siteTemps[host];
    await chrome.storage.local.set({ awakeHosts: msg.site ? [...rest, host] : rest, siteTemps });
  }
  // { tabId, temp: 0..273 }: the background level of this tab's site.
  if (typeof msg.temp === "number") {
    const host = /^https?:/.test(tab.url || "") ? hostOf(tab.url) : "";
    if (!host) return { ok: false, error: "this is not a web page" };
    const s = await settings();
    const temp = Math.max(0, Math.min(MAX_TEMP, Math.round(msg.temp)));
    await chrome.storage.local.set({
      siteTemps: { ...s.siteTemps, [host]: temp },
      awakeHosts: s.awakeHosts.filter((e) => !(host === e || host.endsWith("." + e))),
    });
    msg = { ...msg, site: temp >= MAX_TEMP };
  }
  const now = await awakeGet(tab.id);
  const awake = now.tab || now.site;
  mark(tab.id, awake);
  if (awake) {
    // Wake what is already frozen: this tab, and for a site every tab of it.
    const all = msg.site ? await allTabs() : [tab];
    const s = await settings();
    for (const t of all) if (t.id === tab.id || tempOf(t, s) >= MAX_TEMP) await thaw(t.id);
  }
  syncAwakeMenu(tab.id);
  return now;
}

chrome.tabs.onRemoved.addListener(async (tabId) => {
  const list = await awakeTabs();
  if (list.includes(tabId)) await chrome.storage.session.set({ awakeTabs: list.filter((id) => id !== tabId) });
});

// Sleep hidden tabs right now, ignoring the delay but keeping every other rule.
async function sleepNow(scope, windowId) {
  const s = { ...(await settings()), enabled: true, delaySec: 0 };
  let tabs = await allTabs();
  if (scope === "this-window") tabs = tabs.filter((t) => t.windowId === windowId);
  if (scope === "other-windows") {
    // A whole other window sleeps, including the tab it was showing.
    tabs = tabs.filter((t) => t.windowId !== windowId).map((t) => ({ ...t, active: false }));
  }
  return sleep(tabsToSleep(tabs, s, Date.now(), null, await keepContext(tabs)));
}

async function status() {
  const s = await settings();
  const tabs = await allTabs();
  const now = Date.now();
  const reasons = {};
  const ctx = await keepContext(tabs);
  // Counts a person sees: real pages only, so the popup, New Tab and Tabs and memory agree
  // (countsAsTab). Freezing still weighs every tab; only these totals are for showing.
  const shown = tabs.filter((t) => countsAsTab(t.url));
  for (const t of shown) {
    const r = (keepReason(t, s, now, ctx) ?? "due to sleep").replace(/hidden only .*/, "hidden, waiting");
    reasons[r] = (reasons[r] || 0) + 1;
  }
  const mb = await availableMb();
  return {
    settings: s,
    total: shown.length,
    frozen: shown.filter((t) => frozenNow.has(t.id)).length, // frozen by us now (kept in memory, no processor time)
    reasons,
    availableMb: mb === null ? null : Math.round(mb),
    delaySecNow: effectiveDelaySec(s, mb),
  };
}

// ---- Freezing on time ---------------------------------------------------------
// The once-a-minute check is the backstop. Between checks a timer runs the
// freezer when the next hidden tab is due (30 s after it was hidden, or once
// its document is in when it is still loading). Tab events re-plan it.
const domReady = new Map(); // tabId -> time its page's document was in
let checkIsTimed = false;
const frozenNow = new Set(); // tabs frozen by us, mirrored from storage for quick counting
const stoppedOnce = new Set(); // frozen-while-loading tabs the sweep has handled
chrome.webNavigation.onBeforeNavigate.addListener((d) => {
  if (d.frameId === 0) domReady.delete(d.tabId);
});
chrome.webNavigation.onDOMContentLoaded.addListener((d) => {
  if (d.frameId !== 0) return;
  domReady.set(d.tabId, Date.now());
  planFreezeSoon();
});
chrome.tabs.onRemoved.addListener((tabId) => void domReady.delete(tabId));

// Events come in bursts while tabs load: the plan is made at most once a second.
let planSoon = null;
function planFreezeSoon() {
  if (planSoon) return;
  planSoon = setTimeout(() => {
    planSoon = null;
    planFreeze();
  }, 1000);
}
let freezeTimer = null;
let freezeTimerAt = 0;
let lastTimedCheck = 0;
const FREEZE_TIMER_GAP_MS = 3000; // never more often than this
async function planFreeze() {
  if (IS_AGENT_BUILD) return; // an agent's browser freezes by its own rules (agentRest, AGENT_IDLE_SEC)
  const s = await settings();
  // Freezing has a switch of its own: with sleeping off, tabs still freeze on time.
  if (!(await freezeAllowed(s))) return;
  const tabs = await allTabs();
  const now = Date.now();
  const { firstSeen } = await chrome.storage.session.get({ firstSeen: {} });
  const due = nextFreezeDue(tabs, s, now, { frozen: await frozenByUs(), firstSeen, domReady: Object.fromEntries(domReady), siteTemps: s.siteTemps });
  if (due === null) return;
  const at = Math.max(due + 250, now + 500, lastTimedCheck + FREEZE_TIMER_GAP_MS);
  if (freezeTimer && freezeTimerAt <= at) return; // an earlier run is already planned
  clearTimeout(freezeTimer);
  freezeTimerAt = at;
  freezeTimer = setTimeout(async () => {
    freezeTimer = null;
    lastTimedCheck = Date.now();
    await check(true);
  }, at - now);
}
chrome.tabs.onActivated.addListener(() => planFreezeSoon());

// ---- Hidden tabs load a few at a time ----------------------------------------------
// Many tabs opened at once all load together and the machine peaks. A hidden
// tab that starts loading while `loadAtOnce` other hidden tabs are loading is
// put to sleep the moment its address is committed (so it keeps its address
// and title) and queued; each time a hidden tab finishes, is frozen or
// closes, the next one in the queue is loaded. Opening a waiting tab loads it
// at once, as for any sleeping tab. Not in an agent's browser.
const loadQueue = []; // tab ids, oldest first
// When each tab was created. The newest tab of a window is never held: a
// page that opens tabs with window.open shows the last one, and that tab
// can still be hidden for a moment when its address is committed. Put to
// sleep then, the browser showed an older tab instead (tester, window 2).
const createdAt = new Map();
chrome.tabs.onCreated.addListener((t) => createdAt.set(t.id, Date.now()));
function newestInWindow(tabId) {
  const mine = createdAt.get(tabId) ?? 0;
  const win = windowOf.get(tabId);
  for (const [other, w] of windowOf) if (other !== tabId && w === win && (createdAt.get(other) ?? 0) > mine) return false;
  return true;
}
const letGo = new Set(); // tabs loaded from the queue: not held again
const queueLog = []; // for the test: tabs that left the queue without being loaded by it
globalThis.gambliumQueue = () => ({ waiting: [...loadQueue], letGo: [...letGo], dropped: queueLog.slice(-60) });
// Kept in session storage too: a worker that restarts picks the queue up again.
const saveQueue = () => chrome.storage.session.set({ loadQueue: [...loadQueue] }).catch(() => {});
chrome.storage.session.get({ loadQueue: [] }).then(({ loadQueue: saved }) => {
  for (const id of saved) if (!loadQueue.includes(id)) loadQueue.push(id);
  if (saved.length) keepReleasing();
});
// Which tabs are loading, and which tab each window shows, kept from events.
// Asking the browser instead (tabs.query with a status filter) did not
// answer for seconds while 15 heavy pages loaded, so the queue decided too
// late or never (backend, window.open of 15 sites).
const loadingNow = new Set();
const shownIn = new Map(); // windowId -> tabId in front
const windowOf = new Map(); // tabId -> windowId
chrome.webNavigation.onBeforeNavigate.addListener((d) => void (d.frameId === 0 && loadingNow.add(d.tabId)));
for (const ev of [chrome.webNavigation.onCompleted, chrome.webNavigation.onErrorOccurred]) {
  ev.addListener((d) => {
    if (d.frameId !== 0) return;
    loadingNow.delete(d.tabId);
    if (loadQueue.length) loadNext();
  });
}
chrome.tabs.onActivated.addListener(({ tabId, windowId }) => {
  shownIn.set(windowId, tabId);
  windowOf.set(tabId, windowId);
});
chrome.tabs.onCreated.addListener((t) => windowOf.set(t.id, t.windowId));
chrome.tabs.onAttached.addListener((id, info) => windowOf.set(id, info.newWindowId));
chrome.tabs.onRemoved.addListener((id) => {
  loadingNow.delete(id);
  windowOf.delete(id);
});
// One id per tab for its whole life, for agents (agent.js): the ids a tab
// had before the browser renumbered it, and the last address of each tab
// (by its first id), so a sleeping tab wakes where the agent left it.
// Writes are chained in event order, and a command waits for them, so one
// sent right after a discard already sees the new id.
let idWrite = Promise.resolve();
const idChain = (f) => (idWrite = idWrite.then(f).catch(() => {}));
async function tabIdMaps() {
  await idWrite;
  return (await chrome.storage.session.get({ tabIdMaps: emptyIdMaps() })).tabIdMaps;
}
async function tabLastUrl(id) {
  const maps = await tabIdMaps();
  const { tabLastUrl: urls } = await chrome.storage.session.get({ tabLastUrl: {} });
  return urls[firstId(maps, id)] || null;
}
chrome.tabs.onUpdated.addListener((tabId, change, tab) => {
  if (!change.url || tab.discarded || tab.incognito || !/^https?:/.test(change.url)) return;
  if (!IS_AGENT_BUILD && !bridgePort) return; // only agents read it (ids across restarts)
  idChain(async () => {
    const maps = (await chrome.storage.session.get({ tabIdMaps: emptyIdMaps() })).tabIdMaps;
    const { tabLastUrl: urls } = await chrome.storage.session.get({ tabLastUrl: {} });
    urls[firstId(maps, tabId)] = change.url;
    const keys = Object.keys(urls);
    for (const k of keys.slice(0, Math.max(0, keys.length - 4000))) delete urls[k];
    await chrome.storage.session.set({ tabLastUrl: urls });
  });
});
chrome.tabs.onReplaced.addListener((added, removed) => {
  idChain(async () => {
    const maps = (await chrome.storage.session.get({ tabIdMaps: emptyIdMaps() })).tabIdMaps;
    await chrome.storage.session.set({ tabIdMaps: noteReplaced(maps, added, removed) });
  });
  // A GIF recording follows the tab across a discard (its id changes), so it does not silently stop.
  recordingTabReplaced(added, removed).catch(() => {});
  windowOf.set(added, windowOf.get(removed));
  windowOf.delete(removed);
  loadingNow.delete(removed);
});
allTabs().then((tabs) => {
  for (const t of tabs) {
    windowOf.set(t.id, t.windowId);
    if (t.active) shownIn.set(t.windowId, t.id);
    if (t.status === "loading" && !t.discarded) loadingNow.add(t.id);
  }
});
const isShown = (tabId) => shownIn.get(windowOf.get(tabId)) === tabId;
function hiddenLoading(except) {
  let n = 0;
  for (const id of loadingNow) if (id !== except && !isShown(id) && !loadQueue.includes(id) && !frozenNow.has(id)) n++;
  return n;
}
chrome.webNavigation.onCommitted.addListener(async (d) => {
  if (d.frameId !== 0 || IS_AGENT_BUILD || letGo.has(d.tabId) || loadQueue.includes(d.tabId)) return;
  await browserStart;
  if (restoring() && !isShown(d.tabId) && !(await automationActive())) {
    // A tab the browser brings back at its start: asleep until opened, never loaded in turn.
    await new Promise((r) => setTimeout(r, 300));
    const t = await chrome.tabs.get(d.tabId).catch(() => null);
    if (t && restoredToSleep(t, await settings(), browserStartAt, { awakeTabs: await awakeTabs() })) {
      sleepWithTitle(t).catch(() => {});
      return;
    }
    // A tab of this run (opened by the person): the usual rules below.
  }
  if (isShown(d.tabId) || newestInWindow(d.tabId)) return;
  const s = await settings();
  const busy = hiddenLoading(d.tabId);
  if (busy < (Number(s.loadAtOnce) || 0) && Number(s.loadAtOnce) > 0) return;
  // Still hidden a moment later? A tab about to be shown is not held.
  await new Promise((r) => setTimeout(r, 300));
  if (isShown(d.tabId) || newestInWindow(d.tabId)) return;
  const tab = await chrome.tabs.get(d.tabId).catch(() => null);
  if (!tab || !holdForLoading(tab, s, hiddenLoading(d.tabId))) return;
  // A tab another program opened in the background is its own: not held (its id would change).
  if (await automationActive()) return;
  try {
    // A tab that is put to sleep can come back under a new id.
    const slept = await discardTab(d.tabId);
    const id = slept && typeof slept.id === "number" ? slept.id : d.tabId;
    loadingNow.delete(d.tabId);
    loadQueue.push(id);
    saveQueue();
    keepReleasing();
  } catch {
    // shown or closed meanwhile
  }
});


// While tabs wait, the queue is looked at every 2 s as well: a tab that
// finished before the others were queued leaves no event behind.
let releaser = null;
function keepReleasing() {
  if (releaser) return;
  releaser = setInterval(() => {
    if (!loadQueue.length) return void (clearInterval(releaser), (releaser = null));
    loadNext();
  }, 2000);
}
let releasing = false;
async function loadNext() {
  if (releasing) return;
  releasing = true;
  try {
    await releaseFromQueue();
  } finally {
    releasing = false;
  }
}
async function releaseFromQueue() {
  if (!loadQueue.length) return;
  const s = await settings();
  const most = Number(s.loadAtOnce) || 0;
  while (loadQueue.length && (most <= 0 || hiddenLoading(null) < most)) {
    const id = loadQueue.shift();
    saveQueue();
    const t = await chrome.tabs.get(id).catch(() => null);
    if (!t || !t.discarded) {
      queueLog.push({ id, gone: !t });
      continue; // closed, or opened by the user (it loaded by itself)
    }
    letGo.add(id);
    await chrome.tabs.reload(id).catch(() => {});
  }
}
// ---- Restored tabs stay asleep (owner, Nov 16 2026: 17 tabs came back awake, 2 GB, 400% CPU) --
// A browser that starts brings its tabs back; every hidden one is put to sleep (keeping its address
// and title) and is NOT loaded in turn: it loads when it is opened. The tab in front of each
// window, tabs playing sound, and sites set never to sleep (273 K) are left. Looked at a few times
// in the first seconds, as the browser brings tabs back one by one.
async function sleepRestored() {
  if (IS_AGENT_BUILD || (await automationActive())) return;
  const s = await settings();
  const tabs = await chrome.tabs.query({}).catch(() => []);
  const ctx = { awakeTabs: await awakeTabs() };
  for (const t of tabs) {
    // A restored tab leaves the load queue first: a queued tab would be loaded in turn (asleep or
    // not). A tab of this run keeps its place.
    const ofThisRun = Number.isFinite(t.lastAccessed) && t.lastAccessed >= browserStartAt;
    const i = loadQueue.indexOf(t.id);
    if (i >= 0 && !t.active && !ofThisRun) loadQueue.splice(i, 1), saveQueue();
    if (!restoredToSleep(t, s, browserStartAt, ctx)) continue;
    if (await inCall(t.id)) continue;
    sleepWithTitle(t).catch(() => {});
  }
}
// A restored tab that already began to load has no title yet, only its address, and asleep it would
// keep that: its title is waited for, at most 3 s, and then it is looked at once more.
const awaitingTitle = new Set();
const titleAsked = new Set();
async function sleepWithTitle(tab) {
  if (awaitingTitle.has(tab.id)) return;
  awaitingTitle.add(tab.id);
  try {
    let t = tab;
    for (let i = 0; i < 12 && untitled(t); i++) {
      await new Promise((r) => setTimeout(r, 250));
      t = await chrome.tabs.get(tab.id);
    }
    // Not begun at all, and the browser does not come back to it: loaded once for its title, and
    // onCommitted brings it back here.
    if (untitled(t) && t.status === "unloaded" && !t.discarded && !titleAsked.has(t.id)) {
      titleAsked.add(t.id);
      return void (await chrome.tabs.reload(t.id));
    }
    if (t !== tab && !restoredToSleep(t, await settings(), browserStartAt, { awakeTabs: await awakeTabs() })) return;
    await discardTab(t.id);
  } finally {
    awaitingTitle.delete(tab.id);
  }
}
// A browser start, known by its session storage being empty (onStartup does not reach every
// profile): the moment is kept for the browser's whole run.
let browserStartAt = 0;
const browserStart = chrome.storage.session.get({ browserStartAt: 0 }).then(async ({ browserStartAt: at }) => {
  browserStartAt = at || Date.now();
  if (!at) {
    await chrome.storage.session.set({ browserStartAt }).catch(() => {});
    for (const ms of [0, 1500, 4000, 8000, 15000, 30000]) setTimeout(() => void sleepRestored().catch(() => {}), ms);
  }
}).catch(() => {});
/** In the first 2 minutes of a browser run: tabs the browser brings back, not new ones of the person's. */
const restoring = () => browserStartAt && Date.now() - browserStartAt < 120000;

chrome.tabs.onUpdated.addListener((id, change, tab) => {
  if (change.status !== "complete" || tab.active) return; // the tab in front costs nothing here
  letGo.delete(id);
  if (loadQueue.length) loadNext();
});
chrome.tabs.onRemoved.addListener((id) => {
  letGo.delete(id);
  createdAt.delete(id);
  stoppedOnce.delete(id);
  const i = loadQueue.indexOf(id);
  if (i >= 0) loadQueue.splice(i, 1), saveQueue();
  loadNext();
});
// Opened by the user while waiting: it loads by itself; it leaves the queue.
chrome.tabs.onActivated.addListener(({ tabId }) => {
  const i = loadQueue.indexOf(tabId);
  if (i >= 0) loadQueue.splice(i, 1), saveQueue();
});
chrome.tabs.onCreated.addListener(() => planFreezeSoon());
// Only hidden tabs matter here. A page in front that loads frames all the
// time (Speedometer runs its tests in an iframe) flips its own status many
// times a second; it must cost the extension nothing.
chrome.tabs.onUpdated.addListener((_id, change, tab) => {
  if (change.status && !tab.active) planFreezeSoon();
});

function arm() {
  // 30 s is the shortest period Chromium allows for an extension alarm.
  chrome.alarms.create(ALARM, { periodInMinutes: 1 });
}

chrome.runtime.onInstalled.addListener(() => {
  arm();
  createMenus();
});
chrome.runtime.onStartup.addListener(arm);
// Install and start events do not reach every start (owner, Nov 24 2026: an install's reload lost
// what they set up). So at every worker start: the timer is made if it is missing, and the
// right-click items once per browser run or extension load (session storage is empty then).
chrome.alarms.get(ALARM).then((a) => { if (!a) arm(); }).catch(() => arm());
chrome.storage.session.get({ menusMade: false }).then(({ menusMade }) => {
  if (menusMade) return;
  createMenus();
  return chrome.storage.session.set({ menusMade: true });
}).catch(() => {});
chrome.alarms.onAlarm.addListener((a) => {
  if (a.name !== ALARM) return;
  check();
  updateOnStart().catch(() => {}); // only if the start's own ask did not get through
  enforceGroupLimits().catch(() => {});
  bridgeEnsure(); // reconnect if the helper went away
  vpnKeep().catch(() => {});
});

// ---- Downloads -------------------------------------------------------------
// Brave's own downloader does the transfer. We add routing rules and give the
// UI a list and controls.

// Every download goes to our own downloader (owner, Nov 14 2026), taken here, while Brave is
// still asking for the file's name: Brave adds a download to its bubble and its list only once
// the name is settled, so a download cancelled now was never shown anywhere. Our card shows it
// instead. Only what we cannot fetch stays with Brave (blob: and data: addresses, or ours
// failing at once, see GIVE_BACK_AFTER_MS).
chrome.downloads.onDeterminingFilename.addListener((item, suggest) => {
  (async () => {
    const stored = await chrome.storage.local.get({ ...DOWNLOAD_DEFAULTS, ...OWN_DEFAULTS });
    const routed = routedFilename(item, { ...DOWNLOAD_DEFAULTS, ...stored });
    const own = { ...OWN_DEFAULTS, ...stored };
    let taken = false;
    if (!stayReason(item, own, chrome.runtime.id) && !isTorrent(item.finalUrl || item.url)) {
      taken = await takeOver(item, routed).catch(() => false);
    }
    if (taken) return suggest();
    if (routed) suggest({ filename: routed, conflictAction: "uniquify" });
    else suggest();
  })();
  return true; // suggest() is called later
});

// If ours cannot fetch it (a one-time link, a POST form, a login we do not have) within this
// long, the download is given back to Brave, which then shows it as usual.
const GIVE_BACK_AFTER_MS = 6000;

/** The cookies the browser would send to `url`, from the cookie store of the window it came
 *  from (a private window has its own). */
async function cookieHeader(url, storeId) {
  try {
    const cookies = await chrome.cookies.getAll(storeId ? { url, storeId } : { url });
    // The soonest moment any of them runs out (session cookies carry none).
    const ends = cookies.map((c) => c.expirationDate).filter((t) => t > 0);
    return { header: cookies.map((c) => c.name + "=" + c.value).join("; "), expires: ends.length ? Math.floor(Math.min(...ends)) : null };
  } catch {
    return { header: "", expires: null };
  }
}

/** Login cookies for every host on the way (the link's and the file's), each kept for its own
 *  host: the downloader follows the redirects itself and gives each host only its own. */
async function loginsFor(urls, incognito) {
  const storeId = incognito ? (await chrome.cookies.getAllCookieStores().catch(() => [])).find((s) => s.id !== "0")?.id : undefined;
  const map = {};
  let expires = null;
  for (const u of new Set(urls.filter(Boolean))) {
    let host = "";
    try { host = new URL(u).hostname.toLowerCase(); } catch { continue; }
    if (map[host] !== undefined) continue;
    const c = await cookieHeader(u, storeId);
    if (!c.header) continue;
    map[host] = c.header;
    if (c.expires) expires = expires ? Math.min(expires, c.expires) : c.expires;
  }
  return { cookie: Object.keys(map).length ? JSON.stringify(map) : "", expires };
}

let noteWrites = Promise.resolve();

// ---- Peek: Shift+click previews a link in a floating window (content/peek.js) ------------
const PEEK_SCRIPT = "gamblium-peek";
async function peekRegister() {
  const { peekOn = true } = await chrome.storage.local.get({ peekOn: true });
  const have = await chrome.scripting.getRegisteredContentScripts({ ids: [PEEK_SCRIPT] }).catch(() => []);
  if (peekOn && !have.length) {
    await chrome.scripting.registerContentScripts([{ id: PEEK_SCRIPT, js: ["content/peek.js"], matches: ["http://*/*", "https://*/*"], runAt: "document_start", allFrames: true, persistAcrossSessions: true }]).catch(() => {});
  } else if (peekOn && have.length && !have[0].allFrames) {
    // Registered by an earlier version for top frames only; the card's own frame needs it too (Esc).
    await chrome.scripting.updateContentScripts([{ id: PEEK_SCRIPT, allFrames: true }]).catch(() => {});
  } else if (!peekOn && have.length) {
    await chrome.scripting.unregisterContentScripts({ ids: [PEEK_SCRIPT] }).catch(() => {});
  }
}
chrome.runtime.onInstalled.addListener(() => peekRegister());
// The right-click menu and the slept video's place (content/menu.js, content/resume.js) are in the
// manifest: registered at run time they were lost when the extension was reloaded by an install
// (owner, Nov 24 2026). An older build's registrations are taken out, or they would run twice
// (both scripts also guard against that).
chrome.scripting.unregisterContentScripts({ ids: ["own-menu", "gamblium-resume"] }).catch(() => {});
// Console messages of the tabs an agent watches (`console`): the hook again at each navigation.
consoleWatch();
// The scripts that stay optional are put right every time the worker starts, not only on an
// install or a browser start: a reload between the two left them out.
peekRegister().catch(() => {});
chrome.runtime.onStartup.addListener(() => peekRegister());
chrome.storage.onChanged.addListener((c, area) => {
  if (area === "local" && c.peekOn) peekRegister();
});

// Peek's card is a frame in the page (content/peek.js). While one is open in a tab, a session
// rule for that tab only takes away the headers that forbid framing, for its frames.
async function peekFrame(sender) {
  const tabId = sender?.tab?.id;
  if (tabId == null) return { ok: false };
  await chrome.declarativeNetRequest.updateSessionRules({
    removeRuleIds: [tabId],
    addRules: [{
      id: tabId, priority: 5,
      action: { type: "modifyHeaders", responseHeaders: [{ header: "x-frame-options", operation: "remove" }, { header: "content-security-policy", operation: "remove" }] },
      condition: { tabIds: [tabId], resourceTypes: ["sub_frame"] },
    }],
  }).catch(() => {});
  return { ok: true };
}
async function peekDone(sender) {
  const tabId = sender?.tab?.id;
  if (tabId != null) await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: [tabId] }).catch(() => {});
  return { ok: true };
}
async function peekOpenTab(url, active, sender) {
  if (!/^https?:\/\//i.test(url)) return { ok: false };
  const t = sender?.tab;
  await chrome.tabs.create({ url, active: active !== false, ...(t ? { windowId: t.windowId, index: t.index + 1, openerTabId: t.id } : {}) });
  return { ok: true };
}
chrome.tabs.onRemoved.addListener((tabId) => void chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: [tabId] }).catch(() => {}));

// ---- Video pops out when its tab is left (owner, Nov 14 2026: "video pop out or PIP") ----
// Chromium's own automatic picture-in-picture needs a site permission and a tab switch it
// counts as the person's; ours asks the playing video of the tab just left to go
// picture-in-picture through a debugger attached for that one command (a user gesture, as
// freezing does; only where the launcher made the debugger silent). Coming back to the tab
// closes the little window. Settings > Tabs: popOutVideo.
// The tab each window showed last lives in session storage: the worker sleeps between tab
// switches, and a map in memory came back empty (owner, Nov 14 2026: no pop-out seen).
// Tabs whose video is in our pop-out window (review 10, H7): never frozen or put to sleep while it
// is open, paused or muted too. A tab whose window has gone (closed with its X) leaves the list.
async function pipTabs(tabs) {
  const { pipOut = [] } = await chrome.storage.session.get({ pipOut: [] }).catch(() => ({ pipOut: [] }));
  if (!pipOut.length) return [];
  const still = [];
  for (const id of pipOut) {
    if (!tabs.some((t) => t.id === id)) continue;
    // At most a second: a page that never answers must not hold up every freeze.
    const asked = chrome.scripting.executeScript({ target: { tabId: id }, world: "MAIN", func: () => !!(document.pictureInPictureElement || (window.documentPictureInPicture && window.documentPictureInPicture.window)) }).catch(() => [null]);
    const [r] = await Promise.race([asked, new Promise((ok) => setTimeout(() => ok([null]), 1000))]);
    // A tab that cannot answer is kept: better awake than its video lost.
    if (!r || r.result !== false) still.push(id);
  }
  if (still.length !== pipOut.length) await chrome.storage.session.set({ pipOut: still }).catch(() => {});
  return still;
}
// ---- Calls and screen sharing (content/media-watch.js, content/media-mark.js) -------
// A frame with a live camera, microphone, screen share or call connection says so; its tab is
// never frozen or put to sleep while any of its frames does. Kept in session storage (the worker
// comes and goes): { tabId: [frameIds] }.
let callWrites = Promise.resolve();
function callMark(tabId, frameId, live) {
  callWrites = callWrites.then(async () => {
    const { callTabs = {} } = await chrome.storage.session.get({ callTabs: {} }).catch(() => ({ callTabs: {} }));
    const had = new Set(callTabs[tabId] || []);
    // Every page and frame that loads passes here; nearly none has a call to forget.
    if (!live && (frameId === null ? !had.size : !had.has(frameId))) return;
    if (live) had.add(frameId);
    else if (frameId === null) had.clear();
    else had.delete(frameId);
    if (had.size) callTabs[tabId] = [...had];
    else delete callTabs[tabId];
    await chrome.storage.session.set({ callTabs }).catch(() => {});
    // Joined while hidden and already frozen: woken at once.
    if (live && (await frozenByUs())[tabId]) await thaw(tabId).catch(() => {});
  }).catch(() => {});
  return callWrites;
}
async function callTabIds() {
  const { callTabs = {} } = await chrome.storage.session.get({ callTabs: {} }).catch(() => ({ callTabs: {} }));
  return new Set(Object.keys(callTabs).map(Number));
}
const inCall = async (tabId) => (await callTabIds()).has(tabId);
async function callTabsNow(tabs) {
  const { callTabs = {} } = await chrome.storage.session.get({ callTabs: {} }).catch(() => ({ callTabs: {} }));
  return Object.keys(callTabs).map(Number).filter((id) => tabs.some((t) => t.id === id));
}
chrome.runtime.onMessage.addListener((msg, sender) => {
  if (msg?.type !== "media-live" || !sender.tab) return;
  void callMark(sender.tab.id, sender.frameId ?? 0, !!msg.live);
});
// A frame that goes to another page, or a closed tab, takes its mark with it.
chrome.webNavigation.onCommitted.addListener((d) => { void callMark(d.tabId, d.frameId === 0 ? null : d.frameId, false); });
chrome.tabs.onRemoved.addListener((tabId) => { void callMark(tabId, null, false); });

// Tabs whose video is out of the tab: our pop-out window, or the floating lyrics window, which
// plays from the tab, paused too (owner, Nov 23 2026: a paused song under the lyrics was put to
// sleep and came back at 0:00). Neither is frozen or put to sleep.
async function videoOutTabs(tabs) {
  const out = await pipTabs(tabs);
  if (lyricsNow && tabs.some((t) => t.id === lyricsNow.tabId) && !out.includes(lyricsNow.tabId)) out.push(lyricsNow.tabId);
  return out;
}
async function pipOutSet(tabId, out) {
  const { pipOut = [] } = await chrome.storage.session.get({ pipOut: [] }).catch(() => ({ pipOut: [] }));
  const next = out ? [...new Set([...pipOut, tabId])] : pipOut.filter((id) => id !== tabId);
  if (next.length !== pipOut.length) await chrome.storage.session.set({ pipOut: next }).catch(() => {});
}
chrome.tabs.onRemoved.addListener((tabId) => void pipOutSet(tabId, false));
chrome.tabs.onActivated.addListener(async ({ tabId, windowId }) => {
  const key = "lastTab:" + windowId;
  const prev = (await chrome.storage.session.get(key))[key];
  await chrome.storage.session.set({ [key]: tabId });
  const { popOutVideo = true, launchFreeze = null } = await chrome.storage.local.get({ popOutVideo: true, launchFreeze: null });
  if (!popOutVideo) return;
  // Back to a tab whose video is out: in again.
  // In the page's own world: Gamblium's pop-out window lives there (pipwin.js).
  // Only in a tab whose video we popped out (review 10, H21: no script in every page's world).
  const { pipOut = [] } = await chrome.storage.session.get({ pipOut: [] }).catch(() => ({ pipOut: [] }));
  if (pipOut.includes(tabId)) {
    chrome.scripting.executeScript({ target: { tabId }, world: "MAIN", func: pipCloseMain }).catch(() => {});
    void pipOutSet(tabId, false);
  }
  // Back to the tab whose lyrics float: they go, as the pop-out window does; lyrics asked for
  // on demand stay until closed or asked again.
  if (lyricsNow && lyricsNow.tabId === tabId && !lyricsNow.kept) stopLyrics();
  if (!prev || prev === tabId || launchFreeze !== true || !chrome.debugger) return;
  const p = await chrome.tabs.get(prev).catch(() => null);
  if (!p || p.windowId !== windowId) return;
  // A video playing, with sound or without: a muted player (or volume at 0) left the tab silent and
  // nothing popped out (owner, Nov 23 2026: a friend saw no pop-out on 1.1.0).
  if (!p.audible && !(await videoPlaying(prev))) return;
  // Lyrics-only mode (chosen from the pop-out's Lyrics button, kept until Video is chosen).
  const { popOutMode = "video" } = await chrome.storage.local.get({ popOutMode: "video" });
  if (popOutMode === "lyrics") {
    await startLyrics(prev);
    return;
  }
  await popOutVideoOf(prev);
});

// On demand (owner, Nov 23 2026: a friend on 1.1.0 found no way to start Gamblium's pop-out; it
// only came by itself when leaving a tab with sound playing): Alt+P on the page, "Pop out video" in
// the Gamblium menu, the command bar and the right-click menu. Out, or back in when already out.
async function popOutToggle(tabId) {
  if (typeof tabId !== "number") {
    const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    tabId = t && t.id;
  }
  if (typeof tabId !== "number") return { ok: false, error: "no tab" };
  // Out only if its window is really open (pipTabs asks the page): one closed with its own button,
  // or by Alt+P in it, is not out any more.
  const out = await pipTabs(await chrome.tabs.query({}));
  if (out.includes(tabId)) {
    await chrome.scripting.executeScript({ target: { tabId }, world: "MAIN", func: pipCloseMain }).catch(() => {});
    await pipOutSet(tabId, false);
    return { ok: true, out: false };
  }
  const { launchFreeze = null } = await chrome.storage.local.get({ launchFreeze: null });
  if (launchFreeze !== true || !chrome.debugger) return { ok: false, error: "Start Gamblium from its own icon to pop videos out." };
  if (lyricsNow && lyricsNow.tabId === tabId) stopLyrics();
  await chrome.storage.local.set({ popOutMode: "video" });
  return (await popOutVideoOf(tabId)) ? { ok: true, out: true } : { ok: false, error: "No video to pop out in this tab." };
}

/** Is a video playing in this tab (sound or not)? Asked for at most half a second. */
async function videoPlaying(tabId) {
  const asked = chrome.scripting.executeScript({ target: { tabId }, func: () => [...document.querySelectorAll('video')].some((v) => !v.paused && !v.ended && v.readyState > 2) }).catch(() => [null]);
  const [r] = await Promise.race([asked, new Promise((ok) => setTimeout(() => ok([null]), 500))]);
  return !!(r && r.result === true);
}

/** Gamblium's own pop-out window for this tab's playing video (pipwin.js). */
async function popOutVideoOf(tabId) {
  const target = { tabId };
  let ok = false;
  try {
    await chrome.debugger.attach(target, "1.3");
    const r = await chrome.debugger.sendCommand(target, "Runtime.evaluate", {
      userGesture: true,
      awaitPromise: true,
      returnByValue: true,
      // Gamblium's own pop-out window: background (sound only), captions and lyrics buttons (pipwin.js).
      expression: `(${pipMain.toString()})()`,
    });
    ok = !!(r && r.result && r.result.value === true);
    if (ok) await pipOutSet(tabId, true);
  } catch { /* a tab we may not attach to (a browser page, another debugger) */ }
  finally {
    await chrome.debugger.detach(target).catch(() => {});
  }
  // The pop-out's Lyrics button tells us through a page event (heard only in this tab).
  if (ok) {
    chrome.scripting.executeScript({
      target: { tabId }, world: "ISOLATED",
      func: () => {
        if (window.__gambliumLyricsButton) return;
        window.__gambliumLyricsButton = true;
        document.addEventListener("gamblium-lyrics", () => {
          window.__gambliumLyricsButton = false;
          chrome.runtime.sendMessage({ type: "lyrics-from-pip" }).catch(() => {});
        }, { once: true });
      },
    }).catch(() => {});
  }
  return ok;
}

// ---- Floating lyrics (issue #242) --------------------------------------------------
// One long-lived connection to the helper while the lyrics float: the helper starts
// gamblium-lyrics.exe and passes our messages to it, and its buttons (Video, Tab, Close) back.
// The connection ending closes the window. The playing tab reports its song and position
// (lyrics.js, lyricsWatch); on YouTube the video's own timed captions are the lyrics when it has
// any, else the lyrics window looks the song up on LRCLIB.
let lyricsNow = null; // { tabId, port, title, kept }

// `kept`: asked for on demand (Alt+L, the popup, the right-click menu, the command bar, the button on
// YouTube's player), so they stay while you watch the tab too (Fable's review, Dec 18 2026: the only
// way in was play, leave the tab, wait for the pop-out, then its Lyrics button).
async function startLyrics(tabId, { kept = false } = {}) {
  if (lyricsNow && lyricsNow.tabId !== tabId) stopLyrics();
  if (lyricsNow && kept) lyricsNow.kept = true;
  // The words are looked up the way the browser goes out; with a proxy they cannot follow, not at all.
  const route = lyricsNow ? null : await withBrowserRoute({ type: "media-info", url: "https://lrclib.net/", private: false }).catch(() => ({ error: true }));
  if (route?.error) return false;
  if (!lyricsNow) {
    let port;
    try { port = chrome.runtime.connectNative(NATIVE_HOST); } catch { return false; }
    lyricsNow = { tabId, port, title: null, kept };
    port.onMessage.addListener((m) => void onLyricsMessage(m));
    port.onDisconnect.addListener(() => {
      if (lyricsNow && lyricsNow.port === port) {
        unwatchLyrics(lyricsNow.tabId);
        lyricsNow = null;
      }
    });
    port.postMessage({ type: "lyrics-start", ...(route?.request?.proxy ? { proxy: route.request.proxy } : {}) });
  }
  await chrome.scripting.executeScript({ target: { tabId }, world: "ISOLATED", func: lyricsWatch }).catch(() => {});
  return true;
}

// ---- Split view (Dec 18 2026) ----------------------------------------------------------
// Two tabs side by side in one window: the browser's own split view (Chromium's tabs.createSplit),
// from the right-click menu and the command bar.
async function splitWith(tab, url) {
  if (!chrome.tabs.createSplit) return { ok: false, error: "This browser has no split view." };
  if (typeof tab.splitViewId === "number" && tab.splitViewId >= 0) await chrome.tabs.unsplit(tab.splitViewId).catch(() => {});
  let other;
  if (url) {
    if (!/^https?:\/\//i.test(url)) return { ok: false, error: "Only web addresses open in split view." };
    other = await chrome.tabs.create({ url, windowId: tab.windowId, index: tab.index + 1, active: false });
  } else {
    // The tab used before this one in the same window.
    const tabs = (await chrome.tabs.query({ windowId: tab.windowId })).filter((t) => t.id !== tab.id && !t.pinned);
    other = tabs.sort((a, b) => (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0))[0];
    if (!other) return { ok: false, error: "No other tab in this window to split with." };
  }
  try {
    const id = await chrome.tabs.createSplit([tab.id, other.id]);
    return { ok: true, splitViewId: id };
  } catch (e) {
    return { ok: false, error: String(e?.message || e) };
  }
}
async function unsplitTab(tab) {
  if (!(typeof tab.splitViewId === "number" && tab.splitViewId >= 0)) return { ok: true, split: false };
  await chrome.tabs.unsplit(tab.splitViewId).catch(() => {});
  return { ok: true, split: false };
}
async function frontTab(windowId) {
  const [t] = await chrome.tabs.query(windowId ? { active: true, windowId } : { active: true, lastFocusedWindow: true });
  return t;
}

// ---- Page watcher (owner, Dec 18 2026) ----------------------------------------------------
// "Tell me when this page, or this part of it, changes." Each watch is fetched on its own interval
// with this profile's cookies (so pages behind a login work), read in an offscreen document that
// never runs the page's scripts, and compared as text. A change: a Windows notification, and the
// Watching page shows what changed. Checked by a 5-minute alarm, at most 3 at a time.
// ---- Copy text from a picture or video frame (crates/gamblium/src/ocr.rs) -----------------
// What is on screen in `rect` (CSS pixels of the tab's viewport), taken by the page's own
// renderer through a debugger attached for one command (as the freezer and screenshots do):
// captureVisibleTab needs activeTab or <all_urls>, which our in-page menu never grants, and
// drawing a picture from another site into a canvas would be refused.
async function ocrRegion(tabId, rect) {
  const w = Math.round(rect.w), h = Math.round(rect.h);
  if (!(w >= 8 && h >= 8)) return { ok: false, error: "That picture is too small to read." };
  const [{ result: at } = {}] = await chrome.scripting.executeScript({ target: { tabId }, func: () => [scrollX, scrollY, devicePixelRatio] }).catch(() => []);
  if (!at) return { ok: false, error: "This page cannot be read." };
  const [sx, sy, dpr] = at;
  let data;
  try {
    data = await withDebugger(tabId, (send) => send("Page.captureScreenshot", {
      format: "png", fromSurface: true,
      clip: { x: rect.x + sx, y: rect.y + sy, width: w, height: h, scale: Math.max(1, dpr || 1) },
    }).then((r) => r.data));
  } catch (e) {
    return { ok: false, error: "Could not take the picture: " + (e?.message || e) };
  }
  const r = await native({ type: "ocr", png: data });
  if (r?.ok === false || r?.error) return { ok: false, error: r.error || "Text recognition failed." };
  return { ok: true, text: r.text || "", language: r.language || "" };
}

// The picture's own file, at full size (owner, Dec 18 2026: right-click a picture, or open it
// large, and extract its text). Fetched by the worker with the page's cookies; any format the
// browser can show (WebP, AVIF, GIF...) is re-drawn as PNG for Windows, at most 4000 px a side.
async function ocrImage(url, { credentials = "include" } = {}) {
  if (!/^(https?|data|blob):/i.test(String(url || ""))) return { ok: false, error: "Not a picture address." };
  let blob;
  try {
    const r = await fetch(url, { credentials });
    if (!r.ok) return { ok: false, error: `The site refused the picture (${r.status}).` };
    blob = await r.blob();
  } catch (e) {
    return { ok: false, error: "Could not fetch the picture: " + (e?.message || e) };
  }
  let bmp;
  // SVG drawings cannot be decoded in the worker: the caller falls back to what is on screen.
  try { bmp = await createImageBitmap(blob); } catch { return { ok: false, useScreen: true, error: "That picture can only be read from the screen." }; }
  const k = Math.min(1, 4000 / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * k)), h = Math.max(1, Math.round(bmp.height * k));
  const canvas = new OffscreenCanvas(w, h);
  const g = canvas.getContext("2d");
  g.fillStyle = "#fff"; // transparent pictures: text on white, as they are usually shown
  g.fillRect(0, 0, w, h);
  g.drawImage(bmp, 0, 0, w, h);
  const png = new Uint8Array(await (await canvas.convertToBlob({ type: "image/png" })).arrayBuffer());
  let bin = "";
  for (let i = 0; i < png.length; i += 0x8000) bin += String.fromCharCode(...png.subarray(i, i + 0x8000));
  const res = await native({ type: "ocr", png: btoa(bin) });
  if (res?.ok === false || res?.error) return { ok: false, error: res.error || "Text recognition failed." };
  return { ok: true, text: res.text || "", language: res.language || "", width: bmp.width, height: bmp.height };
}

// ---- Media saver (crates/gamblium/src/media.rs) ------------------------------------------
// Sites whose sign-in the person allowed for every save ("always"); asked once per site.
const mediaAlways = async () => (await chrome.storage.local.get({ mediaLogins: {} })).mediaLogins || {};
// From the window's own cookies: a private window has a store of its own, and must neither use nor
// show the sign-in of the normal one.
async function cookieStoreOf(incognito) {
  if (!incognito) return {};
  const store = (await chrome.cookies.getAllCookieStores().catch(() => [])).find((s) => s.id !== "0");
  return store ? { storeId: store.id } : null;
}
async function mediaCookies(url, incognito = false) {
  const site = mediaSite(url);
  const store = await cookieStoreOf(incognito);
  return site && store ? (await chrome.cookies.getAll({ domain: site, ...store }).catch(() => [])) : [];
}
// What the sheet shows before asking: whether the person is signed in to the site, and whether
// they already said "always" for it.
// Tickets for the save sheet (ui/mediasave.html). The sheet must be web-accessible to sit in a
// page's frame, so a website could load it with any address; the media requests that come from
// inside a tab are honoured only with a ticket our own right-click menu got for that very tab and
// address. Requests from our own pages outside tabs (Settings) need none.
const sameHost = (a, b) => { try { return new URL(a).hostname === new URL(b).hostname; } catch { return false; } };
/** The save sheet opened in a tab from outside its page (the toolbar menu, the browser's menu). */
async function mediaSheetOpen(tabId) {
  const sent = () => chrome.tabs.sendMessage(tabId, { type: "media-sheet-open" }, { frameId: 0 }).then(() => true, (e) => !/Receiving end|Could not establish/i.test(String(e?.message || e)));
  return (await sent()) ? { ok: true } : { ok: false, error: "This page was open before Gamblium started: reload it, then try again." };
}
const mediaTickets = new Map(); // ticket -> { tabId, url, until }
function mediaTicket(sender, url) {
  if (!sender?.tab?.id || !/^https?:/.test(url) || !sameHost(url, sender.tab.url)) return { ok: false, error: "no ticket for this page" };
  const ticket = crypto.randomUUID();
  const now = Date.now();
  for (const [k, v] of mediaTickets) if (v.until < now) mediaTickets.delete(k);
  mediaTickets.set(ticket, { tabId: sender.tab.id, url, until: now + 30 * 60000 });
  chrome.storage.session.set({ mediaTickets: Object.fromEntries(mediaTickets) }).catch(() => {});
  return { ok: true, ticket };
}
// The worker may have been stopped between the menu and the sheet: tickets are read back.
const mediaTicketsLoaded = chrome.storage.session.get({ mediaTickets: {} }).then((r) => { for (const [k, v] of Object.entries(r.mediaTickets || {})) if (!mediaTickets.has(k)) mediaTickets.set(k, v); }).catch(() => {});
async function mediaAllowed(msg, sender) {
  // Our own page outside a tab (Settings in the popup) or a tab that is wholly one of our pages:
  // no ticket. Only our sheet framed inside a website's tab needs one.
  const ours = chrome.runtime.getURL("");
  if (!sender?.tab || (String(sender.tab.url || "").startsWith(ours) && String(sender.url || "").startsWith(ours))) return true;
  await mediaTicketsLoaded;
  const t = mediaTickets.get(String(msg.ticket || ""));
  return !!t && t.until > Date.now() && t.tabId === sender.tab.id && t.url === String(msg.url || "")
    && String(sender.url || "").startsWith(chrome.runtime.getURL("ui/mediasave.html"));
}

async function mediaLoginState(url, sender) {
  const site = mediaSite(url);
  const incognito = !!sender?.tab?.incognito;
  const always = !incognito && !!(await mediaAlways())[site];
  const cookies = await mediaCookies(url, incognito);
  return { ok: true, site, signedIn: hasSignIn(site, cookies), always, private: incognito };
}
// login: "once" (this save), "always" (and every later one, kept sealed by the helper), or
// absent: the site's "always" decides.
async function mediaWithLogin(msg, incognito = false) {
  const url = String(msg.url || "");
  const site = mediaSite(url);
  // In a private window: this once at most, nothing kept, and a kept sign-in is not used.
  if (incognito) {
    const req = { url, remember: false, private: true };
    if (msg.login === "once" || msg.login === "always") req.cookies = await mediaCookies(url, true);
    return req;
  }
  const always = (await mediaAlways())[site];
  const use = msg.login === "once" || msg.login === "always" || (!msg.login && always);
  if (msg.login === "always" && site) {
    const all = await mediaAlways(); all[site] = true;
    await chrome.storage.local.set({ mediaLogins: all });
  }
  const req = { url, remember: msg.login === "always" || !!always };
  if (use) req.cookies = await mediaCookies(url);
  return req;
}
// Stream capture (streams.js): the playlists each tab played, kept for the saver. Only playlist
// addresses wake the worker. A page's own new document starts a fresh list.
const pageStreams = new Map(); // tabId -> [{ url, at }]
const pageStreamsLoaded = chrome.storage.session.get({ pageStreams: {} }).then((r) => {
  for (const [k, v] of Object.entries(r.pageStreams || {})) if (!pageStreams.has(Number(k))) pageStreams.set(Number(k), v);
}).catch(() => {});
const savePageStreams = () => chrome.storage.session.set({ pageStreams: Object.fromEntries(pageStreams) }).catch(() => {});
chrome.webRequest.onBeforeRequest.addListener((d) => {
  if (d.tabId < 0) return;
  void pageStreamsLoaded.then(() => {
    const before = pageStreams.get(d.tabId);
    const after = addStream(before, d.url, Date.now());
    if (after !== before) pageStreams.set(d.tabId, after), savePageStreams();
  });
}, { urls: STREAM_PATTERNS, types: ["xmlhttprequest", "media", "other"] });
chrome.webNavigation.onCommitted.addListener((d) => {
  if (d.frameId === 0 && pageStreams.delete(d.tabId)) savePageStreams();
});
chrome.tabs.onRemoved.addListener((tabId) => {
  if (pageStreams.delete(tabId)) savePageStreams();
});
// The stream a page's save uses, once its address alone gave nothing: "<tab> <page address>".
const mediaStreamOf = new Map();
// Kept while the browser runs: the worker may stop between the sheet and the click on Save.
const mediaStreamOfLoaded = chrome.storage.session.get({ mediaStreamOf: {} }).then((r) => { for (const [k, v] of Object.entries(r.mediaStreamOf || {})) if (!mediaStreamOf.has(k)) mediaStreamOf.set(k, v); }).catch(() => {});
const saveMediaStreamOf = () => chrome.storage.session.set({ mediaStreamOf: Object.fromEntries([...mediaStreamOf].slice(-50)) }).catch(() => {});
chrome.tabs.onRemoved.addListener((tabId) => {
  let gone = false;
  for (const k of mediaStreamOf.keys()) if (k.startsWith(`${tabId} `)) gone = mediaStreamOf.delete(k) || gone;
  if (gone) saveMediaStreamOf();
});

// A request for one captured stream: the page as referer, the tab's title as the name, the
// cookies the browser itself would send to that address (only with the person's yes for the
// page's site), and never kept as an "always" sign-in.
async function streamRequest(msg, stream, tab) {
  const page = await mediaWithLogin({ ...msg, login: msg.login === "always" ? "once" : msg.login }, !!tab?.incognito);
  const req = { url: stream, referer: String(msg.url || ""), title: tab?.title || "", remember: false, private: !!tab?.incognito };
  const store = await cookieStoreOf(!!tab?.incognito);
  if (page.cookies && store) req.cookies = await chrome.cookies.getAll({ url: stream, ...store }).catch(() => []);
  return req;
}
async function mediaInfo(msg, sender) {
  const first = await native({ type: "media-info", ...(await mediaWithLogin(msg, !!sender?.tab?.incognito)) });
  const tabId = sender?.tab?.id;
  if (!first || first.ok !== false || typeof tabId !== "number" || /protected \(DRM\)/.test(first.error || "")) return first;
  await pageStreamsLoaded;
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  for (const s of streamCandidates(pageStreams.get(tabId))) {
    const r = await native({ type: "media-info", ...(await streamRequest(msg, s.url, tab)) });
    if (r && r.ok !== false) {
      mediaStreamOf.set(`${tabId} ${msg.url}`, s.url);
      await saveMediaStreamOf();
      return { ...r, fromStream: true };
    }
    // An encrypted stream: say so rather than "nothing found".
    if (/protected \(DRM\)/.test(r?.error || "")) return r;
  }
  return first;
}
async function mediaGet(msg, sender) {
  const q = msg.quality === "audio" || msg.quality === "best" ? msg.quality : Number(msg.quality) || "best";
  const tabId = sender?.tab?.id;
  const incognito = !!sender?.tab?.incognito;
  // A private window's save leaves the Downloads list once it is finished, like its other downloads.
  const kept = (r) => { if (incognito && r?.download) notePrivateJob(r.download); return r; };
  await mediaStreamOfLoaded;
  const stream = typeof tabId === "number" && mediaStreamOf.get(`${tabId} ${msg.url}`);
  if (stream) {
    const tab = await chrome.tabs.get(tabId).catch(() => null);
    return kept(await native({ type: "media-get", ...(await streamRequest(msg, stream, tab)), quality: q, lyrics: false }));
  }
  return kept(await native({ type: "media-get", ...(await mediaWithLogin(msg, incognito)), quality: q, item: Number(msg.item) || 1, lyrics: !!msg.lyrics }));
}
async function mediaForget(site) {
  const all = await mediaAlways(); delete all[site];
  await chrome.storage.local.set({ mediaLogins: all });
  return native({ type: "media-login-forget", site });
}

// ---- Record and replay (macro.js, content/recorder.js) ------------------------------------
// One recording at a time, of one tab: its steps live in storage.session so a worker restart
// does not lose them. Saved macros live in storage.local (macros: [{id, name, steps, ...}]).
const macroRec = async () => (await chrome.storage.session.get({ macroRec: null })).macroRec;
const macroList = async () => (await chrome.storage.local.get({ macros: [] })).macros || [];

async function macroInject(tabId, frameId) {
  const target = frameId === undefined ? { tabId, allFrames: true } : { tabId, frameIds: [frameId] };
  await chrome.scripting.executeScript({ target, files: ["content/recorder.js"], injectImmediately: true }).catch(() => {});
}
/** The tabs of a recording in the order they came: the first, then those opened from them. */
const macroTabs = (rec) => rec?.tabs || (rec ? [{ id: rec.tabId }] : []);
const macroBadge = (tabId, on) => {
  chrome.action.setBadgeText({ tabId, text: on ? "REC" : "" }).catch(() => {});
  if (on) chrome.action.setBadgeBackgroundColor({ tabId, color: "#c23b3b" }).catch(() => {});
};

async function macroRecordStart(tabId) {
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  const web = /^https?:/.test(tab?.url || "");
  // From New Tab: the first page opened in this tab is step 1 (owner, Dec 23 2026).
  if (!tab || (!web && !/^(chrome:\/\/newtab|about:blank)/.test(tab.url || "") && !String(tab.url || "").startsWith(chrome.runtime.getURL("newtab/")))) return { ok: false, error: "Recording works on web pages: open the page to start from, or a new tab, first." };
  await chrome.storage.session.set({ macroRec: { tabId, tabs: [{ id: tabId }], now: 0, missed: [], steps: web ? [{ op: "navigate", url: tab.url, at: Date.now() }] : [], startedAt: Date.now() } });
  await macroInject(tabId);
  macroBadge(tabId, true);
  return { ok: true, tabId, ...(web ? {} : { waiting: true }) };
}

/** The Macros page's Record: opens the address (or a new tab for none) and records from it on. */
async function macroRecordOpen(text) {
  if (await macroRec()) return { ok: false, error: "A recording is running already. Stop it first." };
  if (!String(text || "").trim()) return macroRecordStart((await chrome.tabs.create({})).id);
  const url = webAddress(text);
  if (!url) return { ok: false, error: "That is not a web address. Try one like example.com." };
  const tab = await chrome.tabs.create({ url: "about:blank" });
  await chrome.storage.session.set({ macroRec: { tabId: tab.id, tabs: [{ id: tab.id }], now: 0, missed: [], steps: [{ op: "navigate", url, at: Date.now() }], startedAt: Date.now() } });
  await chrome.tabs.update(tab.id, { url });
  return { ok: true, tabId: tab.id };
}
/** Stop from the bar on the recorded page or from the Macros page: the steps wait there for a name. */
async function macroRecordFinish(sender) {
  const rec = await macroRec();
  const fromBar = sender?.tab && !String(sender.url || "").startsWith(chrome.runtime.getURL(""));
  if (fromBar && !macroTabs(rec).some((t) => t.id === sender.tab.id)) return { ok: false, error: "This tab is not being recorded." };
  const r = await macroRecordStop();
  if (r.ok === false) return r;
  await chrome.storage.session.set({ macroDraft: { name: r.name || "New macro", steps: r.steps, missed: r.missed } });
  if (fromBar) await chrome.tabs.create({ url: chrome.runtime.getURL("ui/macros.html#draft"), windowId: sender.tab.windowId });
  return { ok: true, steps: r.steps.length };
}

const macroRecordStop = () => macroInOrder(macroRecordStopNow);
async function macroRecordStopNow() {
  const rec = await macroRec();
  if (!rec) return { ok: false, error: "Nothing is being recorded." };
  await chrome.storage.session.remove("macroRec");
  for (const t of macroTabs(rec)) {
    macroBadge(t.id, false);
    chrome.tabs.sendMessage(t.id, { type: "macro-bar-off" }).catch(() => {});
  }
  const steps = cleanSteps(rec.steps);
  return { ok: true, steps, name: macroName(steps), missed: rec.missed || [] };
}

// One change at a time: two quick steps both read the same list, and the second dropped the first.
let macroQueue = Promise.resolve();
function macroInOrder(fn) {
  const run = macroQueue.then(fn);
  macroQueue = run.catch(() => {});
  return run;
}
const macroStep = (sender, step) => macroInOrder(() => macroStepNow(sender, step));
async function macroStepNow(sender, step) {
  const rec = await macroRec();
  const n = macroTabs(rec).findIndex((t) => t.id === sender?.tab?.id);
  if (!rec || n < 0 || !step || typeof step.op !== "string") return { ok: false };
  if (step.op === "count") return { ok: true, count: cleanSteps(rec.steps).length }; // the bar on a new page asks
  // Something the person did that no step can hold: said in the recording bar, never silently lost.
  if (step.op === "missed") {
    const why = String(step.why || "").slice(0, 40);
    if (!(rec.missed || []).includes(why)) await chrome.storage.session.set({ macroRec: { ...rec, missed: [...(rec.missed || []), why] } });
    return { ok: true, missed: true };
  }
  macroGoTo(rec, n, step.at);
  if (rec.steps.length >= MACRO_MAX_STEPS * 3) return { ok: false, error: "too many steps" };
  rec.steps.push(step);
  await chrome.storage.session.set({ macroRec: rec });
  return { ok: true, count: cleanSteps(rec.steps).length };
}

/** The steps from here on happen in the recording's tab n. */
function macroGoTo(rec, n, at) {
  if (n === (rec.now || 0)) return;
  const url = n ? macroTabs(rec)[n].url : "";
  rec.steps.push({ op: "tab", n, ...(url ? { url } : {}), at });
  rec.now = n;
}

// While recording: the recorder comes back after each page load, and an address typed by the
// person (not a click) becomes a navigate step.
chrome.webNavigation.onCommitted.addListener((d) => {
  void macroInOrder(() => macroNavigated(d)).catch(() => {});
});
// A tab opened from a recorded one is recorded too.
chrome.webNavigation.onCreatedNavigationTarget.addListener((d) => void macroInOrder(async () => {
  const rec = await macroRec();
  if (!rec || !macroTabs(rec).some((t) => t.id === d.sourceTabId) || macroTabs(rec).some((t) => t.id === d.tabId)) return;
  rec.tabs = [...macroTabs(rec), { id: d.tabId, url: /^https?:/.test(d.url) ? d.url : "" }];
  await chrome.storage.session.set({ macroRec: rec });
  macroBadge(d.tabId, true);
  await macroInject(d.tabId);
}).catch(() => {}));
// A tab the person opens while recording (Ctrl+T, middle click) belongs to it once it shows a page.
chrome.tabs.onCreated.addListener((t) => void macroInOrder(async () => {
  const rec = await macroRec();
  if (!rec || macroTabs(rec).some((x) => x.id === t.id)) return;
  const first = await chrome.tabs.get(rec.tabId).catch(() => null);
  if (first && first.windowId === t.windowId) await chrome.storage.session.set({ macroRec: { ...rec, born: [...(rec.born || []), t.id] } });
}).catch(() => {}));
async function macroNavigated(d) {
  const rec = await macroRec();
  let n = macroTabs(rec).findIndex((t) => t.id === d.tabId);
  if (rec && n < 0 && d.frameId === 0 && rec.born?.includes(d.tabId) && /^https?:/.test(d.url)) {
    rec.tabs = [...macroTabs(rec), { id: d.tabId, url: d.url }];
    n = rec.tabs.length - 1;
    if ((await chrome.tabs.get(d.tabId).catch(() => null))?.active) macroGoTo(rec, n, Date.now());
    await chrome.storage.session.set({ macroRec: rec });
    macroBadge(d.tabId, true);
    return macroInject(d.tabId);
  }
  if (!rec || n < 0) return;
  // The new page's recorder goes in as it starts: a click before it has finished loading counts.
  await macroInject(d.tabId, d.frameId);
  if (d.frameId !== 0) return;
  macroBadge(d.tabId, true); // a navigation clears a tab's badge
  if (!rec.steps.length ? n === 0 : n === (rec.now || 0) && ["typed", "auto_bookmark", "generated", "keyword"].includes(d.transitionType)) {
    if (/^https?:/.test(d.url)) rec.steps.push({ op: "navigate", url: d.url, at: Date.now() });
    await chrome.storage.session.set({ macroRec: rec });
  }
}
// Once more when it has loaded (harmless where it already is): a frame that came in between.
chrome.webNavigation.onCompleted.addListener(async (d) => {
  if (d.frameId !== 0) return;
  if (macroTabs(await macroRec()).some((t) => t.id === d.tabId)) macroInject(d.tabId);
});

/** Changes the saved list from what is stored now, one change at a time: `fn(list)` edits it (or
 *  returns the new one). A replay takes a while, and used to write back the list from its start. */
function macroEdit(fn) {
  return macroInOrder(async () => {
    const all = await macroList();
    const next = (await fn(all)) || all;
    await chrome.storage.local.set({ macros: next.slice(0, 200) });
  });
}

async function macroSave(name, steps, id) {
  const err = macroError(steps);
  if (err) return { ok: false, error: err };
  const clean = String(name || "").trim().slice(0, 80) || macroName(steps);
  let savedId = id;
  await macroEdit((all) => {
    const existing = id && all.find((m) => m.id === id);
    if (existing) return void Object.assign(existing, { name: clean, steps });
    savedId = crypto.randomUUID().slice(0, 8);
    all.unshift({ id: savedId, name: clean, steps, createdAt: Date.now(), lastRun: null, lastResult: null, schedule: null });
  });
  return { ok: true, id: savedId };
}

// A tab nobody looks at draws nothing, and pages such as Gmail wait for that before they go on
// (owner, Dec 23 2026: "Back to Inbox" never came). For the length of a replay its tab is treated
// as looked at; where that is not possible the replay goes on without it.
async function macroAsSeen(tabId) {
  const { launchFreeze } = await chrome.storage.local.get({ launchFreeze: null });
  if (!chrome.debugger || launchFreeze !== true) return;
  const target = { tabId };
  try {
    await chrome.debugger.attach(target, "1.3");
    await chrome.debugger.sendCommand(target, "Emulation.setFocusEmulationEnabled", { enabled: true });
  } catch { /* developer tools are open there, or the tab is gone */ }
}
/** "Tell me when it changes": the text of the page the run ended on, against the run before. */
async function macroCompare(id, tabId) {
  const [r] = await chrome.scripting.executeScript({ target: { tabId }, func: () => (document.querySelector("main, [role=main]") || document.body).innerText.slice(0, 200000) }).catch(() => []);
  if (!r || typeof r.result !== "string") return;
  let said = null;
  await macroEdit((all) => {
    const m = all.find((x) => x.id === id);
    if (!m) return;
    const after = afterCheck({ hash: null, text: "", ...(m.seen || {}) }, { text: r.result }, Date.now()).watch;
    if (m.seen && after.hash !== m.seen.hash) said = { name: m.name, change: after.change };
    m.seen = { hash: after.hash, text: after.text };
  });
  if (said) chrome.notifications?.create(`macro:${id}`, { type: "basic", iconUrl: "ui/icons/icon-128.png", title: `Changed: ${said.name}`, message: said.change?.after ? `Now: ${said.change.after}` : "The page this macro ends on has changed.", priority: 1 }).catch?.(() => {});
}
chrome.notifications?.onClicked.addListener((nid) => {
  if (!nid.startsWith("macro:")) return;
  chrome.tabs.create({ url: chrome.runtime.getURL("ui/macros.html") }).catch(() => {});
  chrome.notifications.clear(nid).catch(() => {});
});

// A replay: in a new tab, one step at a time through the agent command path (ctl), so the page
// can show which step runs; it stops at the first that fails and says which.
const macroRunning = new Set();
async function macroRun(id, how = "person") {
  if (macroRunning.has(id)) return { ok: false, error: "This macro is already running." };
  macroRunning.add(id);
  try {
    return await macroRunNow(id, how);
  } finally {
    macroRunning.delete(id);
  }
}
async function macroRunNow(id, how) {
  const m = (await macroList()).find((x) => x.id === id);
  if (!m) return { ok: false, error: "No such macro." };
  const steps = replaySteps(m.steps);
  // Behind what the person is doing; the Macros page shows its steps and leads to the tab.
  const tab = await chrome.tabs.create({ url: "about:blank", active: false });
  await macroAsSeen(tab.id);
  const state = { id, tab: tab.id, total: m.steps.length, done: 0, at: Date.now(), state: "running", error: null };
  const show = () => chrome.storage.session.set({ macroRun: state }).catch(() => {});
  // The result goes to the macro as it is saved now; one deleted meanwhile stays deleted.
  const ended = async (lastResult) => {
    await macroEdit((all) => { const now = all.find((x) => x.id === id); if (now) Object.assign(now, { lastRun: Date.now(), lastResult }); });
    // Nobody watches a scheduled run: its tab goes, or one every 15 minutes piles up.
    chrome.tabs.onCreated.removeListener(onNew);
    if (how === "scheduled" && lastResult.ok && m.schedule?.tell) await macroCompare(id, now).catch(() => {});
    for (const t of tabs.filter(Boolean)) await chrome.debugger?.detach({ tabId: t }).catch(() => {});
    if (how !== "person") await chrome.tabs.remove(tabs.filter(Boolean)).catch(() => {});
  };
  // The macro's tabs by number: 0 is the first. One that a click opens waits in `opened` until a
  // "tab" step asks for it; where the browser blocked it, that step opens its address itself.
  const tabs = [tab.id];
  const opened = [];
  const onNew = (t) => { if (tabs.includes(t.openerTabId)) opened.push(t.id); };
  chrome.tabs.onCreated.addListener(onNew);
  let now = tab.id;
  const toTab = async (st) => {
    const n = Number(st.n) || 0;
    for (let i = 0; i < 12 && !tabs[n] && !opened.length; i++) await new Promise((r) => setTimeout(r, 250));
    if (!tabs[n] && opened.length) tabs[n] = opened.shift();
    if (!tabs[n] && /^https?:/i.test(st.url || "")) tabs[n] = (await chrome.tabs.create({ url: st.url, active: false, openerTabId: now })).id;
    if (!tabs[n]) return { ok: false, error: "the new tab did not open" };
    if (now !== tabs[n]) {
      now = tabs[n];
      if (n) await macroAsSeen(now);
    }
    return { ok: true };
  };
  await show();
  let done = 0;
  for (const [i, st] of steps.entries()) {
    const r = await (st.op === "tab" ? toTab(st) : ctl({ ...st, tab: now })).catch((e) => ({ ok: false, error: String(e?.message || e) }));
    if (!r || r.ok === false) {
      Object.assign(state, { state: "failed", step: done, error: r?.error || "the step failed" });
      await show();
      await ended({ ok: false, step: done, error: state.error });
      return { ok: false, step: done, error: state.error, tab: tab.id };
    }
    if (st.op !== "wait") { done++; state.done = done; await show(); }
  }
  Object.assign(state, { state: "done" });
  await show();
  await ended({ ok: true });
  return { ok: true, steps: done, tab: tab.id };
}

// Schedules: while the browser runs (chrome.alarms). every: minutes (1 or more), or daily at
// "HH:MM". Scheduled runs open their tab in the background.
async function macroSchedule(id, schedule) {
  const plan = schedule ? schedulePlan(schedule) : null;
  if (schedule && !plan) return { ok: false, error: "A schedule is every so many minutes (1 or more), or a time of day (HH:MM)." };
  let found = false;
  await macroEdit((all) => { const m = all.find((x) => x.id === id); if (m) { m.schedule = plan ? { ...plan.schedule, ...(schedule.tell ? { tell: true } : {}) } : null; delete m.seen; found = true; } });
  if (!found) return { ok: false, error: "No such macro." };
  await chrome.alarms.clear(`macro:${id}`);
  if (plan) await chrome.alarms.create(`macro:${id}`, plan.alarm);
  return { ok: true, schedule: plan?.schedule ?? null };
}
// Alarms can be lost (an update, a cleared profile service): each start puts back what is scheduled
// and takes off what belongs to no macro.
(async () => {
  const all = await macroList();
  const want = new Map(all.filter((m) => m.schedule).map((m) => [`macro:${m.id}`, m.schedule]));
  for (const a of await chrome.alarms.getAll()) if (a.name.startsWith("macro:") && !want.delete(a.name)) await chrome.alarms.clear(a.name);
  for (const [name, schedule] of want) { const plan = schedulePlan(schedule); if (plan) await chrome.alarms.create(name, plan.alarm); }
})().catch(() => {});
chrome.alarms.onAlarm.addListener((a) => { if (a.name.startsWith("macro:")) macroRun(a.name.slice(6), "scheduled").catch(() => {}); });

// ---- Per-site CPU limit for hidden tabs (cpulimit.js, procs.rs cap) -------------------------
const cpuLimits = async () => (await chrome.storage.local.get({ cpuLimits: {} })).cpuLimits || {};
let cpuTimer = null;
let cpuRunning = Promise.resolve();

/** Brings the page processes' limits in line with the tabs now (debounced; one run at a time). */
function cpuSoon(ms = 400) {
  clearTimeout(cpuTimer);
  cpuTimer = setTimeout(() => { cpuRunning = cpuRunning.then(cpuSync).catch(() => {}); }, ms);
}

async function cpuSync() {
  const limits = await cpuLimits();
  const { cpuCapped = {} } = await chrome.storage.session.get({ cpuCapped: {} });
  if (!Object.keys(limits).length && !Object.keys(cpuCapped).length) return;
  // Marked before filtering: the active half of a split may be a page that is not a site (New Tab).
  const tabs = markSplitShown(await chrome.tabs.query({})).filter((t) => !t.discarded && siteOf(t.url || ""));
  let want = {};
  if (Object.keys(limits).length && tabs.length) {
    const reading = await native({ type: "stats" });
    if (!reading?.ok) return cpuRetry();
    const mainPid = {};
    await Promise.all(tabs.map(async (t) => {
      // getFrame gives no processId on Chromium 158; getAllFrames does (as the trimmer uses).
      const frames = await chrome.webNavigation.getAllFrames({ tabId: t.id }).catch(() => null);
      const main = (frames || []).find((f) => f.frameId === 0);
      if (main && main.processId > 0) mainPid[t.id] = main.processId;
    }));
    want = cpuPlan(tabs.map((t) => ({ id: t.id, url: t.url, active: t.active })), mainPid, reading.processes, limits);
  }
  // A process that has ended needs nothing lifted.
  const now = {};
  for (const [pid, pct] of Object.entries(cpuCapped)) now[pid] = pct;
  let done = { ...now };
  let missed = false;
  for (const ch of cpuChanges(now, want)) {
    const r = await native({ type: "cpu-cap", pids: ch.pids, percent: ch.percent }).catch(() => null);
    if (!r?.ok) missed = true;
    done = cpuAfter(done, ch, r);
  }
  await chrome.storage.session.set({ cpuCapped: done });
  if (missed) cpuRetry();
  else cpuTries = 0;
}

// The helper did not answer: a tab in view must not stay limited until the next switch of tabs.
// A few tries only, so a helper that is gone costs nothing while the browser sits idle.
let cpuTries = 0;
function cpuRetry() {
  if (cpuTries < 5) cpuSoon(1000 * 2 ** cpuTries++);
}

async function cpuLimitSet(host, value) {
  const h = String(host || "").replace(/^www\./, "");
  if (!h) return { ok: false, error: "no site" };
  const limits = await cpuLimits();
  const v = cpuLimitValue(value);
  if (v === null) delete limits[h]; else limits[h] = v;
  await chrome.storage.local.set({ cpuLimits: limits });
  cpuSoon(0);
  return { ok: true, host: h, limit: v };
}

chrome.tabs.onActivated.addListener(() => { cpuTries = 0; cpuSoon(0); });
chrome.tabs.onUpdated.addListener((_id, info) => { if (info.splitViewId !== undefined) cpuSoon(0); });
chrome.tabs.onRemoved.addListener(() => cpuSoon());
chrome.webNavigation.onCommitted.addListener((d) => { if (d.frameId === 0) cpuSoon(1500); });

// ---- Per-tab volume (volume.js) ------------------------------------------------------------
// Levels live for the browser session only (a tab id means nothing after a restart).
const volumeLevels = async () => (await chrome.storage.session.get({ volumes: {} })).volumes || {};

async function volumeApply(tabId, level) {
  const runs = await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, world: "MAIN", func: volumeInPage, args: [level] }).catch(() => []);
  const r = runs.map((x) => x.result).filter(Boolean);
  return { audible: r.some((x) => x.audible), capped: r.some((x) => x.capped), boosted: r.some((x) => x.boosted) };
}

async function volumeSet(tabId, value) {
  const level = volumeLevel(value);
  const all = await volumeLevels();
  if (level === 1 && !all[tabId]) return { ok: true, level, audible: false };
  all[tabId] = level;
  await chrome.storage.session.set({ volumes: all });
  return { ok: true, level, ...(await volumeApply(tabId, level)) };
}

async function volumeGet(tabId) {
  const level = (await volumeLevels())[tabId] ?? 1;
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  return { ok: true, level, audible: !!tab?.audible };
}

chrome.tabs.onUpdated.addListener((tabId, info) => {
  if (info.status !== "complete") return;
  volumeLevels().then((all) => { if (all[tabId] && all[tabId] !== 1) volumeApply(tabId, all[tabId]); }).catch(() => {});
});
chrome.tabs.onRemoved.addListener((tabId) => {
  volumeLevels().then((all) => { const next = volumeAfterClose(all, tabId); if (next !== all) chrome.storage.session.set({ volumes: next }); }).catch(() => {});
});

const WATCH_ALARM = "gamblium-watch";
const WATCH_PAGE = chrome.runtime.getURL("ui/watching.html");
let watchQueue = Promise.resolve();
const watchList = async () => (await chrome.storage.local.get({ watches: [] })).watches || [];
// Changes to the list one after the other, so a check finishing never writes back an older list.
function watchEdit(fn) {
  const run = watchQueue.then(async () => {
    const ws = await watchList();
    const next = await fn(ws);
    if (next) await chrome.storage.local.set({ watches: next });
    return next || ws;
  });
  watchQueue = run.catch(() => {});
  return run;
}

async function watchReader() {
  const have = await chrome.runtime.getContexts({ contextTypes: ["OFFSCREEN_DOCUMENT"] }).catch(() => []);
  if (!have.length) await chrome.offscreen.createDocument({ url: "watch/read.html", reasons: ["DOM_PARSER"], justification: "Read a watched page's text without running it" }).catch(() => {});
}

async function watchRead(w) {
  try {
    const r = await fetch(w.url, { credentials: "include", cache: "no-store", redirect: "follow", signal: AbortSignal.timeout(30000) });
    if (!r.ok) return { error: `the site answered ${r.status}` };
    const type = r.headers.get("content-type") || "";
    if (!/html|text|xml|json/i.test(type)) return { error: `not a page (${type || "unknown type"})` };
    const html = (await r.text()).slice(0, 3 * 1024 * 1024);
    if (/json/i.test(type)) return { text: html };
    await watchReader();
    const read = await chrome.runtime.sendMessage({ type: "watch-read", html, selector: w.selector || "" });
    return read || { error: "the page could not be read" };
  } catch (e) {
    return { error: e?.name === "TimeoutError" ? "the site did not answer within 30 s" : String(e?.message || e) };
  }
}

// One round at a time: they share the offscreen reader, and the first to end closed it under the other.
let watchRound = Promise.resolve();
function watchCheck(ids) {
  const run = watchRound.then(() => watchCheckNow(ids));
  watchRound = run.catch(() => {});
  return run;
}
async function watchCheckNow(ids) {
  const now = Date.now();
  const all = await watchList();
  const todo = ids ? all.filter((w) => ids.includes(w.id)) : dueWatches(all, now);
  if (!todo.length) return { ok: true, checked: 0 };
  const results = [];
  for (const w of todo) results.push([w.id, await watchRead(w)]);
  let changed = [];
  await watchEdit((ws) => ws.map((w) => {
    const hit = results.find(([id]) => id === w.id);
    if (!hit) return w;
    const r = afterCheck(w, hit[1], Date.now());
    if (r.watch.named === false && !hit[1].error) {
      delete r.watch.named;
      const title = String(hit[1].title || "").replace(/\s+/g, " ").trim();
      if (title) r.watch.label = title.slice(0, 120);
    }
    if (r.changed) changed.push(r.watch);
    return r.watch;
  }));
  for (const w of changed) {
    chrome.notifications?.create("watch:" + w.id, {
      type: "basic", iconUrl: "ui/icons/icon-128.png", title: `Changed: ${w.label}`,
      message: w.change?.after ? `Now: ${w.change.after}` : "The page you watch has changed.", priority: 1,
    }).catch?.(() => {});
  }
  // Nothing more to read for now: the offscreen document goes.
  chrome.offscreen?.closeDocument?.().catch(() => {});
  return { ok: true, checked: todo.length, changed: changed.length };
}

async function watchAdd(input) {
  const all = await watchList();
  if (all.length >= WATCH_MAX) return { ok: false, error: `At most ${WATCH_MAX} watches: remove one on the Watching page.` };
  if (all.some((w) => w.url === input.url && (w.selector || "") === (input.selector || ""))) return { ok: true, already: true };
  const made = makeWatch(input, Date.now(), Math.random().toString(36).slice(2, 10));
  if (made.error) return { ok: false, error: made.error };
  if (!input.label) made.watch.named = false; // the page's own title, once it is read
  await watchEdit((ws) => [...ws, made.watch]);
  // The first check is the baseline, now, so a part that cannot be found is said at once.
  await watchCheck([made.watch.id]);
  const w = (await watchList()).find((x) => x.id === made.watch.id);
  if (w?.error) {
    // Nothing to watch there (the part is not in the page, the site refused): not kept.
    await watchEdit((ws) => ws.filter((x) => x.id !== w.id));
    return { ok: false, error: w.error };
  }
  return { ok: true, id: made.watch.id };
}

// Looked at as often as the most eager watch asks, every 5 minutes at most otherwise; not at all
// while nothing is watched.
async function watchAlarm() {
  const period = watchPeriod(await watchList());
  const have = await chrome.alarms.get(WATCH_ALARM);
  if (!period) return void (have && (await chrome.alarms.clear(WATCH_ALARM)));
  if (have?.periodInMinutes !== period) await chrome.alarms.create(WATCH_ALARM, { periodInMinutes: period });
}
watchAlarm().catch(() => {});
chrome.storage.onChanged.addListener((c, area) => { if (area === "local" && c.watches) watchAlarm().catch(() => {}); });
chrome.alarms.onAlarm.addListener((a) => { if (a.name === WATCH_ALARM) watchCheck().catch(() => {}); });
chrome.notifications?.onClicked.addListener((nid) => {
  if (!nid.startsWith("watch:")) return;
  chrome.tabs.create({ url: `${WATCH_PAGE}#${nid.slice(6)}` }).catch(() => {});
  chrome.notifications.clear(nid).catch(() => {});
});

/** Lyrics for this tab's song on demand, or away again if they float for it already. */
async function lyricsToggle(tabId, windowId) {
  if (typeof tabId !== "number") {
    const [t] = await chrome.tabs.query(windowId ? { active: true, windowId } : { active: true, lastFocusedWindow: true });
    tabId = t && t.id;
  }
  if (typeof tabId !== "number") return { ok: false, error: "No tab to take the song from." };
  if (lyricsNow && lyricsNow.tabId === tabId) {
    stopLyrics();
    return { ok: true, lyrics: false };
  }
  // Its video out in the pop-out window: back in first, the lyrics take its place.
  const { pipOut = [] } = await chrome.storage.session.get({ pipOut: [] }).catch(() => ({ pipOut: [] }));
  if (pipOut.includes(tabId)) {
    await chrome.scripting.executeScript({ target: { tabId }, world: "MAIN", func: pipCloseMain }).catch(() => {});
    void pipOutSet(tabId, false);
  }
  return (await startLyrics(tabId, { kept: true })) ? { ok: true, lyrics: true } : { ok: false, error: "The lyrics window could not start (is the helper running?)." };
}

function lyricsSend(msg) {
  if (!lyricsNow) return;
  try { lyricsNow.port.postMessage({ type: "lyrics", msg }); } catch { /* gone */ }
}

function unwatchLyrics(tabId) {
  chrome.tabs.sendMessage(tabId, { type: "lyrics-unwatch" }).catch(() => {});
}

function stopLyrics() {
  if (!lyricsNow) return;
  const l = lyricsNow;
  lyricsNow = null;
  try { l.port.postMessage({ type: "lyrics", msg: { type: "quit" } }); } catch { /* gone */ }
  try { l.port.disconnect(); } catch { /* gone */ }
  unwatchLyrics(l.tabId);
}

async function onLyricsMessage(m) {
  if (!m || !lyricsNow) return;
  if (m.type === "lyrics-started" && m.ok === false) {
    console.warn("lyrics:", m.error);
    stopLyrics();
    return;
  }
  if (m.type !== "lyrics-event") return;
  const tabId = lyricsNow.tabId;
  if (m.what === "tab") {
    stopLyrics();
    const t = await chrome.tabs.update(tabId, { active: true }).catch(() => null);
    if (t) chrome.windows.update(t.windowId, { focused: true }).catch(() => {});
  } else if (m.what === "pip") {
    stopLyrics();
    await chrome.storage.local.set({ popOutMode: "video" });
    await popOutVideoOf(tabId);
  } else if (m.what === "close" || m.what === "closed") {
    stopLyrics();
  } else if (m.what === "settings") {
    // The gear: Settings > Look > Floating lyrics, in the window the song plays in.
    const t = await chrome.tabs.get(tabId).catch(() => null);
    const opened = await chrome.tabs.create({ url: chrome.runtime.getURL("ui/settings.html#lyrics"), windowId: t ? t.windowId : undefined, active: true }).catch(() => null);
    if (opened) chrome.windows.update(opened.windowId, { focused: true }).catch(() => {});
  } else if (m.what === "seek" && Number.isFinite(m.to)) {
    // A click on the lyrics' seek bar: the song jumps there.
    chrome.scripting.executeScript({ target: { tabId }, world: "ISOLATED", func: lyricsControl, args: ["seek", m.to] }).catch(() => {});
  } else if (m.what === "prev" || m.what === "toggle" || m.what === "next") {
    // The card's player buttons, done in the playing tab.
    chrome.scripting.executeScript({ target: { tabId }, world: "ISOLATED", func: lyricsControl, args: [m.what] }).catch(() => {});
  }
}

async function captionsFor(tabId) {
  const [r] = await chrome.scripting.executeScript({ target: { tabId }, world: "MAIN", func: ytCaptionLines }).catch(() => [null]);
  const v = r && r.result;
  if (v && v.lines && v.lines.length) lyricsSend({ type: "lines", lines: v.lines, source: v.source, kind: v.kind || "captions" });
  else if (v && v.why) console.info("lyrics: no captions used:", v.why);
  // A compilation: its songs, each looked up in turn (people's captions, when there are any, win).
  const [c] = await chrome.scripting.executeScript({ target: { tabId }, world: "MAIN", func: ytChapters }).catch(() => [null]);
  if (c && Array.isArray(c.result) && c.result.length) lyricsSend({ type: "chapters", chapters: c.result });
}

chrome.runtime.onMessage.addListener((msg, sender) => {
  if (!msg || typeof msg.type !== "string" || !msg.type.startsWith("lyrics-")) return;
  const tabId = sender && sender.tab && sender.tab.id;
  if (msg.type === "lyrics-from-pip" && tabId) {
    void pipOutSet(tabId, false);
    void chrome.storage.local.set({ popOutMode: "lyrics" });
    void startLyrics(tabId);
    return;
  }
  if (!lyricsNow || tabId !== lyricsNow.tabId) return;
  if (msg.type === "lyrics-track") {
    lyricsSend({ type: "track", title: msg.title, artist: msg.artist, album: msg.album, duration: msg.duration, art: msg.art || "" });
    if (msg.title !== lyricsNow.title) {
      lyricsNow.title = msg.title;
      void captionsFor(tabId);
    }
  } else if (msg.type === "lyrics-clock") {
    lyricsSend({ type: "clock", position: msg.position, paused: msg.paused, rate: msg.rate });
  }
});

/** "Work stuff" -> "space-work-stuff": the named session that is this space's container. */
export function containerName(title) {
  const base = splitGroupIcon(title).name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 30);
  return "space-" + (base || "untitled");
}

/** A space into its own container (owner, Nov 14 2026: containers tied to Spaces): a named
 *  session, which is a profile of its own (own cookies and logins), shown in its own window
 *  with the space's pages; the space's tabs leave this window (the group goes to Recently
 *  closed, as any closed group). Brave 1.99's own Containers are compiled in but cannot be
 *  switched on, so the session is the container. */
async function spaceToContainer(groupId) {
  const g = await chrome.tabGroups.get(groupId).catch(() => null);
  if (!g) return { ok: false, error: "no such space" };
  const tabs = await chrome.tabs.query({ groupId });
  const urls = tabs.map((t) => t.url || t.pendingUrl || "").filter((u) => /^https?:\/\//.test(u));
  const name = containerName(g.title);
  const list = await native({ type: "named-sessions", args: ["list"] });
  if (!list || list.ok === false) return { ok: false, error: (list && list.error) || "the helper did not answer" };
  const exists = (list.sessions || []).some((s) => s.name === name);
  const made = await native({ type: "named-sessions", args: exists ? ["open", name] : ["create", name, "--window"] });
  if (!made || made.ok === false) return { ok: false, error: (made && made.error) || "Could not start the session" };
  let opened = 0;
  for (const u of urls) {
    const r = await native({ type: "named-sessions", args: ["open-url", name, u] });
    if (r && r.ok !== false) opened++;
  }
  // Only once the pages are in the container do they leave here.
  if (opened === urls.length) await chrome.tabs.remove(tabs.map((t) => t.id)).catch(() => {});
  return { ok: true, session: name, moved: opened, of: urls.length };
}

/** A group's icon: an emoji in front of its name (tabstats.withGroupIcon). Limits are kept by
 *  name, so a group's limit moves to its new name. */
async function groupIconSet(groupId, icon) {
  const g = await chrome.tabGroups.get(groupId).catch(() => null);
  if (!g) return { ok: false, error: "no such group" };
  const title = withGroupIcon(g.title, icon);
  await chrome.tabGroups.update(groupId, { title });
  if (g.title && g.title !== title) {
    const { groupLimits = {} } = await chrome.storage.local.get({ groupLimits: {} });
    if (groupLimits[g.title]) {
      groupLimits[title] = groupLimits[g.title];
      delete groupLimits[g.title];
      await chrome.storage.local.set({ groupLimits });
    }
  }
  return { ok: true, title };
}

/** An agent's or the command line's download: straight to our downloader, with the logins the
 *  browser holds for the address and the folder rules, like a click. `filename` may hold a
 *  folder ("Reports/q3.pdf"), inside the download folder. */
async function ownDownload(url, filename) {
  const rel = filename ? String(filename).replace(/\\/g, "/") : "";
  const name = rel ? rel.split("/").pop() : undefined;
  const folder = rel.includes("/") ? rel.slice(0, rel.lastIndexOf("/")) : "";
  const login = await loginsFor([url], false);
  return native({ type: "dl-start", url, ...(name ? { name } : {}), folder, cookie: login.cookie, cookieExpires: login.expires, userAgent: navigator.userAgent });
}

// Pages and frames asked for with POST in the last two minutes: address -> time.
const posted = new Map();
chrome.webRequest.onBeforeRequest.addListener((d) => {
  if (d.method !== "POST") return;
  posted.set(d.url, Date.now());
  if (posted.size > 50) posted.delete(posted.keys().next().value);
}, { urls: ["*://*/*"], types: ["main_frame", "sub_frame"] });
const wasPosted = (url) => Date.now() - (posted.get(url) || 0) < 120_000;

async function takeOver(item, routed) {
  const name = String(routed || item.filename || "").split(/[\\/]/).pop();
  const folder = routed && routed.includes("/") ? routed.slice(0, routed.lastIndexOf("/")) : "";
  // The address the page linked to, not the signed one it led to: that one runs out (GitHub's
  // after about an hour), and the downloader asks the link again for a fresh one.
  let url = item.url;
  // The answer to a form (POST): asked for again it would be another request, without the form's
  // fields. Where the form only led to a file, that address is fetched; else Brave keeps it.
  if (wasPosted(url)) {
    if (!item.finalUrl || item.finalUrl === url || wasPosted(item.finalUrl)) return false;
    url = item.finalUrl;
  }
  const login = await loginsFor([url, item.finalUrl], item.incognito);
  const started = await native({ type: "dl-start", url, name, folder, referer: item.referrer || "", cookie: login.cookie, cookieExpires: login.expires, userAgent: navigator.userAgent, private: !!item.incognito });
  if (!started || started.ok === false || !started.download) return false; // no helper: Brave carries on
  const id = item.id;
  const note = { at: Date.now(), url, ours: started.download, braveId: id, private: !!item.incognito };
  note.cancel = await chrome.downloads.cancel(id).then(() => "ok", (e) => String(e && e.message ? e.message : e));
  // Off Brave's list too (it never showed there; this keeps chrome://downloads empty of it).
  chrome.downloads.erase({ id }).catch(() => {});
  setTimeout(() => chrome.downloads.erase({ id }).catch(() => {}), 2000);
  if (!item.incognito) {
    // The last few hand-overs, for the Downloads page and for finding faults. Not kept for
    // private windows.
    // One write at a time: two downloads starting together lost a note.
    noteWrites = noteWrites.then(async () => {
      const { handovers = [] } = await chrome.storage.local.get({ handovers: [] });
      await chrome.storage.local.set({ handovers: [note, ...handovers].slice(0, 20) });
    }).catch(() => {});
  } else {
    notePrivateJob(started.download);
  }
  downloadCard(started.download, name, item.incognito).catch(() => {});
  setTimeout(async () => {
    const list = await native({ type: "dl-list" });
    const row = ((list && list.downloads) || []).find((d) => d.id === started.download);
    if (row && row.state === "error" && !(row.done > 0)) {
      await native({ type: "dl-forget", id: started.download });
      // Started by this extension, so stayReason leaves it with Brave.
      // Not from a private window: the browser would download it in the normal profile, with its
      // cookies and into its history (review 2, 3.5).
      if (!item.incognito) chrome.downloads.download({ url: item.finalUrl || item.url }).catch(() => {});
    }
  }, GIVE_BACK_AFTER_MS);
  return true;
}

// Downloads from private windows: taken off our list as soon as they are finished, so nothing
// of them stays in the Downloads page.
// Kept in session storage too: the worker sleeps, and a set only in memory was forgotten (review 2, 3.6).
const privateJobs = new Set();
function notePrivateJob(id) {
  privateJobs.add(id);
  chrome.storage.session.set({ privateJobs: [...privateJobs] }).catch(() => {});
}
chrome.storage.session.get({ privateJobs: [] }).then(({ privateJobs: kept }) => { for (const id of kept || []) privateJobs.add(id); }).catch(() => {});
setInterval(async () => {
  if (!privateJobs.size) return;
  const list = await native({ type: "dl-list" }).catch(() => null);
  for (const d of (list && list.downloads) || []) {
    if (privateJobs.has(d.id) && ["done", "error", "stopped", "cancelled", "failed"].includes(d.state)) {
      await native({ type: "dl-forget", id: d.id }).catch(() => {});
      privateJobs.delete(d.id);
      chrome.storage.session.set({ privateJobs: [...privateJobs] }).catch(() => {});
    }
  }
}, 5000);

/** The card, in the page in front of the window the download came from; in a small window
 *  of its own where a page cannot be written into (browser pages, the new tab page). */
async function downloadCard(id, name, incognito) {
  const wins = await chrome.windows.getAll({ windowTypes: ["normal"] });
  const win = wins.filter((w) => !!w.incognito === !!incognito).sort((a, b) => Number(b.focused) - Number(a.focused))[0];
  if (!win) return;
  const [tab] = await chrome.tabs.query({ active: true, windowId: win.id });
  if (tab && /^https?:/.test(tab.url || "")) {
    const ok = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: showDownloadCard, args: [{ id, name, incognito: !!incognito }] }).then(() => true, () => false);
    if (ok) return;
  }
  const W = 342, H = 112;
  const left = Math.max(0, (win.left || 0) + (win.width || 1200) - W - 16);
  const top = (win.top || 0) + 84;
  await chrome.windows.create({ url: chrome.runtime.getURL(`ui/dl-card.html?id=${encodeURIComponent(id)}&name=${encodeURIComponent(name)}${incognito ? "&incognito=1" : ""}`), type: "popup", width: W, height: H, left, top, focused: false, incognito: !!incognito }).catch(() => {});
}

async function downloadCardRow(id) {
  const list = await native({ type: "dl-list" });
  return { ok: true, download: ((list && list.downloads) || []).find((d) => d.id === id) || null };
}

async function downloadCardDo(id, action, sender) {
  if (action === "page") {
    await chrome.tabs.create({ url: chrome.runtime.getURL("ui/downloads.html"), windowId: sender?.tab?.windowId }).catch(() => chrome.tabs.create({ url: chrome.runtime.getURL("ui/downloads.html") }));
    return { ok: true };
  }
  if (!["pause", "resume", "show", "open"].includes(action)) return { ok: false, error: "unknown action" };
  return native({ type: "dl-action", id, action });
}

chrome.downloads.onChanged.addListener((delta) => {
  if (delta.state && delta.state.current === "complete") torrentFileSaved(delta.id).catch(() => {});
});

// ---- Torrents and magnet links ------------------------------------------------------
// Brave only saves a .torrent file and cannot open a magnet link at all. A
// saved .torrent file is started in our downloader, next to where it was
// saved; a magnet link or a link to a .torrent file is started from the
// right-click menu or from the Downloads page.
async function startTorrent(address, dir) {
  const own = await chrome.storage.local.get(OWN_DEFAULTS);
  const request = { type: "dl-start", url: address, seedMinutes: own.seedMinutes };
  if (dir) request.dir = dir;
  return native(request);
}

/** A torrent link clicked: started and shown on the Downloads page. Refused (the VPN is on), the
 *  page opens with the link in its box and says why. */
async function torrentLink(link) {
  const r = await startTorrent(link);
  // A routing refusal (Tor or a proxy is on): open the Downloads page with the link and the reason.
  const refused = r?.ok === false && (r.route === true || /\bTor\b|VPN|proxy/i.test(String(r.error || "")));
  await chrome.tabs.create({ url: refused ? chrome.runtime.getURL(`ui/downloads.html?torrent=${encodeURIComponent(link)}`) : "chrome://newtab/#/downloads" });
  return { ok: true };
}

async function torrentFileSaved(id) {
  const [item] = await chrome.downloads.search({ id });
  const own = await chrome.storage.local.get(OWN_DEFAULTS);
  if (!own.ownTorrents || !item || item.incognito || !/\.torrent$/i.test(item.filename || "")) return;
  const r = await startTorrent(item.filename, splitPath(item.filename).dir);
  // Nobody clicked anything just now, so a refusal (the VPN is on) is said aloud.
  if (r?.ok === false) chrome.notifications?.create({ type: "basic", iconUrl: "ui/icons/icon-128.png", title: "Torrent not started", message: String(r.error || ""), priority: 1 }).catch?.(() => {});
}

async function downloadsList(limit) {
  const items = await chrome.downloads.search({ limit: limit || 100, orderBy: ["-startTime"] });
  return items.map((d) => ({
    id: d.id,
    filename: d.filename,
    url: d.finalUrl || d.url,
    state: d.state, // in_progress | interrupted | complete
    paused: d.paused,
    canResume: d.canResume,
    error: d.error || null,
    bytesReceived: d.bytesReceived,
    totalBytes: d.totalBytes,
    startTime: d.startTime,
    endTime: d.endTime || null,
    exists: d.exists,
    mime: d.mime,
  }));
}

const DOWNLOAD_ACTIONS = {
  pause: (id) => chrome.downloads.pause(id),
  resume: (id) => chrome.downloads.resume(id),
  cancel: (id) => chrome.downloads.cancel(id),
  show: (id) => chrome.downloads.show(id),
  erase: (id) => chrome.downloads.erase({ id }), // removes it from the list, not from disk
};

async function downloadsAction(id, action) {
  const fn = DOWNLOAD_ACTIONS[action];
  if (!fn) return { ok: false, error: "unknown action" };
  try {
    await fn(id);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: String(e && e.message ? e.message : e) };
  }
}

// ---- Request capture --------------------------------------------------------
// The extension may read every site (downloads behind a login need it), so
// the browser would hand a listener for all requests every request of every
// page. The listeners that take headers and bodies of everything are
// therefore added only while capture is on and taken away when it goes off.
// With capture off, only the three light listeners at the bottom remain,
// which watch for uploads among the kinds of request that can be one.
// Records live in session storage: memory only, gone when the browser closes.

const ALL_SITES = { origins: ["<all_urls>"] };
let cap = null;
let capOn = false;
let capReady = null;
let capTimer = null;

function capLoad() {
  if (!capReady) {
    capReady = chrome.storage.session.get({ capture: null, captureOn: false }).then((s) => {
      cap = s.capture || emptyState();
      capOn = s.captureOn;
      capListen(capOn);
    });
  }
  return capReady;
}

function capSave() {
  if (capTimer) return;
  capTimer = setTimeout(async () => {
    capTimer = null;
    try {
      await chrome.storage.session.set({ capture: cap });
    } catch {
      // Over the storage quota: keep the newest half.
      for (const id of cap.order.splice(0, Math.ceil(cap.order.length / 2))) delete cap.byId[id];
      await chrome.storage.session.set({ capture: cap }).catch(() => {});
    }
  }, 2000);
}

function onNet(kind) {
  return (details) => {
    if (!capOn || !cap) return;
    applyEvent(cap, kind, details);
    capSave();
  };
}

const EVERY_URL = { urls: ["<all_urls>"] };
const CAPTURE_LISTENERS = [
  ["onBeforeRequest", onNet("before"), ["requestBody"]],
  ["onSendHeaders", onNet("sendHeaders"), ["requestHeaders", "extraHeaders"]],
  ["onHeadersReceived", onNet("headersReceived"), ["responseHeaders", "extraHeaders"]],
  ["onCompleted", onNet("completed")],
  ["onErrorOccurred", onNet("error")],
];
// A worker that sleeps is woken only by listeners added when its script
// starts. These are added later, so while capture is on the worker is kept
// awake (one cheap call every 20 s); with capture off it sleeps as before.
let capAwake = null;
function capListen(on) {
  for (const [event, fn, extra] of CAPTURE_LISTENERS) {
    const have = chrome.webRequest[event].hasListener(fn);
    if (on && !have) chrome.webRequest[event].addListener(fn, EVERY_URL, ...(extra ? [extra] : []));
    if (!on && have) chrome.webRequest[event].removeListener(fn);
  }
  if (on && !capAwake) capAwake = setInterval(() => chrome.runtime.getPlatformInfo(() => {}), 20_000);
  if (!on && capAwake) capAwake = void clearInterval(capAwake);
}
capLoad();

// Uploads in flight (a tab with one is not put to sleep). An upload is a
// page load, a frame, or a request a script makes; pictures, scripts,
// styles, fonts and media, which are most of what a page asks for, are
// never delivered to these.
const MAY_UPLOAD = { urls: ["<all_urls>"], types: ["main_frame", "sub_frame", "xmlhttprequest", "other"] };
chrome.webRequest.onBeforeRequest.addListener((d) => trackUpload("before", d), MAY_UPLOAD, ["requestBody"]);
chrome.webRequest.onCompleted.addListener((d) => trackUpload("completed", d), MAY_UPLOAD);
chrome.webRequest.onErrorOccurred.addListener((d) => trackUpload("error", d), MAY_UPLOAD);

async function captureStatus() {
  await capLoad();
  return { on: capOn, count: cap.order.length, hasPermission: await chrome.permissions.contains(ALL_SITES) };
}

async function captureStart() {
  await capLoad();
  // Only a click in our own page can ask for the permission; see the capture page.
  if (!(await chrome.permissions.contains(ALL_SITES))) return { ok: false, needPermission: true };
  capOn = true;
  capListen(true);
  await chrome.storage.session.set({ captureOn: true });
  return { ok: true };
}

async function captureStop() {
  await capLoad();
  capOn = false;
  capListen(false);
  await chrome.storage.session.set({ captureOn: false });
  // Upload protection needs the same permission; keep it if that is on.
  const { protectUploads } = await chrome.storage.local.get({ protectUploads: false });
  if (!protectUploads) await chrome.permissions.remove(ALL_SITES).catch(() => {});
  return { ok: true };
}

const summary = (r) => ({
  id: r.id, method: r.method, url: r.url, type: r.type, tabId: r.tabId, status: r.status ?? null,
  mime: r.mime ?? null, contentLength: r.contentLength ?? null, durationMs: r.durationMs ?? null,
  startTime: r.startTime, ip: r.ip ?? null, error: r.error ?? null, fromCache: !!r.fromCache, done: !!r.done,
});

async function captureList(filter, limit) {
  await capLoad();
  return listRecords(cap, filter || {}, limit || 500).map(summary);
}

async function captureGet(id) {
  await capLoad();
  const r = cap.byId[id];
  return r ? { record: r, curl: toCurl(r) } : null;
}

async function captureClear() {
  await capLoad();
  cap = emptyState();
  await chrome.storage.session.set({ capture: cap });
  return { ok: true };
}

// ---- Pentest panel: resend one request (owner, Nov 30 2026) ------------------
// The DevTools Pentest panel sends an edited request here to fire again (Burp Repeater, but in
// our own network). Only a host in the tester's scope (the helper's scope.txt) is sent to: the
// same gate as scan/cve. The reply carries the new response so the panel shows old vs new. This
// sends a request the tester composed to a target they are authorised to test; it runs no payload
// list and nothing automatic.
async function pentestResend(req) {
  // Sent by the helper (raw HTTP, full header control), not the browser's fetch: fetch silently
  // drops a custom Cookie header, which would break N-token BOLA. The helper is the single scope
  // authority. An out-of-scope host is refused there.
  const r = await native({ type: "pentest-send", url: String(req?.url || ""), method: req?.method, headers: req?.headers || [], body: req?.body || "" });
  if (r && r.ok === false && r.helperMissing) return { ok: false, error: r.error };
  return r || { ok: false, error: "no answer from the helper" };
}

// Burst/race: fire N identical requests at one in-scope target, released together (the helper does
// the last-byte sync). Refused by the route check (DIRECT_ONLY) when a proxy or VPN is on and the
// target is not this computer's own, since the raw-socket burst cannot follow that route.
async function pentestBurst(req) {
  const count = Math.max(1, Math.min(50, Number(req?.count) || 20));
  const r = await native({ type: "pentest-burst", url: String(req?.url || ""), method: req?.method, headers: req?.headers || [], body: req?.body || "", count });
  if (r && r.ok !== false) native({ type: "pentest-log", action: "race", host: String(r.host || ""), count: r.fired || count }).catch(() => {});
  return r || { ok: false, error: "no answer from the helper" };
}
// One line for the owner's audit trail after a fuzz run (the sends themselves go through pentest-send).
async function pentestLog(entry) {
  return native({ type: "pentest-log", action: String(entry?.action || "run"), host: String(entry?.host || ""), count: Number(entry?.count) || 0 });
}

// Open the standalone Pentest window for a tab (owner, Nov 30 2026: "its own window, not the
// dev-tools menu"). A right-click entry and More tools call this. Size is remembered between runs.
async function pentestOpen(tabId) {
  const want = Number(tabId) || 0;
  const { pentestWin } = await chrome.storage.local.get({ pentestWin: { width: 1180, height: 780 } });
  const url = chrome.runtime.getURL("ui/pentest.html") + (want ? "#tab=" + want : "");
  const win = await chrome.windows.create({ url, type: "popup", focused: true, width: pentestWin.width, height: pentestWin.height });
  return { ok: true, windowId: win.id };
}
// Remember the Pentest window's size so it opens the same next time.
chrome.windows.onBoundsChanged?.addListener(async (win) => {
  try {
    const tabs = await chrome.tabs.query({ windowId: win.id });
    if (tabs[0] && String(tabs[0].url || "").startsWith(chrome.runtime.getURL("ui/pentest.html"))) {
      await chrome.storage.local.set({ pentestWin: { width: win.width, height: win.height } });
    }
  } catch { /* ignore */ }
});

// ---- Keep these sites light -------------------------------------------------
// With forced dark mode on, a site on this list gets one static stylesheet
// (ui/keep-light.css, "color-scheme: only light") and so stays as designed.
// No script runs in any page, and no other site is touched.

const KEEP_LIGHT_ID = "keep-light";
// The other way round (owner, Dec 1 2026: the right-click moon/sun "depending on the theme"): with
// forced dark off, a site on the darken list gets ui/dark-site.css (the page turned over, pictures
// turned back). Never while forced dark is on: that would darken it twice, back to light.
const DARK_SITE_ID = "dark-site";

// One registered stylesheet per list, changed in place (update, never unregister-then-register), so
// a page loading meanwhile, or two syncs at once, never see it missing.
async function syncSiteCss(id, css, matches) {
  try {
    const existing = await chrome.scripting.getRegisteredContentScripts({ ids: [id] });
    if (existing.length && matches.length) await chrome.scripting.updateContentScripts([{ id, matches }]);
    else if (matches.length) await chrome.scripting.registerContentScripts([{ id, css: [css], matches, runAt: "document_start", allFrames: true }]);
    else if (existing.length) await chrome.scripting.unregisterContentScripts({ ids: [id] });
    return { ok: true, sites: matches.length / 2 };
  } catch (e) {
    return { ok: false, error: String(e && e.message ? e.message : e) };
  }
}
async function syncLightSites() {
  const { lightSites } = await chrome.storage.local.get({ lightSites: [] });
  return syncSiteCss(KEEP_LIGHT_ID, "ui/keep-light.css", lightSiteMatches(lightSites));
}
async function syncDarkSites() {
  const { darkSites, forceDarkPages } = await chrome.storage.local.get({ darkSites: [], forceDarkPages: false });
  return syncSiteCss(DARK_SITE_ID, "ui/dark-site.css", forceDarkPages ? [] : lightSiteMatches(darkSites));
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  if (changes.lightSites) syncLightSites();
  if (changes.darkSites || changes.forceDarkPages) syncDarkSites();
});
// Registered without persistAcrossSessions, so a browser start dropped the list: set again at
// every worker start.
syncLightSites();
syncDarkSites();

// The right-click moon/sun: which way this site shows now, and flipping it (remembered per host).
async function schemeState() {
  const { forceDarkPages, lightSites, darkSites } = await chrome.storage.local.get({ forceDarkPages: false, lightSites: [], darkSites: [] });
  return { forceDark: forceDarkPages === true, lightSites, darkSites };
}
async function schemeFlip(tab) {
  const host = schemeHost(tab.url);
  if (!host) return { ok: false };
  const st = await schemeState();
  const change = flipSiteScheme(host, st);
  await chrome.storage.local.set(change);
  await (change.lightSites ? syncLightSites() : syncDarkSites());
  // A stylesheet registered for a site reaches it on its next load.
  await chrome.tabs.reload(tab.id).catch(() => {});
  return { ok: true, host, scheme: siteScheme(host, { ...st, ...change }) };
}

// ---- Named sessions (checkpoints) -------------------------------------------
// Save everything about the open windows under a name, optionally close them
// to free memory, and bring it all back later: which profile it came from,
// window positions, every tab with its pin, group, mute, zoom and sleep state,
// scroll position and typed form text where we may look, and our own settings.
// On reopening only the tab that was showing is loaded; the others come back
// asleep and get their scroll position and form text when first opened.

const SETTINGS_KEYS = ["enabled", "delaySec", "lowMemoryDelaySec", "lowMemoryMb", "allowlist", "lightSites", "darkSites", "cpuLimits", "routingEnabled", "rules", "ui"];

// Saved sessions are stored packed (gzip, about a tenth of the size) and
// sealed by the helper with the sessions key, which Windows keeps for this
// user account only: a copy of the profile folder on another machine or
// under another account cannot read them. Without the helper they are stored
// packed but not sealed. An exported session is plain JSON, on purpose.
const SESSIONS_LABEL = "saved sessions";
// The helper's answer may be 1 MB at most; a packed store beyond this is kept unsealed.
const SEAL_LIMIT = 500_000;
let sessionCache = null;

async function sessionStore() {
  if (sessionCache) return sessionCache;
  const got = await chrome.storage.local.get({ sessionsPacked: null, sessions: null });
  if (got.sessionsPacked) {
    let data = got.sessionsPacked.data;
    if (got.sessionsPacked.sealed) {
      const r = await native({ type: "open", label: SESSIONS_LABEL, sealed: data });
      // Never read as "no sessions": the next save would then overwrite them.
      if (!r || !r.ok || typeof r.text !== "string") {
        throw new Error("Your saved sessions are sealed for this Windows account and could not be opened (" + ((r && r.error) || "no answer from the helper") + ").");
      }
      data = r.text;
    }
    sessionCache = await unpack(data);
    return sessionCache;
  }
  // Stored the old way (plain): pack them now.
  const old = got.sessions || {};
  if (Object.keys(old).length) await saveSessions(old);
  else sessionCache = old;
  return sessionCache;
}

async function saveSessions(store) {
  const data = await pack(store);
  let packed = { v: 1, sealed: false, data };
  if (data.length <= SEAL_LIMIT) {
    const r = await native({ type: "seal", label: SESSIONS_LABEL, text: data });
    if (r && r.ok && typeof r.sealed === "string") packed = { v: 1, sealed: true, data: r.sealed };
  }
  await chrome.storage.local.set({ sessionsPacked: packed });
  await chrome.storage.local.remove("sessions");
  sessionCache = store;
  mirrorSoon();
}

// ---- What `gamblium-cli list` sees of this browser (owner, Nov 15 2026: "the list should show
// everything, in detail, for the agent") ------------------------------------------------------
// The owner's own browser hands the helper its open windows and tabs and its saved tab sets
// (addresses, titles, groups; never the typed text or scroll a set keeps), a few seconds after
// anything changes. The helper seals it for this Windows user (cli-view.sealed). Private windows
// are left out. Agents' and named sessions' browsers do not send it: the CLI asks them directly.
let mirrorTimer = null;
let mirrorAt = 0;
function mirrorSoon() {
  if (IS_AGENT_BUILD || mirrorTimer) return;
  // At most every 30 s: each send starts a helper process and writes a sealed file (review 9,
  // G11: 10 s tripled that idle cost). The list can be up to 30 s old when a window closes.
  const wait = Math.max(4000, mirrorAt + 30000 - Date.now());
  chrome.storage.session.set({ mirrorPending: true }).catch(() => {});
  mirrorTimer = setTimeout(() => { mirrorTimer = null; mirrorAt = Date.now(); chrome.storage.session.set({ mirrorPending: false }).catch(() => {}); void mirrorNow().catch(() => {}); }, wait);
}
// The worker can sleep before the timer fires: the minute alarm sends a view still waiting (review 2, 3.7).
async function mirrorIfPending() {
  const { mirrorPending } = await chrome.storage.session.get({ mirrorPending: false }).catch(() => ({}));
  if (mirrorPending && !mirrorTimer) { await chrome.storage.session.set({ mirrorPending: false }).catch(() => {}); mirrorAt = Date.now(); await mirrorNow().catch(() => {}); }
}
const SET_ID_CHARS = "abcdefghijkmnpqrstuvwxyz23456789";
function newSetId(taken) {
  for (;;) {
    const b = crypto.getRandomValues(new Uint8Array(6));
    const id = [...b].map((x) => SET_ID_CHARS[x % SET_ID_CHARS.length]).join("");
    if (!taken.includes(id)) return id;
  }
}
// A saved tab set's id: made once per name, kept beside the sets (the sets themselves are untouched).
async function tabSetIds(names) {
  const { tabSetIds: ids = {} } = await chrome.storage.local.get({ tabSetIds: {} });
  let changed = false;
  for (const n of names) if (!ids[n]) { ids[n] = newSetId(Object.values(ids)); changed = true; }
  for (const n of Object.keys(ids)) if (!names.includes(n)) { delete ids[n]; changed = true; }
  if (changed) await chrome.storage.local.set({ tabSetIds: ids });
  return ids;
}
async function mirrorNow() {
  const store = await sessionStore();
  const ids = await tabSetIds(Object.keys(store));
  const sets = Object.values(store).map((s) => ({
    id: ids[s.name], name: s.name, savedAt: s.savedAt,
    windows: s.windows.map((w) => ({
      tabs: w.tabs.map((t) => ({ url: t.url, title: t.title || "", pinned: !!t.pinned, active: !!t.active, group: t.group != null && w.groups && w.groups[t.group] ? w.groups[t.group].title || w.groups[t.group].color : null })),
    })),
  })).sort((a, b) => b.savedAt - a.savedAt);
  const [tabs, wins, groups] = await Promise.all([chrome.tabs.query({}), chrome.windows.getAll(), chrome.tabGroups ? chrome.tabGroups.query({}) : []]);
  const gname = new Map(groups.map((g) => [g.id, g.title || g.color]));
  const open = wins.filter((w) => !w.incognito).map((w) => ({
    id: w.id, focused: !!w.focused, state: w.state,
    tabs: tabs.filter((t) => t.windowId === w.id).sort((a, b) => a.index - b.index).map((t) => ({
      id: t.id, url: t.url || t.pendingUrl || "", title: t.title || "", icon: /^https:/.test(t.favIconUrl || "") ? t.favIconUrl : "", active: !!t.active, pinned: !!t.pinned,
      playing: !!t.audible, asleep: !!t.discarded, group: t.groupId > -1 ? gname.get(t.groupId) || null : null,
    })),
  }));
  await native({ type: "cli-view", view: { at: Date.now(), open, sets } });
}

// ---- A pinned site's own icon (New Tab page) -------------------------------------------------
// An open tab of the site first, else the site's page (no cookies): its icon links, then
// /favicon.ico. At most 64 KB, as a data address. No DOM in a worker: the links are read as text.
// At most `max` bytes of a response, read as it arrives: a huge or endless body is cut off, not
// read whole into the worker (review 3, A22). null when over the limit and `strict`.
async function readUpTo(r, max, strict) {
  const reader = r.body && r.body.getReader();
  if (!reader) return null;
  const parts = []; let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) { try { await reader.cancel(); } catch {} if (strict) return null; parts.push(value.slice(0, value.byteLength - (size - max))); size = max; break; }
    parts.push(value);
  }
  return { parts, size };
}
const asDataUrl = (blob) => new Promise((r) => { const f = new FileReader(); f.onload = () => r(f.result); f.onerror = () => r(null); f.readAsDataURL(blob); });
async function iconAt(src) {
  try {
    const r = await fetch(src, { credentials: "omit" });
    if (!r.ok) return null;
    const got = await readUpTo(r, 64000, true);
    if (!got) return null;
    const b = new Blob(got.parts, { type: (r.headers.get("content-type") || "").split(";")[0].trim() });
    const image = /^image\//.test(b.type) || /\.ico(\?|$)/i.test(src);
    if (!image || b.size < 60 || b.size > 64000) return null;
    return asDataUrl(/^image\//.test(b.type) ? b : new Blob([b], { type: "image/x-icon" }));
  } catch { return null; }
}
async function learnIcon(url) {
  let host = "";
  try { host = new URL(url).host; } catch { return null; }
  if (!/^https?:/.test(url)) return null;
  try {
    const t = (await chrome.tabs.query({})).find((x) => { try { return new URL(x.url || "").host === host && /^https:/.test(x.favIconUrl || ""); } catch { return false; } });
    const got = t ? await iconAt(t.favIconUrl) : null;
    if (got) return got;
  } catch {}
  try {
    const r = await fetch(url, { credentials: "omit" });
    if (r.ok && /html/i.test(r.headers.get("content-type") || "")) {
      const got = await readUpTo(r, 300000, false);
      const html = got ? new TextDecoder().decode(await new Blob(got.parts).arrayBuffer()) : "";
      const links = [...html.matchAll(/<link\b[^>]*>/gi)].map((m) => m[0])
        .filter((tag) => /\brel\s*=\s*["']?[^"'>]*\b(icon|apple-touch-icon)\b/i.test(tag))
        .map((tag) => ({ href: (tag.match(/\bhref\s*=\s*["']([^"']+)["']/i) || [])[1], touch: /apple-touch/i.test(tag), size: Math.max(0, ...((tag.match(/\bsizes\s*=\s*["']([^"']+)["']/i) || [, ""])[1].split(/\s+/).map((x) => parseInt(x, 10) || 0))) }))
        .filter((l) => l.href)
        .sort((a, b) => (b.touch - a.touch) || (b.size - a.size));
      for (const l of links.slice(0, 4)) {
        const got = await iconAt(new URL(l.href.replace(/&amp;/g, "&"), r.url).href);
        if (got) return got;
      }
    }
  } catch {}
  return iconAt(new URL("/favicon.ico", url).href);
}

// ---- Global memory and session memory (owner, Nov 16 2026) --------------------------------------
// Onboarding's choices are the browser's (helper: Gamblium\global.sealed, encrypted for this Windows user), read by every session's
// browser, the owner's own Gamblium included. A browser follows them until a person changes its New
// Tab settings in it: each key a person changed in a session (lookOwnKeys, set by the New Tab
// page) is that session's own; every other key follows global memory.
// Notes and to-dos are always a session's own; pinned sites come from global memory only while the
// session has none of its own.
const SESSION_OWN = ["notes", "todos"];
async function followGlobal() {
  if (IS_AGENT_BUILD) return;
  const g = await native({ type: "global-get" }).catch(() => null);
  if (!g || g.ok === false) return;
  const cur = await chrome.storage.local.get({ newtab: null, colours: null, onboarded: false, lookFrom: 0, lookOwnKeys: [], lookOwn: false, pinsSeen: [] });
  // Set before per-key memory (lookOwn): every key is that session's own (review 3, A13).
  if (cur.lookOwn === true && cur.newtab && !(cur.lookOwnKeys || []).length) {
    cur.lookOwnKeys = Object.keys(cur.newtab);
    await chrome.storage.local.set({ lookOwnKeys: cur.lookOwnKeys, lookOwn: false }).catch(() => {});
  }
  if (!g.global || !g.global.look) {
    // No global memory yet (set up before it existed): the browser where onboarding ran (the
    // owner's own profile, not a session's) gives its choices once.
    const inSession = await inSessionFolder();
    if (cur.onboarded && cur.newtab && !inSession) {
      const newtab = { ...cur.newtab };
      for (const k of SESSION_OWN) delete newtab[k];
      await native({ type: "global-set", look: { newtab, colours: cur.colours }, ifEmpty: true }).catch(() => null);
    }
    return;
  }
  // A merge not made yet is made even when this version was already followed: a session running
  // older code followed it without the merge (owner, Nov 16 2026: Work kept an empty name and the
  // automatic clock).
  const { mergedFrom = 0 } = await chrome.storage.local.get({ mergedFrom: 0 });
  // One merge per onboarding run (look.mergeRun), not per write (review 10, H5); older global
  // memory has no run id and its version stands for it.
  const runOf = (look, version) => look.mergeRun || version;
  const mergeDue = g.global.look.merge === 2 && mergedFrom !== runOf(g.global.look, g.global.version);
  const { mergeFix1: fixed } = await chrome.storage.local.get({ mergeFix1: false });
  if (cur.lookFrom >= g.global.version && !mergeDue && (fixed || !mergedFrom)) return;
  cur.mergedFrom = mergedFrom;
  const mine = cur.newtab || {};
  const theirs = g.global.look.newtab || {};
  let own = new Set(Array.isArray(cur.lookOwnKeys) ? cur.lookOwnKeys : []);
  // Global memory written by the onboarding of this update (look.merge 2; owner, Nov 16 2026):
  // every session follows it once again, its own keys set aside. What it had before is kept in
  // `newtabBefore` so nothing is lost.
  const merge = g.global.look.merge === 2 && cur.mergedFrom !== runOf(g.global.look, g.global.version);
  // What a session chose for itself wins over global memory: its pins, its look and the place of
  // its cards (owner, Nov 16 2026). What it never chose (name, time, search) follows global.
  const KEEP_OWN = ["layout", "widgets", "backdrop", "clockSize", "zones", "pins"];
  const { newtabBefore, mergeFix1 } = await chrome.storage.local.get({ newtabBefore: null, mergeFix1: false });
  if (merge) {
    // The first backup stays: a later merge never writes over what the session had before them all.
    if (!newtabBefore) await chrome.storage.local.set({ newtabBefore: { at: Date.now(), newtab: mine, lookOwnKeys: [...own] } }).catch(() => {});
    own = new Set([...own].filter((k) => KEEP_OWN.includes(k)));
  }
  // Once, for sessions merged by the first rule (which set every key aside): their own placement,
  // cards and look come back from the backup (owner, Nov 16 2026: Work lost its own layout).
  let repaired = false;
  if (!mergeFix1 && newtabBefore && newtabBefore.newtab && cur.mergedFrom && !merge) {
    const before = newtabBefore.newtab;
    const wasOwn = new Set(Array.isArray(newtabBefore.lookOwnKeys) ? newtabBefore.lookOwnKeys : []);
    for (const k of ["layout", "widgets", "backdrop", "clockSize", "zones"]) {
      if (wasOwn.has(k) && k in before) { mine[k] = before[k]; own.add(k); repaired = true; }
    }
  }
  // Global memory, then this session's own keys over it.
  const newtab = { ...mine, ...theirs };
  for (const k of own) if (k in mine) newtab[k] = mine[k];
  for (const k of SESSION_OWN) newtab[k] = mine[k] ?? (k === "notes" ? "" : []);
  // Name and clock: global's when it has one, the session's own when global leaves it empty.
  for (const k of ["name", "clock"]) if (!own.has(k) && (theirs[k] === undefined || theirs[k] === "" || theirs[k] === "auto") && mine[k]) newtab[k] = mine[k];
  // Pins are added, never replaced: global pins this session has not had yet join its own, in
  // global's order after its own; one it removed is not brought back (pinsSeen).
  const seen = new Set(Array.isArray(cur.pinsSeen) ? cur.pinsSeen : []);
  const pinKey = (u) => String(u || "").replace(/#.*$/, "").replace(/\/$/, "").toLowerCase();
  const pins = Array.isArray(mine.pins) ? [...mine.pins] : [];
  for (const p of theirs.pins || []) {
    const k = pinKey(p.url);
    if (seen.has(k) || pins.some((q) => pinKey(q.url) === k)) { seen.add(k); continue; }
    // Left out only for want of room: not marked seen, so it joins when a place is free (H19).
    if (pins.length < 16) { pins.push(p); seen.add(k); }
  }
  for (const p of pins) seen.add(pinKey(p.url));
  newtab.pins = pins;
  await chrome.storage.local.set({ newtab, colours: g.global.look.colours ?? null, onboarded: true, lookFrom: g.global.version, pinsSeen: [...seen], lookOwnKeys: [...own], mergeFix1: true, ...(merge ? { mergedFrom: runOf(g.global.look, g.global.version) } : {}) });
  if (repaired) console.log("global memory: this session's own layout, cards and look are back");
}
let followAt = 0;
const followSoon = () => { if (Date.now() - followAt < 30000) return; followAt = Date.now(); void followGlobal().catch(() => {}); };
setTimeout(followSoon, 0);
chrome.tabs.onCreated.addListener(() => followSoon());
for (const ev of ["onCreated", "onRemoved", "onMoved", "onAttached", "onDetached", "onActivated"]) chrome.tabs[ev].addListener(() => mirrorSoon());
chrome.tabs.onUpdated.addListener((_id, c, tab) => {
  if (c.url || c.pinned !== undefined || c.groupId !== undefined) return mirrorSoon();
  // A hidden tab's title or icon (an unread counter, a timer) does not change what is listed.
  if ((c.title || c.favIconUrl) && tab && tab.active) mirrorSoon();
});
chrome.windows.onRemoved.addListener(() => mirrorSoon());

setTimeout(() => mirrorSoon(), 0); // after the whole script has run: IS_AGENT_BUILD is defined further down

// Who is saving: a stable id for this profile, its label, and its folder.
async function profileInfo() {
  let { profileId, profileLabel } = await chrome.storage.local.get({ profileId: null, profileLabel: "" });
  if (!profileId) {
    profileId = crypto.randomUUID();
    await chrome.storage.local.set({ profileId });
  }
  const ping = await native({ type: "ping" });
  const browser = (navigator.userAgent.match(/Chrome\/[\d.]+/) || [null])[0];
  return { id: profileId, label: profileLabel || null, userDataDir: ping.ok ? ping.userDataDir || "(default)" : null, browser };
}

const withTimeout = (promise, ms) => Promise.race([promise, new Promise((r) => setTimeout(() => r(null), ms))]);

// Scroll position, form text and sessionStorage of the pages we are allowed to
// look at. A frozen page answers only when it wakes, so each gets a short wait.
async function capturePages(tabs) {
  const pages = {};
  const zooms = {};
  await Promise.all(
    tabs.filter((t) => !t.discarded && /^https?:/.test(t.url || "")).map(async (t) => {
      try {
        zooms[t.id] = await withTimeout(chrome.tabs.getZoom(t.id), 1000);
      } catch {
        // No zoom for this tab.
      }
      try {
        const r = await withTimeout(chrome.scripting.executeScript({ target: { tabId: t.id }, func: capturePage }), 1500);
        if (r && r[0] && r[0].result) pages[t.id] = r[0].result;
      } catch {
        // No permission for this site, or the page does not allow scripts.
      }
    }),
  );
  return { pages, zooms };
}

async function sessionSave({ name, scope, windowId, closeAfter, withPages }) {
  const clean = cleanName(name);
  if (!clean) return { ok: false, error: "Give the session a name." };
  // Never a private window's tabs: each is an anonymous session with nothing kept.
  let tabs = (await allTabs()).filter((t) => !t.incognito);
  if (scope === "window") tabs = tabs.filter((t) => t.windowId === windowId);
  const groups = chrome.tabGroups ? await chrome.tabGroups.query({}) : [];
  const { pages, zooms } = withPages === false ? { pages: {}, zooms: {} } : await capturePages(tabs);
  const settings = await chrome.storage.local.get(SETTINGS_KEYS);
  // With the VPN on, the proxy is this run's Tor, dead at the next start: the one from before the VPN is kept.
  const { vpnWanted, vpnBefore } = await chrome.storage.local.get({ vpnWanted: false, vpnBefore: null });
  settings.proxy = vpnWanted ? (vpnBefore ? { ok: true, ...proxySummary(vpnBefore) } : null) : await proxyGet().catch(() => null);
  const { session, skipped } = snapshot(clean, tabs, groups, Date.now(), {
    windows: await chrome.windows.getAll(),
    pages,
    zooms,
    profile: await profileInfo(),
    settings,
    ui: settings.ui || null,
  });
  if (!session.windows.length) return { ok: false, error: "Nothing here can be reopened later." };
  await saveSessions(withSession(await sessionStore(), session));
  if (closeAfter) {
    const ids = [...new Set(tabs.map((t) => t.windowId))];
    const all = await chrome.windows.getAll();
    // Closing the last window would quit the browser: leave an empty one.
    if (all.every((w) => ids.includes(w.id))) await chrome.windows.create({});
    for (const id of ids) await chrome.windows.remove(id).catch(() => {});
  }
  return { ok: true, name: clean, windows: session.windows.length, ...session.notes };
}

// "Sleep" in Tabs and memory: the list on screen can be seconds old, and the extension may have
// put the tab to sleep meanwhile (it does so within seconds when memory is short). Asking the
// browser again then failed with "Cannot discard tab with id: N" (owner, Nov 23 2026: Gmail).
// So each tab is looked at first, and a tab that is asleep by the end counts as done.
async function sleepTabs(tabIds) {
  const out = { ok: true, slept: 0, already: 0, showing: 0, gone: 0, failed: 0 };
  for (const id of (Array.isArray(tabIds) ? tabIds : []).filter((x) => Number.isInteger(x))) {
    const t = await chrome.tabs.get(id).catch(() => null);
    if (!t) { out.gone++; continue; }
    if (t.discarded) { out.already++; continue; }
    if (t.active) { out.showing++; continue; }
    try {
      await discardTab(id);
      out.slept++;
    } catch {
      const now = await chrome.tabs.get(id).catch(() => null);
      if (!now) out.gone++;
      else if (now.discarded) out.already++;
      else out.failed++;
    }
  }
  return out;
}

// Put a freshly created background tab to sleep before it loads.
async function sleepSoon(tabId) {
  for (const waitMs of [400, 1500, 4000]) {
    await new Promise((r) => setTimeout(r, waitMs));
    try {
      const t = await chrome.tabs.get(tabId);
      if (t.active || t.discarded) return;
      await discardTab(tabId);
      return;
    } catch {
      // Not ready to sleep yet, or already closed; try again or give up.
    }
  }
}

// Scroll position, form text and zoom waiting for a restored tab to load.
// A sleeping tab gets a new id when it wakes, so the address is checked too.
async function applyPending(tabId) {
  const { pendingPages } = await chrome.storage.session.get({ pendingPages: {} });
  let tab = await chrome.tabs.get(tabId).catch(() => null);
  if (!tab) return;
  const key = Object.keys(pendingPages).find((k) => Number(k) === tabId || pendingPages[k].url === (tab.pendingUrl || tab.url));
  if (!key) return;
  const pending = pendingPages[key];
  for (let i = 0; i < 60 && tab && (tab.status !== "complete" || tab.discarded); i++) {
    await new Promise((r) => setTimeout(r, 250));
    tab = await chrome.tabs.get(tabId).catch(() => null);
  }
  if (!tab) return;
  delete pendingPages[key];
  await chrome.storage.session.set({ pendingPages });
  if (pending.zoom) await chrome.tabs.setZoom(tabId, pending.zoom).catch(() => {});
  if (pending.page) {
    await chrome.scripting.executeScript({ target: { tabId }, func: restorePage, args: [pending.page] }).catch(() => {});
  }
}

// Fires only when the user switches tabs, which is when a restored tab wakes.
chrome.tabs.onActivated.addListener(({ tabId }) => {
  applyPending(tabId);
});

async function sessionRestore({ name, withSettings }) {
  const s = (await sessionStore())[name];
  if (!isValidSession(s)) return { ok: false, error: "That session is missing or damaged." };
  const { pendingPages } = await chrome.storage.session.get({ pendingPages: {} });
  let opened = 0;
  let focusLast = null;
  for (const w of s.windows) {
    const showing = Math.max(0, w.tabs.findIndex((t) => t.active));
    const win = await chrome.windows.create({ url: w.tabs[showing].url, focused: true, ...placement(w) });
    if (w.state && w.state !== "normal") await chrome.windows.update(win.id, { state: w.state }).catch(() => {});
    if (w.focused) focusLast = win.id;
    const ids = new Array(w.tabs.length);
    ids[showing] = win.tabs[0].id;
    for (let i = 0; i < w.tabs.length; i++) {
      if (i === showing) continue;
      const t = await chrome.tabs.create({ windowId: win.id, url: w.tabs[i].url, active: false, index: i });
      ids[i] = t.id;
      sleepSoon(t.id);
    }
    for (let i = 0; i < w.tabs.length; i++) {
      const t = w.tabs[i];
      if (t.pinned) await chrome.tabs.update(ids[i], { pinned: true }).catch(() => {});
      if (t.muted) await chrome.tabs.update(ids[i], { muted: true }).catch(() => {});
      if (t.page || t.zoom) pendingPages[ids[i]] = { url: t.url, page: t.page || null, zoom: t.zoom || null };
    }
    if (chrome.tabGroups) {
      for (let g = 0; g < w.groups.length; g++) {
        const tabIds = ids.filter((_, i) => w.tabs[i].group === g);
        if (!tabIds.length) continue;
        try {
          const groupId = await chrome.tabs.group({ tabIds, createProperties: { windowId: win.id } });
          await chrome.tabGroups.update(groupId, w.groups[g]);
        } catch {
          // Groups are a nicety; the tabs are open either way.
        }
      }
    }
    await chrome.storage.session.set({ pendingPages });
    applyPending(ids[showing]);
    opened += w.tabs.length;
  }
  if (focusLast !== null) await chrome.windows.update(focusLast, { focused: true }).catch(() => {});
  let settingsRestored = false;
  if (withSettings && s.settings) {
    const { proxy, ...stored } = s.settings;
    await chrome.storage.local.set(stored);
    if (proxy && proxy.ok && proxy.mode !== "other") await proxySet(proxy).catch(() => {});
    settingsRestored = true;
  }
  return { ok: true, tabs: opened, windows: s.windows.length, settingsRestored, from: s.profile || null };
}

async function sessionDelete({ name }) {
  await saveSessions(withoutSession(await sessionStore(), name));
  return { ok: true };
}

async function sessionImport({ session }) {
  if (!isValidSession(session)) return { ok: false, error: "That file is not a Gamblium session." };
  const clean = { ...session, name: cleanName(session.name) || "Imported session" };
  await saveSessions(withSession(await sessionStore(), clean));
  return { ok: true, name: clean.name };
}

// ---- Native host --------------------------------------------------------------
// The Rust helper (gamblium.exe native-host) does what an extension cannot:
// per-process numbers, and the security tools with their scope rule.

const NATIVE_HOST = "com.gamblium.host";
const NATIVE_TYPES = new Set([
  "closed-all", "open-in-main", "lyrics-style-get", "lyrics-style-set", "lyrics-knob-upload",
  "session-fork", "fork-cookies", "fork-done", "fork-ask", "fork-ask-done", "cli-view",
  "ping", "code-stamp", "stats", "freeze", "thaw", "trim", "lift-extension", "brand-get", "brand-set", "restart", "dl-start", "dl-list", "dl-cancel", "dl-resume", "dl-forget", "dl-action", "open-folder", "open-tor", "welcome-done", "bring-scan", "login-list", "login-save", "login-remove", "login-fill", "skill-targets", "skill-install", "skill-bundle", "browser-tool", "update-check", "update-status", "update-restart", "capture-window", "capture-piece", "seal", "open", "pdf-read", "start-main", "global-get", "global-set", "named-sessions", "permit-check", "permit-get", "permit-set", "scope-list", "scope-add", "scope-check", "trace", "pentest-send", "pentest-burst", "pentest-log", "vpn-on", "vpn-off", "vpn-status", "vpn-renew", "phone-start", "phone-status", "phone-stop", "phone-firewall", "ocr", "cpu-cap", "media-info", "media-get", "media-logins", "media-login-forget", "toolbar-icons", "link-rules", "link-rule-remove", "audit", "scan", "cve",
]);

// What the helper fetches goes out the way the browser does (netroute.js): through the VPN or the
// proxy, or not at all.
async function withBrowserRoute(request) {
  const incognito = !!request.private;
  const { value } = await chrome.proxy.settings.get({ incognito }).catch(() => chrome.proxy.settings.get({ incognito: false }));
  const { vpnWanted } = await chrome.storage.local.get({ vpnWanted: false });
  return withRoute(request, value, vpnWanted);
}

const callHelper = helperCaller((request) => chrome.runtime.sendNativeMessage(NATIVE_HOST, request));

async function native(request) {
  if (!request || !NATIVE_TYPES.has(request.type)) return { ok: false, error: "unknown helper request" };
  if (needsRoute(request)) {
    const routed = await withBrowserRoute(request).catch((e) => ({ error: `The browser's proxy could not be read: ${String(e?.message || e)}` }));
    if (routed.error) return { ok: false, error: routed.error, route: routed.route === true };
    request = routed.request;
  }
  try {
    return await callHelper(request);
  } catch (e) {
    return {
      ok: false,
      helperMissing: true,
      error: "The Gamblium helper is not reachable. Run: gamblium install-host (" + String(e && e.message ? e.message : e) + ")",
    };
  }
}

// ---- Colour scheme of our own pages ----------------------------------------------
// Our pages cannot read browser prefs, so they cannot see which theme the
// launcher applied. The helper can: once per browser start we ask it, and when
// the theme is a different one from last time, our pages switch to its scheme.
// A scheme the user picks in Settings afterwards stands until the theme changes.

async function syncLaunchScheme() {
  const { launchChecked } = await chrome.storage.session.get({ launchChecked: false });
  if (launchChecked) return;
  const ping = await native({ type: "ping" });
  // No answer (a busy start): asked again at the next check, every 30 s,
  // until the helper answers. Giving up once left a whole session unfrozen.
  if (ping && ping.ok !== false) await chrome.storage.session.set({ launchChecked: true });
  // Did the launcher set this browser up for freezing by the extension?
  await chrome.storage.local.set({ launchFreeze: ping.ok === false ? null : ping.freeze === true });
  // Are light-only websites darkened this start? Then their links get a colour that reads.
  if (ping.ok !== false) await chrome.storage.local.set({ forceDarkPages: ping.forceDark === true });
  // A pen-test profile (gamblium launch --pentest): the right-click menu puts Inspect first (content/menu.js reads it).
  if (ping.ok !== false) await chrome.storage.local.set({ pentestProfile: ping.pentest === true });
  // The toolbar button is the menu (the four pips; Brave's own menu button is hidden in the copy),
  // drawn in the ink that reads on this theme's toolbar.
  if (ping.ok !== false) {
    const ink = menuInkOfTheme(ping.theme);
    chrome.action.setIcon({ path: { 16: `ui/icons/menu-${ink}-16.png`, 32: `ui/icons/menu-${ink}-32.png` } }).catch(() => {});
  }
  const scheme = ping.ok === false ? null : schemeOfTheme(ping.theme);
  if (!scheme) return;
  const { launchTheme } = await chrome.storage.local.get({ launchTheme: null });
  if (launchTheme !== ping.theme) await chrome.storage.local.set({ launchTheme: ping.theme, scheme });
}
syncLaunchScheme();
// The helper raises this extension's process from idle priority; the browser may reset it, so
// again now and then, but not on every worker start and alarm (a helper process each minute).
async function liftSoon() {
  const { liftedAt = 0 } = await chrome.storage.session.get({ liftedAt: 0 }).catch(() => ({}));
  if (Date.now() - liftedAt < 10 * 60000) return;
  await chrome.storage.session.set({ liftedAt: Date.now() }).catch(() => {});
  native({ type: "lift-extension" });
}
liftSoon();

// ---- Links on darkened websites (darklinks.js, content/darklinks.js) -----------------
// Only while the browser darkens light-only websites and a colour is chosen (Settings >
// Appearance; cyan unless changed). Checked every time the worker starts, not only on
// onStartup, which a profile may not see.
// From the page's first byte, the stylesheet with it, so no link is painted in another colour
// first; the colours the page needs are kept ready (darkLinksVars), with no message per page.
const DARK_LINKS_SCRIPT = { id: "gamblium-darklinks", js: ["content/darklinks.js"], css: ["content/darklinks.css"], matches: ["http://*/*", "https://*/*"], runAt: "document_start", allFrames: true, persistAcrossSessions: true };
async function darkLinksRegister() {
  const { forceDarkPages = false, darkLinks = null } = await chrome.storage.local.get({ forceDarkPages: false, darkLinks: null });
  const shown = linkColours(darkLinks);
  const vars = shown ? { link: beforeDarkening(shown.link), visited: beforeDarkening(shown.visited) } : null;
  await chrome.storage.local.set({ darkLinksVars: vars });
  const want = forceDarkPages && !!shown;
  const have = await chrome.scripting.getRegisteredContentScripts({ ids: [DARK_LINKS_SCRIPT.id] }).catch(() => []);
  // An earlier build registered it later in the page and without the stylesheet: registered again.
  if (want && have.length && (have[0].runAt !== "document_start" || !have[0].css?.length)) {
    await chrome.scripting.unregisterContentScripts({ ids: [DARK_LINKS_SCRIPT.id] }).catch(() => {});
    have.length = 0;
  }
  if (want && !have.length) await chrome.scripting.registerContentScripts([DARK_LINKS_SCRIPT]).catch(() => {});
  if (!want && have.length) await chrome.scripting.unregisterContentScripts({ ids: [DARK_LINKS_SCRIPT.id] }).catch(() => {});
}
darkLinksRegister();
chrome.storage.onChanged.addListener((c, area) => {
  if (area === "local" && (c.forceDarkPages || c.darkLinks)) darkLinksRegister();
});


// ---- First run ---------------------------------------------------------------------
// A profile that has not been through the welcome page gets it once, in a tab.
// The page sets chrome.storage.local "onboarded" when the user finishes or skips.
async function welcomeOnce() {
  // Not in a browser with no window: the launcher's one-time hidden start (private-window access)
  // is a full start of the profile, and the welcome "shown" there was never seen (owner, 1.0.0:
  // a fresh install had no onboarding). `welcomeSeen` replaces `welcomeShown`, which that hidden
  // start set, so profiles it caught get the welcome once.
  if (IS_AGENT_BUILD || NO_WINDOW) return;
  // A test window, an agent's or a pen-test profile (the launcher says so):
  // no welcome page in front. Nothing is marked, so a normal start later
  // still shows it.
  const ping = await native({ type: "ping" });
  // Onboarding once more after this update (owner, Nov 16 2026), in the first window a person
  // opens, whichever it is (the neutral window the icon opens, a session's, their own Gamblium):
  // what is chosen there is global memory that every session follows. Once for all: when global
  // memory is of this form (merge 2) no window asks again. Until then every start of a window a
  // person looks at shows it (a PDF's window too), once per start (owner, Nov 16 2026: "a feature").
  const g = await native({ type: "global-get" }).catch(() => null);
  const { welcomeAsked } = await chrome.storage.session.get({ welcomeAsked: false }).catch(() => ({ welcomeAsked: false }));
  const again = !!(ping && ping.seen) && !welcomeAsked && !(g && g.global && g.global.look && g.global.look.merge >= 2);
  if (again) {
    // Global memory applied here first, so the page opens on it, not on defaults that its first
    // change would then write over every session (review 10, H17).
    await followGlobal().catch(() => {});
    const url = chrome.runtime.getURL("ui/welcome.html");
    if (await fetch(url).then((r) => r.ok, () => false)) {
      await chrome.storage.session.set({ welcomeAsked: true }).catch(() => {});
      await chrome.storage.local.set({ welcomeSeen: true });
      // A new install's mark is used up here too, or the next start shows it a second time
      // (review 10, H4).
      if (ping.newInstall) native({ type: "welcome-done" });
      chrome.tabs.create({ url: "chrome://newtab/#/welcome" });
    }
    return;
  }
  // Global memory done (merge 2): the person went through it in some window; not again here.
  // A new install still shows it once (owner, Nov 14 2026; `install --remove` keeps global memory).
  if (g && g.global && g.global.look && g.global.look.merge >= 2 && !(ping && ping.newInstall)) return;
  if (ping && ping.welcome === false) return;
  // Gamblium installed anew (not updated): the welcome shows again, even in a profile that went
  // through it before (owner, Nov 14 2026).
  const fresh = !!(ping && ping.newInstall);
  const { onboarded, welcomeSeen } = await chrome.storage.local.get({ onboarded: false, welcomeSeen: false });
  if (!fresh && (onboarded || welcomeSeen)) return;
  const url = chrome.runtime.getURL("ui/welcome.html");
  // The page ships with the design session's work; without it there is nothing to show.
  if (!(await fetch(url).then((r) => r.ok, () => false))) return;
  await chrome.storage.local.set({ welcomeSeen: true });
  if (fresh) native({ type: "welcome-done" });
  // Opened inside the new tab page, so the address bar stays clean.
  chrome.tabs.create({ url: "chrome://newtab/#/welcome" });
}
chrome.runtime.onInstalled.addListener(welcomeOnce);
chrome.runtime.onStartup.addListener(welcomeOnce);

// The browser opens its first tab before it knows this extension supplies the
// new tab page, so that tab shows Brave's own page (owner, Nov 13 2026: "this
// is the tab I see; where is our new tab?"). Once we are up, a new-tab tab
// that is not one of our pages is loaded again and becomes ours. A tab showing
// our page is one of this extension's contexts; private windows keep Brave's
// page (an extension cannot replace it there).
// The same for every tab of ours the browser brought back before this extension was ready: a New
// Tab drawn by Brave's own page, or one of our pages (Sessions, Tabs and memory) that did not
// load. After an unpack the browser starts later and its tabs came back after the 3 s this
// looked (owner, Nov 16 2026: restored tabs looked like plain Brave until reloaded). Looked at
// over the first 30 s of a browser run, and whenever such a tab is opened.
const OUR_PAGE = new RegExp("^" + chrome.runtime.getURL("").replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
const isNewTab = (u) => /^chrome:\/\/newtab\/?(#.*)?$/.test(u || "");
async function notOurs(tabs) {
  const ours = new Set((await chrome.runtime.getContexts({ contextTypes: ["TAB"] }).catch(() => [])).map((c) => c.tabId));
  return tabs.filter((t) => !t.incognito && !t.discarded && t.status === "complete" && !ours.has(t.id) && (isNewTab(t.pendingUrl || t.url) || OUR_PAGE.test(t.url || "")));
}
async function ownTheFirstNewTab() {
  for (const t of await notOurs(await allTabs())) await chrome.tabs.reload(t.id).catch(() => {});
}
chrome.runtime.onInstalled.addListener(ownTheFirstNewTab);
chrome.runtime.onStartup.addListener(ownTheFirstNewTab);
browserStart.then(() => {
  if (Date.now() - browserStartAt > 30000) return;
  for (const ms of [0, 1000, 2500, 5000, 9000, 15000, 30000]) setTimeout(() => void ownTheFirstNewTab().catch(() => {}), ms);
});
chrome.tabs.onActivated.addListener(async ({ tabId }) => {
  const t = await chrome.tabs.get(tabId).catch(() => null);
  if (!t) return;
  for (const bad of await notOurs([t])) await chrome.tabs.reload(bad.id).catch(() => {});
});

// The user's own colours (Settings > Appearance) are told to the helper, so
// the launcher can dress the browser's frame in them at the next start and
// tell websites whether the browser is light or dark.
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.colours) native({ type: "brand-set", colours: changes.colours.newValue ?? null });
});

// ---- Per-tab memory and CPU -----------------------------------------------------
// The helper reads every browser process; frames tell us which process a tab
// lives in. CPU needs two readings, so the first answer has memory only.

let previousReading = null;

async function tabStats() {
  const reading = await native({ type: "stats" });
  if (!reading.ok) return reading;
  const tabs = await allTabs();
  const framesByTab = {};
  await Promise.all(
    tabs.filter((t) => !t.discarded).map(async (t) => {
      try {
        const frames = await chrome.webNavigation.getAllFrames({ tabId: t.id });
        framesByTab[t.id] = (frames || []).map((f) => f.processId);
      } catch {
        // The tab closed while we were asking.
      }
    }),
  );
  // Our pop-out window is a tab of its own (about:blank) drawn by the video tab's process: it was
  // listed as "about:blank" with that tab's memory again (owner, Nov 20 2026). It is left out, and
  // the tab it came from says "popped out".
  const popped = new Set(await pipTabs(tabs));
  const poppedPids = new Set([...popped].flatMap((id) => framesByTab[id] || []));
  const perWindow = {};
  for (const t of tabs) perWindow[t.windowId] = (perWindow[t.windowId] || 0) + 1;
  const isPopout = (t) => popped.size && perWindow[t.windowId] === 1 && /^about:blank/.test(t.url || t.pendingUrl || "") && (framesByTab[t.id] || []).some((p) => poppedPids.has(p));
  const shownTabs = tabs.filter((t) => !isPopout(t));
  const result = attribute(shownTabs, framesByTab, reading, previousReading);
  for (const r of result.tabs) if (popped.has(r.tabId)) r.poppedOut = true;
  previousReading = { at_ms: reading.at_ms, processes: reading.processes.map((p) => ({ pid: p.pid, cpu_ms: p.cpu_ms })) };
  const tabGroups = chrome.tabGroups ? await chrome.tabGroups.query({}).catch(() => []) : [];
  const { groupLimits = {} } = await chrome.storage.local.get({ groupLimits: {} });
  const groups = groupTotals(result.tabs, tabGroups).map((g) => ({ ...g, limit: (g.title && groupLimits[g.title]) || null }));
  return { ok: true, ...result, groups, systemAvailableMb: reading.system_available_mb };
}

// Limits per tab group (by name), checked with the minute alarm while any limit is set: a group
// over its memory has its hidden tabs put to sleep, over its processor has them frozen.
async function enforceGroupLimits() {
  const { groupLimits = {} } = await chrome.storage.local.get({ groupLimits: {} });
  if (!Object.keys(groupLimits).length || !chrome.tabGroups) return;
  const stats = await tabStats();
  if (!stats.ok) return;
  const tabGroups = await chrome.tabGroups.query({}).catch(() => []);
  const plan = groupLimitPlan(stats.tabs, tabGroups, groupLimits, new Set(await awakeTabs()));
  for (const id of plan.sleep) if (!(await inCall(id))) await discardTab(id).catch(() => null);
  for (const id of plan.freeze) await setLifecycle(id, "frozen");
  if (plan.sleep.length || plan.freeze.length) await chrome.storage.local.set({ groupLimitLog: { at: new Date().toISOString(), ...plan } });
}

// ---- Proxy ----------------------------------------------------------------------
// One setting for the whole profile (that is all Chromium offers an extension).
// A "pen-test window" is therefore a pen-test profile.

async function proxyGet() {
  const got = await chrome.proxy.settings.get({ incognito: false });
  return { ok: true, ...proxySummary(got.value), controlledBy: got.levelOfControl };
}

async function proxySet(input) {
  const r = proxyConfig(input);
  if (!r.ok) return r;
  if (r.config.mode === "system") await chrome.proxy.settings.clear({ scope: "regular" });
  else await chrome.proxy.settings.set({ value: r.config, scope: "regular" });
  return proxyGet();
}

// ---- VPN over Tor (owner, Dec 18 2026) -------------------------------------------
// "A built-in VPN using the Tor Brave provides, rerouted so it can be used in a normal session."
// The helper runs one shared Tor (tor.rs, Brave's own client) for every session that switches the
// VPN on; this profile's proxy then points at it (SOCKS5: names are looked up through Tor too).
// While on: WebRTC may not go around the proxy and the browser does not look names up ahead of
// time, so neither leaks the real address. If Tor stops, pages fail rather than go out directly;
// the 1-minute alarm starts it again. Not perfect anonymity: a login or the browser's fingerprint
// can still say who you are, and exit nodes see plain http. Switching off puts back the proxy that
// was set before.
const VPN_POLL_MS = 1000;
const VPN_WAIT_MS = 100000;
let vpnPolling = null;

async function vpnShown(st) {
  const on = st?.state === "on";
  const text = on ? "Tor" : st?.state === "starting" ? `${st.progress ?? 0}%` : "";
  // An update that is ready keeps its mark: "Restart to update" matters more.
  if ((await chrome.action.getBadgeText({}).catch(() => "")) === "\u2191") return;
  chrome.action.setBadgeText({ text }).catch(() => {});
  if (on || st?.state === "starting") chrome.action.setBadgeBackgroundColor({ color: on ? "#16A34A" : "#D97706" }).catch(() => {});
}

async function vpnApply(port) {
  await chrome.proxy.settings.set({ scope: "regular", value: { mode: "fixed_servers", rules: { singleProxy: { scheme: "socks5", host: "127.0.0.1", port }, bypassList: ["<local>"] } } });
  await chrome.privacy.network.webRTCIPHandlingPolicy.set({ value: "disable_non_proxied_udp" }).catch(() => {});
  await chrome.privacy.network.networkPredictionEnabled.set({ value: false }).catch(() => {});
  await chrome.storage.local.set({ vpnPort: port });
  // Where the traffic comes out now (asked of the Tor Project through the VPN itself).
  const exit = await fetch("https://check.torproject.org/api/ip", { cache: "no-store" }).then((r) => r.json()).catch(() => null);
  await chrome.storage.local.set({ vpnExit: exit && typeof exit.IP === "string" ? { ip: exit.IP, tor: exit.IsTor === true, at: Date.now() } : null });
}

// Waits for the shared Tor to connect, then routes this profile through it.
function vpnWait() {
  if (vpnPolling) return vpnPolling;
  vpnPolling = (async () => {
    const until = Date.now() + VPN_WAIT_MS;
    try {
      while (Date.now() < until) {
        const { vpnWanted } = await chrome.storage.local.get({ vpnWanted: false });
        if (!vpnWanted) return { state: "off" };
        const st = await native({ type: "vpn-status" }).catch(() => null);
        await chrome.storage.local.set({ vpnLast: st });
        await vpnShown(st);
        if (st?.state === "on") {
          await vpnApply(st.port);
          await vpnShown(st);
          return st;
        }
        if (st?.state === "error") return st;
        if (st?.state === "off") {
          const again = await native({ type: "vpn-on" }).catch(() => null);
          if (again?.ok === false) return { state: "error", error: again.error };
        }
        await new Promise((r) => setTimeout(r, VPN_POLL_MS));
      }
      return { state: "error", error: "Tor did not connect in time (a blocked network?)" };
    } finally {
      vpnPolling = null;
    }
  })();
  return vpnPolling;
}

async function vpnOn() {
  const before = await chrome.proxy.settings.get({ incognito: false });
  if (before.levelOfControl === "controlled_by_other_extensions" || before.levelOfControl === "not_controllable") {
    return { ok: false, error: "This window's proxy is set by the browser's start (a pen-test session?), so Tor cannot change it." };
  }
  const { vpnWanted, vpnBefore } = await chrome.storage.local.get({ vpnWanted: false, vpnBefore: null });
  // The proxy that was set before the VPN, to put back on switching off (only the first time).
  if (!vpnWanted || !vpnBefore) await chrome.storage.local.set({ vpnBefore: before.levelOfControl === "controlled_by_this_extension" ? before.value : { mode: "system" } });
  const r = await native({ type: "vpn-on" }).catch((e) => ({ ok: false, error: String(e?.message || e) }));
  if (!r || r.ok === false) return { ok: false, error: r?.error || "The helper did not answer." };
  await chrome.storage.local.set({ vpnWanted: true });
  return { ok: true, ...(await vpnWait()) };
}

async function vpnOff() {
  await chrome.storage.local.set({ vpnWanted: false });
  const { vpnBefore } = await chrome.storage.local.get({ vpnBefore: null });
  if (vpnBefore && vpnBefore.mode && vpnBefore.mode !== "system") await chrome.proxy.settings.set({ scope: "regular", value: vpnBefore });
  else await chrome.proxy.settings.clear({ scope: "regular" });
  await chrome.privacy.network.webRTCIPHandlingPolicy.clear({}).catch(() => {});
  await chrome.privacy.network.networkPredictionEnabled.clear({}).catch(() => {});
  await chrome.storage.local.remove(["vpnBefore", "vpnPort", "vpnExit", "vpnLast"]);
  await native({ type: "vpn-off" }).catch(() => null);
  await vpnShown({ state: "off" });
  return { ok: true, state: "off" };
}

// A new exit for everyone on the VPN: Tor starts again with new circuits.
async function vpnRenew() {
  const { vpnWanted } = await chrome.storage.local.get({ vpnWanted: false });
  if (!vpnWanted) return { ok: false, error: "Tor is off." };
  const r = await native({ type: "vpn-renew" }).catch(() => null);
  if (r?.ok === false) return r;
  return { ok: true, ...(await vpnWait()) };
}

async function vpnState() {
  const { vpnWanted, vpnLast, vpnExit } = await chrome.storage.local.get({ vpnWanted: false, vpnLast: null, vpnExit: null });
  if (!vpnWanted) return { ok: true, state: "off" };
  const st = vpnPolling ? vpnLast : await native({ type: "vpn-status" }).catch(() => null);
  return { ok: true, ...(st || { state: "starting", progress: 0 }), exit: vpnExit };
}

// At every worker start, and each minute: a VPN that was on is kept on (a new port after Tor
// started again; Tor stopped by a crash is started again).
async function vpnKeep() {
  const { vpnWanted, vpnPort } = await chrome.storage.local.get({ vpnWanted: false, vpnPort: null });
  if (!vpnWanted || vpnPolling) return;
  const st = await native({ type: "vpn-status" }).catch(() => null);
  if (st?.state === "on" && st.port === vpnPort) return vpnShown(st);
  if (st?.state !== "on") await native({ type: "vpn-on" }).catch(() => null);
  vpnWait();
}
vpnKeep();

// ---- Agent bridge ---------------------------------------------------------------
// When switched on, a long-lived connection to the helper lets `gamblium ctl`
// send commands to this browser. It is on by default only in the agent
// profile (whose copy of the extension may look at every page); on any other
// profile the user switches it on.

const IS_AGENT_BUILD = (chrome.runtime.getManifest().host_permissions || []).includes("<all_urls>");
if (IS_AGENT_BUILD && rawDebugger) {
  agentNet = makeNet({
    raw: rawDebugger, holds: agentHolds, noWindow: NO_WINDOW, version: chrome.runtime.getManifest().version,
    touch: (tabId) => noteTouch(tabId),
    offscreen: () => watchReader(),
    records: async (filter) => { await capLoad(); return listRecords(cap, filter, 1000).reverse(); },
  });
}
const ctl = makeCtl({
  net: agentNet,
  native: (request) => native(request),
  // No helper, no answer: not allowed.
  permit: async (command) => {
    const r = await native({ type: "permit-check", what: "settings", command });
    return r && r.ok ? r : { allowed: false, asked: false };
  },
  profileInfo: () => profileInfo(),
  frozenTabs: () => frozenByUs(),
  touch: (tabId, group, op) => agentTouch(tabId, group, op),
  idMaps: () => tabIdMaps(),
  adoptIds: async (pairs) => {
    idChain(async () => {
      const maps = (await chrome.storage.session.get({ tabIdMaps: emptyIdMaps() })).tabIdMaps;
      await chrome.storage.session.set({ tabIdMaps: adoptIds(maps, pairs) });
    });
    await idWrite;
  },
  lastUrl: (id) => tabLastUrl(id),
  rest: (tabId) => agentRest(tabId),
  lean: (on) => agentLean(on),
  fullReload: (tab) => agentFullReload(tab),
  park: (tabId) => parkTab(tabId),
  forgetCheck: (url) => forgetCloudflareCheck(url),
  noWindow: NO_WINDOW,
  tabStats: () => tabStats(),
  downloadsList: (limit) => downloadsList(limit),
  downloadsAction: (id, action) => downloadsAction(id, action),
  ownDownload: (url, filename) => ownDownload(url, filename),
  ownJobs: () => native({ type: "dl-list" }).then((r) => (r && r.jobs) || []),
  ownAction: (id, action) => native({ type: "dl-action", id, action }),
  defaultDownloadRules: DOWNLOAD_DEFAULTS.rules,
  capture: {
    start: () => captureStart(),
    stop: () => captureStop(),
    status: () => captureStatus(),
    list: (filter, limit) => captureList(filter, limit),
    get: (id) => captureGet(id),
    clear: () => captureClear(),
  },
  settingsGet: async () => ({
    ...DEFAULTS,
    lightSites: [],
    routingEnabled: DOWNLOAD_DEFAULTS.routingEnabled,
    profileLabel: "",
    ...(await chrome.storage.local.get(["enabled", "delaySec", "lowMemoryDelaySec", "lowMemoryMb", "allowlist", "lightSites", "routingEnabled", "profileLabel"])),
  }),
  proxyGet: () => proxyGet(),
  proxySet: (input) => proxySet(input),
  sessionList: () => sessionStore().then(summaries),
  sessionSave: (m) => sessionSave(m),
  sessionRestore: (m) => sessionRestore(m),
  sessionDelete: (m) => sessionDelete(m),
  sessionExport: (name) => sessionStore().then((st) => st[name] || null),
  sessionImport: (m) => sessionImport(m),
  fork: (name, hidden) => sessionFork(name, hidden),
});
let bridgePort = null;
let bridgeInfo = { connected: false, port: null, error: null };

async function bridgeWanted() {
  const { agentBridge } = await chrome.storage.local.get({ agentBridge: null });
  if (agentBridge !== null) return agentBridge === true;
  if (IS_AGENT_BUILD) return true;
  // A named session's own browser (Gamblium/sessions/<id>), a person's full window included:
  // the CLI and the Session manager reach it (tabs, Go to session). The owner's own Gamblium: no.
  return inSessionFolder();
}
// This browser's profile folder, asked of the helper once per browser run (storage.session ends
// with the browser): every minute's ping cost a helper process.
async function myUserDataDir() {
  const { myDir } = await chrome.storage.session.get({ myDir: null }).catch(() => ({ myDir: null }));
  if (typeof myDir === "string") return myDir;
  const ping = await native({ type: "ping" }).catch(() => null);
  const dir = String((ping && ping.userDataDir) || "");
  if (dir) await chrome.storage.session.set({ myDir: dir }).catch(() => {});
  return dir;
}
// Once, in the owner's own Gamblium: windows lost at today's restarts come back (owner, Nov 16
// 2026: Personal's 17-tab window went to Recently closed when a restart closed its windows one by
// one). Only windows of 5+ web pages closed between 15:00 and 19:30 that day, and only if their
// pages are not open already.
async function bringBackLostWindows() {
  const { lostWindowsBack1 } = await chrome.storage.local.get({ lostWindowsBack1: false });
  if (lostWindowsBack1 || !chrome.sessions) return;
  const dir = (await myUserDataDir()).replace(/[\\/]+$/, "");
  if (!/[\\/]Gamblium[\\/]User Data$/i.test(dir)) return;
  await chrome.storage.local.set({ lostWindowsBack1: true });
  const from = new Date(2026, 10, 16, 15, 0).getTime() / 1000;
  const to = new Date(2026, 10, 16, 19, 30).getTime() / 1000;
  const open = new Set((await chrome.tabs.query({})).map((t) => t.url));
  const closed = await chrome.sessions.getRecentlyClosed({ maxResults: 25 }).catch(() => []);
  for (const c of closed) {
    const urls = (c.window?.tabs ?? []).map((t) => t.url).filter((u) => /^https?:/i.test(u || ""));
    if (!c.window || urls.length < 5 || c.lastModified < from || c.lastModified > to) continue;
    if (urls.every((u) => open.has(u))) continue;
    await chrome.sessions.restore(c.window.sessionId).catch(() => {});
    console.log(`Gamblium: brought back a window of ${urls.length} pages lost at a restart`);
  }
}
setTimeout(() => void bringBackLostWindows().catch(() => {}), 8000);

// This browser's Recently closed, kept by the helper (sealed, in this profile's folder), so the
// default No session window can list what every session closed (owner, Nov 20 2026).
let closedMirrorTimer = null;
function mirrorClosedSoon() {
  if (IS_AGENT_BUILD || NO_WINDOW || !chrome.sessions) return;
  clearTimeout(closedMirrorTimer);
  closedMirrorTimer = setTimeout(async () => {
    const web = (u) => /^https?:/i.test(u || "");
    const closed = await chrome.sessions.getRecentlyClosed({ maxResults: 15 }).catch(() => []);
    const items = closed
      .map((c) => c.tab
        ? (web(c.tab.url) ? { kind: "tab", at: (c.lastModified ?? 0) * 1000, title: c.tab.title || "", url: c.tab.url } : null)
        : c.window ? { kind: "window", at: (c.lastModified ?? 0) * 1000, tabs: (c.window.tabs ?? []).filter((t) => web(t.url)).slice(0, 40).map((t) => ({ title: t.title || "", url: t.url })) } : null)
      .filter((x) => x && (x.kind === "tab" || x.tabs.length));
    native({ type: "closed-mirror", items }).catch(() => {});
  }, 3000);
}
if (chrome.sessions && chrome.sessions.onChanged) chrome.sessions.onChanged.addListener(mirrorClosedSoon);
setTimeout(mirrorClosedSoon, 5000);

async function inSessionFolder() {
  return /[\\/]Gamblium[\\/]sessions[\\/]/i.test(await myUserDataDir());
}

async function bridgeEnsure() {
  const wanted = await bridgeWanted();
  if (!wanted) {
    if (bridgePort) bridgePort.disconnect();
    bridgePort = null;
    bridgeInfo = { connected: false, port: null, error: null };
    return;
  }
  if (bridgePort) return;
  try {
    bridgePort = chrome.runtime.connectNative(NATIVE_HOST);
  } catch (e) {
    bridgeInfo = { connected: false, port: null, error: String(e && e.message ? e.message : e) };
    return;
  }
  bridgePort.onMessage.addListener(async (msg) => {
    if (msg.type === "bridge-started") {
      bridgeInfo = { connected: !!msg.ok, port: msg.port || null, error: msg.ok ? null : msg.error };
      if (msg.ok) bridgeRetry = 0;
      return;
    }
    if (msg.type !== "ctl") return;
    let result;
    try {
      result = await ctl(msg.cmd || {});
    } catch (e) {
      result = { ok: false, error: String(e && e.message ? e.message : e) };
    }
    if (bridgePort) bridgePort.postMessage({ type: "ctl-reply", id: msg.id, result });
  });
  const mine = bridgePort;
  bridgePort.onDisconnect.addListener(() => {
    if (bridgePort !== mine) return;
    bridgePort = null;
    bridgeInfo = { connected: false, port: null, error: chrome.runtime.lastError ? chrome.runtime.lastError.message : null };
    // Back at once, then with growing pauses, not at the next 1-minute alarm: an agent's commands
    // were refused for a minute when the helper went away on a profile's first start (Fable's
    // review, Dec 18 2026).
    bridgeRetry = Math.min(bridgeRetry ? bridgeRetry * 2 : 250, 15000);
    setTimeout(() => void bridgeEnsure(), bridgeRetry);
  });
  bridgePort.postMessage({ type: "bridge-start" });
}
let bridgeRetry = 0;

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.agentBridge) bridgeEnsure();
});
bridgeEnsure();

// ---- Right-click menu -----------------------------------------------------------
// Chromium groups an extension's entries under one "Gamblium" submenu.

const MENU = [
  { id: "security", title: "Security dashboard for this site", panel: "" },
  { id: "audit", title: "Audit this page", panel: "audit" },
  { id: "capture", title: "Capture this tab's requests", panel: "capture" },
];

function createMenus() {
  chrome.contextMenus.removeAll(() => {
    const contexts = ["page", "frame", "link", "image", "selection"];
    chrome.contextMenus.create({ id: "awake-tab", type: "checkbox", title: "Keep this tab awake", contexts });
    chrome.contextMenus.create({ id: "awake-site", type: "checkbox", title: "Always keep this site awake", contexts });
    chrome.contextMenus.create({ id: "awake-sep", type: "separator", contexts });
    for (const m of MENU) chrome.contextMenus.create({ id: m.id, title: m.title, contexts });
    // A player in a frame (Dailymotion, embedded videos): our own menu is not in there.
    chrome.contextMenus.create({ id: "video-save", title: "Download video…", contexts: ["video", "frame"], documentUrlPatterns: ["*://*/*"] });
    // Shown only on magnet links and links to .torrent files.
    chrome.contextMenus.create({ id: "torrent", title: "Download this torrent with Gamblium", contexts: ["link"], targetUrlPatterns: ["magnet:*", "*://*/*.torrent", "*://*/*.torrent?*"] });
  });
}

// The two ticks follow the tab in front.
async function syncAwakeMenu(tabId) {
  const a = await awakeGet(tabId);
  if (!a.ok) return;
  chrome.contextMenus.update("awake-tab", { checked: a.tab }, () => void chrome.runtime.lastError);
  chrome.contextMenus.update("awake-site", { checked: a.site, enabled: !!a.host, title: a.host ? `Always keep ${a.host} awake` : "Always keep this site awake" }, () => void chrome.runtime.lastError);
}
chrome.tabs.onActivated.addListener(async ({ tabId }) => {
  syncAwakeMenu(tabId);
  // The browser usually wakes a frozen tab when it is shown, but not always
  // (seen once in tools/freeze-check.mjs). Do not leave that to chance.
  const frozen = await frozenByUs();
  if (frozen[tabId]) thaw(tabId);
  // The other half of a split view comes on screen with it.
  const t = await chrome.tabs.get(tabId).catch(() => null);
  if (inSplit(t)) for (const p of await chrome.tabs.query({ windowId: t.windowId })) if (p.id !== tabId && p.splitViewId === t.splitViewId && (frozen[p.id] || p.frozen)) thaw(p.id);
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (tab && info.menuItemId === "awake-tab") return void awakeSet({ tabId: tab.id, tab: !!info.checked });
  if (tab && info.menuItemId === "awake-site") return void awakeSet({ tabId: tab.id, site: !!info.checked });
  if (tab && info.menuItemId === "video-save") return void mediaSheetOpen(tab.id);
  if (info.menuItemId === "torrent") {
    // Private windows never hand anything to our downloader (it keeps a list on disk).
    if (!isTorrent(info.linkUrl) || (tab && tab.incognito)) return;
    return void torrentLink(info.linkUrl);
  }
  const m = MENU.find((x) => x.id === info.menuItemId);
  if (!m) return;
  const target = info.linkUrl && m.id !== "capture" ? info.linkUrl : info.pageUrl || (tab && tab.url) || "";
  const q = new URLSearchParams({ url: target, tab: String(tab ? tab.id : ""), panel: m.panel });
  chrome.tabs.create({ url: "chrome://newtab/#/security?" + q.toString(), index: tab ? tab.index + 1 : undefined });
});

// ---- Our own right-click menu in web pages (content/menu.js) ----------------------

// In every page from the manifest; it reads the ownRightClick setting itself (switched off, the
// browser's own menu shows).

// Focus: a tab alone in a bare window (no tab strip, no toolbar), and back to where it was.
// Where it came from is kept for the session, so "Leave focus" can put it back.
async function focusPlace(tabId) {
  const key = "focus:" + tabId;
  return (await chrome.storage.session.get({ [key]: null }))[key];
}
async function focusToggle(tab) {
  const key = "focus:" + tab.id;
  const from = await focusPlace(tab.id);
  const win = await chrome.windows.get(tab.windowId);
  if (from && win.type === "popup") {
    await chrome.storage.session.remove(key);
    // A tab leaves a bare window only by getting a window of its own; from there it can go home.
    const own = await chrome.windows.create({ tabId: tab.id, type: "normal", state: win.state === "normal" ? undefined : win.state, focused: true });
    const home = await chrome.windows.get(from.windowId).catch(() => null);
    if (home && home.type === "normal") {
      await chrome.tabs.move(tab.id, { windowId: from.windowId, index: from.index });
      await chrome.tabs.update(tab.id, { active: true, pinned: !!from.pinned });
      await chrome.windows.update(from.windowId, { focused: true });
      if (own?.id !== undefined) await chrome.windows.remove(own.id).catch(() => {}); // gone by itself once it is empty
    }
    return { ok: true, focused: false };
  }
  await chrome.storage.session.set({ [key]: { windowId: tab.windowId, index: tab.index, pinned: !!tab.pinned } });
  const big = win.state === "maximized" || win.state === "fullscreen";
  await chrome.windows.create({ tabId: tab.id, type: "popup", focused: true, ...(big ? { state: "maximized" } : { left: win.left, top: win.top, width: win.width, height: win.height }) });
  // The house is quiet: the tabs left behind are frozen now, not after the usual delay.
  quietWindow(tab.windowId).catch(() => {});
  return { ok: true, focused: true };
}

// Freezes the hidden tabs of one window at once, with every usual exception (sound,
// kept awake, uploads, the tab in front). The other windows keep their own timing.
// They thaw by themselves when shown again.
async function quietWindow(windowId) {
  const s = await settings();
  const tabs = await allTabs();
  for (const t of tabs) if (t.windowId === windowId) t.lastAccessed = 0; // as if hidden long ago
  const ctx = await keepContext(tabs);
  return freezeCheck(tabs, s, Date.now(), ctx);
}

// The keyboard way in and out of focus: the tab in front of the window in front.
chrome.commands.onCommand.addListener(async (command) => {
  if (command !== "focus-tab") return;
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (tab && isHttp(tab.url)) await focusToggle(tab).catch(() => {});
});
chrome.tabs.onRemoved.addListener((tabId) => void chrome.storage.session.remove("focus:" + tabId));

// What the menu cannot know from inside the page.
async function menuOpen(sender, msg) {
  const tab = sender.tab;
  if (!tab) return { ok: false };
  // The named sessions, asked of the helper only when a link was clicked, and not waited for long.
  const listed = msg?.link ? await Promise.race([native({ type: "named-sessions", args: ["list"] }).catch(() => null), new Promise((r) => setTimeout(() => r(null), 700))]) : null;
  const sessions = Array.isArray(listed?.sessions) ? listed.sessions.map((s) => ({ name: String(s.name), state: String(s.state || "") })) : [];
  const a = await awakeGet(tab.id).catch(() => ({}));
  const focused = !!(await focusPlace(tab.id)) && (await chrome.windows.get(tab.windowId).catch(() => ({}))).type === "popup";
  const marks = isHttp(tab.url) ? await chrome.bookmarks.search({ url: tab.url }).catch(() => []) : [];
  // This window's spaces, for "Move to space" (not in agent builds).
  const sp = IS_AGENT_BUILD ? null : await spacesList(tab.windowId).catch(() => null);
  const spaces = sp?.ok ? sp.spaces.map((s) => ({ id: s.id, title: s.title || "Untitled space", here: s.id === tab.groupId })) : [];
  // A pen-test profile (the helper says so at start, #143): Inspect moves up in the menu. Missing means no.
  const { pentestProfile } = await chrome.storage.local.get({ pentestProfile: false }).catch(() => ({}));
  const sHost = schemeHost(tab.url);
  const scheme = sHost ? siteScheme(sHost, await schemeState()) : "";
  return {
    split: typeof tab.splitViewId === "number" && tab.splitViewId >= 0,
    scheme, schemeHost: sHost,
    ok: true, focused, pinned: !!tab.pinned, muted: !!tab.mutedInfo?.muted, awakeTab: !!a.tab, awakeSite: !!a.site, host: a.host || "",
    bookmarked: marks.length > 0, tools: MENU.map((m) => ({ id: m.id, title: m.title })), sessions, spaces, inSpace: tab.groupId !== -1,
    groupAwake: tab.groupId !== -1 && await groupAwake(tab.groupId),
    pentest: pentestProfile === true,
  };
}

const isHttp = (u) => /^https?:\/\//i.test(String(u || ""));
const isOurs = (sender) => (sender.origin ? sender.origin === OUR_ORIGIN : String(sender.url || "").startsWith(OUR_ORIGIN + "/"));
const isOwnPage = (u) => String(u || "").startsWith(OUR_ORIGIN + "/") || /^chrome:\/\/newtab\//.test(String(u || ""));
// What the menu asks for. Every request acts on the tab it came from, and addresses a page
// hands over are opened only when they are plain web addresses.
async function menuDo(msg, sender) {
  const tab = sender.tab;
  if (!tab) return { ok: false };
  const next = { index: tab.index + 1, openerTabId: tab.id, windowId: tab.windowId };
  switch (msg.what) {
    case "split": return splitWith(tab, msg.url);
    case "watch": return isHttp(tab.url) ? watchAdd({ url: tab.url, selector: String(msg.selector || ""), label: String(msg.label || "") }) : { ok: false, error: "Only web pages can be watched." };
    case "unsplit": return unsplitTab(tab);
    case "pip": return popOutToggle(tab.id);
    // Copy text from a picture or a video frame (our right-click menu): only the sender's own tab,
    // and only while it is the tab showing in its window (it reads what is on screen).
    case "ocr": return tab.active ? ocrRegion(tab.id, msg.rect || {}) : { ok: false, error: "Show the tab first." };
    // A right-clicked picture's own file. A page could name any address here, so the site's sign-in
    // cookies go along only for a picture from the page's own site.
    case "ocr-image": {
      const url = String(msg.url || "");
      if (!isHttp(url)) return { ok: false, useScreen: true };
      const same = (() => { try { return new URL(url).origin === new URL(tab.url).origin; } catch { return false; } })();
      return ocrImage(url, { credentials: same ? "include" : "omit" });
    }
    // "Open and extract text": the picture large in our own page, beside the tab.
    case "image-text": {
      const url = String(msg.url || "");
      if (!isHttp(url)) return { ok: false, error: "Only pictures with a web address open there." };
      await chrome.tabs.create({ url: chrome.runtime.getURL("ui/imagetext.html?src=" + encodeURIComponent(url)), active: true, ...next });
      return { ok: true };
    }
    case "lyrics": return lyricsToggle(tab.id);
    case "pentest": return pentestOpen(tab.id);
    case "site-scheme": return schemeFlip(tab);
    case "browser-tool": {
      // Inspect from our right-click menu: the helper presses the browser's own shortcut (keys.rs).
      if (!["inspect", "devtools", "console"].includes(msg.tool)) return { ok: false };
      const r = await native({ type: "browser-tool", tool: msg.tool, after: 80 });
      return r && r.ok === false ? r : { ok: true };
    }
    case "open":
      // Our own pages may also open their own addresses (a link to Settings), in a tab only.
      if (msg.where === "tab" && isOurs(sender) && isOwnPage(msg.url)) {
        await chrome.tabs.create({ url: msg.url, active: false, ...next });
        return { ok: true };
      }
      if (!isHttp(msg.url)) return { ok: false, error: "not a web address" };
      if (msg.where === "window") await chrome.windows.create({ url: msg.url });
      else if (msg.where === "private") await chrome.windows.create({ url: msg.url, incognito: true });
      else if (msg.where === "tor") {
        // Only the browser itself opens Tor windows; the helper hands it the address.
        const r = await native({ type: "open-tor", url: msg.url });
        return r && r.ok === false ? r : { ok: true };
      }
      else await chrome.tabs.create({ url: msg.url, active: false, ...next });
      return { ok: true };
    case "save":
      if (!isHttp(msg.url)) return { ok: false, error: "not a web address" };
      await chrome.downloads.download({ url: msg.url, saveAs: !!msg.ask });
      return { ok: true };
    case "source":
      if (!isHttp(msg.url)) return { ok: false };
      await chrome.tabs.create({ url: "view-source:" + msg.url, ...next });
      return { ok: true };
    case "tor-window": {
      // An empty Tor window: only the browser opens those; the helper asks it.
      const r = await native({ type: "open-tor" });
      return r && r.ok === false ? r : { ok: true };
    }
    case "screenshot-start": {
      // Our part of Screenshot (design): the area picker and the result card go into the page now, not
      // before. The capture itself answers "screenshot" (engine, backend). Our own pages load it themselves.
      if (isOwnPage(tab.url)) {
        await chrome.tabs.sendMessage(tab.id, { type: "gamblium-shot-start" }).catch(() => null);
        return { ok: true };
      }
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["content/shot.js"] });
      return { ok: true };
    }
    case "search":
      await chrome.search.query({ text: String(msg.text || "").slice(0, 500), disposition: "NEW_TAB" });
      return { ok: true };
    case "translate": {
      // The selection only, to Google Translate, in a new tab: the entry says "with Google".
      const text = String(msg.text || "").slice(0, 2000);
      if (!text.trim()) return { ok: false };
      await chrome.tabs.create({ url: "https://translate.google.com/?sl=auto&op=translate&text=" + encodeURIComponent(text), ...next });
      return { ok: true };
    }
    // Right-click > Screenshot: the visible part, the whole page, or an area that may run
    // below the window (shot.js). The page gets the picture back for its card; Save puts it
    // in Downloads. Only for the tab the request came from.
    case "screenshot":
      return screenshot(tab, { mode: msg.mode, rect: msg.rect, scroller: msg.scroller || null }, native);
    case "screenshot-save":
      if (!/^data:image\/png;base64,/.test(String(msg.dataUrl || ""))) return { ok: false };
      return saveShot(msg.dataUrl, tab.url);
    case "torrent":
      if (!isTorrent(msg.url)) return { ok: false };
      if (sender && sender.tab && sender.tab.incognito) return { ok: false, error: "private window" };
      return torrentLink(msg.url);
    case "bookmark": {
      if (!isHttp(tab.url)) return { ok: false };
      const have = await chrome.bookmarks.search({ url: tab.url });
      if (have.length) for (const b of have) await chrome.bookmarks.remove(b.id);
      else await chrome.bookmarks.create({ title: tab.title || tab.url, url: tab.url });
      return { ok: true, bookmarked: !have.length };
    }
    case "image-data": {
      // The picture as a data address, for the page to put on the clipboard (20 MB at most).
      if (!isHttp(msg.url)) return { ok: false };
      const r = await fetch(msg.url);
      const blob = await r.blob();
      if (!r.ok || blob.size > 20 * 1024 * 1024 || !/^image\//.test(blob.type)) return { ok: false };
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let bin = "";
      for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      return { ok: true, data: `data:${blob.type};base64,${btoa(bin)}` };
    }
    case "open-session":
      // The helper checks the name and the address again; only web addresses go.
      if (!isHttp(msg.url)) return { ok: false, error: "not a web address" };
      return native({ type: "named-sessions", args: ["open-url", String(msg.name || "").slice(0, 64), msg.url] });
    case "focus": return focusToggle(tab);
    case "space-move": return spaceMoveTab(tab, msg.groupId ?? null);
    case "space-leave": return IS_AGENT_BUILD ? { ok: false } : chrome.tabs.ungroup(tab.id).then(() => ({ ok: true }));
    case "tab-duplicate": await chrome.tabs.duplicate(tab.id); return { ok: true };
    case "sleep-others": return { ok: true, slept: await sleepNow("all", tab.windowId) }; // every hidden tab; the one showing stays
    // A whole tab group: asleep at once (the tabs on screen stay), or kept awake as one.
    case "group-sleep": {
      if (tab.groupId === -1) return { ok: false, error: "this tab is in no group" };
      let slept = 0;
      const tabs = await allTabs();
      const keep = await keepContext(tabs);
      const busy = new Set([...keep.pipTabs, ...keep.callTabs, ...keep.awakeTabs, ...keep.busyTabs]);
      for (const t of tabs) {
        if (t.groupId !== tab.groupId || t.active || t.discarded || t.audible || busy.has(t.id)) continue;
        if (await discardTab(t.id).catch(() => null)) slept++;
      }
      return { ok: true, slept };
    }
    case "group-awake": {
      if (tab.groupId === -1) return { ok: false, error: "this tab is in no group" };
      const ids = (await chrome.tabs.query({ groupId: tab.groupId })).map((t) => t.id);
      const list = (await awakeTabs()).filter((id) => !ids.includes(id));
      await chrome.storage.session.set({ awakeTabs: msg.on === false ? list : [...list, ...ids] });
      // As for one tab: those frozen already run again now.
      if (msg.on !== false) { const frozen = await frozenByUs(); for (const id of ids) if (frozen[id]) await thaw(id); }
      syncAwakeMenu(tab.id);
      return { ok: true, tabs: ids.length };
    }
    case "tab-pin": await chrome.tabs.update(tab.id, { pinned: !tab.pinned }); return { ok: true };
    case "tab-mute": await chrome.tabs.update(tab.id, { muted: !tab.mutedInfo?.muted }); return { ok: true };
    case "awake": return awakeSet({ tabId: tab.id, ...(typeof msg.tab === "boolean" ? { tab: msg.tab } : {}), ...(typeof msg.site === "boolean" ? { site: msg.site } : {}) });
    case "open-dashboard": await chrome.tabs.create({ url: "chrome://newtab/#/dashboard", ...next }); return { ok: true };
    case "open-settings": await chrome.tabs.create({ url: "chrome://newtab/#/settings", ...next }); return { ok: true };
    case "tool": {
      const m = MENU.find((x) => x.id === msg.id);
      if (!m) return { ok: false };
      const target = isHttp(msg.link) && m.id !== "capture" ? msg.link : tab.url || "";
      const q = new URLSearchParams({ url: target, tab: String(tab.id), panel: m.panel });
      await chrome.tabs.create({ url: "chrome://newtab/#/security?" + q.toString(), ...next });
      return { ok: true };
    }
    default: return { ok: false, error: "unknown" };
  }
}

// ---- Messages from our own pages --------------------------------------------

// A script of ours inside a web page may ask for the menu's own two things and nothing
// else: everything below is for our own pages only.
const OUR_ORIGIN = new URL(chrome.runtime.getURL("")).origin;
// dl-card / dl-card-do: the download card that background.js itself puts into the page.
// peek / peek-open: Peek's own script in pages (content/peek.js) and its "Open as tab".
const FROM_A_PAGE = new Set(["menu-open", "menu-do", "dl-card", "dl-card-do", "peek-frame", "peek-done", "peek-open", "peek-esc", "media-ticket", "macro-step", "macro-record-finish"]);

// ---- Closed tab groups (owner, Nov 14 2026) ------------------------------------------
// The browser's own "recently closed" list has tabs and windows, not groups. So the extension
// keeps a picture of every group (name, colour, its tabs in order) and, when a group goes away
// because its tabs were closed (not ungrouped, not its whole window), keeps it in
// storage.local.closedGroups (newest first, at most 10). New Tab's Recently closed lists them;
// a click reopens the group as it was.
const groupShape = new Map(); // groupId -> { title, color, windowId, tabs: [{ url, title, pinned }] }
// The shapes are kept while the browser runs: the worker sleeps, and a group closed just after it
// woke up was not known any more, so it never reached Recently closed.
const groupShapeLoaded = chrome.storage.session.get({ groupShape: {} }).then((r) => { for (const [k, v] of Object.entries(r.groupShape || {})) if (!groupShape.has(Number(k))) groupShape.set(Number(k), v); }).catch(() => {});
let groupShapeTimer = null;
function saveGroupShape() {
  clearTimeout(groupShapeTimer);
  groupShapeTimer = setTimeout(() => chrome.storage.session.set({ groupShape: Object.fromEntries(groupShape) }).catch(() => {}), 500);
}
async function noteGroup(groupId) {
  if (typeof groupId !== "number" || groupId < 0 || !chrome.tabGroups) return;
  const g = await chrome.tabGroups.get(groupId).catch(() => null);
  if (!g) return;
  const tabs = (await chrome.tabs.query({ groupId }).catch(() => [])).sort((a, b) => a.index - b.index);
  // A group being closed has no tabs left when its last title change arrives: what it held stays known.
  if (!tabs.length) return;
  // Never a private window's: Recently closed is kept on disk.
  if (tabs.some((t) => t.incognito)) return void groupShape.delete(groupId);
  saveGroupShape();
  groupShape.set(groupId, { title: g.title || "", color: g.color, windowId: g.windowId, ids: tabs.map((t) => t.id), tabs: tabs.filter((t) => /^https?:/.test(t.url || t.pendingUrl || "")).map((t) => ({ url: t.url || t.pendingUrl, title: t.title || "", pinned: !!t.pinned })) });
}
async function noteAllGroups() {
  if (!chrome.tabGroups) return;
  for (const g of await chrome.tabGroups.query({}).catch(() => [])) await noteGroup(g.id);
}
if (chrome.tabGroups) {
  chrome.tabGroups.onCreated.addListener((g) => noteGroup(g.id));
  chrome.tabGroups.onUpdated.addListener((g) => noteGroup(g.id));
  chrome.tabGroups.onRemoved.addListener(async (g) => {
    await groupShapeLoaded;
    const shape = groupShape.get(g.id);
    groupShape.delete(g.id);
    saveGroupShape();
    if (!shape || !shape.tabs.length) return;
    // Its window closing takes its groups with it: that is the browser's own "window" entry.
    await new Promise((r) => setTimeout(r, 400));
    if (!(await chrome.windows.get(shape.windowId).catch(() => null))) return;
    // Ungrouped, not closed: its tabs are still open.
    const still = await Promise.all(shape.ids.map((id) => chrome.tabs.get(id).catch(() => null)));
    if (still.some(Boolean)) return;
    const { closedGroups = [] } = await chrome.storage.local.get({ closedGroups: [] });
    const entry = { id: `${Date.now()}-${g.id}`, at: Date.now(), title: shape.title, color: shape.color, tabs: shape.tabs };
    await chrome.storage.local.set({ closedGroups: [entry, ...closedGroups].slice(0, 10) });
  });
}
chrome.tabs.onUpdated.addListener((_id, change, tab) => { if (tab.groupId >= 0 && (change.url || change.title || "groupId" in change || change.pinned !== undefined)) noteGroup(tab.groupId); });
chrome.tabs.onMoved.addListener(async (id) => { const t = await chrome.tabs.get(id).catch(() => null); if (t && t.groupId >= 0) noteGroup(t.groupId); });
groupShapeLoaded.then(noteAllGroups);

/** Reopens a closed group in the given window (or the last focused one), as it was. */
async function reopenGroup(entryId, windowId) {
  const { closedGroups = [] } = await chrome.storage.local.get({ closedGroups: [] });
  const e = closedGroups.find((x) => x.id === entryId);
  if (!e) return { ok: false, error: "that group is no longer in the list" };
  const win = windowId ?? (await chrome.windows.getLastFocused({ windowTypes: ["normal"] }).catch(() => null))?.id;
  const ids = [];
  for (const t of e.tabs) ids.push((await chrome.tabs.create({ url: t.url, active: false, pinned: false, ...(win ? { windowId: win } : {}) })).id);
  const groupId = await chrome.tabs.group({ tabIds: ids, ...(win ? { createProperties: { windowId: win } } : {}) });
  await chrome.tabGroups.update(groupId, { title: e.title, ...(e.color ? { color: e.color } : {}) }).catch(() => {});
  await chrome.tabs.update(ids[0], { active: true }).catch(() => {});
  await chrome.storage.local.set({ closedGroups: closedGroups.filter((x) => x.id !== entryId) });
  return { ok: true, groupId, tabs: ids.length };
}

// ---- Updates (owner, Nov 14 2026) ---------------------------------------------------------
// At start and every 6 hours the helper checks the public repository's releases and downloads a
// newer one in the background. When one is ready, our toolbar button shows a mark and our pages
// can offer "Restart to update" (update-state, update-restart).
async function updateCheck(force = false) {
  const r = await native({ type: "update-check", force });
  if (r && r.ready) {
    chrome.action.setBadgeText({ text: "↑" }).catch(() => {});
    chrome.action.setBadgeBackgroundColor({ color: "#3B82F6" }).catch(() => {});
    chrome.action.setTitle({ title: `Gamblium: version ${r.update?.version} is ready. Restart to update.` }).catch(() => {});
  }
  return r;
}
// Restart to update closes every window one by one, and nothing would reopen them: so the tabs are
// saved first as a session, and the next start (within 15 minutes) reopens it and forgets it again.
const UPDATE_SESSION = "Before the update";
async function updateRestart() {
  const saved = await sessionSave({ name: UPDATE_SESSION, withPages: false }).catch((e) => ({ ok: false, error: String(e?.message || e), threw: true }));
  // Windows that could not be noted would be closed and not come back: then nothing is closed.
  // "Nothing here can be reopened" (only a new tab open) is no such case.
  if (saved.threw) return { ok: false, error: `Your open tabs could not be saved first, so nothing was closed: ${saved.error}. The update installs by itself the next time you close Gamblium.` };
  if (saved.ok !== false) await chrome.storage.local.set({ reopenAfterUpdate: { name: UPDATE_SESSION, at: Date.now() } });
  const r = await native({ type: "update-restart" });
  if (!r || r.ok === false) {
    await chrome.storage.local.remove("reopenAfterUpdate");
    return r;
  }
  // The updater installs once every window is closed, then starts Gamblium again.
  setTimeout(async () => { for (const w of await chrome.windows.getAll()) chrome.windows.remove(w.id).catch(() => {}); }, 400);
  return { ok: true };
}
// Once each time Gamblium starts, no polling (owner, Nov 14 2026): if a newer version is there it
// is downloaded now and installed at the next start (or at once with Restart to update);
// otherwise nothing happens until the next start. Settings can switch this off
// (storage.local.autoUpdate = false); "Check for updates" still works.
chrome.alarms.clear("gamblium-update").catch(() => {}); // the 6-hour check of #212, gone
async function updateOnStart() {
  if (IS_AGENT_BUILD) return;
  // Once per browser start, also when onStartup does not fire (session storage starts empty).
  // Done only once the helper has answered: a failed first ask (a busy start) is asked again by
  // the minute check (owner, Nov 14 2026: no check on his own profile's start).
  const { updateAsked, updateAsking } = await chrome.storage.session.get({ updateAsked: false, updateAsking: 0 });
  if (updateAsked || Date.now() - updateAsking < 60000) return;
  await chrome.storage.session.set({ updateAsking: Date.now() });
  const { autoUpdate } = await chrome.storage.local.get({ autoUpdate: true });
  if (autoUpdate === false) return chrome.storage.local.set({ updateLast: { at: Date.now(), result: "automatic updates are off" } });
  const first = await updateCheck(true).catch((e) => ({ ok: false, error: String(e?.message || e) }));
  await chrome.storage.local.set({ updateLast: { at: Date.now(), result: first && first.ok !== false ? (first.ready ? "ready" : "asked: " + (first.update?.state || "?")) : "failed: " + (first?.error || "no answer") } });
  if (!first || first.ok === false) return; // asked again by the minute check
  await chrome.storage.session.set({ updateAsked: true });
  if (first.ready) return updateReadyMark(first);
  // The download runs in its own program: watched every 5 s (5 minutes at most), so the badge
  // and the banners come the moment it is ready, not at the next start (owner, Nov 14 2026).
  for (let i = 0; i < 60; i++) {
    await new Promise((r) => setTimeout(r, 5000));
    const st = await native({ type: "update-status" }).catch(() => null);
    if (st?.ready) return updateReadyMark(st);
    const s = st?.update?.state;
    if (i > 0 && (s === "idle" || s === "error")) break; // nothing newer, or it failed
  }
}
async function updateReadyMark(r) {
  chrome.action.setBadgeText({ text: "↑" }).catch(() => {});
  chrome.action.setBadgeBackgroundColor({ color: "#3B82F6" }).catch(() => {});
  chrome.action.setTitle({ title: `Gamblium: version ${r.update?.version} is ready. Restart to update.` }).catch(() => {});
  // Open pages (the new tab) show their banner when this changes.
  await chrome.storage.local.set({ updateReady: r.update?.version || "new" });
}
chrome.runtime.onStartup.addListener(() => { updateOnStart(); });
setTimeout(() => { updateOnStart().catch(() => {}); }, 3000);
// After Restart to update: the browser may reopen only the window closed last (its own "continue where
// you left off"), or none. A few seconds after the worker starts (onStartup did not fire in a test),
// every saved window that is not open again is reopened, the lone new tab window closed, and the
// session forgotten.
setTimeout(() => { reopenAfterUpdate().catch(() => {}); }, 4000);
async function reopenAfterUpdate() {
  const { reopenAfterUpdate: r } = await chrome.storage.local.get({ reopenAfterUpdate: null });
  if (!r) return;
  await chrome.storage.local.remove("reopenAfterUpdate");
  const store = await sessionStore();
  const s = store[r.name];
  if (!isValidSession(s)) return;
  // Started again much later (the computer was off, the install took long): the windows are not
  // opened by surprise, but the session stays under Sessions, to open by hand.
  if (Date.now() - r.at > 15 * 60_000) return;
  const isNewTab = (t) => /^chrome:\/\/newtab|^chrome-extension:\/\/[a-z]+\/newtab/.test(t.url || t.pendingUrl || "");
  const before = await chrome.windows.getAll({ populate: true });
  const open = new Set(before.flatMap((w) => (w.tabs || []).map((t) => t.url || t.pendingUrl)));
  const missing = s.windows.filter((w) => !w.tabs.every((t) => open.has(t.url)));
  if (missing.length) {
    await saveSessions(withSession(store, { ...s, windows: missing }));
    const done = await sessionRestore({ name: r.name }).catch(() => null);
    // The window the browser opened by itself with only a new tab is not wanted beside the reopened ones.
    // Not all back: the saved session stays, so nothing is lost.
    if (!done || done.ok === false) return void (await saveSessions(withSession(await sessionStore(), s)));
    for (const w of before) if ((w.tabs || []).every(isNewTab)) chrome.windows.remove(w.id).catch(() => {});
  }
  await sessionDelete({ name: r.name });
}

// ---- The popup lights the tab it points at in the strip (#225 for the popup) ----------------
// The tab joins its window's selection beside the tab in front. The popup's own script ends the
// moment it closes, so the light is held here and taken off when its port goes: a selection is
// what Ctrl+W closes and must never be left behind. One request at a time, in order.
chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== "tab-light") return;
  let lit = null;
  let queue = Promise.resolve();
  const off = async () => {
    if (!lit) return;
    const id = lit;
    lit = null;
    const t = await chrome.tabs.get(id).catch(() => null);
    if (t && t.highlighted && !t.active) await chrome.tabs.update(id, { highlighted: false }).catch(() => {});
  };
  const on = async (tabId) => {
    if (tabId === lit) return;
    await off();
    const t = tabId ? await chrome.tabs.get(tabId).catch(() => null) : null;
    if (!t) return;
    const [front] = await chrome.tabs.query({ windowId: t.windowId, active: true });
    if (!front || front.id === t.id) return;
    lit = t.id;
    await chrome.tabs.highlight({ windowId: t.windowId, tabs: [front.index, t.index] }).catch(() => { lit = null; });
  };
  port.onMessage.addListener((m) => { queue = queue.then(() => on(Number(m?.tabId) || 0)); });
  port.onDisconnect.addListener(() => { queue = queue.then(off); });
});

chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  const ours = _sender.origin ? _sender.origin === OUR_ORIGIN : String(_sender.url || "").startsWith(OUR_ORIGIN + "/");
  if (!ours && !FROM_A_PAGE.has(msg?.type)) {
    reply({ ok: false, error: "not allowed from a web page" });
    return false;
  }
  if (msg.type === "menu-open" || msg.type === "menu-do") {
    (msg.type === "menu-open" ? menuOpen(_sender, msg) : menuDo(msg, _sender)).then(reply, (e) => reply({ ok: false, error: String(e?.message ?? e) }));
    return true;
  }
  const run =
    msg.type === "status" ? status()
    : msg.type === "scratch-save" && ours ? saveScratch(msg.notes)
    : msg.type === "group-limit-set" ? chrome.storage.local.get({ groupLimits: {} }).then(({ groupLimits }) => {
        const title = String(msg.title || "").slice(0, 80);
        if (!title) return { ok: false, error: "a group needs a name to have a limit" };
        const lim = { ...(msg.memoryMb > 0 ? { memoryMb: Math.round(msg.memoryMb) } : {}), ...(msg.cpuPct > 0 ? { cpuPct: Number(msg.cpuPct) } : {}) };
        if (Object.keys(lim).length) groupLimits[title] = lim; else delete groupLimits[title];
        return chrome.storage.local.set({ groupLimits }).then(() => ({ ok: true, groupLimits }));
      })
    : msg.type === "update-state" ? native({ type: "update-status" })
    : msg.type === "update-check" ? updateCheck(true)
    : msg.type === "vpn-state" ? vpnState()
    : msg.type === "vpn-set" ? (msg.on ? vpnOn() : vpnOff())
    : msg.type === "vpn-renew" ? vpnRenew()
    : msg.type === "update-restart" ? updateRestart()
    : msg.type === "closed-groups" ? chrome.storage.local.get({ closedGroups: [] }).then((r) => ({ ok: true, groups: r.closedGroups }))
    : msg.type === "group-reopen" ? reopenGroup(String(msg.id || ""), _sender.tab?.windowId)
    : msg.type === "group-icon-set" ? groupIconSet(Number(msg.groupId), String(msg.icon || "").slice(0, 16))
    : msg.type === "sleep-now" ? sleepNow(msg.scope, msg.windowId).then((slept) => ({ slept }))
    : msg.type === "sleep-tabs" ? sleepTabs(msg.tabIds)
    : msg.type === "pip-toggle" ? popOutToggle(msg.tabId)
    : msg.type === "toggle-lyrics" ? lyricsToggle(msg.tabId, msg.windowId)
    : msg.type === "watch-add" ? watchAdd({ url: String(msg.url || ""), selector: String(msg.selector || ""), label: String(msg.label || ""), every: msg.every })
    : msg.type === "ocr-region" ? ocrRegion(Number(msg.tabId ?? _sender?.tab?.id), msg.rect || {})
    : msg.type === "macro-step" ? macroStep(_sender, msg.step)
    : msg.type === "macro-record-start" ? macroRecordStart(Number(msg.tabId ?? _sender?.tab?.id))
    : msg.type === "macro-record-stop" ? macroRecordStop()
    : msg.type === "macro-record-open" ? macroRecordOpen(msg.url)
    : msg.type === "macro-record-finish" ? macroRecordFinish(_sender)
    : msg.type === "macro-record-state" ? macroRec().then((r) => ({ ok: true, recording: !!r, tabId: r?.tabId ?? null, steps: r ? cleanSteps(r.steps).length : 0, missed: r?.missed || [] }))
    : msg.type === "macro-save" ? macroSave(msg.name, msg.steps, msg.id)
    : msg.type === "macro-list" ? macroList().then((macros) => ({ ok: true, macros }))
    : msg.type === "macro-delete" ? macroEdit((all) => all.filter((m) => m.id !== msg.id)).then(() => chrome.alarms.clear(`macro:${msg.id}`)).then(() => ({ ok: true }))
    : msg.type === "macro-run" ? macroRun(String(msg.id || ""))
    : msg.type === "macro-run-state" ? chrome.storage.session.get({ macroRun: null }).then((r) => ({ ok: true, run: r.macroRun }))
    : msg.type === "macro-schedule" ? macroSchedule(String(msg.id || ""), msg.schedule || null)
    : msg.type === "macro-export" ? macroList().then((all) => { const m = all.find((x) => x.id === msg.id); const x = m && exportSteps(m.steps); return m ? (x.error ? { ok: false, error: x.error } : { ok: true, name: m.name, json: JSON.stringify({ steps: x.steps }, null, 2) }) : { ok: false, error: "No such macro." }; })
    : msg.type === "commandbar-open" ? commandBarOpen(msg.windowId)
    : msg.type === "bar-context" ? barContext(msg.windowId)
    : msg.type === "bar-do" ? barDo(msg)
    : msg.type === "commandbar-ticket" ? Promise.resolve(commandBarAllowed(msg.ticket, _sender))
    : msg.type === "media-sheet" ? mediaSheetOpen(Number(msg.tabId))
    : msg.type === "media-ticket" ? Promise.resolve(mediaTicket(_sender, String(msg.url || "")))
    : msg.type === "media-login-state" || msg.type === "media-info" || msg.type === "media-get" ? mediaAllowed(msg, _sender).then((ok) => !ok ? { ok: false, error: "Open this from Gamblium's right-click menu on the video." }
        : msg.type === "media-login-state" ? mediaLoginState(String(msg.url || ""), _sender)
        : msg.type === "media-info" ? mediaInfo(msg, _sender)
        : mediaGet(msg, _sender))
    : msg.type === "media-logins" ? Promise.all([mediaAlways(), native({ type: "media-logins" })]).then(([a, n]) => ({ ok: true, sites: [...new Set([...Object.keys(a), ...(n?.sites || [])])].sort() }))
    : msg.type === "media-login-forget" ? mediaForget(String(msg.site || ""))
    : msg.type === "ocr-image" ? ocrImage(msg.url)
    : msg.type === "cpu-limit-set" ? cpuLimitSet(msg.host, msg.percent)
    : msg.type === "cpu-limit-get" ? Promise.all([cpuLimits(), chrome.storage.session.get({ cpuCapped: {} })]).then(([limits, s]) => ({ ok: true, limits, capped: s.cpuCapped }))
    : msg.type === "volume-set" ? volumeSet(Number(msg.tabId), msg.level)
    : msg.type === "volume-get" ? volumeGet(Number(msg.tabId))
    : msg.type === "watch-list" ? watchList().then((watches) => ({ ok: true, watches }))
    : msg.type === "watch-check" ? watchCheck(msg.id ? [String(msg.id)] : undefined)
    : msg.type === "watch-remove" ? watchEdit((ws) => ws.filter((w) => w.id !== msg.id)).then(() => ({ ok: true }))
    : msg.type === "watch-set" ? watchEdit((ws) => ws.map((w) => (w.id !== msg.id ? w : { ...w, ...(msg.every ? { every: watchMinutes(msg.every) } : {}), ...(typeof msg.paused === "boolean" ? { paused: msg.paused } : {}), ...(msg.seen ? { unseen: false } : {}) }))).then(() => ({ ok: true }))
    : msg.type === "split-last" ? frontTab(msg.windowId).then((t) => (t ? splitWith(t) : { ok: false, error: "no tab" }))
    : msg.type === "unsplit" ? frontTab(msg.windowId).then((t) => (t ? unsplitTab(t) : { ok: true }))
    : msg.type === "floating-lyrics-now" ? Promise.resolve({ ok: true, tabId: lyricsNow ? lyricsNow.tabId : null })
    : msg.type === "peek-frame" ? peekFrame(_sender)
    : msg.type === "peek-done" ? peekDone(_sender)
    : msg.type === "peek-esc" ? (_sender?.tab ? chrome.tabs.sendMessage(_sender.tab.id, { type: "peek-close" }, { frameId: 0 }).then(() => ({ ok: true }), () => ({ ok: false })) : Promise.resolve({ ok: false }))
    : msg.type === "peek-open" ? peekOpenTab(String(msg.url || ""), msg.active, _sender)
    : msg.type === "dl-card" ? downloadCardRow(String(msg.id || ""))
    : msg.type === "dl-card-do" ? downloadCardDo(String(msg.id || ""), String(msg.action || ""), _sender)
    : msg.type === "downloads-list" ? downloadsList(msg.limit)
    : msg.type === "downloads-action" ? downloadsAction(msg.id, msg.action)
    : msg.type === "downloads-start" ? chrome.downloads.download({ url: msg.url }).then((id) => ({ id }))
    : msg.type === "capture-status" ? captureStatus()
    : msg.type === "capture-start" ? captureStart()
    : msg.type === "capture-stop" ? captureStop()
    : msg.type === "capture-list" ? captureList(msg.filter, msg.limit)
    : msg.type === "capture-get" ? captureGet(msg.id)
    : msg.type === "capture-clear" ? captureClear()
    : msg.type === "pentest-open" ? pentestOpen(msg.tabId)
    : msg.type === "pentest-burst" ? pentestBurst(msg.request)
    : msg.type === "pentest-log" ? pentestLog(msg.entry)
    : msg.type === "pentest-resend" ? pentestResend(msg.request)
    : msg.type === "native" ? native(msg.request)
    : msg.type === "learn-icon" ? learnIcon(msg.url).then((icon) => ({ icon }))
    : msg.type === "tab-stats" ? tabStats()
    : msg.type === "awake-get" ? awakeGet(msg.tabId)
    : msg.type === "awake-set" ? awakeSet(msg)
    : msg.type === "bridge-status" ? bridgeWanted().then((wanted) => ({ ok: true, wanted, agentBuild: IS_AGENT_BUILD, ...bridgeInfo }))
    : msg.type === "bridge-set" ? chrome.storage.local.set({ agentBridge: !!msg.on }).then(() => ({ ok: true }))
    : msg.type === "proxy-get" ? proxyGet()
    : msg.type === "proxy-set" ? proxySet(msg.proxy)
    : msg.type === "light-sites-sync" ? syncLightSites()
    : msg.type === "session-list" ? sessionStore().then(summaries)
    : msg.type === "bang-literal" ? bangLiteral(msg.tabId)
    : msg.type === "session-new" ? sessionNew(msg)
    : msg.type === "session-fork" ? sessionFork(String(msg.name || ""), msg.hidden === true, msg.kind === "main" ? "main" : "child")
    : msg.type === "session-save" ? sessionSave(msg)
    : msg.type === "session-match" ? sessionStore().then((store) => ({ ok: true, match: matchSession(store, Array.isArray(msg.urls) ? msg.urls.map(String) : []) }))
    : msg.type === "session-restore" ? sessionRestore(msg)
    : msg.type === "session-delete" ? sessionDelete(msg)
    : msg.type === "session-export" ? sessionStore().then((st) => st[msg.name] || null)
    : msg.type === "session-import" ? sessionImport(msg)
    : msg.type === "session-find" ? sessionStore().then((st) => findInSessions(st, msg.query))
    : msg.type === "session-urls" ? sessionStore().then(sessionsByUrl)
    : msg.type === "spaces-list" ? spacesList(msg.windowId)
    : msg.type === "space-switch" ? spaceSwitch(msg.groupId)
    : msg.type === "space-new" ? spaceNew(msg)
    : msg.type === "space-next" ? spacesList(msg.windowId).then((r) => { const to = r.ok ? nextSpace(r.spaces) : null; return to !== null ? spaceSwitch(to) : { ok: false }; })
    : msg.type === "space-freeze" ? spaceFreeze(msg.groupId)
    : msg.type === "space-container" ? spaceToContainer(Number(msg.groupId))
    : Promise.resolve(null);
  run.then(reply, (e) => reply({ ok: false, error: String(e && e.message ? e.message : e) }));
  return true;
});

// ---- gamblium:// addresses --------------------------------------------------------
// (design session) The browser does not know the gamblium scheme: a tab sent to
// gamblium://gpu just sits on an empty page. This sends it on: our own pages to
// the new tab document, which shows them with a clean address bar
// (newtab/boot.js), the browser's pages to chrome://. The map is routes.js.
import { resolve as resolveRoute } from "./routes.js";

function followRoute(tabId, url) {
  if (!/^gamblium:/i.test(url || "")) return;
  const to = resolveRoute(url);
  if (!to) return;
  chrome.tabs.update(tabId, { url: to.kind === "page" ? "chrome://newtab/#/" + to.route : to.url }).catch(() => {});
}
// Seen in the browser: such a navigation never starts or commits. What does
// arrive is webNavigation.onErrorOccurred (ERR_ABORTED, with the address) and,
// for a new tab, tabs.onCreated with the address still pending.
chrome.webNavigation.onErrorOccurred.addListener((d) => {
  if (d.frameId === 0) followRoute(d.tabId, d.url);
});

// !bangs (bangs.js). Redirect rules in the browser's network layer rewrite a search that
// carries a bang before the request leaves, so the engine's page never loads (owner: Google
// flashed first). A search without a known bang matches nothing and goes on as usual. The
// listener below is the fallback for engines the rules do not cover (Yahoo, Startpage...).
const BANG_RULE_IDS = { from: 9000, to: 9999 };
async function bangRulesApply() {
  const { ownBangs = {}, bangsOn = true } = await chrome.storage.local.get({ ownBangs: {}, bangsOn: true });
  const old = (await chrome.declarativeNetRequest.getDynamicRules()).map((r) => r.id).filter((id) => id >= BANG_RULE_IDS.from && id <= BANG_RULE_IDS.to);
  const add = bangsOn ? bangRules(ownBangs, BANG_RULE_IDS.from).filter((r) => r.id <= BANG_RULE_IDS.to) : [];
  await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds: old, addRules: add }).catch((e) => console.warn("bang rules", e));
}
chrome.runtime.onInstalled.addListener(() => bangRulesApply());
chrome.runtime.onStartup.addListener(() => bangRulesApply());
chrome.storage.onChanged.addListener((c, area) => {
  if (area === "local" && (c.ownBangs || c.bangsOn)) bangRulesApply();
});

// ---- Fork (owner, Nov 15 2026) --------------------------------------------------------
// A child session with this browser's sign-ins and none of its tabs: the cookies go to the
// helper, which seals them into the new session's folder and starts it in a window; the child's
// extension takes them in at its first start (forkImport) and the sealed file goes.
async function sessionFork(name, hidden = false, kind = "child") {
  if (!chrome.cookies) return { ok: false, error: "this copy of the extension cannot read sign-ins" };
  const clean = name.trim();
  if (!clean) return { ok: false, error: "Give the new session a name." };
  const all = await chrome.cookies.getAll({});
  const cookies = all.map((c) => ({
    name: c.name, value: c.value, domain: c.domain, hostOnly: c.hostOnly, path: c.path, secure: c.secure,
    httpOnly: c.httpOnly, sameSite: c.sameSite, session: c.session, expirationDate: c.expirationDate,
  }));
  const ping = await native({ type: "ping" });
  const dir = String(ping?.userDataDir || "");
  const parent = !dir || /[\\/]Gamblium[\\/]User Data[\\/]?$/i.test(dir) ? "main" : dir.replace(/[\\/]+$/, "").split(/[\\/]/).pop();
  const r = await native({ type: "session-fork", name: clean, parent, cookies, hidden, kind });
  return r && r.ok !== false ? { ok: true, name: clean, parent, cookies: cookies.length } : { ok: false, error: r?.error || "the session could not be made" };
}

// A new isolated or forked window from the menu, made here so that it finishes after the menu
// closes; one at a time (a second click within 10 s is the same request).
let sessionNewAt = 0;
async function sessionNew({ kind, name }) {
  if (Date.now() - sessionNewAt < 10000) return { ok: false, error: "already making one" };
  sessionNewAt = Date.now();
  const r = await sessionNewNow({ kind, name }).catch((e) => ({ ok: false, error: String(e?.message || e) }));
  if (!r || r.ok === false) sessionNewAt = 0; // it did not work: the next click tries again
  return r;
}
async function sessionNewNow({ kind, name }) {
  const r = kind === "forked"
    ? await sessionFork(String(name), false)
    : await native({ type: "named-sessions", args: ["create", String(name), "--window", "--auto"] });
  if (r && r.ok !== false && kind === "forked") await native({ type: "named-sessions", args: ["set", String(name), "auto=on"] });
  return r;
}

async function forkImport() {
  if (!chrome.cookies) return;
  let first = await native({ type: "fork-cookies", from: 0 });
  if (!first || first.ok === false || first.none) return;
  let set = 0, failed = 0;
  for (let r = first; r && r.cookies; ) {
    for (const c of r.cookies) {
      const host = String(c.domain || "").replace(/^\./, "");
      const d = { url: `${c.secure ? "https" : "http"}://${host}${c.path || "/"}`, name: c.name, value: c.value, path: c.path, secure: c.secure, httpOnly: c.httpOnly, sameSite: c.sameSite };
      if (!c.hostOnly && !c.name.startsWith("__Host-")) d.domain = c.domain;
      if (!c.session && c.expirationDate) d.expirationDate = c.expirationDate;
      if (await chrome.cookies.set(d).catch(() => null)) set++; else failed++;
    }
    if (r.next >= r.total) break;
    r = await native({ type: "fork-cookies", from: r.next });
  }
  await native({ type: "fork-done" });
  await chrome.storage.local.set({ forkImported: { at: Date.now(), set, failed } });
}
forkImport().catch(() => {});

// ---- PDFs open in Gamblium PDF (owner, Nov 15 2026) -----------------------------------------
// A web page answered with a PDF for a whole tab: the tab goes to our viewer (pdf/viewer.html),
// which fetches the same address and shows it with its tools (Rust engine, nothing uploaded).
// Attachments (Content-Disposition: attachment) are downloads and are left alone; so is a tab
// the person sent back to the browser's own viewer (pdfViewerOff in storage turns it all off).
const PDF_VIEWER = chrome.runtime.getURL("pdf/viewer.html");
// The rebranded copy's own PDF page already starts Gamblium PDF (the address bar keeps the PDF's
// address): then nothing is sent here. The helper knows from the launcher (gamblium-launch.json).
let builtinPdfAsked = null;
const builtinPdf = () => (builtinPdfAsked ||= native({ type: "ping" }).then((r) => { if (!r?.ok) builtinPdfAsked = null; return !!(r?.ok && r.builtinPdf); }, () => { builtinPdfAsked = null; return false; }));
builtinPdf();
const pdfPassThrough = new Set(); // tab ids sent to the browser's own viewer on purpose
chrome.webRequest.onHeadersReceived.addListener((d) => {
  if (d.tabId < 0 || d.statusCode !== 200 || pdfPassThrough.has(d.tabId)) return;
  const h = (name) => (d.responseHeaders || []).find((x) => x.name.toLowerCase() === name)?.value || "";
  if (!/^application\/(x-)?pdf\b/i.test(h("content-type")) || /attachment/i.test(h("content-disposition"))) return;
  Promise.all([chrome.storage.local.get({ pdfViewerOff: false }), builtinPdf()]).then(([{ pdfViewerOff }, builtin]) => {
    if (pdfViewerOff || builtin) return;
    chrome.tabs.update(d.tabId, { url: `${PDF_VIEWER}?src=${encodeURIComponent(d.url)}` }).catch(() => {});
  });
}, { urls: ["http://*/*", "https://*/*"], types: ["main_frame"] }, ["responseHeaders"]);
chrome.tabs.onRemoved.addListener((id) => void pdfPassThrough.delete(id));
// A PDF file on this computer (opened from Explorer with Gamblium, or dropped on a window) goes
// to the viewer too; the viewer reads it through the helper. Tabs already showing one when the
// browser started (the first window of "Open with Gamblium") are sent over once the worker runs.
const isPdfFile = (url) => /^file:\/\/\/.*\.pdf$/i.test(String(url || "").split(/[?#]/)[0]);
async function pdfFileToViewer(tabId, url) {
  if (!isPdfFile(url) || pdfPassThrough.has(tabId)) return;
  const { pdfViewerOff } = await chrome.storage.local.get({ pdfViewerOff: false });
  if (!pdfViewerOff && !(await builtinPdf())) chrome.tabs.update(tabId, { url: `${PDF_VIEWER}?file=${encodeURIComponent(url)}` }).catch(() => {});
}
chrome.webNavigation.onBeforeNavigate.addListener((d) => { if (d.frameId === 0) pdfFileToViewer(d.tabId, d.url); });
chrome.tabs.onUpdated.addListener((id, change) => { if (change.url) pdfFileToViewer(id, change.url); });
chrome.tabs.query({}).then((tabs) => tabs.forEach((t) => pdfFileToViewer(t.id, t.pendingUrl || t.url))).catch(() => {});
// "Open in the browser's viewer" from our viewer: that tab is left alone from now on.
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg?.type !== "pdf-browser-viewer" || !sender.tab || !String(sender.url || "").startsWith(PDF_VIEWER)) return;
  pdfPassThrough.add(sender.tab.id);
  chrome.tabs.update(sender.tab.id, { url: String(msg.url) }).then(() => reply({ ok: true }), (e) => reply({ ok: false, error: String(e) }));
  return true;
});

// "Search the web for '!gh rustc'" picked in a search box of ours: that tab's next search goes to
// the engine as typed. One session rule (a number no tab id reaches; Peek's rules use tab ids)
// lets the tabs listed pass the bang rules, each for 15 s.
const BANG_LITERAL_RULE = 2147480000;
const literalTabs = new Map(); // tabId -> until (ms)
async function bangLiteral(tabId) {
  if (typeof tabId !== "number") return { ok: false, error: "no tab" };
  literalTabs.set(tabId, Date.now() + 15000);
  await literalRule();
  setTimeout(literalRule, 15500);
  return { ok: true };
}
async function literalRule() {
  for (const [t, until] of literalTabs) if (until < Date.now()) literalTabs.delete(t);
  const tabIds = [...literalTabs.keys()];
  await chrome.declarativeNetRequest.updateSessionRules({
    removeRuleIds: [BANG_LITERAL_RULE],
    addRules: tabIds.length ? [{ id: BANG_LITERAL_RULE, priority: 10, action: { type: "allow" }, condition: { tabIds, resourceTypes: ["main_frame"], regexFilter: "^https?://" } }] : [],
  }).catch(() => {});
}

chrome.webNavigation.onBeforeNavigate.addListener(async (d) => {
  if (d.frameId !== 0 || !/[?&](q|p|query)=/.test(d.url) || !/(!|%21)/.test(d.url)) return;
  if ((literalTabs.get(d.tabId) || 0) > Date.now()) return; // asked for as typed
  const { ownBangs = {}, bangsOn = true } = await chrome.storage.local.get({ ownBangs: {}, bangsOn: true });
  if (!bangsOn) return;
  // What the rules redirect is not touched here: both at once raced (seen: Google loaded first).
  if (coveredByRules(d.url, bangRules(ownBangs))) return;
  const to = bangTarget(d.url, ownBangs);
  if (to) chrome.tabs.update(d.tabId, { url: to }).catch(() => {});
});
chrome.tabs.onCreated.addListener((tab) => followRoute(tab.id, tab.pendingUrl || tab.url));
// One run in three missed both of those (the worker was still starting), so a tab that
// reports any change while it is still waiting on such an address is sent on as well.
chrome.tabs.onUpdated.addListener((tabId, change, tab) => followRoute(tabId, tab.pendingUrl || change.url));

// ---- Spaces (spaces.js) ---------------------------------------------------------------
// A window's tab groups as spaces: one in view, the others folded and frozen. Freezing,
// not sleeping: the pages keep their state and come back at once (backend, Nov 13 2026);
// sleeping stays with the memory rules. Not in agent builds, which have their own rest.

const spacesWindowId = async (windowId) => windowId ?? (await chrome.windows.getLastFocused({ windowTypes: ["normal"] }).catch(() => null))?.id;

async function spacesList(windowId) {
  const w = await spacesWindowId(windowId);
  if (w === undefined || !chrome.tabGroups) return { ok: false, error: "no window" };
  const [tabs, groups] = await Promise.all([chrome.tabs.query({ windowId: w }), chrome.tabGroups.query({ windowId: w })]);
  const spaces = listSpaces(tabs, groups, await frozenByUs());
  return { ok: true, windowId: w, active: spaces.find((x) => x.active)?.id ?? null, spaces };
}

// Freezes these tabs now instead of after the usual delay, with every usual exception
// (sound, kept awake, uploads, the tab in front). Other tabs keep their timing.
async function freezeTheseNow(tabIds) {
  if (IS_AGENT_BUILD || !tabIds.length) return 0;
  const s = await settings();
  const tabs = await allTabs();
  const now = new Set(tabIds);
  for (const t of tabs) if (now.has(t.id)) t.lastAccessed = 0; // as if hidden long ago
  const ctx = await keepContext(tabs);
  return freezeCheck(tabs, s, Date.now(), ctx);
}

async function spaceSwitch(groupId) {
  if (IS_AGENT_BUILD) return { ok: false, error: "spaces are for people's windows" };
  const g = await chrome.tabGroups.get(groupId).catch(() => null);
  if (!g) return { ok: false, error: "that space is gone" };
  const [tabs, groups] = await Promise.all([chrome.tabs.query({ windowId: g.windowId }), chrome.tabGroups.query({ windowId: g.windowId })]);
  const plan = switchPlan(tabs, groups, groupId);
  if (!plan) return { ok: false, error: "that space has no tabs" };
  // The tab first: a group holding the tab in front cannot be folded.
  await chrome.tabs.update(plan.activate, { active: true });
  await chrome.tabGroups.update(plan.expand, { collapsed: false });
  for (const id of plan.collapse) await chrome.tabGroups.update(id, { collapsed: true }).catch(() => {});
  const frozen = await freezeTheseNow(plan.freeze);
  return { ok: true, groupId, frozen };
}

// A new space holding the tab in front (or a new tab when that tab is already in a space).
async function spaceNew({ title, color, windowId } = {}) {
  if (IS_AGENT_BUILD) return { ok: false, error: "spaces are for people's windows" };
  const w = await spacesWindowId(windowId);
  if (w === undefined) return { ok: false, error: "no window" };
  const [front] = await chrome.tabs.query({ active: true, windowId: w });
  const tab = front && front.groupId === -1 ? front : await chrome.tabs.create({ windowId: w, active: true });
  const groups = await chrome.tabGroups.query({ windowId: w });
  const groupId = await chrome.tabs.group({ tabIds: [tab.id], createProperties: { windowId: w } });
  await chrome.tabGroups.update(groupId, { title: String(title ?? "").slice(0, 40) || `Space ${groups.length + 1}`, color: color || freeColour(groups) });
  return spaceSwitch(groupId);
}

// Moves a tab into a space (or a new one when groupId is null) and goes with it.
async function spaceMoveTab(tab, groupId) {
  if (IS_AGENT_BUILD) return { ok: false, error: "spaces are for people's windows" };
  if (groupId === null) {
    const groups = await chrome.tabGroups.query({ windowId: tab.windowId });
    const id = await chrome.tabs.group({ tabIds: [tab.id], createProperties: { windowId: tab.windowId } });
    await chrome.tabGroups.update(id, { title: `Space ${groups.length + 1}`, color: freeColour(groups) });
    return spaceSwitch(id);
  }
  const g = await chrome.tabGroups.get(Number(groupId)).catch(() => null);
  if (!g || g.windowId !== tab.windowId) return { ok: false, error: "that space is gone" };
  await chrome.tabs.group({ tabIds: [tab.id], groupId: g.id });
  return spaceSwitch(g.id);
}

// "Unload space" the gentle way: fold it and freeze every tab in it.
async function spaceFreeze(groupId) {
  const g = await chrome.tabGroups.get(groupId).catch(() => null);
  if (!g) return { ok: false, error: "that space is gone" };
  const tabs = (await chrome.tabs.query({ windowId: g.windowId })).filter((t) => t.groupId === groupId);
  if (!tabs.some((t) => t.active)) await chrome.tabGroups.update(groupId, { collapsed: true }).catch(() => {});
  return { ok: true, groupId, frozen: await freezeTheseNow(tabs.map((t) => t.id)) };
}

// Finish writes in the worker even when the side panel closes during the read.
let scratchWrite = Promise.resolve();
function saveScratch(notes) {
  if (typeof notes !== "string" || notes.length > 4000) return Promise.resolve({ ok: false });
  scratchWrite = scratchWrite.catch(() => {}).then(async () => {
    const { newtab = {} } = await chrome.storage.local.get({ newtab: {} });
    if (newtab.notes !== notes) await chrome.storage.local.set({ newtab: { ...newtab, notes } });
    return { ok: true };
  });
  return scratchWrite;
}

// The scratchpad (ui/scratch.html) in the side panel, from its shortcut.
chrome.commands.onCommand.addListener(async (command, tab) => {
  if (command !== "scratchpad" || IS_AGENT_BUILD) return;
  const windowId = tab?.windowId ?? (await chrome.windows.getLastFocused({ windowTypes: ["normal"] }).catch(() => null))?.id;
  if (windowId != null) await chrome.sidePanel.open({ windowId }).catch(() => {});
});

// The bar must be web-accessible to sit over a page, so any website could frame it and lead a click
// or an Enter into it (sleep tabs, change a setting). Over a page it works only with the ticket made
// when Alt+K was pressed there; without one it stays empty.
const barTickets = new Map(); // ticket -> { tabId, until }
function commandBarTicket(tabId) {
  const t = crypto.randomUUID();
  for (const [k, v] of barTickets) if (v.until < Date.now()) barTickets.delete(k);
  barTickets.set(t, { tabId, until: Date.now() + 60_000 });
  return t;
}
function commandBarAllowed(ticket, sender) {
  const t = barTickets.get(String(ticket || ""));
  barTickets.delete(String(ticket || ""));
  return { ok: !!t && t.until > Date.now() && t.tabId === sender?.tab?.id };
}

// The command bar (commandbar.js, ui/commandbar.html): a small window near the top of the
// window it was called from.
chrome.commands.onCommand.addListener((command) => { if (command === "command-bar") commandBarOpen(); });
/** Alt+K, or "Search actions and tabs…" at the top of the toolbar menu. */
async function commandBarOpen(windowId) {
  if (IS_AGENT_BUILD) return { ok: false, error: "Not in an agent's browser." };
  const w = await (windowId ? chrome.windows.get(windowId) : chrome.windows.getLastFocused({ windowTypes: ["normal"] })).catch(() => null);
  const [front] = w ? await chrome.tabs.query({ active: true, windowId: w.id }).catch(() => []) : [];
  const url = front?.url || front?.pendingUrl || "";
  // Over the page (owner, Nov 15 2026: like Zen's): a web page draws it through
  // content/commandbar-host.js; our own pages (the new tab) draw it themselves.
  if (front && /^(https?|file):/.test(url)) {
    const shown = await chrome.scripting.executeScript({ target: { tabId: front.id }, files: ["content/commandbar-host.js"] })
      .then(() => chrome.scripting.executeScript({ target: { tabId: front.id }, func: (id, t) => globalThis.__gambliumCommandBar(id, t), args: [w.id, commandBarTicket(front.id)] }))
      .then(() => true, () => false);
    if (shown) return { ok: true };
  }
  if (front && (url.startsWith(chrome.runtime.getURL("")) || /^chrome:\/\/newtab/.test(url))) {
    const r = await chrome.runtime.sendMessage({ type: "commandbar-show", tabId: front.id, windowId: w.id }).catch(() => null);
    if (r?.ok) return { ok: true };
  }
  // The browser's own pages: no extension may draw there, so a small window of its own.
  const width = 640, height = 420;
  await chrome.windows.create({
    url: chrome.runtime.getURL(`ui/commandbar.html?w=${w?.id ?? ""}`), type: "popup", focused: true, width, height,
    left: (w?.left ?? 0) + Math.max(0, Math.round(((w?.width ?? 1280) - width) / 2)), top: (w?.top ?? 0) + 90,
  }).catch(() => {});
  return { ok: true };
}

// What the page under the command bar can do (commandbar.js actionsFor). Asked once, when the bar opens.
async function barContext(windowId) {
  const tab = await frontTab(windowId);
  if (!tab) return { ok: false };
  const web = isHttp(tab.url), ours = isOwnPage(tab.url);
  const newTab = /^(chrome:\/\/newtab|about:blank)/.test(tab.url || "") || String(tab.url || "").startsWith(chrome.runtime.getURL("newtab/"));
  // Is there a video or a sound, in any frame? Not known in 600 ms (a page still busy): left open, not greyed.
  const media = web ? Promise.race([
    chrome.scripting.executeScript({ target: { tabId: tab.id, allFrames: true }, func: () => [!!document.querySelector("video"), !!document.querySelector("audio, video")] })
      .then((rs) => ({ video: rs.some((r) => r.result?.[0]), sound: !!tab.audible || rs.some((r) => r.result?.[1]) }), () => ({})),
    new Promise((r) => setTimeout(() => r({}), 600)),
  ]) : {};
  const [m, a, from, { closedGroups = [] }, macros] = await Promise.all([
    media, awakeGet(tab.id).catch(() => ({})), focusPlace(tab.id), chrome.storage.local.get({ closedGroups: [] }), macroList().catch(() => []),
  ]);
  return {
    ok: true, tabId: tab.id, web, ours, newTab, ...m,
    awakeTab: !!a.tab, awakeSite: !!a.site, muted: !!tab.mutedInfo?.muted, focused: !!from,
    space: tab.groupId !== undefined && tab.groupId !== -1, split: typeof tab.splitViewId === "number" && tab.splitViewId >= 0,
    // A private window's bar does not list what other windows had open.
    closedGroups: tab.incognito ? [] : closedGroups.map((g) => ({ id: g.id, title: g.title, tabs: g.tabs?.length || 0 })),
    macros: tab.incognito ? [] : macros.map((x) => ({ id: x.id, name: x.name })),
  };
}

// The command bar's (and the toolbar menu's) actions on the page in front: the right-click menu's own
// (menuDo), aimed at that tab. `said` is shown for a moment before the bar closes.
async function barDo(msg) {
  const tab = await frontTab(msg.windowId);
  if (!tab) return { ok: false, error: "No tab to do that on." };
  const menu = (what, more = {}) => menuDo({ what, ...more }, { tab, origin: OUR_ORIGIN });
  switch (msg.what) {
    case "video-save": return mediaSheetOpen(tab.id);
    case "screenshot-start":
      if (!isHttp(tab.url) && !isOwnPage(tab.url)) return { ok: false, error: "The browser's own pages can't be captured." };
      await new Promise((r) => setTimeout(r, 180)); // the bar, or the menu, is off the page by then
      return menu("screenshot-start");
    case "awake-tab": {
      const on = !(await awakeGet(tab.id)).tab;
      const r = await menu("awake", { tab: on });
      return r?.ok === false ? r : { ok: true, said: on ? "This tab stays awake." : "This tab rests like the others again." };
    }
    case "awake-site": {
      const { site, host } = await awakeGet(tab.id);
      const r = await menu("awake", { site: !site });
      return r?.ok === false ? r : { ok: true, said: site ? `${host} rests like other sites again.` : `${host} stays awake in the background.` };
    }
    case "watch": {
      const r = await menu("watch", { label: tab.title || "" });
      return !r || r.ok === false ? r || { ok: false } : { ok: true, said: r.already ? "You are watching this page already." : "Watching. You'll get a notification when it changes." };
    }
    case "record": {
      if (await macroRec()) return { ok: false, error: "A recording is running already. Stop it first." };
      const r = await macroRecordStart(tab.id);
      return r.ok === false ? r : { ok: true, said: r.waiting ? "Recording starts with the page you open." : "Recording. Stop is on the page." };
    }
    case "clean-link": {
      // Asked of the page itself, which holds the list of tracking words (content/menu.js).
      const text = await chrome.tabs.sendMessage(tab.id, { type: "clean-link" }, { frameId: 0 }).catch(() => null);
      return typeof text === "string" ? { ok: true, text, said: "Clean link copied." } : { ok: false, error: "This page was open before Gamblium started: reload it, then try again." };
    }
    case "markdown": return { ok: true, text: markdownLink(tab.title, tab.url), said: "Copied as Markdown link." };
    case "group-sleep": {
      const r = await menu("group-sleep");
      return r.ok ? { ok: true, said: `${r.slept} tab${r.slept === 1 ? "" : "s"} put to sleep.` } : r;
    }
    case "torrent": return tab.incognito ? { ok: false, error: "Not from a private window: the download list is kept on disk." } : menu("torrent", { url: String(msg.url || "") });
    case "focus": case "tab-mute": case "pip": case "tor-window": return menu(msg.what);
    default: return { ok: false, error: "unknown" };
  }
}

chrome.commands.onCommand.addListener(async (command) => {
  if (command !== "space-next" || IS_AGENT_BUILD) return;
  const r = await spacesList();
  const to = r.ok ? nextSpace(r.spaces) : null;
  if (to !== null) await spaceSwitch(to).catch(() => {});
});

// One list of downloads (critique, Nov 14 2026): the browser's downloads page, opened from its download
// bubble ("Full download history") or Ctrl+J, becomes Gamblium's Downloads page in the same tab.
// Private windows keep the browser's page: our page there would show the normal profile's list.
chrome.tabs.onUpdated.addListener((tabId, change, tab) => {
  if (!change.url || tab.incognito || !isBrowserDownloadsPage(change.url)) return;
  chrome.tabs.update(tabId, { url: chrome.runtime.getURL("ui/downloads.html") }).catch(() => {});
});

// ---- Tab groups: fold the others (owner, Nov 14 2026: the tab strip runs out of room) ----
// Opening a tab that sits in a group folds every other group of that window down to its name.
// A tab outside any group changes nothing. The browser refuses edits while a tab is being dragged,
// so a refused fold is tried once more a moment later.
async function foldOtherGroups(tabId) {
  const { foldGroups } = await chrome.storage.local.get({ foldGroups: true });
  if (!foldGroups) return;
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  if (!tab || tab.groupId === chrome.tabGroups.TAB_GROUP_ID_NONE) return;
  const groups = await chrome.tabGroups.query({ windowId: tab.windowId });
  for (const g of groups) {
    if (g.id === tab.groupId || g.collapsed) continue;
    await chrome.tabGroups.update(g.id, { collapsed: true }).catch(() =>
      new Promise((r) => setTimeout(r, 400)).then(() => chrome.tabGroups.update(g.id, { collapsed: true })).catch(() => {}));
  }
}
chrome.tabs.onActivated.addListener(({ tabId }) => { foldOtherGroups(tabId); });

// ---- Every window of a person's Gamblium opens full size (owner, Nov 24 2026) --------------
// The browser brings each window back at the size it was last left in, so one window left
// un-maximized (a restore, a restart, a session opened from the terminal) stayed small at every
// start after. The owner's rule: always full window. Normal windows only (pop-ups, Peek, the
// pop-out video and the download card are other types); an agent's browser is left alone.
function maximizeIfNormal(w) {
  if (IS_AGENT_BUILD || !w || w.type !== "normal" || w.state !== "normal") return;
  chrome.windows.update(w.id, { state: "maximized" }).catch(() => {});
}
chrome.windows.onCreated.addListener((w) => maximizeIfNormal(w));
// At each browser start: the windows it brought back (once per start: session storage starts empty).
(async () => {
  const { maximizedAtStart } = await chrome.storage.session.get({ maximizedAtStart: false }).catch(() => ({ maximizedAtStart: true }));
  if (maximizedAtStart) return;
  await chrome.storage.session.set({ maximizedAtStart: true }).catch(() => {});
  for (const w of await chrome.windows.getAll({ windowTypes: ["normal"] }).catch(() => [])) maximizeIfNormal(w);
})();
