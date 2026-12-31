# Credits

Gamblium exists because of other people's work:

- **[Brave](https://brave.com)** by Brave Software, Inc. Gamblium uses the official Brave browser
  as its engine, including Brave Shields and its Rust ad-block engine. Brave's source is at
  [brave/brave-core](https://github.com/brave/brave-core) and
  [brave/brave-browser](https://github.com/brave/brave-browser), licensed MPL-2.0.
- **[Chromium](https://www.chromium.org)**, the engine underneath Brave, by The Chromium Authors
  (BSD-3-Clause and others).
- **[Helium](https://github.com/imputnet/helium)** and
  **[ungoogled-chromium](https://github.com/ungoogled-software/ungoogled-chromium)**, which shaped
  the idea of a lean, quiet browser and were measured as alternative bases.
- **[librqbit](https://github.com/ikatson/rqbit)** (Apache-2.0), the torrent engine.
- **[yt-dlp](https://github.com/yt-dlp/yt-dlp)** (Unlicense), **[FFmpeg](https://ffmpeg.org)** (LGPL-2.1
  or later build) and **[QuickJS-NG](https://github.com/quickjs-ng/quickjs)** (MIT), for saving video.
- **[hayro](https://github.com/LaurenzV/hayro)** and **[lopdf](https://github.com/J-F-Liu/lopdf)**, under the PDF engine.
- **[aria2](https://aria2.github.io)** (GPL-2.0), used as a yardstick in download benchmarks.
- **[Simple Icons](https://simpleicons.org)** (CC0 1.0): the outlines of the site marks on the new
  tab page and the welcome page (`extension/site-icons.js`). The marks themselves are trademarks of
  their owners and only point at their own sites.

Gamblium is an independent project. It is not affiliated with, endorsed by or sponsored by Brave
Software. "Brave" is a trademark of Brave Software, Inc. See [NOTICE.md](../NOTICE.md).

## Licence

Gamblium's own code (the launcher and helper, the downloader, the extension, the presets and the
tools in this repository) is free software under the
[GNU General Public License, version 3](../LICENSE). You may use, study, change and share it; if you
pass on a changed version, it must stay under the same licence with its source.

This repository holds none of Brave's or Chromium's source. Their licences (MPL-2.0, BSD-3-Clause
and others) apply to their programs. Libraries we build on keep their own licences, among them
librqbit (Apache-2.0).
