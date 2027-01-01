# Adds or removes the command, menu entry, login start and right-click entries of Video Wallpaper.
# Used by the packages video-wallpaper-4-mint and bazzite-look-for-mint-os, which can both be installed:
# the alternatives system keeps one of the two copies active and switches over when one is removed.
#   entries.sh add DIR PRIORITY | entries.sh remove DIR
case "$1" in
    add)
        update-alternatives --install /usr/bin/video-wallpaper video-wallpaper "$2/video-wallpaper" "$3" \
            --slave /usr/share/applications/video-wallpaper.desktop video-wallpaper.desktop "$2/video-wallpaper.desktop" \
            --slave /etc/xdg/autostart/video-wallpaper.desktop video-wallpaper.autostart "$2/autostart.desktop" \
            --slave /usr/share/nemo/actions/video-wallpaper-set.nemo_action video-wallpaper-set.nemo_action "$2/set.nemo_action" \
            --slave /usr/share/nemo/actions/video-wallpaper-settings.nemo_action video-wallpaper-settings.nemo_action "$2/settings.nemo_action" ;;
    remove)
        update-alternatives --remove video-wallpaper "$2/video-wallpaper" ;;
esac
