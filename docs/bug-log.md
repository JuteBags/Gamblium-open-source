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

## Documentation

| What was wrong | State |
| --- | --- |
| README said closed sessions pack themselves; that is switched off | Fixed |
| README named an old installer, said only big files use our downloader, and left out the newer features | Fixed |
| NOTICE did not name the media tools in the installer (yt-dlp, ffmpeg, QuickJS-NG) | Fixed |

## Known, left for later

- A torrent with a slow web address waits before its peers take over; multi-file torrents and magnet links use peers only.
- Sites' partitioned cookies are not handed to the downloader.
- Two different streams with the same tab title are offered under the same file name.
- `fork` or `clone` of a stopped agent session leaves the original running, hidden.
- Not tested for lack of a signed-in account: saving from Instagram, and the signed-in second try on YouTube.
