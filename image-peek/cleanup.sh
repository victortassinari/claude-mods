#!/bin/sh
# Deletes saved images older than $2 days (macOS and Linux). Only files image-peek wrote,
# inside yyyy-MM-dd folders; find does not follow links.
root=$1
days=${2:-30}
[ -d "$root" ] && [ "$days" -ge 1 ] || exit 0
find "$root" -mindepth 2 -maxdepth 2 -type f -path '*/[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]/*' \
  \( -name 'Image - Claude (*' -o -name 'Tela - Claude (*' \) -mtime +"$days" -exec rm -f {} +
find "$root" -mindepth 1 -maxdepth 1 -type d -name '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' -empty -exec rmdir {} +
