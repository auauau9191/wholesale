#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
# Reuse the real app mark on every target. Only scale and flatten for the platform icon catalog.
icons=Brand.xcassets/AppIcon.appiconset
mkdir -p "$icons"
echo '{"info":{"author":"xcode","version":1}}' > Brand.xcassets/Contents.json
cp ../../public/icons/icon-maskable-512.png "$icons"/source.png
echo '{"images":[' > "$icons/Contents.json"
sips -s format jpeg -s formatOptions best -z 1024 1024 "$icons/source.png" --out "$icons/ios.jpg" >/dev/null
sips -s format png "$icons/ios.jpg" --out "$icons/ios.png" >/dev/null
rm "$icons/ios.jpg" "$icons/source.png"
echo '{"idiom":"universal","platform":"ios","size":"1024x1024","filename":"ios.png"}' >> "$icons/Contents.json"
for size in 16 32 128 256 512; do
  for scale in 1 2; do
    file="$size-$scale.png"
    dim=$((size * scale))
    sips -z "$dim" "$dim" ../../public/icons/icon-512.png --out "$icons/$file" >/dev/null
    printf ',{"idiom":"mac","size":"%sx%s","scale":"%sx","filename":"%s"}\n' "$size" "$size" "$scale" "$file" >> "$icons/Contents.json"
  done
done
echo '],"info":{"author":"xcode","version":1}}' >> "$icons/Contents.json"
host="${LOTWISE_HOST:-wholesale.nurali-rustamov-projects.workers.dev}"
[[ "$host" =~ ^[a-z0-9]+([.-][a-z0-9]+)+$ ]]
printf %s "$host" > host.txt
xcodegen generate
for scheme in Member Desktop; do
  sdk=iphonesimulator
  if [[ "$scheme" = Desktop ]]; then sdk=macosx; fi
  xcodebuild -quiet -project Lotwise.xcodeproj -scheme "$scheme" -sdk "$sdk" -configuration Release -derivedDataPath "build/$scheme" LOTWISE_HOST="$host" CODE_SIGNING_ALLOWED=NO build
done
