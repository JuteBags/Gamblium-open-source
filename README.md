<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="branding/gamblium-lockup-dark.svg">
    <img src="branding/gamblium-lockup-light.svg" alt="Gamblium" width="300">
  </picture>
</p>

<h3 align="center">A Windows browser that pauses the tabs you aren't using</h3>
<p align="center">Built on Brave. Free and open source.</p>

<p align="center">
  <a href="https://jutebags.github.io/Gamblium-open-source/#film">
    <picture>
      <source media="(prefers-reduced-motion: reduce)" srcset="docs/readme/film-still.webp">
      <img src="docs/readme/film.webp" alt="Play the film, 1 minute 46 seconds: 45 tabs open, the unused ones pause, and RAM in use is 4.4 GB in Brave and 1.8 GB in Gamblium" width="838">
    </picture>
  </a>
</p>

<p align="center">
  <a href="https://github.com/JuteBags/Gamblium-open-source/releases/latest">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="docs/readme/download-dark.png">
      <img src="docs/readme/download-light.png" alt="Download for Windows" height="56">
    </picture>
  </a>
  <br>
  <a href="https://jutebags.github.io/Gamblium-open-source/">Website</a> ·
  <a href="docs/guide/README.md">Guide</a> ·
  <a href="docs/agent-cli.md">For AI agents</a>
</p>

<a name="measured"></a>

## RAM in use

<picture>
  <source media="(max-width: 600px) and (prefers-color-scheme: dark)" srcset="docs/readme/ram-phone-dark.png">
  <source media="(max-width: 600px)" srcset="docs/readme/ram-phone-light.png">
  <source media="(prefers-color-scheme: dark)" srcset="docs/readme/ram-dark.png">
  <img src="docs/readme/ram-light.png" alt="RAM in use: Brave 4.4 GB, Gamblium 1.8 GB" width="838">
</picture>

**Same 45 tabs, 6 in use, after 8 minutes.** 16 GB laptop, 1 to 3 GB free once loaded. Both as installed, median of 3. 22 to 28 of Gamblium's tabs were asleep. They reload when opened. [All the numbers, including where Brave is ahead](docs/measurements.md)

A tab you leave is **paused after 30 seconds** and comes back exactly as you left it. After 30 minutes it goes to **sleep**, sooner if memory is short. The tab you're looking at, anything playing sound and sites you keep awake are left alone. [More on tab pausing](docs/guide/tabs.md)

## What it does

<img align="left" width="410" src="docs/readme/video.webp" alt="Right-click a video, choose Download video, pick a quality, saved">

### Save a video
Right-click it, choose **Download video**, pick the quality. Or save only the sound. Copy-protected video is refused. [How](docs/guide/video.md)

<br clear="both"><br>

<img align="left" width="410" src="docs/readme/phone.webp" alt="A code is scanned and a picture moves from the computer to the phone">

### Send to your phone
Scan a code and pass files, links and text both ways. No app, no account. [How](docs/guide/phone.md)

<br clear="both"><br>

<img align="left" width="410" src="docs/readme/pdf.webp" alt="Friday becomes Monday in a PDF, a phone number is redacted, a signature is added">

### Edit a PDF
Change the text itself, sign, fill in forms, redact, merge and lock. Nothing leaves your computer. [How](docs/guide/pdf.md)

<br clear="both"><br>

<img align="left" width="410" src="docs/readme/watch.webp" alt="A price drops from 2,999 to 2,499 rupees and a notification appears">

### Watch a page
A price, a date, one part of a page. Gamblium checks it and tells you when it changes. [How](docs/guide/watch.md)

<br clear="both"><br>

<img align="left" width="410" src="docs/readme/dark.webp" alt="A white page turns dark">

### Dark, even on light-only sites
Switch it on once, and sites without a dark design get one. Any site can stay light. [How](docs/guide/dark.md)

<br clear="both"><br>

<img align="left" width="410" src="docs/readme/agents.webp" alt="An agent opens a page from the command line, then Gamblium asks whether it may use a saved login">

### Built for AI agents
114 commands from any terminal, with no window. Gamblium asks you before an agent uses a saved login, unless you always allow it. [Commands](docs/agent-cli.md)

<br clear="both">

<sub>Loops are from the film: sample pages, some of them illustrated or shortened.</sub>

**Also built in:** [downloads that resume, even behind a login](docs/guide/downloads.md) · [torrents](docs/guide/downloads.md#torrents) · [macros](docs/guide/macros.md) · [floating lyrics](docs/guide/lyrics.md) · [volume per tab](docs/guide/volume.md) · [screenshots and text from pictures](docs/guide/screenshots.md) · [two accounts on one site](docs/guide/accounts.md) · Tor in normal windows · [security testing](docs/pentest.md) · ad blocking, by Brave

## Install

1. Download **Gamblium-Setup** from the [latest release](https://github.com/JuteBags/Gamblium-open-source/releases/latest) and run it. No admin rights needed.
2. Windows may show a warning, because the installer isn't signed yet. Choose **More info**, then **Run anyway**. [How to check the file first](docs/guide/install.md#why-windows-shows-a-warning)
3. Pick your name and your look. Gamblium updates itself from then on.

**Good to know first:** Windows 11, 64-bit. No sync between devices. Your Chrome extensions work. Rewards, wallet, news and usage reports are off.

## More

- [Guide](docs/guide/README.md): one short page per feature
- [Measurements](docs/measurements.md): how we measured, and how to run it yourself
- [How Gamblium works](docs/how-it-works.md): the details, for the curious
- [Command line](docs/agent-cli.md): for AI agents and scripts
- [Build it yourself](docs/building.md)
- [Credits](docs/credits.md): Brave, Chromium and everyone else

Gamblium is independent: not affiliated with or endorsed by Brave Software. "Brave" is a trademark of Brave Software, Inc. Code under [GPL-3.0](LICENSE). Film music: "Startup" by Alex-Productions, CC BY 3.0, shortened.
