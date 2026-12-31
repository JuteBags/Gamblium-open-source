# Measurements

What we measured, how, and what it doesn't show. Everything here can be run again from this repository.

## Memory with 45 tabs

45 real sites in 3 windows, 6 of them in use (one a video), measured on Dec 29 2026 on the author's
laptop: Windows 11, i5-12450H, 16 GB, mains power, no window shown, nothing else open. Both browsers as
installed, on new profiles, three runs each; the figures are medians, the ranges are in brackets.

**These figures are for Gamblium 1.4.2.** 1.4.1 and older lack the fix that keeps hidden tabs freezing.
Gamblium 1.4.2 is on Chromium 158, Brave was on Chromium 159.

| | Gamblium 1.4.2 | Brave |
|---|---|---|
| Memory in RAM after 8 minutes | **1.8 GB** (1.75–1.85) | 4.4 GB (3.2–4.6) |
| Memory reserved, in RAM or on disk | **3.0 GB** | 5.1 GB |
| CPU with 6 tabs in use, % of one core | 51 | 55 |
| CPU to load all 45 tabs, core-seconds | 224 | **192** |
| A hidden tab coming to the front | 0.2 s | **0.04 s** |

- **The laptop's memory was nearly full.** Once the 45 sites were loaded, 1 to 3 GB was free, and Gamblium puts hidden
  tabs to sleep when memory is short: 22 to 28 of the 45 were asleep at the end. A sleeping tab reloads when you open
  it, and that time is not in the 0.2 s. With plenty of free memory, expect a smaller difference.
- **The sites are live**, so no two runs are the same. On the same day, with other programs open too, the
  medians were 1.3 against 2.0 GB.
- Run it yourself: `node tools/memory-45.mjs <new folder> gamblium` (or `brave`).

## Downloads

| Same file, same line | Gamblium | Other |
|---|---|---|
| 421 MiB from kernel.org, one run each | 8.6 MiB/s | **8.8 MiB/s** (aria2 with 16 connections) |
| 96 MB from our own test server, held to 4 MB/s for each connection | **10 s** | 24 s (one connection, as Brave does it) |

So: about as fast as aria2, and faster than a single connection where the server is slow for each one. On a fast server every downloader
is limited by the line.

More comparisons, with where others are ahead: [features-diff.md](features-diff.md).
