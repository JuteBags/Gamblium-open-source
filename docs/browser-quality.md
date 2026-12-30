# Browser quality checklist

Baseline fda03e3 · 30 December 2026 · [Feature inventory](features-diff.md). Paths are starting points. Unchecked items still need end-to-end verification even when unit tests pass.

## Work queue

- [x] Map the nine inventory sections to source files.
- [x] Run extension, publishing, Python patcher and Rust workspace unit tests.
- [x] History with offline data · stale searches, removal failures and Undo in [history.js](../extension/ui/history.js).
- [x] Session Manager · verified refresh ordering and six synthetic rows, including bulk action failures.
- [ ] Reporting · verify merged changes after Opus-1 integrates them.

## Live browser checks · 30 December 2026

Run [the headed checks](../tools/live-ui.mjs) with `node tools/live-ui.mjs` after installing dependencies and building the release executable. The checks launch a visible Brave window with a fresh profile, load this checkout’s extension and use a local sample page. Leave the test window in front. The script prints the temporary evidence directory. It closes the browser and retains the profile.

- **13 and 56** · Opened two pages in split view from the toolbar. Both kept the same split ID and remained unfrozen and undiscarded after bulk sleep. Left the split, entered Focus and returned via the right-click menu to the same window and active tab.
- **05, policy tests only** · The low-memory tests verified candidate order and protected work. No live memory-pressure test yet.
- **14 and 16** · The command dispatcher and help agreed on all 114 operations. Both generated references passed `node tools/gen-agent-docs.mjs --check`. The hidden-session fixture preserved a loopback storage marker on reopen, and the live Sessions page preserved project preferences.
- **31, partial** · The installer test covered missing directories, a modified old copy, an unrelated neighbouring folder and missing source files. Previous files now survive an update in a separate backup. The owner-only installation path still needs UI verification.
- **35, partial** · Saved sets are deliberately hidden on the Sessions page. Tested the injected functions on a real local HTML form. Capture omitted dummy password, code, labelled card and API-key inputs and a token-named storage key. Restore skipped a field changed to password and a legacy token. Ordinary text and layout survived. Filtering uses names and labels and cannot identify every sensitive value.
- **32 and 34** · Use `node tools/live-ui.mjs --sessions` with the native helper installed. Created six named projects from the Sessions page. Three used distinct loopback proxy settings and three had no proxy. Stopped each pair using the bulk control, reopened all six from the row menus and verified that names, IDs, separate folders and proxy settings were preserved. All six stopped at the end. This checks settings isolation only. It does not test network routing. Cancel now clears unfinished input and restores the Proxy button.
- **54** · Opened the toolbar command bar over Brave Settings. Keyboard search found Download video, explained why it was disabled and ignored Enter. Escape closed the bar. The OS-level Alt+K binding still needs a separate check.
- **55 and 57** · Escape inside the preview returned focus to the original link. A custom search alias with extra spaces routed two words to the loopback server. Removing the alias restored ordinary search suggestions.
- **58 and 59** · Closed Scratchpad immediately after typing. New Tab showed the exact note. After restarting Brave, the note, one to-do and the card height set with the keyboard persisted.
- **76, partial** · Fixed a 0% colour strength reopening at 100% and a lingering colour scheme after reset. Both passed on the real Appearance page. The native theme mode buttons were hidden on the disposable profile, so automatic, light and dark comparisons remain open.
- **78, partial** · Opened Brave’s own keyboard editor via Gamblium. Ctrl+R showed the Reload conflict. The editor captured Tab as the replacement shortcut while navigating to Save and persisted Tab after reload. Added a warning in Gamblium. The native editor behavior remains unresolved.

## Evidence and ownership

- Startup fix `b138452` repairs both invalid strings. Commit `17e4d03` handles the history and session failures. Integration is pending. Opus-1 owns the shared parser guard and workbench changes.
- [Offline UI tests](../tools/library-quality.mjs) run with `node tools/library-quality.mjs --pages` after installing the project dependencies. Set `BROWSER_EXE` if Brave is installed elsewhere. The test uses a temporary browser profile and mocked browser APIs.
- 34 checks passed. Ten tested History and Session Manager behavior, 23 checked startup and document width at 1280 and 640 pixels, and one checked uncaught page errors. Empty or context-dependent views can pass a layout check. This does not exercise all actions.
- 356 extension tests plus a local syntax sweep across 92 scripts passed. Rust workspace tests had 170 passes and two ignored tests. The separate PDF crate passed 29 tests. The publishing and Python patcher suites passed 3 and 55 tests respectively. The command reference check passed.
- Next integration checks are saved-session isolation, the stopped-session copy behavior and media filename collisions. The previously reported issues are in [the bug log](bug-log.md). A physical phone and signed-in media tests remain unverified.
- Earlier work on screenshot exports and download resume is isolated on `fix/preserve-cli-exports`. The report wording review used PR 68 commit `e4690e1`. These changes are outside this baseline.

