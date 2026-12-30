# What makes Gamblium different

Everything in Gamblium (the code after 1.4.1, not released yet) that Brave, Zen, Chrome or Edge does not have, or does less of.
Read from the code on Dec 29 2026, not from the README.

**How to read the marks**

- **Only us**: we found nothing like it built into Brave, Zen, Chrome or Edge. An extension or a separate program may do it.
- **Further**: others have a version; the last column says whose and what ours adds.
- **Same**: others have it too. Worth having, not worth advertising.
- **†**: the comparison is from general knowledge and was not confirmed by a source on Dec 29. Check it before it goes on the website or in the video.

## The ten to lead with

1. **Hidden tabs stop.** Frozen after 30 seconds, memory pushed out after 5 minutes, asleep after 30. A frozen tab is back in about 0.2 seconds, as you left it.
2. **A dial per site, 0 K to 273 K.** Frozen solid, always on, or woken now and then so mail and chat still arrive.
3. **An AI agent can drive it from any terminal, with no window.** 113 commands, named sessions, and your logins used without the agent seeing them.
4. **Agents have to ask.** A Windows prompt before an agent changes settings, uses a saved login or touches your own windows.
5. **Sessions: whole separate browsers by name.** Own sign-ins, extensions and proxy. Fork one with its sign-ins, or clone it.
6. **Right-click a video, download it.** The one you clicked, named by who posted it and when.
7. **A real download manager, torrents included.** Several connections, resumes after a restart, even behind a login.
8. **Record a macro, put it on a schedule.** Nothing to code.
9. **Phone and laptop, one QR code.** No app, no account, no cloud, and no shared Wi-Fi needed.
10. **A PDF editor that changes the actual text.** Also signs, redacts, merges and locks, all on your computer.

## 1. Tabs, memory and CPU

| Feature | What it does | Mark | Closest elsewhere |
|---|---|---|---|
| Freeze, trim, sleep | Three stages on timers you set (30 s, 5 min, 30 min) | Further | Chrome and Edge put tabs to sleep; Chrome freezes only CPU-heavy tabs while Energy Saver is on |
| Background level per site | 0 K frozen to 273 K never frozen; between them the tab is woken on a schedule | Only us | Others offer an exceptions list: on or off |
| Keep awake for a tab, site or group | One right-click | Further | Exceptions by site in Chrome and Edge |
| Never freezes what matters | Sound, calls, camera, screen sharing, uploads, both halves of a split view | Further | Others protect most of these † |
| Short on memory | Sleeps the tabs that cost most and were used longest ago, only as many as needed | Further | Chrome's Memory Saver follows system need |
| Memory limit and CPU limit per tab group | A group is held to the limit you give it | Only us | Opera GX limits the whole browser |
| CPU limit per site | A hidden site is held to a share of one core, and freed when shown | Only us | Opera GX, whole browser |
| Tabs and memory page | Real memory and CPU per tab, per group and per browser part; pointing at a row lights up its tab | Further | Task managers list processes; Opera GX sorts tabs by use |
| Restored tabs stay asleep | A restart does not load everything at once | Further | Others also delay loading † |
| Videos remember their place | A slept video tab comes back at the same second | Only us † | |
| Spaces | A window's tab groups shown one at a time; the others are frozen | Further | Zen's workspaces; theirs do not freeze |
| Closed tab groups come back | With name, colour and tabs, from New Tab | Further | Chrome's saved groups |
| Focus | One tab alone in a bare window | Further | Zen's compact mode |

## 2. AI agents and the command line

