# Bazzite look and feel for Linux Mint

Makes the Linux Mint Cinnamon desktop look and behave like
[Bazzite](https://bazzite.gg) (KDE Plasma desktop): launcher, floating panel, window
style, icons, pointer, wallpaper and shortcuts.

![Linux Mint with the Bazzite look](preview.png)

It does not install KDE or Bazzite's gaming tools. Cinnamon is still running
underneath, and you can go back to your earlier look at any time.

This is a fan project. It is not made or endorsed by Bazzite, KDE, Valve or Linux Mint.

[![Buy me a coffee](.github/buy-me-a-coffee.svg)](https://patreon.com/MST656)

## Install

You need Linux Mint with the Cinnamon desktop. It was made and tested on Mint 22.3.
Everything it needs comes with Mint.

1. Download the `.deb` file from the [latest release](../../releases/latest).
2. Double-click it and choose **Install**.

Or in a terminal, in the folder where you saved it:

```bash
sudo apt install ./bazzite-look-for-mint-os_2.4_all.deb
```

Installing does not change your desktop yet. If you have the older package
`bazzite-look`, this one replaces it.

## Turn it on or off

Open **Bazzite Look** from the menu and choose **Apply Bazzite** or **Go back to
my earlier look**.

Or use a terminal. **Do not use `sudo` for these.**

```bash
bazzite-look
```

```bash
bazzite-look --undo
```

Both restart Cinnamon, so the screen blinks for a few seconds. Your windows stay
open. Restart open apps to update their colors.

Each person who uses the computer turns it on for themselves.

## Wallpaper

The Bazzite wallpaper is the default.

**Video Wallpaper** is included but switched off. It plays an `.mp4` or other video
behind your desktop icons. To use it, right-click a video and choose **Set as Video
Wallpaper**, or open **Video Wallpaper** from the menu. Turn it off there to see the
Bazzite wallpaper again. Applying the Bazzite look also turns it off.

It is available on its own as [video-wallpaper-4-mint](../../../video-wallpaper-4-mint). You can install both.

## What changes

**Launcher.** A KDE-style menu with favorites, categories, All Applications, a
Places tab, and Sleep, Restart, Shut Down and Session buttons. Just type to
search. Right-click an app to add it to favorites or pin it to the panel. The pin
at the top right keeps the launcher open.

**Panel.** It floats above the screen edge, and fills the edge while a window is
maximized. Open apps have a line on top.

**Windows.** Slim title bars with the app icon on the left. Click the icon for the
window menu.

**Behavior.**

| Do this | To get this |
|---|---|
| `Super` | Open or close the launcher |
| `Super` + drag | Move a window from anywhere inside it (was `Alt` + drag) |
| `Super` + right-drag | Resize a window |
| Drag a window to the top edge | Maximize |
| `Super+Page Up` | Maximize or restore |
| `Super+Page Down` | Minimize |
| `Super+W`, or pointer in the top left corner | Overview of open windows |
| `Super+G` | All workspaces |
| `Super+L` | Lock the screen |
| `Super+Shift+S` | Screenshot of an area |
| `Alt+Space` | Run a command |
| `Alt+F3` | Window menu (was `Alt+Space`) |

Mint's other shortcuts still work.

**To turn off the top left corner**, open **System Settings > Hot Corners**.

**To change the launcher's size or key**, right-click the Bazzite logo on the panel
and choose **Configure**.

## Use it without installing

Download `bazzite-look-for-mint-os.sh` from the [latest release](../../releases/latest). In the
folder where you saved it, run:

```bash
bash bazzite-look-for-mint-os.sh
```

To go back:

```bash
bash bazzite-look-for-mint-os.sh --undo
```

## Fix problems

**The panel or launcher looks wrong**: press `Ctrl+Alt+Esc` to restart Cinnamon.
Your windows stay open.

**The Bazzite wallpaper does not show**: a video wallpaper is covering it. Turn it
off in **Video Wallpaper**, or close Hidamari if you use that.

## Remove it completely

First go back to what you had before, and turn the video wallpaper off:

```bash
bazzite-look --undo
```

```bash
video-wallpaper uninstall
```

Then remove the package:

```bash
sudo apt remove bazzite-look-for-mint-os
```

If you removed the package first, you can still go back with this:

```bash
~/.local/share/bazzite-look/undo.sh
```

To free the space as well, delete the copied files. This cannot be undone. Skip this
step if you installed the Breeze icons or pointer in your home folder yourself,
because it deletes those too.

```bash
rm -rf ~/.themes/Bazzite-Vapor ~/.icons/breeze_cursors ~/.local/share/icons/Bazzite ~/.local/share/icons/breeze ~/.local/share/icons/breeze-dark ~/.local/share/icons/hicolor/scalable/apps/bazzite-logo.svg ~/.local/share/backgrounds/bazzite ~/.local/share/cinnamon/applets/bazzite-launcher@local ~/.local/share/cinnamon/extensions/bazzite-desktop@local
```

Last, delete the saved copy of your earlier look:

```bash
rm -rf ~/.local/share/bazzite-look
```

## Build it yourself

```bash
./build.sh
```

This makes `bazzite-look-for-mint-os.sh` and the `.deb` file. `src/video-wallpaper` is a copy of
`src` from [video-wallpaper-4-mint](../../../video-wallpaper-4-mint).

## Support

This is free for everyone. If you like it, you can
[buy me a coffee on Patreon](https://patreon.com/MST656). It goes to
the maker of this package, not to Bazzite, KDE, Valve or Linux Mint.

## License and credits

Copyright 2027 Tutoox.

The scripts, launcher, panel extension and video wallpaper are GPL-3.0 or later. See
[LICENSE](LICENSE). The other parts keep their own licenses, listed in
[packaging/copyright](packaging/copyright):

- Wallpaper and logo: [Bazzite](https://github.com/ublue-os/bazzite), Apache-2.0.
  Logo by amelia.svg.
- Icons, pointer and window style: KDE Breeze
  ([icons](https://github.com/KDE/breeze-icons), [pointer](https://github.com/KDE/breeze),
  [window style](https://github.com/KDE/breeze-gtk)), LGPL, GPL and BSD
- Panel and menu style: based on Linux Mint's
  [Mint-Y](https://github.com/linuxmint/mint-themes), GPL-3.0
- Colors: follow Valve's Vapor theme for SteamOS