## 1. Tabs, memory and CPU

Verify foreground, split view, upload and audio exclusions on dummy tabs. Compare memory under the same workload.

- [ ] 01 · Freeze, trim, sleep · [background.js](../extension/background.js) — Measure transitions at all three configured timers and confirm foreground wake without reload before sleep.
- [ ] 02 · Background level per site · [rules.js](../extension/rules.js) — Compare never-freeze, periodic wake and default behavior after restart.
- [ ] 03 · Keep awake for a tab, site or group · [rules.js](../extension/rules.js) — Verify each override survives unrelated changes and can be reversed.
- [ ] 04 · Never freezes what matters · [rules.js](../extension/rules.js) — Play audio and upload a dummy file in background tabs. Confirm neither gets interrupted.
- [ ] 05 · Short on memory · [discard.js](../extension/discard.js) — Simulate low-memory policy inputs and verify protected tabs stay out of the candidate list.
- [ ] 06 · Memory limit and CPU limit per tab group · [cpulimit.js](../extension/cpulimit.js) — Set independent limits on two test groups and confirm removing one leaves the other unchanged.
- [ ] 07 · CPU limit per site · [cpulimit.js](../extension/cpulimit.js) — Bring a limited site to the front and confirm its cap is released.
- [ ] 08 · Tabs and memory page · [dashboard.js](../extension/ui/dashboard.js) — Compare labels with process data and check hidden-page idle cost.
- [ ] 09 · Restored tabs stay asleep · [background.js](../extension/background.js) — Restart an isolated profile with ten background tabs and count network loads.
- [ ] 10 · Videos remember their place · [resume.js](../extension/content/resume.js) — Return to a local video after sleep and compare playback position.
- [ ] 11 · Spaces · [spaces.js](../extension/spaces.js) — Switch spaces twice and check tab visibility and focus.
- [ ] 12 · Closed tab groups come back · [background.js](../extension/background.js) — Restore a closed group with name, colour and order intact.
- [x] 13 · Focus · [background.js](../extension/background.js) — Exit focus mode and confirm the original window and active tab.

## 2. AI agents and the command line

Check permissions, private logs, failed saves and stopped sessions with offline examples.

- [x] 14 · `gamblium-cli` · [sessions.rs](../crates/gamblium/src/sessions.rs) — Check help and generated command reference against actual dispatch.
- [ ] 15 · Works on the browser you use · [agent.js](../extension/agent.js) — Decline a request for access to a personal window and verify no side effect.
- [x] 16 · Hidden named sessions · [sessions.rs](../crates/gamblium/src/sessions.rs) — Stop and reopen a test session, verifying a harmless local preference.
- [ ] 17 · Show or hide a session · [sessions.rs](../crates/gamblium/src/sessions.rs) — Toggle visibility twice and confirm a single browser instance.
- [ ] 18 · Load, then stop · [background.js](../extension/background.js) — Verify that stopping load preserves offline form state.
- [ ] 19 · Change the network · [netroute.js](../extension/netroute.js) — Reset a synthetic network setting and verify no effect in a second session.
- [ ] 20 · Read what came back · [agentnet.js](../extension/agentnet.js) — Inspect exported sample data for synthetic credentials and private headers.
- [ ] 21 · Trace · [tracepage.js](../extension/tracepage.js) — Open an offline trace and check that cancelled actions have accurate labels.
- [ ] 22 · Video of a page · [webm.js](../extension/webm.js) — Verify cancellation and partial files with a local page.
- [ ] 23 · Sign-ins as a file · [agentformats.js](../extension/agentformats.js) — Ensure exported test sign-in data is opt-in and visibly marked private.
- [ ] 24 · MCP server · [mcp.rs](../crates/gamblium/src/mcp.rs) — Compare listed tools and parameter validation with the command reference.
- [ ] 25 · Permission prompt · [permit.rs](../crates/gamblium/src/permit.rs) — Verify denial, expiry and persistence choices with a disposable session.
- [ ] 26 · Logins an agent uses but never sees · [logins.rs](../crates/gamblium/src/logins.rs) — Verify that dummy login values are absent from responses and logs.
- [ ] 27 · Agent log · [agentlog.rs](../crates/gamblium/src/agentlog.rs) — Check retention boundaries and masked values using a generated log.
- [ ] 28 · Honest about bot checks · [agent.js](../extension/agent.js) — Verify an inaccessible test page returns a clear refusal.
- [ ] 29 · Very long screenshots · [capture.rs](../crates/gamblium/src/capture.rs) — Repeat the interrupted-stitch test from 65f95b9 on the integrated build.
- [ ] 30 · GIF of what the agent did · [gif.js](../extension/gif.js) — Check timing, step captions and masking on a synthetic recording.
- [ ] 31 · Skill for your agent · [skillsetup.rs](../crates/gamblium/src/skillsetup.rs) — Test missing directories and an existing custom installation without overwriting it.