| Feature | What it does | Mark | Closest elsewhere |
|---|---|---|---|
| `gamblium-cli` | 113 commands: tabs, reading, forms, real mouse and keyboard, uploads, downloads, cookies, console, network, screenshots, PDF | Only us, built into a browser | Separate tools: Playwright CLI, agent-browser, Chrome DevTools for agents |
| Works on the browser you use | The same commands drive your own open windows, with your yes | Further | Claude in Chrome does this from a chat |
| Hidden named sessions | Sign in once, stop it, and it starts again when a command arrives | Further | Playwright CLI and agent-browser have sessions; theirs are automation browsers, not one you also browse in |
| Show or hide a session | A hidden session opens in a window when a person must sign in, then goes back | Only us † | |
| Load, then stop | A page is frozen between commands; pictures and web fonts are off. Eight pages: 323 MB and up to 2% of a core, against 587–638 MB and 14–51% | Only us † | |
| Change the network | Block a request, answer it with test data, send it elsewhere, slow it, change headers; also in frames | Same | Playwright CLI, agent-browser |
| Read what came back | Bodies kept on request; HAR file, with sign-in headers left out | Same | Both |
| Trace | One HTML page: each step with its picture, requests, console messages and errors | Further | Playwright's needs its viewer; agent-browser's is a DevTools trace |
| Video of a page | WebM of a tab with no window, no extra program needed | Same | Both; agent-browser needs ffmpeg |
| Sign-ins as a file | Playwright's format, for CI | Same | Both |
| MCP server | Six tools that reach every command, a tenth of the others' description | Further | Playwright MCP, agent-browser |
| Permission prompt | Windows dialog: not now, 30 minutes, some hours, or always | Only us † | Chrome and Brave AI ask inside their own assistant |
| Logins an agent uses but never sees | Sealed on this computer and typed by Gamblium | Further | agent-browser has an auth vault † |
| Agent log | One line per command, 14 days, secrets shown only as a length | Only us † | |
| Honest about bot checks | Recognised and reported, never evaded | Only us † | |
| Very long screenshots | Whole page, one element or a scrolling panel (54,000 px in about 4 s) | Further | Others capture full pages with lower limits † |
| GIF of what the agent did | Clicks and steps labelled | Further | Claude in Chrome has one |
| Skill for your agent | One click adds it to Claude Code, Codex, Cursor and others | Further | Playwright CLI installs skills too |

Brave has AI browsing in early testing, in a separate profile. Chrome's auto browse needs a paid Google AI plan and was announced for the US. Both are assistants. Ours is a tool any agent can use.

## 3. Sessions

| Feature | What it does | Mark | Closest elsewhere |
|---|---|---|---|
| Named sessions | Each a full browser: sign-ins, tabs, extensions, proxy | Further | Profiles in Chrome, Edge and Brave; containers in Zen and Brave separate cookies only |
| Fork and clone | New session with the sign-ins and no tabs, or a full copy | Only us | |
| Its own proxy | Set per session | Further | Zen and Firefox by extension † |
| Saved tabs | Windows, groups, scroll position and typed text; never passwords or card numbers | Further | Edge workspaces keep tabs |
| Open a link in another session | Right-click, choose the session; "always open there" per site | Further | Zen and Brave: open in a container |
| Desktop shortcut per session | Double-click opens it | Same | Chrome and Edge profiles |

## 4. Downloads and media

| Feature | What it does | Mark | Closest elsewhere |
|---|---|---|---|
| Our own downloader (Rust) | Adds connections while they pay, remembers each server, uses several mirrors | Further | Brave has a parallel mode that stops at about 6 |
| Resumes behind a login | The cookie is sealed, tied to that file and gone within a day | Only us | |
| Torrents and magnet links | Files, peers and sharing on the same Downloads page | Only us | Brave removed its torrent support |
| Download video or sound | Right-click, pick the quality; lyrics too for songs | Only us | DRM video is refused, on purpose |
| The clicked video, well named | Matched by the site's own ID; `username_date_time.mp4` for posts | Only us | |
| Sort into folders | By file type and by site | Only us † | |
| Floating lyrics | Synced words over any app, with looks, Hinglish or Hindi script | Only us | |
| Pop-out player | Seek, volume, captions, sound only; opens by itself when you leave the tab | Further | Every browser has a plain one; Zen's is good † |
| Volume per tab, to 300% | Remembered while the tab lives | Further | Opera, to 500%; none of the four † |

