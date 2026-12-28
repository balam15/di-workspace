#!/usr/bin/env bash
set -euo pipefail
case "${1:-}" in
 app) exec bash "$(dirname "$0")/03-start-service-app.sh" "${2:-1.3.0-rc2-slim}";;
 drawio) exec bash "$(dirname "$0")/02-start-service-drawio.sh" "${2:-1.0.1}";;
 *) echo 'Usage: 06-replace-service.sh app|drawio [tag]' >&2; exit 1;;
esac
