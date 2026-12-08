#!/bin/sh
# Lance l'application en mode évaluation (base fictive en mémoire) puis la démonstration simulée : sh kit/outils/lancer-captures.sh fr|ar
# Remet electron/mode.json à sa valeur d'origine à la fin.
L=${1:-fr}; R=$(cd "$(dirname "$0")/../.." && pwd); S=${TMPDIR:-/tmp}/jana-captures-$L; rm -rf "$S"; mkdir -p "$S"
cd "$R"; echo '{"mode":"essai"}' > electron/mode.json
JANA_ESSAI_MS=3000000 env -u NODE_OPTIONS xvfb-run -a ./node_modules/.bin/electron --no-sandbox --disable-gpu --user-data-dir="$S/ud" --remote-debugging-port=9402 . >"$S/e.log" 2>&1 &
sleep 9
timeout 330 node kit/outils/captures.cjs "$L" "$R/kit/captures/brut-$L"
pkill -f "remote-debugging-port=9402"; pkill -f xvfb; git checkout -- electron/mode.json