## 5. Automation

| Feature | What it does | Mark | Closest elsewhere |
|---|---|---|---|
| Macros | Record clicks and typing, replay, schedule; passwords are never recorded | Only us | Vivaldi's command chains run browser commands † |
| Watch a page, or one part of it | Checks as often as every minute and says what changed | Only us | |
| Macros and agents share one language | A macro is a file of CLI steps, so either can run it | Only us | |

## 6. Everyday tools

| Feature | What it does | Mark | Closest elsewhere |
|---|---|---|---|
| Gamblium PDF | Edits existing text; signs, fills, redacts, reorders, merges, compresses, locks (AES-256), images to PDF | Further | Edge adds text, Chrome adds highlights and notes |
| Phone drop | Files, links and text both ways by QR code, encrypted; the laptop can make its own Wi-Fi | Only us | Others send tabs through an account |
| Text from a picture or video frame | Read on this computer | Further | Chrome sends the picture to Google † |
| Screenshot | Area that scrolls as you drag, visible part, or whole page | Further | Edge captures areas and whole pages † |
| Command bar (Alt+K, or first in the toolbar menu) | Every feature by plain words ("save video", "read text from image"), greyed with the reason when the page can't; open tabs, addresses | Same | Zen |
| Peek | Shift+click shows a link as a card | Same | Zen's Glance |
| Split view | Neither half is frozen | Same | Chrome, Brave, Edge, Zen |
| !bangs with your own | About 45 built in, handled before the search engine | Further | Brave Search and DuckDuckGo do them on their sites † |
| Scratchpad, notes, to-do | Side panel and New Tab | Same | |
| New Tab | 15 or so cards you move and resize: heaviest tabs, playing now, sessions, calendar, clocks | Further | Edge and Brave have fewer, fixed cards † |
| Right-click menu of our own | Everyday entries first; copies links without tracking | Further | Brave also copies clean links |
| Bring your stuff over | Lists the accounts and sites you use in other browsers, never passwords | Further | All import bookmarks and passwords |

## 7. Privacy and security

| Feature | What it does | Mark | Closest elsewhere |
|---|---|---|---|
| Brave's Shields, underneath | Ad blocking and fingerprint protection | Same | That is Brave's work and we say so |
| Nothing to switch off | Rewards, Wallet, VPN, News, AI chat and usage reports are off | Further | Brave Origin is a paid version of this idea (free on Linux) |
| Tor for normal windows | One switch; if Tor stops, pages fail instead of going out directly | Further | Brave has Tor in private windows only |
| Everything follows your proxy | Downloads, video, lyrics and tools go the same way, or are refused | Only us | |
| Gamblide | Our panel for the site you are on | Further | Brave's Shields panel |
| Works in private and Tor windows | Switched on by itself | Further | Extensions need switching on by hand elsewhere |
| Sealed on disk | Agent logins and download cookies, one key per purpose | Further | Others encrypt passwords and cookies |

## 8. Authorised security testing

None of the four has a built-in workbench. Burp Suite and OWASP ZAP are the real comparison, and they do more.

- **Pentest window:** requests with bodies, a list of the site's endpoints, and one list of issues.
- **What it finds:** exposed secrets, database errors, weak cookies, missing headers, risky page code.
- **Edit and resend**, and **replay as several accounts** to see whether one can read another's data.
- **Site audit, known flaws (CVE), port scan, trace route.** Only for hosts in the scope you wrote.
- **A separate profile** through Burp or Tor, with TLS keys for Wireshark.
- **Decode and encode:** JWT, Base64, URL, hex, HTML, JSON.
- **A report** in Markdown with secrets masked.

## 9. Look

| Feature | What it does | Mark | Closest elsewhere |
|---|---|---|---|
| One colour themes everything | Frame, tabs, menus, settings and our pages; four themes in light, dark and auto | Further | Chrome and Brave colour the frame; Zen has gradients and mods |
| Dark for light-only sites | With readable link colours; one click turns a site back | Further | Brave has a flag for it, without link colours † |
| Edit every shortcut | One searchable page | Same | Brave |

