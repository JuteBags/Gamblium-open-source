// The command bar (owner, Nov 14 2026: "command bar like Zen"): one box, Alt+K, for actions,
// open tabs and addresses. Matching only; ui/commandbar.js draws it. No browser APIs here.

/**
 * What the bar can do besides switching tabs. One name per action, the same in the toolbar menu
 * and the right-click menu (names.test.mjs). `do` is what ui/commandbar.js runs; `on` asks the
 * worker to act on the page the bar was opened over (bar-do). `needs` says what that page must
 * have: an action it cannot do is listed greyed with the reason, so people learn it exists.
 */
export const ACTIONS = [
  // The page in front.
  { id: 'video-save', title: 'Download video…', about: 'Save the video on this page, or only its sound', words: 'save youtube mp4 audio mp3 song music clip reel', needs: 'video', do: { on: 'video-save' } },
  { id: 'shot', title: 'Screenshot', about: 'An area, the visible part or the whole page', words: 'capture picture image snip grab full page', needs: 'page', do: { on: 'screenshot-start', first: 'close' } },
  { id: 'image-text', title: 'Text from a picture', about: 'Copy the words in a picture', words: 'ocr read copy image scan extract', do: { file: 'ui/imagetext.html' } },
  { id: 'awake-tab', title: 'Keep this tab awake', titleOn: 'Let this tab rest', onWhen: 'awakeTab', about: 'Never freeze or sleep this tab', aboutOn: 'Freeze and sleep it like the others again', words: 'pin never freeze sleep stay awake keep', needs: 'web', do: { on: 'awake-tab' } },
  { id: 'awake-site', title: 'Always keep this site awake', titleOn: 'Let this site rest', onWhen: 'awakeSite', about: 'Its hidden tabs keep running', aboutOn: 'Freeze and sleep its tabs like the others again', words: 'never freeze background while hidden level awake', needs: 'web', do: { on: 'awake-site' } },
  { id: 'watch-page', title: 'Watch this page for changes', about: 'Get a notification when it changes', words: 'monitor alert notify track price', needs: 'web', do: { on: 'watch', wait: 'Reading the page once, to compare with later…' } },
  { id: 'record', title: 'Record steps on this page', about: 'Do it once, replay it later', words: 'macro automate replay repeat', needs: 'record', do: { on: 'record' } },
  { id: 'phone', title: 'Send to phone', about: 'Files and links, with a code to scan', words: 'qr mobile transfer share android iphone', do: { page: 'phone' } },
  { id: 'clean-link', title: 'Copy clean link', about: "This page's address without tracking", words: 'url address tracking utm share', needs: 'web', do: { on: 'clean-link', copies: true } },
  { id: 'markdown', title: 'Copy as Markdown link', about: 'Title and address, for notes and chats', words: 'md title', needs: 'web', do: { on: 'markdown', copies: true } },
  { id: 'focus', title: 'Focus on this tab', titleOn: 'Leave focus', onWhen: 'focused', about: 'Only this page: no tabs, no toolbar', aboutOn: 'Back to its window', words: 'distraction zen hide', needs: 'web', do: { on: 'focus' } },
  { id: 'mute', title: 'Mute this tab', titleOn: 'Unmute this tab', onWhen: 'muted', about: 'Its volume is in the toolbar menu, This site', words: 'sound volume audio quiet silence', do: { on: 'tab-mute' } },
  { id: 'lyrics-now', title: 'Floating lyrics', about: "The words of the song that's playing", words: 'song music karaoke words', needs: 'sound', do: { message: { type: 'toggle-lyrics' } } },
  { id: 'pip-now', title: 'Pop out video', about: 'In a small window on top; again brings it back', words: 'picture in picture pip float mini player', needs: 'video', do: { on: 'pip' } },
  { id: 'split', title: 'Split with the last tab', about: 'This tab beside the one used before', words: 'view side by side two tabs tile', do: { message: { type: 'split-last' } } },
  { id: 'unsplit', title: 'Leave split view', words: 'side by side unsplit single', only: 'split', do: { message: { type: 'unsplit' } } },
  // Tabs, windows and spaces.
  { id: 'new-tab', title: 'New tab', words: 'open', do: { url: 'chrome://newtab/' } },
  { id: 'window', title: 'New window', words: 'open', do: { window: true } },
  { id: 'private', title: 'New private window', words: 'incognito', do: { private: true } },
  { id: 'tor', title: 'New private window with Tor', about: 'Its pages go through the Tor network', words: 'onion anonymous hidden', do: { on: 'tor-window' } },
  { id: 'isolated', title: 'New session window', about: 'A separate browser with its own sign-ins', words: 'profile account login isolated', do: { session: 'isolated' } },
  { id: 'forked', title: 'Forked session window', about: "A new session that starts with this one's sign-ins", words: 'copy clone profile', do: { session: 'forked' } },
  { id: 'sleep-others', title: 'Put the other tabs to sleep', about: "Give back the memory of this window's hidden tabs", words: 'memory free discard', do: { message: { type: 'sleep-now', scope: 'this-window' } } },
  { id: 'group-sleep', title: 'Put this group to sleep', about: 'Every hidden tab of this space', words: 'space memory', needs: 'space', do: { on: 'group-sleep' } },
  { id: 'reopen-group', title: 'Reopen a closed group', about: 'Bring it back with its tabs', words: 'restore undo space', needs: 'closedGroup', do: {} },
  { id: 'space-new', title: 'New space', words: 'group workspace', do: { message: { type: 'space-new' } } },
  { id: 'space-next', title: 'Next space', words: 'switch group workspace', do: { message: { type: 'space-next' } } },
  { id: 'container', title: 'Move this space into its own session', words: 'container cookies logins separate profile', needs: 'space', do: { container: true } },
  // Pages and places.
  { id: 'tabs', title: 'Tabs and memory', about: 'What each tab uses', words: 'dashboard ram cpu processor processes heavy', do: { page: 'tabs' } },
  { id: 'downloads', title: 'Downloads', words: 'files', do: { page: 'downloads' } },
  { id: 'add-download', title: 'Download a link or magnet…', about: 'Paste an address and start it', words: 'torrent paste url file', do: { page: 'downloads#add' } },
  { id: 'history', title: 'History', words: 'visited library', do: { page: 'history' } },
  { id: 'sessions', title: 'Sessions', about: "Separate browsers with their own sign-ins, agents' too", words: 'saved named agents cli gamblium-cli profiles', do: { page: 'sessions' } },
  { id: 'watching', title: 'Watched pages', words: 'watch monitor changes alert notify', do: { page: 'watching' } },
  { id: 'macros', title: 'Saved macros', about: 'Replay or schedule recorded steps', words: 'recorded automate', do: { page: 'macros' } },
  { id: 'security', title: 'Security check-up', about: 'Headers, cookies and ports of a site; decode text and tokens', words: 'jwt base64 requests check', do: { page: 'security' } },
  { id: 'pentest', title: 'Pentest', about: 'Record and inspect requests, for sites you may test', words: 'burp intercept requests issues security', do: { message: { type: 'pentest-open' }, tab: true } },
  { id: 'pdf', title: 'Gamblium PDF', about: 'Open, merge, or turn pictures into a PDF', words: 'open merge pdf combine join images read sign', do: { file: 'pdf/viewer.html' } },
  { id: 'scratchpad', title: 'Scratchpad', words: 'notes side panel write', do: { sidePanel: true } },
  { id: 'settings', title: 'Gamblium settings', words: 'preferences options', do: { page: 'settings' } },
  { id: 'browser-settings', title: "The browser's own settings", words: 'brave chrome', do: { url: 'chrome://settings/' } },
  { id: 'shortcuts', title: 'Keyboard shortcuts', words: 'keys hotkeys', do: { page: 'shortcuts' } },
  { id: 'bring', title: 'Bring your stuff over', about: 'Accounts and sites from other browsers', words: 'import passwords chrome edge firefox move', do: { page: 'settings#bring' } },
  { id: 'extensions', title: 'Manage extensions', words: 'add-ons', do: { url: 'chrome://extensions/' } },
  { id: 'passwords', title: 'Passwords', words: 'logins autofill', do: { url: 'chrome://password-manager/passwords' } },
  { id: 'clear', title: 'Delete browsing data', words: 'cookies cache history clear', do: { url: 'chrome://settings/clearBrowserData' } },
  { id: 'pip-off', title: 'Stop popping out videos', words: 'picture in picture pip', do: { set: { popOutVideo: false } } },
  { id: 'pip-on', title: 'Pop out videos when leaving their tab', words: 'picture in picture pip', do: { set: { popOutVideo: true } } },
  { id: 'peek-off', title: 'Switch Peek off', words: 'shift click preview', do: { set: { peekOn: false } } },
  { id: 'peek-on', title: 'Switch Peek on', words: 'shift click preview', do: { set: { peekOn: true } } },
];

