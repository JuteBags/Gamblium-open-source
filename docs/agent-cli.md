# Controlling Gamblium from the command line

For AI agents and scripts. `gamblium ctl` sends one command to a running
Gamblium and prints the answer as JSON.

```
gamblium launch --agent                       # start the agent profile
gamblium ctl open url=https://example.com wait=true
gamblium ctl text max=2000
gamblium ctl click text="More information"
gamblium ctl screenshot out=page.png
```

## How it works

```
gamblium ctl  ->  helper (local, token-protected)  ->  Gamblium extension  ->  browser
```

- **No debugger is held, unless you ask for something that needs one.** Commands
  go through the extension, so tabs still freeze and sleep as usual and no
  "being debugged" banner appears. The `real=true` commands of the agent profile
  attach one, to one tab, for the length of that one command. Network rules
  (`route`), kept bodies, `trace-start` and `video-start` hold one until you end
  them, in an agent's browser only.
- **Never in front.** No command needs the window to be showing, apart from
  `activate` and `window-focus`, whose job is to show it. See
  [Working in the background](#working-in-the-background).
- **Only on this machine.** The helper listens on 127.0.0.1 and needs a random
  token stored in your user folder.
- **On by default only in the agent profile** (`gamblium launch --agent`), which
  is a separate browser profile with its own logins. On any other profile the
  owner must switch it on in the Gamblium popup.

## Conventions

- **Form:** `gamblium ctl <command> key=value key=value ...`. Quote values with
  spaces: `text="hello world"`. A few commands take their main value on its own:
  `open https://...`, `navigate https://...`, `fetch https://...`, `window-open https://...`
  (an address with `://`, or starting `www.`), `eval "<code>"` (JavaScript may contain `=`),
  `press Enter` and `screenshot <file>.png`.
- **Answer:** JSON on stdout. Every answer has `"ok": true` or
  `"ok": false, "error": "..."`. The exit code is 0 for ok and 1 otherwise.
- **Which tab:** page commands take `tab=<id>` (ids come from `tabs` or `open`).
  Without it they use the tab that is showing in the window used last.
- **Lists:** `tabs=12,15,19`, `pids=4400,4412`, `bypass=localhost,10.0.0.1`.
- **Files:** `out=<file>` saves a screenshot (PNG) or a result (JSON) to a file
  instead of printing it. `file=<file>` reads one (session import).
- **Timeout:** `--timeout <seconds>` (default 30) is how long the command waits
  for the browser. Page commands give up after 10 seconds on a page that does
  not answer.
- **More than one Gamblium running:** add `--profile agent`, `--profile main`,
  a browser process id, or part of the profile folder's path.
  `gamblium ctl list` shows what is running.

## Working in the background

An agent does not need a window on screen. Three ways, from least to most hidden:

| How | Start it with | What works |
|---|---|---|
| Window covered by other windows | `gamblium launch --agent` | Everything. |
| Window minimised | `gamblium launch --agent`, then `gamblium ctl window-set window=<id> state=minimized` | Everything except animation: a minimised page does not redraw, so wait for content with `wait`, not for an animation to finish. |
| No window at all | `gamblium launch --agent --hidden` | Everything. Pages behave as if they were showing. End it with `gamblium close --agent`. |

In all three the browser never takes the keyboard or comes to the front.

- **By element:** `click selector=...`, `type`, `press`, `select`, `check`,
  `hover` work on any tab, showing or not.
- **By point:** `click x=<px> y=<px>` clicks whatever is at that point of the
  visible page, measured from its top left.
- **Real mouse and keyboard** (agent profile): add `real=true` to `click`,
  `type` or `press`, or use `mouse x= y= action=click|double|right|move|down|up`.
  The page sees input it cannot tell from a person's. Use it when a site
  ignores script-made clicks.
- **JavaScript:** `eval code=...` returns the value of the code, and waits for
  a promise it returns (an async function, a `fetch`) within the page's 10 s.
  `json=true` parses a JSON string the code returns, so the caller does not
  parse twice. In the agent profile it also runs on sites that forbid `eval`.
- **Pictures:** `screenshot` works on a tab that is not showing; `full=true`
  takes the whole page (agent profile).

A minimised window gives its page no area at all, so for point clicks and
pictures Gamblium lends the page a size of 1280 x 800 for the length of that
one command. The answer then carries a `viewport` note, and points are
measured in that size.

```
gamblium launch --agent --hidden
gamblium ctl open url=https://example.com wait=true
gamblium ctl click text="More information" real=true
gamblium ctl eval code="document.title"
gamblium ctl screenshot full=true out=page.png
gamblium close --agent
```

## What an agent can and cannot do

- **Sleeping and frozen tabs.** A sleeping tab has no page: `reload` or
  `activate` it first. A page frozen in the background may not answer; `activate`
  it. In a session with no window, a page is frozen 1.5 s after it loads and woken
  by each command; `wait` keeps it awake.
- **Clicks and keys are made by script unless you add `real=true`.** Most
  sites accept script-made input; a few check for real input, which only the
  agent profile can send.
- **`eval` runs in the page.** Outside the agent profile it fails on sites
  whose security policy forbids `eval`. Prefer `text`, `elements`, `forms`,
  `click` and `type` where they do the job.
- **Screenshots** outside the agent profile show the visible part of the page
  and switch that window to the tab first (the window itself is not brought
  forward).
- **Security tools obey the scope rule.** `audit`, `scan` and `trace` work on this
  machine and network, and on hosts the owner has listed in the scope file.
  An agent can read the scope (`scope-list`, `scope-check`) but cannot add to
  it: there is deliberately no command for that. If a target is refused, ask
  the owner to add it.
- **Only web addresses.** `open`, `navigate` and `window-open` take http and
  https addresses (and `about:blank`). Files on this computer and the
  browser's own pages are refused.
- **Cookies** can be read and set only in the agent profile.
- **Frames and web components.** `tree` lists what is inside frames too, with
  refs such as `f3_ref_2`; `click`, `fill`, `press`, `type`, `select`, `check` and
  the reading commands take them. `frame=<part of its address>` does the same.
  `real=true` does not work inside a frame.
- **Not available:** a tab's back/forward list, the
  browser's own settings pages, file uploads in a person's window (`upload
  files=` works only in an agent's browser), and anything in another profile.

## Recipes

Search and read:
```
gamblium ctl open url=https://duckduckgo.com wait=true
gamblium ctl type selector="input[name=q]" text="rust tcp listener" submit=true
gamblium ctl wait selector="article" ms=15000
gamblium ctl text max=4000
```

Fill a form you do not know yet:
```
gamblium ctl forms                      # every field with a selector and its label
gamblium ctl type selector="#email" text="me@example.com"
gamblium ctl select selector="#country" value="India"
gamblium ctl check selector="#terms"
gamblium ctl click text="Sign up"
```

Download a file and wait for it:
```
gamblium ctl download url=https://example.com/report.pdf wait=true
gamblium ctl downloads limit=5
```

Record what a page requests:
```
gamblium ctl capture-start
gamblium ctl navigate url=https://example.com wait=true
gamblium ctl capture-list errors=true
gamblium ctl capture-get id=<request id>   # full headers and a curl command
gamblium ctl capture-stop
```

Test a page against an answer of your own, or with a request blocked:
```
gamblium-cli qa route url=/api/users status=503 body='{"error":"down"}'
gamblium-cli qa open url=http://localhost:3000 wait=true
gamblium-cli qa route-remove
```
In Git Bash write `url=api/users` or a full address: it rewrites arguments that
start with a slash (Gamblium undoes the usual case).

Keep what a page's requests answered, and save them as a HAR file:
```
gamblium-cli qa capture-start bodies=true
gamblium-cli qa navigate url=https://example.com wait=true
gamblium-cli qa capture-save out=run.har
gamblium-cli qa capture-stop
```

Show what you did: a trace is one HTML page with every step, its picture, its
requests and its console messages; a video is a `.webm` film of one tab.
```
gamblium-cli qa trace-start
gamblium-cli qa click text="Pay" then wait text="Thank you"
gamblium-cli qa trace-stop out=run.html
```

Carry a sign-in to another machine or a CI job. **The file signs in as you:**
treat it like a password and never commit it.
```
gamblium-cli qa state-save out=state.json domain=example.com
gamblium-cli ci state-load file=state.json
```

An agent that has no terminal can use the same browser as an MCP server, with
six tools (any command is reachable through `browser_command`):
```
gamblium-cli mcp            # or: gamblium-cli mcp <session>
```

Check a site you are authorised to test:
```
gamblium ctl scope-check host=staging.example.com
gamblium ctl audit url=https://staging.example.com/ cve=true
gamblium ctl scan target=staging.example.com ports=80,443,8080
```

Free memory, then come back later:
```
gamblium ctl session-save name="research" closeAfter=true
gamblium ctl session-restore name="research"
```

## Named sessions: `gamblium-cli`

`gamblium install` puts a second program beside `gamblium.exe` and the
folder on your PATH, so `gamblium-cli` works in any terminal opened
afterwards. It keeps named browser sessions that work with no window:

```
gamblium-cli create work                 a new session; it starts hidden
gamblium-cli work open url=https://example.com wait=true
gamblium-cli work text                   every command below works by name
gamblium-cli work screenshot out=page.png
gamblium-cli open work                   show the session in a window
gamblium-cli hide work                   take the window away, keep working
gamblium-cli list                        every session: stopped, hidden or window, with tab counts
gamblium-cli list tabs=true              also the tabs of the owner's own windows (asks the owner first)
gamblium-cli find url=data-annotate      a tab in any session: its session and tab id
gamblium-cli set work proxy=socks5://127.0.0.1:9050   (or proxy=none)
gamblium-cli close work                  stop it; logins and tabs are kept
gamblium-cli delete work                 stop it and delete its folder
```

- A session is a profile folder of its own (`Gamblium\sessions\<name>`
  under LOCALAPPDATA), started as an agent profile. Several run side by side.
- **Work hidden.** Everything except a CAPTCHA or a sign-in a person must
  do works with no window: reading, filling and sending forms, clicks,
  pictures of the page. Use `open` only to show something to a person, and
  `hide` again afterwards.
- **Before `close` or `hide` after signing in, make sure the login holds.**
  A hidden session is stopped, not closed, so a login made in the last
  seconds may not be on disk yet. Wait a little, then prove it: open a page
  that only works signed in (the account or inbox page) and read it, or
  look for the site's login cookie with `cookies url=<address>`. Close only
  after that.
- **Load, then stop.** In a hidden session a page is frozen as soon as it
  has loaded and settled. Every command wakes it, acts, and it is frozen
  again, so nothing runs, animates or is drawn between commands (`tabs`
  shows it as "frozen"; that is normal). What you read is the bare page:
  text and structure, no pictures. When a page needs everything a person
  would get (pictures, late content), `full-reload [tab=<id>]` loads it
  again with pictures on and leaves it running until your next command.
  `wait selector=...` keeps the page awake while it waits.
- **A hidden session is lean.** Pictures and web fonts are not loaded (an
  agent reads text and structure, which are untouched); `set work
  images=on` brings them back, and a session shown in a window always has
  them. One tab is at work: `open url=...` puts the tab that was showing to
  sleep; it keeps its place and a command for it wakes it. Add `keep=true`
  to one `open`, or `set work keep-tabs=on`, to leave it awake.
- A stopped session starts by itself, hidden, when a command is sent to it.
- A clone or fork can start a stopped source temporarily. The source stops
  again after the copy. A source that was already running stays running.
- Closing a hidden session with web tabs allows five seconds for delayed
  storage writes. A recent persistent cookie change can extend that wait
  to 31 seconds from the change. This is a best effort, and a browser
  crash or worker restart can still lose recent writes.
- When a session starts, Brave can load documents and site icons before
  the extension is ready. Gamblium then puts eligible background tabs to
  sleep. A command for a tab (`text tab=<id>`, `click`,
  `screenshot` ...) wakes that one tab and waits for its page; the others
  stay asleep. `sleep tab=<id>` puts one back.
- A session brings its own environment every time it is used: its logins,
  the extensions installed in its window (they exist in that session only)
  and its proxy (`create work proxy=...` or `set`). `list` shows it under
  `applies`. A proxy that needs a name and password cannot be stored.
- `open` and `hide` stop the browser and start it again, because a running
  browser cannot be given a window. Logins stay; the open tabs are written
  down and opened again; what a page held in memory is lost.
- A hidden page is 1280 x 800.
- Answers are JSON and the exit code is 1 when `ok` is false, as with
  `gamblium ctl`.
- `gamblium-cli` answers short: what the command was for and what is out of the
  ordinary, on one line when a program reads it. A field that is missing is
  empty, false or the usual. `verbose=true` on any command gives all of it.
  An error is always given whole. `gamblium ctl` always gives everything.

## Working in a person's own window needs their yes

A command into a person's session window (Work), or a fork or clone of it,
answers `{ "ok": false }` until the person allows agents there (a question shows
in Gamblium: once, 30 min, 1 h, 2 h, 6 h, always). Once allowed, every answer
carries `"permission": { "until": <unix time>, "minutesLeft": 340, "lasts": "5 h 40 min more" }`,
so you can tell the person when it runs out.

## Changing settings needs the user's permission

`settings-set` and `proxy-set` answer `{ "ok": false, "needsPermission": true }`
until the user allows them. The first try puts a question in the user's own
Gamblium (`asked: true`; if it is not open, `asked: false`: ask them to open
it). They choose: not now, 30 minutes, 1, 2 or 6 hours, or never ask again.
Run the command again after they answer. The permission is one for this
Windows user and holds for every agent profile and named session. Reading
settings (`settings`, `proxy`) needs none.

With `gamblium-cli`, add `wait-allow=<seconds>` to a command that may be asked
about: it waits for the user's answer (up to that long) instead of failing at
once, and runs as soon as they allow it.

<!-- commands:start (generated by tools/gen-agent-docs.mjs from extension/agent.js; do not edit by hand) -->
## Command reference

114 commands. `gamblium ctl help` prints the same list as JSON.

### The browser

| Command | Arguments | What it does |
|---|---|---|
| `help` |  | this list |
| `info` |  | versions, profile, what this profile lets an agent do |
| `lean` | `[on=false]` | pictures off for every page of this profile (set by hidden named sessions) |

### Tabs

| Command | Arguments | What it does |
|---|---|---|
| `tabs` | `[q=<text>]` | every tab (or those whose title or address contains q); state is awake, frozen or asleep |
| `open` | `url=<address> [background=true] [wait=true] [window=<id>]` | open a tab |
| `close` | `tab=<id> \| tabs=<id,id,...>` | close tabs |
| `activate` | `tab=<id> [show=true]` | wake a tab; in a person's window it is shown to them (and the window raised) only with show=true |
| `navigate` | `[tab=<id>] url=<address> [wait=true]` | go to an address in a tab |
| `reload` | `[tab=<id>] [wait=true]` | reload; also wakes a sleeping tab |
| `full-reload` | `[tab=<id>]` | load the page again as a person would get it: pictures on, left running until the next command (an agent's page is bare and stopped by default) |
| `back` | `[tab=<id>]` | history back |
| `forward` | `[tab=<id>]` | history forward |
| `duplicate` | `[tab=<id>]` | open a copy of a tab |
| `pin` | `[tab=<id>] [on=false]` | pin or unpin |
| `mute` | `[tab=<id>] [on=false]` | mute or unmute |
| `move` | `tab=<id> [index=<n>] [window=<id>]` | move a tab |
| `zoom` | `[tab=<id>] [factor=<1.25>]` | read or set the zoom |
| `group` | `tabs=<id,id,...> [title=<name>] [color=<blue>]` | put tabs in a group |
| `ungroup` | `tabs=<id,id,...>` | take tabs out of their group |
| `sleep` | `tab=<id> \| tabs=<id,id,...>` | put tabs to sleep (frees their memory) |
| `sleep-others` |  | put every hidden tab to sleep now |
| `tab-ids-adopt` | `pairs=<old:new,...>` | after a restart, tabs answer to the ids they had before (gamblium-cli does this by itself) |

### Windows

| Command | Arguments | What it does |
|---|---|---|
| `windows` |  | every window with position, size and state |
| `window-open` | `[url=<address>] [left= top= width= height=]` | open a window |
| `window-close` | `window=<id>` | close a window |
| `window-focus` | `window=<id> [show=true]` | bring a window forward (a person's window: only with show=true) |
| `window-set` | `window=<id> [left= top= width= height=] [state=normal\|maximized\|minimized\|fullscreen] [show=true]` | move, resize or change state (a person's window: only with show=true) |

### Reading a page

| Command | Arguments | What it does |
|---|---|---|
| `page` | `[tab=<id>]` | address, title, load state, scroll position, counts of links and forms |
| `text` | `[tab=<id>] [selector=<css>] [max=<chars>]` | visible text of the page or of one element |
| `fetch` | `url=<address> [max=<chars>]` | the body of an address as text, fetched with this session's sign-ins; no tab, no download (a CSV export, JSON) |
| `html` | `[tab=<id>] [selector=<css>] [max=<chars>]` | HTML of the page or of one element |
| `links` | `[tab=<id>] [max=<count>]` | links on the page |
| `elements` | `[tab=<id>] selector=<css> [max=<count>]` | matching elements with text, attributes and a selector for each |
| `forms` | `[tab=<id>]` | every form field with its label, type, value and a selector |
| `find` | `[tab=<id>] text=<text> \| query=<what it is> [max=<count>]` | text=: elements whose own text contains the text; query=: elements by what they are for ("search box", "add to cart button"), best 20 first, each with a ref |
| `tree` | `[tab=<id>] [filter=interactive] [depth=<15>] [ref=<ref>] [max=<chars>]` | the page and its frames as a tree of roles and names, each element with a ref (ref_12, or f3_ref_12 inside a frame) that every selector= command takes as ref=; filter=interactive lists only what can be clicked or filled; ref= reads one part |
| `console` | `[tab=<id>] [pattern=<regex>] [errors=true] [limit=<n>] [clear=true] [stop=true]` | the page's console messages and uncaught errors; the first call starts watching the tab (kept across its navigations), later calls read; stop=true ends it |
| `attr` | `[tab=<id>] selector=<css> name=<attribute>` | one attribute of one element |
| `storage` | `[tab=<id>] [kind=local\|session]` | the page's localStorage or sessionStorage |
| `pdf` | `[tab=<id>] out=<file.pdf> [format=A4\|Letter\|Legal\|A3\|A5] [landscape=true] [pages=1-3] [scale=<0.1..2>] [margin=<cm>] [background=false]` | the page as a PDF file, as printing it would give |
| `screenshot` | `[tab=<id>] [full=true \| x= y= width= height= \| selector=<css> \| scroller=<css> [y=] [height=]] [scroll=<px>\|bottom] [scrollx=<px>] [viewport=<w>x<h>] [mobile=true] [scale=<0.1..4>] [format=png\|jpeg\|webp] [quality=<1..100>] [delay=<ms>] [until=<css> \| untiltext=<text> [ms=<timeout>]] [out=<file>]` | until= / untiltext= take it once that is on the page; picture of the visible part, the whole page, an area, one element or a box that scrolls on its own; scroll, page size, picture scale and format chosen; in the agent profile the tab need not be showing |

### Acting on a page

| Command | Arguments | What it does |
|---|---|---|
| `click` | `[tab=<id>] selector=<css> \| ref=<ref> \| text=<visible text> \| x=<px> y=<px> [nth=<n>] [real=true] [modifiers=ctrl+shift] [frame=<part of a frame's address>]` | click an element or a point of the page; nth= picks the nth of several matches (1 = first); modifiers: real input, agent profile |
| `mouse` | `[tab=<id>] x=<px> y=<px> \| selector=<css> \| ref=<ref> [action=click\|double\|triple\|right\|move\|down\|up] [modifiers=ctrl+shift]` | real mouse input at a point of the page or an element's centre; move hovers (agent profile) |
| `drag` | `[tab=<id>] from=<x,y> to=<x,y> [moves=<12>] [modifiers=shift]` | drag with the real mouse from one point of the page to another (agent profile) |
| `fill` | `[tab=<id>] selector=<css> \| ref=<ref> value=<value> [frame=<address>]` | set a form field, whatever its kind: text, textarea, select (value or label), checkbox or radio (true/false) |
| `upload` | `[tab=<id>] selector=<css> \| ref=<ref> files=<path,path,...> \| shot=true [from=<tab id>] [selector= \| x= y=] [filename=<name.png>]` | put files from this computer into a file field (agent's browser only, never a person's window), or a picture of a tab (shot=true) into a field or dropped at a point |
| `type` | `[tab=<id>] selector=<css> text=<what to type> [submit=true] [real=true] \| text=<what> real=true` | fill a field; with real=true and no selector, type into whatever has the focus |
| `press` | `[tab=<id>] key=<Enter\|Tab\|Escape\|ArrowDown\|a...\|Control+v\|Shift+Tab...> [selector=<css>] [real=true] [repeat=<1..100>] [frame=<address>]` | send a key or a chord to an element or the focused one (chords such as Control+v need real=true to reach canvas apps); repeat= presses it again |
| `paste` | `[tab=<id>] text=<what to paste> [selector=<css>]` | paste text into the focused field or the selected cell, as Ctrl+V would (Sheets and Docs take a whole tab-separated block) |
| `login` | `[tab=<id>] [username=<which one>] [submit=false]` | sign in on this https page (or a dev site on this computer: localhost:<port>, *.localhost, 127.0.0.1) with the owner's saved login for its site; the agent never sees it (the owner allows it once, and adds logins in Settings > Agents) |
| `select` | `[tab=<id>] selector=<css> value=<option value or label>` | choose an option in a select |
| `check` | `[tab=<id>] selector=<css> [on=false]` | tick or untick a checkbox or radio |
| `hover` | `[tab=<id>] selector=<css>` | move the pointer over an element |
| `focus` | `[tab=<id>] selector=<css>` | focus an element |
| `submit` | `[tab=<id>] selector=<css>` | submit the form the element belongs to |
| `scroll` | `[tab=<id>] y=<pixels> \| by=<pixels> \| selector=<css> \| to=bottom\|top \| direction=up\|down\|left\|right [amount=<ticks>] [x= y=] [real=true]` | scroll the page; direction= scrolls whatever is under x,y (a list, a map) by wheel ticks of 100 px, with the real wheel when real=true |
| `wait` | `[tab=<id>] selector=<css> \| text=<text> [gone=true] [ms=<timeout>] [frame=<address>] \| ms=<pause>` | wait until something appears (or is gone); ms= alone just waits (up to 30 s) |
| `run` | `file=<steps.json>\|file=- [tab=<id>]` | several commands in one call, in order: a JSON list of steps such as {"op":"click","text":"Format","real":true}, {"op":"wait","text":"Wrapping"}, {"op":"pause","ms":300}; every step is checked first, it stops at the first that fails and says which, with the page's text. Or chained on the command line with then: click ref=ref_3 then wait ms=5000 then screenshot out=a.png |
| `wait-load` | `[tab=<id>] [ms=<timeout>]` | wait until the tab has finished loading |
| `eval` | `[tab=<id>] code=<javascript> [json=true] [limit=<s>] [real=true]` | run code in the page and return its value, waiting for a promise it returns (10 s, or limit= up to 120 with a --timeout above it); its console.log lines come back as logs; json=true parses a JSON string it returns; in the agent profile it also works on sites that forbid eval |

### Downloads

| Command | Arguments | What it does |
|---|---|---|
| `downloads` | `[limit=<n>] [state=downloading\|paused\|done\|error]` | the download list: Gamblium's downloader's jobs (and the browser's, for blob:/data:) |
| `download` | `url=<address> [filename=<relative path>] [wait=true]` | start a download in Gamblium's downloader (blob:/data: go to the browser) |
| `download-wait` | `id=<download id> [ms=<timeout>]` | wait until a download finishes |
| `download-pause` | `id=<download id>` | pause |
| `download-resume` | `id=<download id>` | resume |
| `download-cancel` | `id=<download id>` | cancel |
| `download-erase` | `id=<download id>` | remove from the list (the file stays) |
| `download-delete` | `id=<download id>` | delete the downloaded file from disk and from the list |
| `download-rules` | `[enabled=true\|false]` | read the folder rules, or switch them on or off |

### Network: rules and capture

| Command | Arguments | What it does |
|---|---|---|
| `route` | `url=<address, part of one, or a pattern with *> block=true \| [status=<200>] [body=<text> \| file=<path>] \| to=<address> [headers="Name: value \| Other: value"] [delay=<ms>] [method=GET] [times=<n>] [tab=<id>]` | a rule for requests: block them, answer them yourself (test data, an error), send them to another address, or change their headers or speed. For every tab, also ones opened later, unless tab= is given; the rule made last wins (agent's browser only) |
| `route-list` |  | the rules, and how often each was used |
| `route-remove` | `[id=<r1>]` | take one rule away, or all of them |
| `capture-start` | `[bodies=true] [tab=<id>]` | start recording requests (address, method, headers, status, timing); bodies=true also keeps what came back, 4 MB each at most (of one tab with tab=; agent's browser only) |
| `capture-stop` |  | stop recording |
| `capture-status` |  | is it recording, how many requests are kept |
| `capture-list` | `[q=<text>] [method=GET] [status=4] [errors=true] [tab=<id>] [limit=<n>]` | recorded requests, newest first |
| `capture-get` | `id=<request id> [max=<20000>] [out=<file>]` | one request in full, with headers, a curl command and the answer's body if bodies are kept; out= saves the body as a file |
| `capture-save` | `out=<file.har> [q=<text>] [method=GET] [status=4] [errors=true] [tab=<id>]` | the recorded requests as a HAR file, with the bodies kept; sign-in headers only as their length |
| `capture-clear` |  | forget the recorded requests |

### Security tools

| Command | Arguments | What it does |
|---|---|---|
| `scope-list` |  | what the user has authorised for testing |
| `scope-check` | `host=<host>` | is this host in scope (own machine, own network, or listed) |
| `audit` | `url=<address> [cve=true]` | passive check of a page's security headers, cookies and CORS |
| `scan` | `target=<host> [ports=80,443,8000-8100]` | TCP port scan |
| `cve` | `product=<name> version=<version>` | known vulnerabilities for a software version |
| `trace` | `host=<host>` | the network path to a host (traceroute; in scope only) |

### Settings

| Command | Arguments | What it does |
|---|---|---|
| `settings` |  | Gamblium's settings in this profile |
| `settings-set` | `<key>=<value> ...` | change settings: enabled, delaySec, lowMemoryDelaySec, lowMemoryMb, allowlist, lightSites, routingEnabled, profileLabel |
| `proxy` |  | the profile's proxy setting |
| `proxy-set` | `mode=direct\|system\|fixed [scheme=http\|https\|socks4\|socks5 host= port=] [bypass=<host,host>]` | change the proxy |

### Memory and CPU

| Command | Arguments | What it does |
|---|---|---|
| `stats` |  | memory and CPU per tab and per process type |
| `freeze` | `pids=<pid,pid,...>` | suspend page processes (experiment) |
| `thaw` | `pids=<pid,pid,...>` | resume suspended page processes |
| `trim` | `pids=<pid,pid,...>` | move page processes' memory out of RAM (experiment) |

### Sessions (checkpoints)

| Command | Arguments | What it does |
|---|---|---|
| `session-list` |  | saved checkpoints |
| `session-save` | `name=<name> [closeAfter=true] [withPages=false]` | save every window as a checkpoint |
| `session-restore` | `name=<name> [withSettings=true]` | reopen a checkpoint |
| `session-delete` | `name=<name>` | delete a checkpoint |
| `session-export` | `name=<name> [out=<file.json>]` | the checkpoint as JSON |
| `session-import` | `file=<file.json>` | add a checkpoint from a file |
| `fork` | `name=<name> [hidden=false]` | a new named session with this browser's sign-ins and none of its tabs |

### Cookies and sign-ins

| Command | Arguments | What it does |
|---|---|---|
| `cookies` | `url=<address> \| domain=<domain>` | cookies for a site (agent profile only) |
| `cookie-set` | `url=<address> name=<name> value=<value> [path= secure=true httpOnly=true]` | set a cookie (agent profile only) |
| `cookie-remove` | `url=<address> name=<name>` | remove a cookie (agent profile only) |
| `state-save` | `out=<file.json> [domain=<example.com>] [origins=<https://a.com,https://b.com>]` | the sign-ins as a file: all cookies, and localStorage of the sites open now and those named. Playwright's storageState format, so either can use the other's (agent profile only) |
| `state-load` | `file=<file.json>` | take the sign-ins of such a file into this session (agent profile only) |

### Recording: GIF, video and trace

| Command | Arguments | What it does |
|---|---|---|
| `record-start` | `[tab=<id>] [on=navigate\|command\|manual] [eval=true] [cap=<60>]` | start a GIF of a tab (works with no window too). on=navigate (default): a picture when the page changes (navigate, open, reload, back, forward); on=command: after every command on it; on=manual: only when you call record-frame. eval=true also snaps when an eval changes the page. At most cap pictures (default 60). Identical consecutive pictures are dropped. Labels never show typed text |
| `record-frame` | `[label=<text>]` | take one picture of the recorded tab now (for a shot at the exact moment you want, e.g. just after a result appears) |
| `record-stop` |  | take the last picture and stop adding |
| `record-save` | `out=<file.gif> [width=<900>] [ms=<1200 per picture>] [labels=false] [clicks=false] [progress=false]` | draw the pictures into an animated GIF |
| `record-clear` |  | forget the recorded pictures |
| `video-start` | `[tab=<id>] [viewport=<1280x720>] [fps=<8>]` | film a tab as it moves, 10 minutes at most; it works with no window too (agent's browser only) |
| `video-stop` | `out=<file.webm>` | end the film and save it |
| `trace-start` | `[tab=<id>] [pictures=false]` | write down every command from now on: what it did, how long it took, the page after it, requests and console messages (agent's browser only) |
| `trace-stop` | `out=<file.html>` | end the trace and save it as one page that opens in any browser |
<!-- commands:end -->