## What we must not claim

- **"The fastest agent browser."** agent-browser is faster. "Nearly three times as fast as Playwright CLI" and "about half the memory" are measured, on our own test jobs.
- **"Uses less CPU than Brave when idle."** Early runs showed about 4 to 5 times less. The later, larger runs were close: 4.3–4.8% against 5.2–6.1% of one core.
- **"Faster pages."** Speedometer is a tie.
- **"Faster downloads", without conditions.** A tie on fast servers; clearly faster only where each connection is slow.
- **"Starts faster."** It starts slower: about 1.9 s for a new profile against 0.55 s.
- **"A VPN."** It is Tor. It is slow, and it does not make you anonymous.

- **"Less CPU while tabs load."** True of the 1.0.0 betas, not now: 224 core-seconds against Brave's 192 for 45 sites.
- **"800 MB against 3,000 MB."** Not what we measure; see the next section.

## Memory with 45 tabs, Dec 29 2026

45 real sites in 3 windows, 6 of them in use (one a video). Three runs each, medians, no window, mains power, nothing else open. Gamblium 1.4.2 with the freezer fix of that day (Chromium 158) against Brave with its defaults (Chromium 159), both on new profiles. 16 GB laptop.

| | Gamblium | Brave |
|---|---|---|
| Memory in RAM after 8 minutes | **1.8 GB** (1.75–1.85) | 4.4 GB (3.2–4.6) |
| Memory reserved, in RAM or on disk | **3.0 GB** | 5.1 GB |
| CPU with 6 tabs in use, % of one core | 51 | 55 |
| CPU to load everything, core-seconds | 224 | **192** |
| A hidden tab comes to the front | 0.2 s | **0.04 s** |

- Memory was short: 5 to 6 GB was free before the tabs opened, and 1.1 to 2.6 GB two minutes after they loaded. Gamblium puts hidden tabs to sleep when less than 2 GB is free: 22 to 28 of the 45 were asleep. A sleeping tab loads again when it is opened, and that is not in the 0.2 s.
- Free memory in each run, in GB, before the tabs and then 2, 5 and 8 minutes after they loaded. Brave: 5.0, then 1.1, 1.5, 1.3; 5.3, then 1.2, 1.4, 1.0; 5.7, then 2.1, 2.9, 2.7. Gamblium: 5.0, then 2.6, 3.3, 3.1; 5.9, then 2.0, 3.0, 2.9; 5.2, then 2.4, 3.5, 3.7. It was not written down at the moment loading ended.
- The sites are live, so no two runs are the same. On the same day, with the owner's own windows open too, the medians were 1.3 against 2.0 GB: Windows had already pushed much of both out of RAM.
- One of three runs before the fix stopped freezing tabs (`docs/bug-log.md`). None of three did after it.

Run it again: `node tools/memory-45.mjs <new folder> gamblium` (or `brave`).

**Built, not yet tried for real:** the laptop hotspot with a phone, a reel saved from Instagram, TikTok or Facebook, and a click on a magnet link outside the browser.

## Where others are ahead

- **Every platform.** They run on Mac, Linux and phones, and sync between them. We are Windows only, with no sync.
- **Signed installer.** Ours shows a SmartScreen warning.
- **Engine updates.** We follow Brave by hand, so security fixes reach our users later.
- **Zen:** more polish and mods, and split view with more than two tabs.
- **Chrome and Edge:** a built-in AI assistant.

### Where the agent CLI is still behind

- **agent-browser is faster and says less.** See the benchmark: 6.5 s against our 10.3 s for the same twelve jobs, and about 30% less text for a model to read. A single command takes about 55 ms here and 25 ms there: ours starts two programs, theirs one.
- **Real mouse and keyboard input inside a frame.** Ours reaches frames with script-made input only.
- **Firefox and WebKit.** Playwright drives all three engines. We are one browser.

