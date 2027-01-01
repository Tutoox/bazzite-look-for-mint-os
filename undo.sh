#!/bin/bash
# Goes back to the look you had before Bazzite
exec "$(dirname "$(readlink -f "$0")")/bazzite-look-for-mint-os.sh" --undo
