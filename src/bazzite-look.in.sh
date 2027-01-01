#!/bin/bash
# SPDX-License-Identifier: GPL-3.0-or-later
# Bazzite look and feel for Linux Mint (Cinnamon). Everything needed is packed in this file.
#   bazzite-look          apply it
#   bazzite-look --undo   go back to what you had before
#   bazzite-look --menu   ask which one in a window
# Without the package installed, use ./bazzite-look-for-mint-os.sh in place of bazzite-look.
# The Bazzite wallpaper is the default. Video Wallpaper is included, switched off.
# Changes your user only; no admin password or internet needed.
set -Eeuo pipefail
STATE="$HOME/.local/share/bazzite-look"
VIDEO="$HOME/.local/share/video-wallpaper/video-wallpaper"
SPICES="$HOME/.config/cinnamon/spices"
APPLETS="menu@cinnamon.org grouped-window-list@cinnamon.org calendar@cinnamon.org"
# These belong to this look and are replaced when a newer version is applied.
# Everything else (Breeze icons, pointer, wallpaper) is only added when missing.
OWN=".themes/Bazzite-Vapor .local/share/icons/Bazzite .local/share/icons/hicolor/scalable/apps/bazzite-logo.svg
.local/share/cinnamon/applets/bazzite-launcher@local .local/share/cinnamon/extensions/bazzite-desktop@local"
WM=org.cinnamon.desktop.keybindings.wm
# Every setting this file changes. The earlier value of each is saved and put back by --undo.
KEYS="org.cinnamon.desktop.interface gtk-theme
org.cinnamon.desktop.interface icon-theme
org.cinnamon.desktop.interface cursor-theme
org.cinnamon.desktop.interface font-name
org.gnome.desktop.interface gtk-theme
org.gnome.desktop.interface icon-theme
org.gnome.desktop.interface cursor-theme
org.gnome.desktop.interface font-name
org.cinnamon.desktop.wm.preferences titlebar-font
org.nemo.desktop font
org.cinnamon.theme name
org.cinnamon.desktop.background picture-uri
org.cinnamon panels-height
org.cinnamon panel-zone-icon-sizes
org.cinnamon hotcorner-layout
org.cinnamon favorite-apps
org.cinnamon.muffin tile-maximize
org.cinnamon.desktop.wm.preferences button-layout
org.cinnamon.desktop.wm.preferences mouse-button-modifier
org.cinnamon.desktop.wm.preferences mouse-button-zoom-modifier
$WM switch-to-workspace-down
$WM switch-to-workspace-up
$WM toggle-maximized
$WM minimize
$WM panel-run-dialog
$WM activate-window-menu
org.cinnamon.desktop.keybindings looking-glass-keybinding
org.cinnamon.desktop.keybindings.media-keys screensaver
org.cinnamon.desktop.keybindings.media-keys area-screenshot"

say() { echo "$1"; notify-send "Bazzite look" "$1" 2>/dev/null || true; }
trap 'say "Something went wrong (line $LINENO). Choose undo to go back."' ERR
[ "$(id -u)" != 0 ] || { echo "Run this without sudo."; exit 1; }
gsettings get org.cinnamon.theme name >/dev/null 2>&1 || { echo "This needs Linux Mint with the Cinnamon desktop."; exit 1; }

ask() { gdbus call --session --dest org.Cinnamon --object-path /org/Cinnamon --method "org.Cinnamon.$1" "${@:2}" >/dev/null 2>&1; }

# Cinnamon keeps old themes in memory, so it has to restart. Open windows stay open.
restart() {
  sleep 1
  if [ "${XDG_SESSION_TYPE:-x11}" = wayland ]; then
    say "Log out and back in to finish."; return
  fi
  ask RestartCinnamon false || true
  sleep 3
  for _ in $(seq 20); do ask Eval 1 && return; sleep 0.5; done
  say "Cinnamon did not answer. Press Ctrl+Alt+Esc to restart it, or log out and back in."
}

is_on() {
  [ "$(gsettings get org.cinnamon.theme name)" = "'Bazzite-Vapor'" ] && return
  gsettings get org.cinnamon enabled-applets | grep -q bazzite-launcher@local
}

save() {
  # When Bazzite is already on, keep the saved look and only add settings an older version did not save
  if ! is_on || [ ! -f "$STATE/before/settings" ]; then
    rm -rf "$STATE/before.new"; mkdir -p "$STATE/before.new/spices"; : > "$STATE/before.new/settings"
    for a in $APPLETS; do [ ! -d "$SPICES/$a" ] || cp -r "$SPICES/$a" "$STATE/before.new/spices/"; done
    ! grep -qs '"on": true' "$HOME/.config/video-wallpaper/settings.json" || touch "$STATE/before.new/video-on"
    rm -rf "$STATE/before"; mv "$STATE/before.new" "$STATE/before"
  fi
  while read -r s k; do
    grep -q "^$s $k " "$STATE/before/settings" || printf '%s %s %s\n' "$s" "$k" "$(gsettings get "$s" "$k")" >> "$STATE/before/settings"
  done <<<"$KEYS"
}

