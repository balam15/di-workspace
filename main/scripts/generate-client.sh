#!/bin/sh
set -eu
# Prisma 7.6 CLI checks for Schema Engine even for generate. The JS generator
# does not execute it. Deliberately fail if a command actually needs that engine.
# /bin/false is a fail-closed sentinel, NOT a schema engine or a TLS bypass.
# Only this generate command receives the override. No migrate/db push in CI.
PRISMA_SCHEMA_ENGINE_BINARY=/bin/false \
CHECKPOINT_DISABLE=1 \
PRISMA_HIDE_UPDATE_MESSAGE=1 \
PRISMA_GENERATE_SKIP_AUTOINSTALL=1 \
./node_modules/.bin/prisma generate --schema=prisma/schema.prisma
