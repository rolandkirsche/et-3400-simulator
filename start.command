#!/bin/sh
# Doppelklick auf dem Mac: holt den neuesten Stand und startet den Simulator.
cd "$(dirname "$0")" || exit 1
git pull --ff-only
(sleep 1; open http://localhost:8000) &
echo "Zum Beenden dieses Fenster schliessen."
exec python3 -I -m http.server 8000 --bind 127.0.0.1 --directory src