# Runs Video Wallpaper from the installed package, or else from the home folder
video() {
  if [ -x /usr/bin/video-wallpaper ]; then /usr/bin/video-wallpaper "$@"; elif [ -x "$VIDEO" ]; then "$VIDEO" "$@"; fi >/dev/null 2>&1 || true
}

# Panel items, favorites and applet options: changes only what belongs to this look,
# so items, pins and favorites added at any time are kept.
configure() {
  /usr/bin/python3 -I - "$1" "$STATE/before" "$SPICES" <<'P'
import glob, json, os, re, shutil, sys
from gi.repository import Gio, GLib
mode, before, spices = sys.argv[1:4]
LAUNCHER, EXTENSION, MENU = "bazzite-launcher@local", "bazzite-desktop@local", "menu@cinnamon.org"
OPTIONS = {
    "grouped-window-list@cinnamon.org": {"group-apps": True, "title-display": 1},
    "calendar@cinnamon.org": {"use-custom-format": True, "custom-format": "%H:%M%n%d/%m/%Y"},
}
FAVORITES = ["firefox.desktop", "steam.desktop", "net.lutris.Lutris.desktop", "cinnamon-settings.desktop",
             "mintinstall.desktop", "org.gnome.Terminal.desktop", "nemo.desktop"]
cin = Gio.Settings.new("org.cinnamon")
note = os.path.join(before, "panel.json")

def load(path):
    with open(path) as f: return json.load(f)
def dump(path, data):
    with open(path, "w") as f: json.dump(data, f, indent=4)
def put(key, value):
    if list(cin.get_strv(key)) != value: cin.set_strv(key, value)
def installed(app):
    try: return bool(Gio.DesktopAppInfo.new(app))
    except TypeError: return False
def add(schema, key, accel, remove=None):
    s = Gio.Settings.new(schema)
    new = [a for a in s.get_strv(key) if a != remove]
    if accel and accel not in new: new.append(accel)
    s.set_strv(key, new)

applets, favorites, extensions = (list(cin.get_strv(k)) for k in ("enabled-applets", "favorite-apps", "enabled-extensions"))

if mode == "apply":
    for uuid, values in OPTIONS.items():
        for path in glob.glob(os.path.join(spices, uuid, "*.json")):
            data = load(path)
            for k, v in values.items():
                if k in data: data[k]["value"] = v
            dump(path, data)

    if not any(LAUNCHER in a for a in applets):
        removed, added = [], False
        menu = next((a for a in applets if a.split(":")[3] == MENU), None)
        if menu:
            zone, order = menu.split(":")[:2], int(menu.split(":")[2])
            removed = [a for a in applets if a.split(":")[:2] == zone and a.split(":")[2] == str(order + 1)
                       and a.split(":")[3] == "separator@cinnamon.org"]
            applets = [a.replace(MENU, LAUNCHER) if a == menu else a for a in applets if a not in removed]
        else:
            added = True
            number = cin.get_int("next-applet-id"); cin.set_int("next-applet-id", number + 1)
            applets.insert(0, f"panel1:left:0:{LAUNCHER}:{number}")
        dump(note, {"removed": removed, "added": added})
        put("enabled-applets", applets)
    if EXTENSION not in extensions: put("enabled-extensions", extensions + [EXTENSION])

    have = [a for a in FAVORITES if installed(a)]
    put("favorite-apps", have + [a for a in favorites if a not in have])

    put("panels-height", [re.sub(r"^1:\d+$", "1:52", p) for p in cin.get_strv("panels-height")])
    sizes = json.loads(cin.get_string("panel-zone-icon-sizes"))
    for panel in sizes:
        if panel.get("panelId") == 1: panel["left"] = 32
    cin.set_string("panel-zone-icon-sizes", json.dumps(sizes))
    corners = list(cin.get_strv("hotcorner-layout"))
    if corners and ":true:" not in corners[0]: corners[0] = "scale:true:150"
    put("hotcorner-layout", corners)

    keys, wm, media = (f"org.cinnamon.desktop.keybindings{x}" for x in ("", ".wm", ".media-keys"))
    add(wm, "switch-to-workspace-down", "<Super>w")
    add(wm, "switch-to-workspace-up", "<Super>g")
    add(wm, "toggle-maximized", "<Super>Page_Up")
    add(wm, "minimize", "<Super>Page_Down")
    add(wm, "activate-window-menu", "<Alt>F3", remove="<Alt>space")
    add(wm, "panel-run-dialog", "<Alt>space")
    add(keys, "looking-glass-keybinding", None, remove="<Super>l")
    add(media, "screensaver", "<Super>l")
    add(media, "area-screenshot", "<Super><Shift>s")
else:
    # Options go back one by one; a file that is gone is copied back whole
    for folder in glob.glob(os.path.join(before, "spices", "*")):
        uuid = os.path.basename(folder); os.makedirs(os.path.join(spices, uuid), exist_ok=True)
        for old in glob.glob(os.path.join(folder, "*.json")):
            now = os.path.join(spices, uuid, os.path.basename(old))
            if uuid not in OPTIONS or not os.path.exists(now): shutil.copy(old, now); continue
            was, data = load(old), load(now)
            for k in OPTIONS[uuid]:
                if k in was and k in data: data[k]["value"] = was[k]["value"]
            dump(now, data)

    saved = load(note) if os.path.exists(note) else {"removed": [], "added": False}
    if saved["added"]: applets = [a for a in applets if LAUNCHER not in a]
    else: applets = [a.replace(LAUNCHER, MENU) for a in applets]
    for item in saved["removed"]:
        if item not in applets:
            at = next((i for i, a in enumerate(applets) if MENU in a), -1)
            applets.insert(at + 1, item)
    put("enabled-applets", applets)
    put("enabled-extensions", [e for e in extensions if e != EXTENSION])
    # Earlier favorites come back, followed by any chosen since
    old = next((l.split(" ", 2)[2] for l in open(os.path.join(before, "settings")) if l.startswith("org.cinnamon favorite-apps ")), None)
    if old:
        old = list(GLib.Variant.parse(GLib.VariantType("as"), old.strip(), None, None))
        put("favorite-apps", old + [a for a in favorites if a not in old and a not in FAVORITES])
Gio.Settings.sync()
P
}