## 3. Sessions

Use Session Manager as the project switcher. Check six named sessions, refresh order and independent saved tab sets.

- [x] 32 · Named sessions · [sessions.rs](../crates/gamblium/src/sessions.rs) — Create six disposable projects, reopen them and verify isolated preferences. The live test covered all six profiles.
- [x] 33 · Fork and clone · [sessions.rs](../crates/gamblium/src/sessions.rs) — Check whether copying a stopped session leaves the original running hidden, as noted in bug-log.md. _Fixed (31cd570, #83): a stopped session's clone/fork now stops the temporary copy source by its exact PID. Verified live (Codex): stopped clone and fork both leave the source stopped; a live clone keeps its own source PID. Cleanup is bound to the process actually launched (launch.rs/main.rs)._
- [x] 34 · Its own proxy · [sessions.rs](../crates/gamblium/src/sessions.rs) — Confirm settings do not carry between two isolated profiles.
- [ ] 35 · Saved tabs · [sessions.js](../extension/sessions.js) — Confirm saved sets remain distinguishable from named browsers and sensitive form fields are omitted.
- [ ] 36 · Open a link in another session · [background.js](../extension/background.js) — Verify the chosen project receives a sample link once and rule removal restores normal behavior.
- [ ] 37 · Desktop shortcut per session · [shortcuts.rs](../crates/gamblium/src/shortcuts.rs) — Confirm renaming a session does not redirect its shortcut to a different project.

## 4. Downloads and media

Check pause and resume, failed saves and name collisions with generated files.

- [x] 38 · Our own downloader (Rust) · [http.rs](../crates/gamblium-dl/src/http.rs) — Recheck f845364 with adjacent, overlapping and interrupted ranges on integration. _`tools/dl-check.mjs` 16/16: connection-splitting (ranges) scales up and a slow connection's piece is taken over by a fast one; interrupted mid-download stops with an error and keeps the partial, then resumes (20 MB kept) without restarting; signed+redirect cookie isolation; refusal backoff; two-source takeover._
- [x] 39 · Resumes behind a login · [dl.rs](../crates/gamblium/src/dl.rs) — Check expiry and removal of a synthetic download cookie without using a personal login. _`tools/handover-check.mjs` 22/22 with a SYNTHETIC cookie: sealed on pause (73 B, cookie not in any download file), list reports "continuable for 24 h", resume finishes whole with the cookie on every request, the sealed login is deleted the instant the file completes, and an unknown download cannot be continued._
- [x] 40 · Torrents and magnet links · [torrent.rs](../crates/gamblium-dl/src/torrent.rs) — Verify safe pause and cancellation using owned local data. _`tools/torrent-check.mjs` 3/3 on a legal image (Debian netinst): reads the torrent and names the file, finds peers and data arrives, then **stop keeps the 34 MiB partial and a re-run continues from there instead of restarting** (safe pause/cancel). Also fixed the harness to resolve Debian's `current` version at run time (it had 404'd on the hard-coded 13.7.0 after `current` rolled to 13.8.0)._
- [x] 41 · Download video or sound · [media.rs](../crates/gamblium/src/media.rs) — Verify a failed save reports the destination and leaves existing media untouched. _Verified on the installed build: media-info resolves formats; media-get wrote a valid 506 KB ISO MP4 (done in 8 s via extension→native-host→yt-dlp+ffmpeg); a bad video id returns state=error with a clean message and leaves Downloads untouched (no `--force-overwrites`, atomic `after_move`)._
- [x] 42 · The clicked video, well named · [mediapick.js](../extension/mediapick.js) — Two different local clips with the same title should never silently replace one another. _The job id is appended to the output template (`… [{job}].ext`) so same-title/same-resolution captures get distinct, retry-stable names; 12 media tests pass, incl. two concurrent identical-title clips producing distinct byte-correct files._
- [x] 43 · Sort into folders · [download-rules.js](../extension/download-rules.js) — Test site and file rules together, including a missing folder. _`matchRule` requires BOTH the extension and host to match when both are listed (tested); routing is applied in `downloads.onDeterminingFilename` as a relative subpath (`suggest({filename:"Video/film.mkv", conflictAction:"uniquify"})`), which the browser auto-creates when the folder is missing — the only path an extension has; `safeFolder` blocks `..`/reserved names (tested)._
- [ ] 44 · Floating lyrics · [lyrics.js](../extension/lyrics.js) — Exercise offline timing offsets, seeking and closing the overlay.
- [ ] 45 · Pop-out player · [pipwin.js](../extension/pipwin.js) — Confirm playback remains under user control after switching tabs.
- [x] 46 · Volume per tab, to 300% · [volume.js](../extension/volume.js) — Check that closing one tab resets only its own volume. _Levels are a per-tab-id map in `storage.session`; `tabs.onRemoved` now routes through the pure `volumeAfterClose(levels, tabId)` helper, which drops only that tab's entry and keeps every other tab's. Regression test added._