## Agent benchmark, Dec 29 2026

Twelve everyday jobs on a test site of our own, three runs each, medians; on mains power, all with no window. Gamblium's build of that day, Playwright CLI 0.1.27, agent-browser 0.45.1. The other two drove the Google Chrome installed on the machine.

| | Gamblium | Playwright CLI | agent-browser |
|---|---|---|---|
| Jobs that worked | 36 of 36 | 36 of 36 | 36 of 36 |
| Commands for all twelve | 42 | 46 | 43 |
| Time for all twelve | 10.3 s | 29.4 s | **6.5 s** |
| Text a model reads and writes, in tokens (characters / 4) | 4,181 | 5,038 | **2,994** |
| Eight pages open: memory | **323 MB** | 638 MB | 587 MB |
| Eight pages open: CPU, % of one core | **0.3–2** | 25–51 | 14–29 |
| MCP server: tools, size of their description | **6, 2,250 characters** | 25, 21,857 | 36, 36,483 |

**What it does not show**

- No model was in the loop. The commands were written by us, each tool used the way its own guide says. It measures the tools, not how well a model picks commands.
- Four of the eight pages run a script all the time. Gamblium freezes a page between commands and the others do not: that is where its CPU and part of its memory advantage come from. A page that must keep working in the background has to be kept awake.
- Memory and CPU: two readings each, and the memory agreed within 2%.
- The first round had Gamblium at 10 of 12. What it got wrong (frames, web components) was fixed, then all was run again.

- Earlier the same day Gamblium took 19.6 s and 5,208 tokens: every command looked through all programs on the computer, and every answer gave everything. Both are fixed.

Run it again: `node tools/agent-bench.mjs <new folder> <folder with the rivals>`.

## Sources for the comparisons

- Chrome: [split view and PDF notes](https://chromeunboxed.com/chromes-latest-update-brings-native-split-view-and-pdf-annotations-to-the-desktop/), [freezing on Energy Saver](https://developer.chrome.com/blog/freezing-on-energy-saver), [Memory Saver modes](https://blog.google/products-and-platforms/products/chrome/google-chrome-performance-controls-october-2024/), [auto browse](https://bgr.com/2193791/cool-new-features-google-chrome-web-browsers/)
- Edge: [sleeping tabs](https://blogs.windows.com/msedgedev/2026/12/16/edge-makes-the-most-of-your-memory-with-improved-sleeping-tabs/), [workspaces](https://betanews.com/article/microsoft-edge-explained/), [adding text to PDFs](https://techcommunity.microsoft.com/t5/articles/add-text-to-your-pdf-documents/td-p/2752561)
- Brave: [AI browsing](https://brave.com/blog/ai-browsing/), [what's new](https://brave.com/whats-new/), [torrents removed](https://community.brave.app/t/why-would-you-remove-webtorrent-from-this-browswer/639990)
- Zen: [overview](https://www.omgubuntu.co.uk/2025/08/zen-browser-is-what-mozilla-firefox-should-be), [split view and Spaces in 1.26b](https://www.linuxcompatible.org/story/zen-browser-126b-stable-release-reworked-split-views-lockable-spaces-and-firefox-162-upgrade/), [DRM in 1.28b](https://piunikaweb.com/2026/12/24/zen-browser-stable-drm-playback-support/)
- Opera: [GX Control](https://www.opera.com/gx/features/gx-control), [volume booster](https://www.macrumors.com/2026/04/22/opera-one-volume-booster-video-popout/)
- Agent tools: [Playwright CLI](https://playwright.dev/agent-cli/introduction), [agent-browser](https://github.com/vercel-labs/agent-browser), [Chrome DevTools for agents](https://developer.chrome.com/blog/chrome-devtools-agentic-era-2026.md.txt)
- Our numbers: `README.md` and `docs/results-0.7.0-initial.md`