undo() {
  [ -f "$STATE/before/settings" ] || { say "Nothing to undo: no earlier look was saved."; exit 1; }
  configure undo
  while read -r s k v; do
    [ "$k" = favorite-apps ] || gsettings set "$s" "$k" "$v"   # configure already handled favorites
  done < "$STATE/before/settings"
  [ ! -e "$STATE/before/video-on" ] || video start
  restart
  say "Your earlier look is back."
}

apply() {
  n=$(grep -anm1 '^__PAYLOAD__$' "$0" | cut -d: -f1)
  save
  # Keep a small undo file with the saved look, so going back works even if the package is removed
  head -n "$n" "$0" > "$STATE/undo.sh"; chmod +x "$STATE/undo.sh"
  new=$(mktemp -d); tail -n +"$((n + 1))" "$0" | tar -xJ -C "$new"
  for p in $OWN; do rm -rf "${HOME:?}/$p"; done
  cp -rn "$new/home/." "$HOME/" 2>/dev/null || true
  for p in $OWN; do [ -e "$HOME/$p" ] || { echo "Could not unpack $p"; false; }; done
  # Video Wallpaper comes along switched off, so the Bazzite wallpaper is the one you see
  [ -x /usr/bin/video-wallpaper ] || /usr/bin/python3 "$new/video-wallpaper" install >/dev/null 2>&1 || true
  video stop
  rm -rf "$new"
  for s in org.cinnamon.desktop.interface org.gnome.desktop.interface; do
    gsettings set $s gtk-theme Bazzite-Vapor
    gsettings set $s icon-theme Bazzite
    gsettings set $s cursor-theme breeze_cursors
    gsettings set $s font-name 'Noto Sans 10'
  done
  p=org.cinnamon.desktop.wm.preferences
  gsettings set $p titlebar-font 'Noto Sans 10'
  gsettings set $p button-layout 'menu:minimize,maximize,close'
  gsettings set $p mouse-button-modifier '<Super>'
  gsettings set $p mouse-button-zoom-modifier '<Super>'
  gsettings set org.cinnamon.muffin tile-maximize true
  gsettings set org.nemo.desktop font 'Noto Sans 10'
  gsettings set org.cinnamon.theme name Bazzite-Vapor
  gsettings set org.cinnamon.desktop.background picture-uri "file://$HOME/.local/share/backgrounds/bazzite/convergence.png"
  configure apply
  restart
  say "Bazzite look applied. Restart open apps to update their colors."
}

menu() {
  now="Your usual look is on."; ! is_on || now="The Bazzite look is on."
  code=0
  choice=$(zenity --question --title="Bazzite Look" --icon-name=bazzite-look --width=420 \
    --text="$now\n\nThe screen blinks for a few seconds when you switch. Your windows stay open." \
    --ok-label="Apply Bazzite" --cancel-label="Close" --extra-button="Go back to my earlier look" --extra-button="Buy me a coffee" 2>/dev/null) || code=$?
  if [ "$choice" = "Buy me a coffee" ]; then xdg-open https://patreon.com/MST656; elif [ -n "$choice" ]; then undo; elif [ "$code" = 0 ]; then apply; fi
}

mode="${1:-}"
[ "$(basename "$0")" != undo.sh ] || mode=--undo   # the small undo file saved by apply
case "$mode" in
  "") apply ;;
  --undo) undo ;;
  --menu) menu ;;
  *) echo "Use: bazzite-look [--undo | --menu]"; exit 1 ;;
esac
exit 0
__PAYLOAD__