## 5. Automation

Check empty pages, schedules, cancellation and error recovery.

- [ ] 47 · Macros · [macro.js](../extension/macro.js) — Cancel mid-replay and confirm dummy password fields are absent from the recording.
- [ ] 48 · Watch a page, or one part of it · [watch.js](../extension/watch.js) — Compare static and script-rendered local examples. Label differences explicitly.
- [ ] 49 · Macros and agents share one language · [recorder.js](../extension/content/recorder.js) — Round-trip a benign local navigation recording and compare step order.

## 6. Everyday tools

Check missing dependencies, keyboard access and local data loss on close.

- [ ] 50 · Gamblium PDF · [viewer.js](../extension/pdf/viewer.js) — Open a sample PDF, edit, undo and reopen the saved copy. Check redaction in extracted text.
- [ ] 51 · Phone drop · [phone.rs](../crates/gamblium/src/phone.rs) — Use a real phone and generated files to verify pairing, cancellations and disconnection.
- [ ] 52 · Text from a picture or video frame · [ocr.rs](../crates/gamblium/src/ocr.rs) — Check a blank image and an offline sample with two languages.
- [ ] 53 · Screenshot · [shot.js](../extension/shot.js) — Cancel a multi-part screenshot and verify existing output survives.
- [x] 54 · Command bar (Alt+K, or first in the toolbar menu) · [commandbar.js](../extension/commandbar.js) — Check keyboard access and disabled-action explanations on a browser-owned page.
- [x] 55 · Peek · [peek.js](../extension/content/peek.js) — Close preview with Escape and confirm focus returns to the original link.
- [x] 56 · Split view · [background.js](../extension/background.js) — Confirm both panes remain awake while the window is active.
- [x] 57 · !bangs with your own · [bangs.js](../extension/bangs.js) — Verify whitespace, unknown aliases and custom alias removal. _`splitBang`/`parseBangs` trim and tolerate blank lines, tabs and surrounding spaces; an unknown alias resolves to null (tested); a custom alias is removed by dropping its line — `parseBangs` rebuilds the map from the full text, so removal leaves no stale state and restores any shadowed built-in. Regression test added (9 bangs tests pass)._
- [x] 58 · Scratchpad, notes, to-do · [scratch.js](../extension/ui/scratch.js) — Restart a disposable profile and verify notes are neither lost nor duplicated.
- [x] 59 · New Tab · [newtab.js](../extension/newtab/newtab.js) — Verify keyboard navigation and persistence of resized cards on the integrated layout.
- [ ] 60 · Right-click menu of our own · [menu.js](../extension/content/menu.js) — Check keyboard focus return and link cleanup on inert examples.
- [ ] 61 · Bring your stuff over · [bring.rs](../crates/gamblium/src/bring.rs) — Cancel an import and verify no data was copied from a dummy profile.

