# Bug log: whole-codebase audit, December 2026 (for 1.4.0)

Every bug found while reading the whole codebase, old and new code alike.

- **Tested**: fixed, and an automated test or a real-browser check covers it.
- **Fixed**: changed in the code; not yet checked in a real browser.
- **Open**: known, not fixed.

## Privacy and network

| What was wrong | State |
| --- | --- |
| Downloads, the media saver, lyrics and the security tools went out directly while the browser used a VPN or proxy | Tested (`tools/proxy-check.mjs`) |
| Torrents, port scan and trace cannot go through a proxy, and ran directly anyway; they are refused now | Fixed |
| Some features wrote things from private windows to permanent storage | Fixed |
| The agent log kept the typed text of chained commands, and request data and headers, in the clear | Tested |
| `attr` on a password field gave an agent the password; it gives the length now | Fixed |
| Identities saved in the pen-test page were stored unsealed | Fixed |
| PDF: pages deleted or left out could stay inside the saved file (reached through bookmarks or the form) | Tested |

## PDF

| What was wrong | State |
| --- | --- |
| Marking a page whose fonts are stored by reference replaced the font list, so the page's own text could vanish | Tested |
| Marking a page whose contents are a reference to a list lost the page's drawing | Tested |
| Choosing one radio button switched on every button of its group | Tested |
| Form values and names outside plain English were garbled, both read and written | Tested |
| Accented letters in added text and watermarks became "?" | Tested |
| "No such field" when a page keeps its annotation list by reference | Tested |
| Choice fields stored the shown text instead of the value behind it | Tested |
| The watermark used an operator that is not allowed inside a text block | Tested |
| Merging dropped the second file's form | Tested |
| After more than 100 newly used letters in one edit, the rest could not be copied or searched | Fixed |
| The colour buttons of the watermark had no names for screen readers | Fixed |

## Sessions, launcher and install

| What was wrong | State |
| --- | --- |
| Install read the user's PATH in the wrong encoding, so accented letters could be damaged when written back | Fixed |
| Uninstall left the sessions' desktop shortcuts behind | Fixed |
| Version folders were ordered as text (1.100 before 1.99) | Fixed |
| A stuck hidden start could keep the window from ever opening | Fixed |
| `go default` started the main browser without its theme | Fixed |
| Changing a proxy on an agent's session could bring its window to the front | Fixed |
| Two starts at the same moment: one could remove the other's bridge file | Fixed |

## Agents and the command line

| What was wrong | State |
| --- | --- |
| Key combinations, empty values, a non-numeric `tab=`, and errors inside `wait` were mishandled | Fixed (general command check passes, 59 of 59) |
| `fetch` treated an error answer from the server as success | Fixed |

## Security tools

| What was wrong | State |
| --- | --- |
| Trace route failed on Windows in other languages and lost hops under 1 ms | Tested |
| Redirects were merged into one request; real cookie headers were missing | Fixed |
| Any CSP hid the missing X-Frame-Options finding, even one without `frame-ancestors` | Tested |
| Most scanned ports were shown as "Unknown service" | Fixed |

## Lyrics

| What was wrong | State |
| --- | --- |
| A song title with certain letters (such as the Turkish İ) could end the program | Tested |
| The previous song's picture and mood stayed on a new song | Fixed |
| The strip could open on a screen that is no longer connected | Fixed |

## Screens

| What was wrong | State |
| --- | --- |
| Downloads: buttons of one row had different sizes; separators started wrapped lines; finished rows kept a full bar | Fixed |
| Narrow windows: thick scrollbars under the page links; Security's Check button fell to its own line | Fixed |
| Media sheet: "Try again" on a protected video; weak contrast in light mode | Fixed |
| New Tab: "Recent sessions" was an empty box while it loaded, and claimed "No sessions" when it could not read them | Fixed |
| Pen-test list gave no sign that it was showing one endpoint only | Fixed |

## Macros, watching and the menu (after the owner's recording and issues #35 to #37)

| What was wrong | State |
| --- | --- |
| A replay stopped at "Back to Inbox" in Gmail once its tab was not in front: a hidden tab draws nothing, and the page waited for that | Tested, and shown to fail without the fix |
| A replay took over the screen; it now runs in a tab behind the one in use | Tested |
| Recording could not start from a new tab, and a tab opened by the person was not followed | Tested |
| #36: text in rich editors, buttons inside components, frames, new tabs and clicks on a page still loading were lost, and the replay still said it worked | Tested |
| Schedules started at 15 minutes and the page watcher offered four fixed rates; both now take any number of minutes from 1, and a scheduled macro can tell when the page it ends on changes | Tested |
| The page watcher woke every 5 minutes with nothing to watch | Fixed |
| #35: video players with their own right-click menu hid "Download video"; it is now on the first right-click, in the toolbar menu and in Save and share | Tested |
| A post with several videos (X) showed no qualities to choose | Tested on a real post |
| #37: the phone page did not say what to do when Windows' firewall blocks the phone | Fixed |
| "Send to phone" was hidden two levels deep; it is now in the menu, the side list and Settings | Fixed |
| Other extensions' icons filled the toolbar; only Gamblium's button and the puzzle piece stay (Settings, Appearance brings them back) | Tested |
| The first tab brought back at a start could keep its address for a title | Tested |

## Interface and motion

