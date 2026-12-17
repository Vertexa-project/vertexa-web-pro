#!/usr/bin/env bash
# Compila o bundle do laboratório. Uso: LAB_OUT=DIR scripts/pdf-browser/build.sh
set -e
cd "$(dirname "$0")/../.."
exec node node_modules/vite/bin/vite.js build -c scripts/pdf-browser/vite.config.mjs
