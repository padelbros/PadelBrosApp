#!/bin/bash
# Copies the shared tournament files from the guest page into the app, then runs the tests. Only ever edit them in turnier/.
# (Two separate websites: the app must not load anything from the guest page and vice versa.)
set -e
cd "$(dirname "$0")/.."
mkdir -p app/tour
cp turnier/engine.js turnier/views.js turnier/live.js app/tour/
echo "app/tour/ is up to date with turnier/."
node scripts/test-tournaments.mjs