/** With nothing typed: what people ask for most and find least. */
const FIRST = ['shot', 'video-save', 'phone', 'watch-page', 'record', 'sleep-others', 'tabs', 'downloads', 'settings'];

const REASON = {
  page: "Not on the browser's own pages",
  web: 'Only on a web page',
  record: 'Only on a web page or a new tab',
  video: 'No video on this page',
  sound: 'No song on this page',
  space: "This tab isn't in a space",
  closedGroup: 'No group was closed lately',
};

/**
 * Why this page cannot do it ('' when it can, or when we do not know).
 * ctx: { web, ours, newTab, video, sound, space, closedGroups: [...] } (bar-context), or null while it is being read.
 */
function refusal(a, ctx) {
  if (!a.needs || !ctx) return '';
  const can = {
    web: ctx.web, page: ctx.web || ctx.ours, record: ctx.web || ctx.newTab,
    video: ctx.web && ctx.video !== false, sound: ctx.web && ctx.sound !== false,
    space: ctx.space, closedGroup: false, // each closed group gets a line of its own
  }[a.needs];
  return can ? '' : (a.needs === 'video' || a.needs === 'sound') && !ctx.web ? REASON.web : REASON[a.needs];
}

/** The actions as this page has them: on/off names, greyed ones with the reason, and one line per closed group and saved macro. */
export function actionsFor(ctx = null) {
  const out = [];
  for (const a of ACTIONS) {
    if (a.only && !ctx?.[a.only]) continue;
    if (a.id === 'reopen-group' && ctx?.closedGroups?.length) {
      for (const g of ctx.closedGroups.slice(0, 5)) {
        out.push({ ...a, needs: undefined, title: `${a.title}: ${g.title || 'Untitled'}`, about: `${g.tabs} tab${g.tabs === 1 ? '' : 's'}`, do: { message: { type: 'group-reopen', id: g.id } } });
      }
      continue;
    }
    const on = a.onWhen && ctx?.[a.onWhen];
    out.push({ ...a, ...(on ? { title: a.titleOn, about: a.aboutOn, words: `${a.words} ${a.title}` } : {}), why: refusal(a, ctx) });
  }
  for (const m of (ctx?.macros || []).slice(0, 20)) out.push({ id: `macro:${m.id}`, title: `Run macro: ${m.name}`, words: 'replay', do: { message: { type: 'macro-run', id: m.id }, quick: true } });
  return out;
}

