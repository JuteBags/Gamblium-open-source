# How Gamblium works

The technical side of every feature. For how to use them, see the [guide](guide/README.md).

Most browsers keep every tab you opened this morning running: scripts, timers, animations,
hundreds of megabytes each, whether you look at them or not. On a 16 GB laptop with three windows
of fifteen tabs, a few dev servers and an AI agent driving its own browser, that is the whole
machine.

Gamblium is Brave (its ad blocking, fingerprint protection, Shields, Chrome Web Store) with an
engine on top that decides, tab by tab, what deserves to keep running:

- **30 seconds hidden:** the tab is **frozen**. No CPU at all, and it comes back in about a tenth
  of a second, exactly as you left it: scroll position, half-typed text, video paused where it was.
- **5 minutes hidden:** its memory is **trimmed**, pushed out of RAM. Still instant when you
  return.
- **30 minutes hidden:** it is put to **sleep** and its memory is freed. It reloads when you open it.
- **Short on memory?** Tabs that cost the most and were used the longest ago go to sleep within a
  minute, only as many as needed.

Never touched: the tab you are looking at, anything playing sound, the other half of a split view, and
any tab or site you mark **Keep awake** (right-click). Uploads in progress are protected too once you
switch that on in Settings (it needs permission to see request sizes). Mail and
chat sites can be woken on a schedule instead, with a per-site slider from 0 K (frozen solid) to
273 K (never frozen).

![Tabs and memory](design/tabs-and-memory.png)

## Your tabs, under control
- **Freeze → trim → sleep**, per tab, on timers you can change, with the exceptions above.
  Brave's own freezer cannot make per-tab exceptions; ours is in the extension, so it can.
- **Tabs and memory**: real memory and CPU **per tab**, per tab group and per browser part,
  read from Windows by Gamblium's helper (extensions in Brave cannot see processes). Point at a
  row and that tab lights up in the tab strip.
- **Tab groups that do more**: sleep or keep a whole group awake in one click, give a group a
  **memory or CPU limit** it is held to, fold the other groups away, and reopen a **closed group**
  from New Tab, with its name, colour and tabs.

## A download manager built in (in Rust)
- **Adaptive connections**: starts with one, doubles while it pays, backs off when a server
  objects. Several mirrors of one file at once, each piece from whichever is fastest.
- **Resume anything**, including **downloads behind a login**: the cookie is kept sealed
  (XChaCha20-Poly1305, key wrapped by Windows for your account), tied to that download and site,
  never longer than a day, and deleted the moment the file is whole.
- **Torrents and magnet links** in the same downloader (librqbit), with web seeds. Magnet links
  anywhere in Windows open in Gamblium.
- Every download in the browser goes through it; one Downloads page for all of it.
- **Save a video or its sound**: right-click a video > *Download video...* (yt-dlp and a small
  ffmpeg are in the installer). DRM-protected video is refused.
- Uses the browser's **proxy or VPN**; torrents, which cannot, are refused while one is on.

![Torrent view](design/torrent-view-dark.png)

## Made to be driven by AI agents
- **`gamblium ctl`** and named sessions (**`gamblium-cli`**): 114 commands for tabs, pages,
  forms, input, downloads, cookies, network rules and capture, traces, video and screenshots, from any terminal or script.
  Reference: [docs/agent-cli.md](agent-cli.md).
- Sessions run **hidden** (no window) and **lean**: a page loads, the agent acts, the page freezes
  again. An 8-site agent job peaked at ~715 MB and a hidden session
  with up to 7 pages idles at about 2 % of one core.
- **An MCP server** (`gamblium-cli mcp`) for agents without a terminal: six tools.
- **Full-page screenshots of any length** (a 54,000 px article in ~4 s), stitched by the helper.
- **Honest about bot walls**: a Cloudflare or captcha check is recognised and reported, never
  evaded. A person opens the session in a window and passes it.
- **Agents ask before changing settings**, like Windows UAC: always, for 30 min, for a few hours,
  or never.

## For authorised security testing
- A separate **pen-test profile** with a proxy switch (Burp, mitmproxy), TLS key export and none
  of the browser's own background traffic going through your proxy.
- **Request capture** with one-click `curl` export, a **site security audit**, **known-CVE lookup**
  for a software version, and a **TCP port scan**, all limited to a scope you write. No "attack
  anything" defaults.

![Security checkup](design/security-checkup.png)

## Everyday tools
- **Gamblium PDF**: read, edit text in place, sign, fill forms, redact for good, merge, reorder and
  lock PDFs. Nothing leaves the computer.
- **Text from a picture**: right-click an image to read or copy its words, with Windows' own reader.
- **Macros**: record steps on a page and replay them, also on a schedule ([demo](#macros-and-watching)).
- **Watch a page**, or one part of it, and be told when it changes.
- **Phone drop**: scan a code to pass files, links and text between phone and computer, encrypted.
  No shared Wi-Fi? The laptop can make its own.
- **Volume and CPU limits per site**, split view, a pop-out player and synced lyrics.

### Macros and watching
Type a page, press **Record**, use it once, press **Stop**. Then replay it or put it on a schedule:

![A macro is recorded on a shop page, saved, replayed and scheduled](design/demo-macro.gif)

Type a page and how often to check it. Gamblium tells you what changed:

![A page is watched every 5 minutes and its price drops](design/demo-watch.gif)

## Private and quiet
- Telemetry, P3A, usage stats and Web Discovery **off**, checked with a 10-minute network log.
- Brave Rewards, Wallet, VPN, News, AI chat and Playlist **off by policy**; Tor windows kept.
- The Gamblium extension works in **private and Tor windows** too; right-click any link →
  *Open in a Tor window*.
- **Gamblide**, our own panel for the site you are on, in place of Brave's Shields panel.

## Looks like one thing
- One colour seed themes the whole browser (frame, tabs, menus, settings). **Forced dark** for
  light-only sites, with a keep-light list for the ones that should stay as they are.
- Our own **New Tab** with widgets you can move and resize, **Sessions**, **History** and
  **Downloads** pages, an editable **shortcuts** list, and a **welcome** page.
- Gamblium's name and mark everywhere, the lion included, in a private copy of Brave; Brave
  itself is never changed.

<p>
  <img src="design/newtab-all-widgets.png" alt="New Tab" width="49%">
  <img src="design/sessions.png" alt="Sessions" width="49%">
</p>
