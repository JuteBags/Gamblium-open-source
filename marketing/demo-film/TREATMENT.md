# "Runs only what you use": Gamblium demo film

**Style:** Dark Tech Keynote (`styles/dark-keynote/STYLE.md` in the Lemo-Opuscar library), with two deliberate changes for
this product: the real Gamblium pages are the proof (not invented UI), and after the turn the stage goes white.
Dark, then light, is Gamblium's own black and white look. No blue fields.

**Why this style.** Its native move is *Freeze*: everything on screen stops. That is what Gamblium does to hidden tabs.
Runners-up: *Mascot Screencast* (real UI, friendly; a pixel mascot reads as a toy here, and Tag Team Ludo already uses
it) and *Tabletop App Flythrough* (lovely, but paper cards hide the real interface).

**Formats:** 1920x1080 and 1080x1920 (`?fmt=v`), 30 fps, 60 s. **Music and sound, no voice:** few words, big pictures,
readable with the sound off.

## Structures considered
1. *A tour*: every feature for five seconds. Rejected: a list is not a story.
2. *A race* against another browser. Rejected: the film becomes about the other browser.
3. **Chosen: noise, stop, calm.** 45 tabs burn, everything freezes, the calm is Gamblium. One problem, one turn.

**Logline:** you have 45 tabs open and use 6; this browser runs only what you use.

## Benchmark
Learn from kinetic software launch films: one story, one line per screen, each shot growing out of the last, light
against dark. Do not take: their layouts, type, melodies or logos.

## Shots (120 BPM; a bar is 2 s)
| s | Picture | Camera | Words |
|---|---|---|---|
| 0-7 | A browser with one page, a comment half typed. The cursor clicks "+": 2, 4, 8 ... 45 tabs by 1.8 s, each with an ember dot: it is running. Six turn white. | log pull-back | 45 tabs open. / You use 6. |
| 7-10 | A memory bar fills and reddens; the wall trembles. | push in | Memory |
| 10-14 | Freeze: silence. The mark draws itself and opens like an iris onto white. | locked, then iris | Gamblium / Runs only what you use. |
| 14-19 | Frost crosses the wall; dots go out; the 6 stay. | slow track | Hidden tabs freeze. |
| 19-25 | The first tab, frosted, is clicked, cracks, and opens: the article half scrolled, the comment half typed. | dive | Back as you left it. |
| 25-30 | Memory runs short; the tabs used longest ago fall asleep (hollow). | pull out | Memory low? Unused tabs go to sleep. |
| 30-38 | "Memory in use". Two numbers count: Brave 4.4 GB, Gamblium 1.8 GB. 45 blocks under each. | whip, hold | conditions, in readable size |
| 38-46 | The real Tabs and memory page; the cursor clicks "Frozen". | drift, push to the list | See what every tab costs. |
| 46-52.4 | The real right-click menu: "Keep this tab awake". The frost flows round that tab. | push in, pull out | What you need stays awake. |
| 52.4-54 | The opening wall again, still and white; it folds away row by row. | return to shot 1 | |
| 54-60 | End card. | locked | Gamblium / A Windows browser built on Brave / Free and open source / address |

**Signature shot:** the freeze and the diamond iris, black to white in one move.

## What is real and what is drawn
- Real, photographed by `capture.mjs` from the installed build: Tabs and memory, the article before and after freezing
  (the script checks same scroll, same text, no reload), the right-click menu.
- Drawn: the wall of tabs, the ember dots (running), the frost (frozen), hollow tabs (asleep), the memory bar in shot 2,
  which has no figure on purpose. Real frozen tabs carry no mark in the tab strip.
- Every site, name and text on screen is made up.

## Numbers
`docs/features-diff.md`, Dec 29 2026: 45 real sites, 6 in use, after 8 minutes, medians of 3 runs, new profiles with
default settings, nothing else open, 16 GB laptop. RAM 1.8 GB against 4.4 GB. The block states are those of the median
run: 4 running, 13 frozen, 28 asleep. The film says that sleeping tabs load again when opened. No speed claim (Brave
shows a hidden tab sooner), no processor claim (about equal).

## Sound
| Section | Bed | Foley | Music |
|---|---|---|---|
| 0-10 | room, fan rising | detuned ticks, scattered | low pulse, divides faster |
| 10-11 | digital silence | one glass tap | none |
| 11-29.5 | clean room | ice ticks in one key, crack, sleep notes falling | marimba and vibraphone, additive |
| 29.5-38 | none | digit grains | thins to one chord on the number |
| 38-54 | none | clicks, felt ticks | full pattern, then notes taken away |
| 54-60 | room | last glass tap | one held chord |
