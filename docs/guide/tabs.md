# Tab pausing

Tabs you aren't looking at use memory and power. Gamblium pauses them by itself. You don't have to set anything up.

| Hidden for | What happens | When you come back |
|---|---|---|
| 30 seconds | The tab is **paused** (Gamblium says "frozen"). It uses no processor time | It is there at once, as you left it |
| 5 minutes | Most of its memory is given back to Windows | Still there, as you left it |
| 30 minutes | It is put to **sleep** and its memory is freed | It loads again |

When the computer is short of memory, tabs go to sleep sooner, after about a minute. The heaviest and least used go first.

## What is never paused

- the tab you are looking at, and both halves of a split view
- a tab that is playing sound
- a tab or site you told Gamblium to keep awake

## Keep a tab running

Right-click the page and choose **Keep this tab awake**. For a whole site, use **This tab › Always keep … awake**.

For mail and chat there is something in between. Click the Gamblium button, then **This site**, and move the slider **In the
background**. The further right, the more often a hidden tab wakes up to look for new messages. All the way right, it is never
paused.

![The panel for one site, with its background slider](img/site-panel.webp)

## See what uses your memory

Press **Alt+K** and type "memory", or choose **More tools › Tabs and memory** in the menu. You see what each tab uses, and can put heavy ones to sleep.
A tab group can also get its own limit: click **Set** beside it.

![Tabs and memory, with a limit on one tab group](img/tabs.webp)

[All guides](README.md)