const SMALL = new Set(['a', 'an', 'the', 'my', 'to', 'for', 'from', 'of', 'on', 'in', 'this', 'with']);
const norm = (s) => String(s ?? '').toLowerCase();

/** How well `query` fits `text`: 0 is no fit; words starting the same count most. */
export function fit(query, text) {
  const q = norm(query).trim();
  if (!q) return 1;
  const t = norm(text);
  let score = 0;
  // "send to my phone": the small words say nothing, unless they are all there is.
  const all = q.split(/\s+/);
  const words = all.filter((w) => !SMALL.has(w));
  for (const w of words.length ? words : all) {
    const at = t.indexOf(w);
    if (at < 0) return 0;
    score += at === 0 ? 4 : /\W/.test(t[at - 1]) ? 3 : 1;
  }
  return score;
}

/** Looks like an address someone typed: a scheme, or a dotted name without spaces. */
export function asAddress(text) {
  const t = String(text ?? '').trim();
  if (!t || /\s/.test(t)) return null;
  if (/^(https?|chrome|brave|gamblium):\/\//i.test(t)) return t;
  if (/^magnet:\?/i.test(t)) return null; // its own line: suggest()
  if (/^localhost(:\d+)?(\/.*)?$/i.test(t)) return 'http://' + t;
  if (/^[\w-]+(\.[\w-]+)+(:\d+)?(\/\S*)?$/.test(t) && /\.[a-z]{2,}(:\d+)?(\/|$)/i.test(t)) return 'https://' + t;
  return null;
}

/**
 * The lines to show for `query`, best first, at most `max`.
 * tabs: [{ id, windowId, title, url }]. ctx: what the page in front can do (actionsFor).
 * A line: { kind: 'action'|'tab'|'go'|'search', title, note, ... }; an action with `why` cannot run here.
 */
export function suggest(query, tabs = [], max = 9, ctx = null) {
  const q = String(query ?? '').trim();
  const lines = [];
  const address = asAddress(q);
  if (address) lines.push({ kind: 'go', title: address, note: '', url: address, score: 100 });
  const line = (a, score) => ({ kind: 'action', id: a.id, title: a.title, note: a.why || a.about || '', why: a.why || '', do: a.do, score });
  const actions = actionsFor(ctx);
  if (!q) return FIRST.map((id) => actions.find((a) => a.id === id)).filter((a) => a && !a.why).slice(0, max).map((a) => line(a, 1));
  if (/^magnet:\?/i.test(q)) return [line({ id: 'magnet', title: 'Download this torrent', about: 'Starts on the Downloads page', do: { on: 'torrent', url: q } }, 100)];
  for (const a of actions) {
    const s = fit(q, a.title + ' ' + a.words);
    if (s) lines.push(line(a, s + (fit(q, a.title) ? 2 : 0)));
  }
  for (const t of tabs) {
    const s = fit(q, (t.title || '') + ' ' + (t.url || ''));
    if (s) lines.push({ kind: 'tab', tabId: t.id, windowId: t.windowId, title: t.title || t.url, note: hostOf(t.url), url: t.url, score: s + 1 });
  }
  const starts = (l) => l.kind === 'action' && norm(l.title).startsWith(norm(q));
  // Equal fits: the shorter name first ("downl" is Downloads before Download video…).
  lines.sort((a, b) => b.score - a.score || (starts(a) && starts(b) ? a.title.length - b.title.length : 0));
  const out = lines.slice(0, max - 1);
  if (!address) out.push({ kind: 'search', title: q, note: 'Search the web', query: q });
  return out;
}

function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

/** A made-up session name: "Window 15 Nov 16.42.07". */
export function autoName(word, d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${word} ${d.getDate()} ${d.toLocaleString('en', { month: 'short' })} ${p(d.getHours())}.${p(d.getMinutes())}.${p(d.getSeconds())}`;
}
