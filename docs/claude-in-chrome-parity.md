# Claude in Chrome, done with gamblium-cli

The owner asked (Nov 29 2026) that everything people do through the Claude in Chrome extension
(1.0.109, as installed in the Work session) can be done with `gamblium-cli`.

This page lists every tool the extension offers to Claude, with every option, and the
`gamblium-cli` command that does the same thing:
- `gamblium-cli <session> <command> ...` for a hidden named session;
- `gamblium ctl <command> ...` for a browser that is already running.

`tools/parity-check.mjs` runs each row marked *new* in a hidden agent browser against a local page
(32 checks).

**Status words:**
- **same:** it already existed.
- **new:** added for this list.
- **differs:** it is there, but works differently, as described in the row.
- **chat-side:** it belongs to the chat, not the browser, so there is nothing for a command line to do.

## Tabs and windows

| Claude in Chrome | gamblium-cli | Status |
|---|---|---|
| `tabs_context_mcp` (list tabs) | `tabs [q=<text>]` | same |
| `tabs_create_mcp` | `open url=<address> [background=true]` | same |
| `tabs_close_mcp` | `close tab=<id>` | same |
| `navigate url=` / `back` / `forward` | `navigate url=<address> wait=true`, `back`, `forward` | same |
| `resize_window width height` | `window-set window=<id> width= height=` (`windows` gives the id) | same |
| `list_connected_browsers`, `select_browser`, `switch_browser` | `gamblium-cli list`, and the session name in each command | differs: each session is its own browser |

## Reading the page

| Claude in Chrome | gamblium-cli | Status |
|---|---|---|
| `read_page` (accessibility tree with refs) | `tree` | new |
| `read_page filter=interactive` | `tree filter=interactive` | new |
| `read_page depth=` / `max_chars=` | `tree depth=<n>` / `tree max=<chars>` (says when it cut) | new |
| `read_page ref_id=` (one part) | `tree ref=<ref>` | new |
| `find query=` (natural language, refs) | `find query="add to cart button"` (best 20, scored by words; no model) | new |
| `get_page_text` | `text [selector=] [max=]` | same |
| `computer screenshot` | `screenshot [out=page.png]` (also full page, element, phone size) | same |
| `computer zoom region=` | `screenshot x= y= width= height= [scale=2]` | same |
| `computer screenshot scale=` | `screenshot scale=<0.1..4>` | same |
| `read_console_messages pattern= onlyErrors= limit= clear=` | `console pattern= errors=true limit= clear=true` | new |
| `read_network_requests urlPattern= limit= clear=` | `capture-start` once, then `capture-list q=<text> limit=`, `capture-get id=`, `capture-clear` | differs: recording starts with `capture-start` |
| `javascript_tool` | `eval code=<js> [json=true] [real=true]` | same |

**Notes on refs and the console:**
- **Refs:** `tree`, `find`, `elements` and `forms` give every element they list a ref (`ref_12`). Every command that takes `selector=` also takes `ref=`: click, fill, type, select, check, hover, focus, scroll, wait, mouse, upload and screenshot, in `run` steps too.
- **A changed page:** if the page replaces the element, the command answers `stale: true` and asks you to read the page again.
- **Passwords:** a password field shows as `password`, never with its value.
- **Console:** the first `console` call on a tab starts watching it, and it stays watched across navigations. Messages from before that first call are not known. While a tab is watched, the hook runs at document start on that tab's site, so later pages' first messages are caught. Nothing is watched in other tabs.

## Acting on the page

| Claude in Chrome `computer` action / tool | gamblium-cli | Status |
|---|---|---|
| `left_click coordinate` / `ref` | `click x= y=` / `click ref=<ref>` (or `selector=`, `text=`) | same, `ref=` new |
| `left_click modifiers=ctrl+shift` | `click ... modifiers=ctrl+shift` (real input) | new |
| `right_click` | `mouse x= y= action=right` (or `ref=`) | same |
| `double_click` | `mouse ... action=double` | same |
| `triple_click` | `mouse ... action=triple` | new |
| `hover` (coordinate or ref) | `mouse ... action=move`, or `hover selector=/ref=` | same, `ref=` new |
| `left_click_drag start_coordinate coordinate` | `drag from=<x,y> to=<x,y> [moves=]` | new |
| `type text` | `type text= real=true` types into the focused field; `type selector=/ref= text=` fills one | same, typing at the focus new |
| `key text repeat=` | `press key=<key or chord> [repeat=<1..100>] [real=true]` | same, `repeat=` new |
| `scroll coordinate direction amount` | `scroll direction=up/down/left/right amount=<ticks> x= y= [real=true]` | new |
| `scroll_to ref` | `scroll ref=<ref>` (or `selector=`) | same, `ref=` new |
| `wait duration` | `wait ms=<pause>` (up to 30 s); also `wait selector=/text=` | same |
| `form_input ref value` | `fill ref=<ref> value=<value>` (text, select, checkbox, radio) | new |
| `file_upload paths ref` | `upload ref=<ref> files=<path,path>` (an agent's browser only, never a person's window; paths made whole, 200 MB at most) | new |
| `upload_image imageId ref/coordinate` | `upload shot=true [from=<tab>] ref=<ref>` or `x= y=` (drop) | new |
| `browser_batch` | inline: `click ref=ref_3 then wait ms=5000 then screenshot out=a.png` (one call; each step's `out=` saved), or `run file=steps.json` | same, inline `then` new |
| `gif_creator start_recording / stop_recording / export / clear` | `record-start`, `record-stop`, `record-save out=run.gif [labels=false] [clicks=false] [progress=false]`, `record-clear` | differs: saved to a file (no drop into a page), no drag arrows, no quality option |

**The GIF:**
- A recording gets one picture at `record-start`, one after every command on that tab, and one at `record-stop`.
- Each picture is labelled with the command and where it clicked. Labels never show typed text, but the pictures show the page as it is, fields included.
- Only commands given with `tab=` add a picture.
- The pictures are kept in the extension's storage, so a worker restart loses nothing.
- `record-save` writes the file. Unlike `export` with `coordinate`, it does not drag the GIF into a page.

## Chat-side, not browser features

| Claude in Chrome | Why there is no command |
|---|---|
| `shortcuts_list`, `shortcuts_execute` | Saved prompts of the chat panel. The command-line answer is a `run` steps file or a script. |
| `update_plan` | Asks the person to approve which sites the chat may visit. Gamblium asks instead when an agent acts in a person's own window ("an agent works in it only with their yes"). |
| `turn_answer_start` | Marks where the chat's answer begins. |
| `action_summary` on clicks | The chat shows it to the person. Gamblium writes every command to the agent log (`Gamblium\agent-logs`), with typed text and values as their length. |

## What gamblium-cli has that Claude in Chrome does not

- **No window and no debugger held:** sessions run hidden, and their tabs still sleep and freeze.
- **Downloads:** `download`, `downloads`, and torrents through `gamblium-dl`.
- **Checkpoints:** `session-save` and `session-restore`.
- **Cookies:** `cookies` and `cookie-set`.
- **Page data:** `fetch` with the session's sign-ins, `html`, `links`, `storage`, `attr`.
- **Signing in:** `login` with the owner's saved login, which the agent never sees.
- **Security checks:** `audit`, `scan` and `cve`, for authorised targets only.
- **Memory:** `stats`, `sleep`, `freeze`.