## 7. Privacy and security

Review consent, privacy and safe failure without changing a live profile.

- [ ] 62 · Brave's Shields, underneath · [launch.rs](../crates/gamblium/src/launch.rs) — Confirm the protection indicator matches the actual test-profile setting.
- [ ] 63 · Nothing to switch off · [launch.rs](../crates/gamblium/src/launch.rs) — Check first launch defaults without modifying the personal profile.
- [x] 64 · Tor for normal windows · [tor.rs](../crates/gamblium/src/tor.rs) — Check that a disconnected mode displays a clear error without claiming connectivity. _A Tor that fails to bootstrap in 90 s returns a clear error ("Tor did not connect within 90 s … The session was not started through Tor"); `vpn_status()` reports `state:"error"` (with the reason) or `"starting"` (with progress) and only ever `"on"` once bootstrap reaches 100% — so a disconnected Tor never claims connectivity. 3 tor tests incl. progress parsing._
- [x] 65 · Everything follows your proxy · [launch.rs](../crates/gamblium/src/launch.rs) — Verify offline policy decisions for each service with a simulated unavailable proxy. _`netroute.js withRoute` decides route-or-refuse per service; a proxy the browser uses that ours can't follow (`r.unknown` — the "unavailable" case) refuses the request ("it would show your real address: it was not started") rather than leaking direct, with `route:true` so callers show the reason without matching text. 10 netroute tests cover downloads/tools/direct-only, PAC/HTTPS-proxy refusal, local-inspecting-proxy pass-through, and the no-route operations._
- [ ] 66 · Gamblide · [gamblide-panel.css](../branding/gamblide-panel.css) — Verify that the branded panel and its accessible labels match the current site.
- [ ] 67 · Works in private and Tor windows · [private.rs](../crates/gamblium/src/private.rs) — Check the private-window indicator with a disposable profile and confirm normal history is untouched.
- [x] 68 · Sealed on disk · [vault.rs](../crates/gamblium/src/vault.rs) — Check protected storage uses the existing library and no plaintext appears in logs. _Uses XChaCha20-Poly1305 (the `chacha20poly1305` crate) with a DPAPI-wrapped per-purpose key; 5 crate tests cover seal/open, purpose isolation, expiry (≤1 day) and key-per-purpose. vault.rs has no logging at all, and no cookie/key/plaintext is logged anywhere in the vault/dl/media paths; handover-check confirmed the sealed cookie appears in none of the download's files._

## 8. Authorised security testing

Opus-1 owns integration. Review status accuracy, clearing, reporting and accessibility only.

- [ ] 69 · Pentest window · [pentest.js](../extension/ui/pentest.js) — Recheck paused, disconnected and filtered status messages with the UI owner.
- [ ] 70 · What it finds · [lib.js](../extension/devtools/lib.js) — Check redaction of synthetic sensitive values in rendered reports only.
- [ ] 71 · Edit and resend · [view.js](../extension/devtools/view.js) — Review cancellation, consent wording and removal of sensitive sample data only.
- [ ] 72 · Site audit, known flaws (CVE), port scan, trace route. · [host.rs](../crates/gamblium/src/host.rs) — Verify denial messages when authorization cannot be confirmed, with no network actions.
- [ ] 73 · A separate profile · [launch.rs](../crates/gamblium/src/launch.rs) — Ensure profile isolation and explicit warnings before sensitive logging.
- [ ] 74 · Decode and encode · [decode.js](../extension/decode.js) — Verify offline text conversions return readable errors on invalid sample inputs.
- [ ] 75 · A report · [lib.js](../extension/devtools/lib.js) — Repeat the PR 68 checks on the merged build. Include an export preview and unknown scope.

## 9. Look

Check both themes, large text, focus visibility and shortcut collisions.

- [ ] 76 · One colour themes everything · [scheme.js](../extension/ui/scheme.js) — Compare contrast and preference persistence in automatic, light and dark modes.
- [ ] 77 · Dark for light-only sites · [darklinks.js](../extension/content/darklinks.js) — Confirm a per-site override restores the original display after reload.
- [ ] 78 · Edit every shortcut · [shortcuts.js](../extension/ui/shortcuts.js) — Check conflicts, reserved shortcuts and keyboard-only assignment.
