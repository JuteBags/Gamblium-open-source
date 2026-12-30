# Install and first start

You need a PC with Windows 11, 64-bit. We haven't tested Windows 10. You don't need admin rights or any other program.

1. Open the [latest release](https://github.com/JuteBags/Gamblium-open-source/releases/latest) and download
   **`Gamblium-Setup-`** followed by the version number.
2. Run the file. Windows may show a blue window, "Windows protected your PC". Read the next part first.
3. Gamblium opens by itself. Type your first name, choose a look, and you are done.

## Why Windows shows a warning

Windows warns about programs that aren't signed with a paid certificate. Gamblium doesn't have one yet.
To go on, click **More info**, then **Run anyway**.

Only do this with a file from the release page above. To check that your file is the real one, each release has a
`SHA256SUMS.txt`. Open PowerShell in your download folder, run the line below, and compare the result:

```
Get-FileHash .\Gamblium-Setup-*.exe
```

## Bring your things over

Open **Settings › Bring your stuff over**. Passwords, bookmarks and history come from your other browser on this computer, through the
browser's own importer.

## Updates

Gamblium looks for a new version when it starts and every 6 hours, and downloads it in the background. When it is ready, you see
**Restart to update**. Click it, then click once more to confirm. All Gamblium windows close, and your tabs come back.

## Remove it

Open Windows **Settings › Apps**, find Gamblium and choose **Uninstall**. Your profile (bookmarks, history, sign-ins) stays on
the computer.

[All guides](README.md)
