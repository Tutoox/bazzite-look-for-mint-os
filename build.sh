#!/bin/bash
# Builds the single-file script and the installation package. Needs only what every Mint has.
#   ./build.sh            makes bazzite-look.sh and bazzite-look_VERSION_all.deb in this folder
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")"
NAME=bazzite-look
VERSION=$(sed -n '1s/.*(\(.*\)).*/\1/p' packaging/changelog)
MAINTAINER=$(cat packaging/maintainer)
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT

# 1. Everything that goes into the home folder, packed at the end of the script
home=$tmp/files/home; data=$home/.local/share
mkdir -p "$home/.themes" "$data"/cinnamon/{applets,extensions} "$data/icons/hicolor/scalable/apps" "$data/backgrounds/bazzite"
tar -xJf vendor/breeze.tar.xz -C "$home"
cp -r src/theme/Bazzite-Vapor "$home/.themes/"
cp -r src/launcher/bazzite-launcher@local "$data/cinnamon/applets/"
cp -r src/panel/bazzite-desktop@local "$data/cinnamon/extensions/"
cp -r src/icons/Bazzite "$data/icons/"
cp src/bazzite-logo.svg "$data/icons/hicolor/scalable/apps/"
cp src/wallpaper/*.png "$data/backgrounds/bazzite/"
cp src/video-wallpaper/video-wallpaper "$tmp/files/"
find "$tmp/files" -type d -exec chmod 755 {} +; find "$tmp/files" -type f -exec chmod 644 {} +
tar -C "$tmp/files" --sort=name --owner=0 --group=0 --mtime='2027-01-01 UTC' -cf - home video-wallpaper | xz -T2 -6 > "$tmp/payload"
cat src/bazzite-look.in.sh "$tmp/payload" > "$tmp/script"
install -m755 "$tmp/script" bazzite-look.sh

# 2. The package
root=$tmp/root; share=$root/usr/share/$NAME; doc=$root/usr/share/doc/$NAME
mkdir -p "$share/video-wallpaper" "$doc" "$root/usr/bin" "$root/usr/share/applications" "$root/usr/share/icons/hicolor/scalable/apps" "$root/DEBIAN"
install -m755 "$tmp/script" "$share/bazzite-look"
ln -s ../share/bazzite-look/bazzite-look "$root/usr/bin/bazzite-look"
install -m644 src/video-wallpaper/* "$share/video-wallpaper/"; chmod 755 "$share/video-wallpaper/video-wallpaper"
install -m644 packaging/bazzite-look.desktop "$root/usr/share/applications/"
install -m644 src/bazzite-logo.svg "$root/usr/share/icons/hicolor/scalable/apps/bazzite-look.svg"
install -m644 README.md packaging/copyright "$doc/"
sed "s/@MAINTAINER@/$MAINTAINER/" packaging/changelog | gzip -9n > "$doc/changelog.gz"
sed "s/@VERSION@/$VERSION/; s/@MAINTAINER@/$MAINTAINER/; s/@SIZE@/$(du -sk "$root/usr" | cut -f1)/" packaging/control > "$root/DEBIAN/control"
for f in preinst postinst prerm postrm; do install -m755 packaging/$f "$root/DEBIAN/"; done
find "$root" -type d -exec chmod 755 {} +; chmod 644 "$doc"/* "$root/DEBIAN/control"
(cd "$root"; find usr -type f -exec md5sum {} + | sort -k2 > DEBIAN/md5sums; chmod 644 DEBIAN/md5sums)
dpkg-deb --root-owner-group -Znone --build "$root" "${NAME}_${VERSION}_all.deb"
