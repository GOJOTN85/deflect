#!/usr/bin/env bash
# Rasterises artwork/icon.svg into every Android launcher density.
# Needs chromium (for the SVG filters) + ImageMagick.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SVG="$ROOT/artwork/icon.svg"
MASTER="$ROOT/artwork/icon-1024.png"
RES="$ROOT/android/res"

MAGICK="magick"
command -v magick > /dev/null 2>&1 || MAGICK="convert"
if ! command -v "$MAGICK" > /dev/null 2>&1; then
  echo "  ImageMagick not installed — keeping the committed launcher icons"
  exit 0
fi

CHROME=""
for c in chromium chromium-browser google-chrome; do
  if command -v "$c" > /dev/null 2>&1; then CHROME="$c"; break; fi
done

if [ ! -f "$MASTER" ] || [ "$SVG" -nt "$MASTER" ]; then
  if [ -z "$CHROME" ]; then
    echo "  no Chromium to rasterise the SVG — keeping the committed launcher icons"
    exit 0
  fi
  echo "  rasterising $SVG"
  TMPDIR_CH="$(mktemp -d)"
  "$CHROME" --headless=new --no-sandbox --disable-gpu --hide-scrollbars \
    --user-data-dir="$TMPDIR_CH" --force-device-scale-factor=1 \
    --default-background-color=00000000 --window-size=1024,1024 \
    --screenshot="$MASTER" "file://$SVG" > /dev/null 2>&1
  rm -rf "$TMPDIR_CH"
fi

[ -f "$MASTER" ] || { echo "✗ could not rasterise the icon"; exit 1; }

# mdpi … xxxhdpi
for pair in "mdpi:48" "hdpi:72" "xhdpi:96" "xxhdpi:144" "xxxhdpi:192"; do
  dir="${pair%%:*}"
  size="${pair##*:}"
  out="$RES/mipmap-$dir"
  mkdir -p "$out"

  "$MAGICK" "$MASTER" -filter Lanczos -resize "${size}x${size}" \
    -strip -define png:color-type=6 "$out/ic_launcher.png"

  # circular variant for launchers that ask for a round icon
  mask="$(mktemp --suffix=.png)"
  "$MAGICK" -size "${size}x${size}" xc:none -fill white \
    -draw "circle $((size / 2)),$((size / 2)) $((size / 2)),0" "$mask"
  "$MAGICK" "$out/ic_launcher.png" "$mask" -alpha off \
    -compose CopyOpacity -composite -strip "$out/ic_launcher_round.png"
  rm -f "$mask"
done

# store / readme art
"$MAGICK" "$MASTER" -filter Lanczos -resize 512x512 -strip "$ROOT/artwork/icon-512.png"
"$MAGICK" "$MASTER" -filter Lanczos -resize 180x180 -strip "$ROOT/public/apple-touch-icon.png"

echo "  icons written to android/res/mipmap-*"
