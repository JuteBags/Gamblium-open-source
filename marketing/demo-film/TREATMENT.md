# "One click, one result": Gamblium demo film

Two edits of the same shots: **wide 72.5 s** (1920x1080, 18 shots) and **vertical 49 s** (1080x1920, `?fmt=v`, 14 shots).
30 fps, music and sound, no voice, readable with the sound off. Style: Dark Tech Keynote, in Gamblium's black and white.

The first cut (60 s) spent all its time on memory and its middle was slow. The owner asked for many features, faster,
driven by clicks and cuts. So: one pointer runs through the film; every click has a result within a few frames; and most
shots end on something the next one starts with. Only the numbers hold still.

## How it is built
- `film.js`: every shot is one entry in `S` with its own clock (`draw`), captions, pointer keys, and sound events.
  `EDIT` lists each film's shots and their lengths in half-second beats. To recut, change that list; score and subtitles follow.
- `kit.js`: the stage, the wall of 45 tabs, a window, the pointer, the mark. `score.py`: written from the shot list (120 BPM).
- `capture.mjs`, `capture-tour.mjs`: photograph the installed browser, headless, on a throwaway profile. Run by hand.
- `build.sh`: rendered by `.github/workflows/demo-film.yml`, started by hand. `SOUND_ONLY=1` makes only the mixes.

## Shots
| Shot | Wide | Tall | Caption | Real or drawn |
|---|---|---|---|---|
| burst | 3.5 | 3.5 | 45 tabs open | drawn, around a real page |
| heat | 2 | 2 | You use 6 | drawn; the memory bar has no figure on purpose |
| mark | 1.5 | 1 | | drawn |
| frost | 3.5 | 3.5 | The others pause, then sleep | drawn; a real paused tab has no mark |
| comment | 3.5 | 3 | Back as you left it | real page, typed into |
| numbers | 6.5 | 6 | labels only | drawn from measured figures |
| download | 4.5 | | Resumes where it stopped | drawn |
| video | 3.5 | 3.5 | Right-click, save video | real menu and sheet, sample page |
| frame | 3.5 | | Copy text from video | real page and menu; the lifted words are drawn |
| pdf | 5.5 | 3.5 | Edit the actual text / Sign it | real, step by step |
| macro | 6.5 | 6 | Show it once / It does the rest | real recording and real replay result |
| watch | 3 | | It watches for you | drawn, with the notification's own words |
| phone | 3.5 | 3 | No app, no account | drawn; the code leads to the repository |
| agent | 6.5 | 3 | Your AI's own browser / It asks first | real commands and permission card; the dashed page is drawn |
| pentest | 3.5 | 3.5 | Test your own sites | saved recordings from our own practice server |
| look | 3 | | Make it yours | real |
| grid | 3 | 1.5 | tile names | real pages |
| end | 6 | 6 | address | drawn |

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
