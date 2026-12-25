#!/bin/sh
# Doppelklick auf dem Mac: baut dist/ET-3400.app (braucht Xcode) und startet sie.
cd "$(dirname "$0")" || exit 1
mkdir -p dist
app=dist/ET-3400.app
log=dist/build.log
(
    set -e
    rm -rf "$app"
    mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
    cp mac/Info.plist "$app/Contents/Info.plist"
    cp -R src "$app/Contents/Resources/web"

    xcrun swiftc -O -swift-version 5 mac/main.swift -o "$app/Contents/MacOS/ET-3400"

    # App-Symbol aus dem Projektbild; ohne Symbol laeuft die App auch.
    icons=dist/AppIcon.iconset
    rm -rf "$icons" && mkdir -p "$icons"
    sips -s format png -Z 1024 ET-3400.png --out dist/icon.png >/dev/null &&
    sips -p 1024 1024 dist/icon.png >/dev/null &&
    for s in 16 32 128 256 512; do
        sips -z $s $s dist/icon.png --out "$icons/icon_${s}x${s}.png" >/dev/null
        sips -z $((s * 2)) $((s * 2)) dist/icon.png --out "$icons/icon_${s}x${s}@2x.png" >/dev/null
    done &&
    iconutil -c icns "$icons" -o "$app/Contents/Resources/AppIcon.icns" ||
        echo "Hinweis: App-Symbol konnte nicht erzeugt werden."

    codesign --force --sign - "$app"
    echo "BUILD OK"
) > "$log" 2>&1
cat "$log"
if grep -q "BUILD OK" "$log"; then
    # Symbol auf dem Schreibtisch; eine vorhandene Datei bleibt unangetastet.
    link="$HOME/Desktop/ET-3400.app"
    if [ -L "$link" ] || [ ! -e "$link" ]; then
        ln -sfn "$PWD/$app" "$link" || echo "Hinweis: Symbol auf dem Schreibtisch nicht angelegt."
    fi
    open "$app"
else
    echo "Der Bau ist fehlgeschlagen, Einzelheiten in $log"
    exit 1
fi
