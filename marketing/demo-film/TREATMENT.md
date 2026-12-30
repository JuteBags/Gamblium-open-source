# "One click, one result": Gamblium demo film

**Version 3, wide, 98.5 s** (1920x1080, 28 shots). Every feature's name is on top of its shot. **The vertical, 60.0 s**, is a film of its own (`vertical.js`, `?fmt=v`): 35 bars at 140 BPM, 19 shots (freeze bar 15, question 17, test 18-19, empty tracks 20, drop 21), every cut on a bar. No words or buttons past x = 920 below y = 850, and nothing to read below y = 1500: phone apps put their own buttons there.
30 fps, music and sound, no voice, readable with the sound off. Style: Dark Tech Keynote, in Gamblium's black and white.

The first cut (60 s) spent all its time on memory and its middle was slow. The owner asked for many features, faster,
driven by clicks and cuts. So: one pointer runs through the film; every click has a result within a few frames; and most
shots end on something the next one starts with. Only the numbers hold still.

## How it is built
- `film.js`: every shot is one entry in `S` with its own clock (`draw`), captions, pointer keys, and sound events.
  `EDIT` lists each film's shots and their lengths in half-second beats. To recut, change that list; score and subtitles follow.
- `kit.js`: the stage, the wall of 45 tabs, a window, the pointer, the mark. `score.py`: written from the shot list (120 BPM).
- `capture.mjs`, `capture-tour.mjs`: photograph the installed browser, headless, on a throwaway profile. Run by hand.
- `score.py` also writes `out/part-music|effects|clicks-h.wav`, so other music can be laid in without a new picture. `score-v.py`: the vertical's clicks and effects, and with `MUSIC=<track>` its mix.
- `build.sh`: rendered by `.github/workflows/demo-film.yml`, started by hand. `SOUND_ONLY=1` makes only the mixes.

## Shots
| Shot | Seconds | Name | Caption | Real or drawn |
|---|---|---|---|---|
| burst | 3.5 |  | 45 tabs open | drawn, around a real page |
| heat | 2 |  | You use 6 | drawn; the bar has no figure on purpose |
| mark | 2 |  | A Windows browser | drawn |
| frost | 4 | Tab pausing | Unused tabs pause, then sleep | drawn; a real paused tab has no mark |
| comment | 3.5 | Tab pausing | Paused tabs keep your place | real page, typed into |
| numbers | 6.5 | RAM in use | the test's conditions | drawn from measured figures; 28 of Gamblium's blocks go to sleep, as in the median run; Brave's tab states were not recorded |
| costs | 3.5 | Tabs and memory | See what each tab uses | real page, sample tabs, State column left out; highlight drawn |
| dial | 3 | Per-site control | Always on for mail | real line and slider, cut from the panel; frost drawn |
| limit | 3 | Memory limit per tab group |  | real |
| media | 1 |  | Media | chapter word |
| video | 3.5 | Built-in video downloader |  | real menu and sheet, sample page |
| frame | 3 | Copy text from video |  | real page and menu; the words on the card are drawn |
| popout | 3.5 | Pop-out player |  | drawn: the video without its page |
| volume | 3.5 | Volume per tab |  | real slider; tabs and levels drawn |
| lyrics | 4 | Floating lyrics |  | drawn by our lyrics program, laid over the page; an invented song |
| files | 1 |  | Files | chapter word |
| pdf | 7 | PDF editor | Redacted for good | real; the close-up is the saved file opened again; the capture checks that the number has left it |
| download | 4 | Downloads | Resume where they stopped | drawn |
| screenshot | 3.5 | Full-page screenshot |  | real picker and picture; the pull-back is drawn |
| phone | 3.5 | Send to phone | No app, no account | drawn |
| tools | 1 |  | Tools | chapter word |
| watch | 4 | Page watcher | Tells you when it changes | drawn, with the notification's own words |
| macro | 5.5 | Macros | Show it once / It does the rest | real recording and replay result |
| sessions | 3 | Two accounts, one site |  | sample pages side by side |
| agent | 5.5 | Built for AI agents | Your AI asks first | real commands and permission card; the dashed page is drawn |
| pentest | 3 | Security testing | For your own sites | saved recordings from our own practice server |
| grid | 3 |  | tile names | real pages |
| end | 5 |  | address | drawn |

## Rules kept
- Captions: one pill, one place (under the picture in wide, above it in tall), five words at most, long enough to read
  (`readcheck.mjs`). None on the logo, the numbers or the grid.
- The shots share one trip (Asha, the coast, the ferry, the Atlas) without saying so: the maps, the ferry booking, the fare, the lecture on the jetty. Agents, pen testing, looks and the grid are the "and more".
- A caption comes in with the first click; the result lands about a second before the cut.
- Drawn or shortened shots say so in small type at the bottom.
- No claim of faster downloads (we tie on a fast server), no "any video", no phone alerts, and the window frame is never
  shown changing colour (it changes at the next start).
- Every site, name, price and file is made up.

## Numbers
`docs/features-diff.md`, Dec 29 2026: 45 real sites, 6 in use, after 8 minutes, medians of 3 runs, new profiles with
default settings, nothing else open, 16 GB laptop. RAM 1.8 GB against 4.4 GB. The blocks are the median run: 4 running,
13 paused, 28 asleep. The film says that sleeping tabs load again when opened. No speed or processor claim.