| What was wrong | State |
| --- | --- |
| Every click in the side menu made the whole page flash and slide in again | Tested: the menu stays, its marker slides, only the page fades |
| The side menu was nine plain words, with the current page only a little brighter | Fixed: icons, groups and a marker |
| Filters, folds, the menu's inner panels, Settings sections and download bars jumped | Tested; an open page still runs nothing |
| Tick boxes and sliders were the browser's grey ones; filters not chosen looked like buttons; scrollbars were bright on dark | Fixed |
| Macros, Phone and Sessions had smaller titles than the other pages; the menu's Zoom row was 6 pixels off | Fixed |

## Getting started with macros, watching and the phone (after 1.4.1)

| What was wrong | State |
| --- | --- |
| A recording could be started and stopped only from the toolbar menu; Macros has a Record button now, and the recorded page a bar with Stop | Tested |
| A watch could only be started by right-clicking the page; Watching takes an address and a rate now | Tested |
| After saving a schedule, a new name or steps, the form stayed open | Tested (`tools/make-demos.mjs` stops if it does) |
| "What changed" ran words together ("pages₹2,499Add to basket") and cut words in half | Tested; watches made before are not told of a change that is only this |
| Phone and laptop had to share a Wi-Fi; the laptop can make its own | The page is tested; switching it on, and joining with a real phone, are not yet |
| When Windows' firewall blocked the phone there were only instructions; a button asks Windows now | The button is not yet tried: Windows' question is for a person |

## Tools

| What was wrong | State |
| --- | --- |
| Four checks opened real windows; now they run with no window | Fixed |
| `tools/pages-smoke.mjs` still expected an older Sessions page and stopped there, so Downloads, Settings and the menu were not being checked | Tested |

## Documentation

| What was wrong | State |
| --- | --- |
| README said closed sessions pack themselves; that is switched off | Fixed |
| README named an old installer, said only big files use our downloader, and left out the newer features | Fixed |
| NOTICE did not name the media tools in the installer (yt-dlp, ffmpeg, QuickJS-NG) | Fixed |

## Saving videos from posts (Dec 23 2026)

| What was wrong | State |
| --- | --- |
| Right-clicking a post's video saved the video of the post it quotes: the first post link in the box was taken, and X puts the quoted post's first. The clicked video is now known by the site's own ID for it, and the sheet asks when it cannot tell | Tested (`tools/media-click-check.mjs`) |
| Reels and posts were saved under long or meaningless titles; now `<username>_<date>_<time>` of the post (Instagram, X, TikTok, Facebook) | Tested on X; Instagram's fields checked by hand |
| Videos from X could be saved as .mkv, which phones do not play; now MP4 | Tested |

## Found while building the agent features (Dec 29 2026)

| What was wrong | State |
| --- | --- |
| A picture of a tab that is not showing could wait 8 s and fail (105 of 336 taken one right after another); it is asked for again after 0.3 s now | Tested |
| A ref to an element inside a web component could not be clicked or filled | Tested (`tools/agentnet-check.mjs`) |
| `frame=` took only a full address, and `tree` did not show what frames hold | Tested (same) |
| `text` left out what web components show, and gave a page's script when it had no text | Tested (same) |
| A session could not be reached until its browser was restarted, once the small file with its address was gone; it is put back within 5 s, and is no longer removed after one look | Tested by hand |
| Git Bash turned `url=/api` into a Windows path | Tested |

## Found with 45 tabs open (Dec 29 2026)

| What was wrong | State |
| --- | --- |
| Hidden tabs sometimes stopped being frozen, trimmed and put to sleep for 10 minutes: two of our own checks wanted the same tab at once, and the browser took our own debugger for another program's. In one of three runs 31 of 45 tabs kept running | Tested (`tools/freeze-clash-check.mjs`, which fails on the code before) |
| Waking a tab could fail for the same reason, when its freeze was still under way; it waits its turn now | Tested (`extension/attachbook.test.mjs`) |
| Every `gamblium-cli` command read the command line of every program on the computer to find its browser | Tested by timing |
| `gamblium-cli list` took 2.5 s with 33 sessions: it added up every file of each one (now only with `sizes=true`) and looked at all programs twice per session | Tested by timing |
| `open` waited 0.3 s after the page was there (0.9 s without `wait=true`) | Tested by timing |

## Found while filming the demo (Dec 31 2026)

| What was wrong | State |
| --- | --- |
| Tabs and memory, Tab groups: once a limit was set, its button was cut off at the card's edge ("500 MB"), and a long group name pushed it out of sight | Fixed; checked in a real browser with a real limit |

## Found by trying the installer on a clean computer (Dec 31 2026)

| What was wrong | State |
| --- | --- |
| Uninstalling left `gamblium.exe` behind, so installing again later counted as an update and skipped the welcome steps | Fixed; the release workflow now installs, starts and uninstalls on a clean computer for builds started by hand |

## Known, left for later

- PDF: new letters in bold Bahnschrift are written in a look-alike (Windows ships it as one variable file, with no separate bold).
- A page that is only complete after its scripts ran is read by the page watcher as the site sends it; a scheduled macro reads it as shown.
- A torrent with a slow web address waits before its peers take over; multi-file torrents and magnet links use peers only.
- Sites' partitioned cookies are not handed to the downloader.
- Two different streams with the same tab title are offered under the same file name.
- `fork` or `clone` of a stopped agent session leaves the original running, hidden.
- Not tested for lack of a signed-in account: saving from Instagram, and the signed-in second try on YouTube.
