#!/bin/bash
# Run only from DEVJENKINS01 as an authorized operator. No source/credential is written on the Nexus host.
set -euo pipefail
set +x
umask 077
base=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
wire="$base/main/src/lib/eigen-admission-wire.mjs"
[[ -r "$wire" ]] || { echo 'Admission verifier source missing' >&2; exit 1; }
if [[ -t 0 ]]; then read -rs -p 'Paste diagnostic admission ticket: ' ticket; echo; else IFS= read -r ticket; fi
[[ ${#ticket} -le 4096 && $ticket =~ ^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$ ]] || { echo 'Invalid ticket' >&2; exit 1; }
# The shared JS module runs in the already isolated Eigen Bun process. No network is added.
code=$(sed -e 's/^export function /function /' -e "s/^import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';/const { createHmac, randomBytes, timingSafeEqual } = require('node:crypto');/" "$wire")
code+=$'\n'
code+=$(cat <<'JS'
const {readFileSync}=require('node:fs');
try {
 const [key,ticket,...rest]=readFileSync(0,'utf8').trimEnd().split('\n');
 if(rest.length)throw new Error('Invalid input');
 const c=verifyAdmission(ticket,key);
 console.log(`PASS | LDAP | ${c.role} | ${c.format.toUpperCase()} | version=${c.version} | purpose=${c.purpose}`);
} catch { console.error('FAIL | Admission signature or claims invalid/expired'); process.exitCode=1; }
JS
)
remote=$(cat <<'REMOTE'
set -euo pipefail
set +x
[[ $(hostname -s | tr '[:upper:]' '[:lower:]') == devnexusrepo01 ]] || { echo 'Unexpected host' >&2; exit 1; }
IFS= read -r ticket
key=$(podman exec di-inventory-v130 node -e 'const s=process.env.APP_SECRET;if(!s||s.length<32)process.exit(1);process.stdout.write(require("node:crypto").createHmac("sha256",s).update("di-eigen-admission-check-v1").digest("hex"));')
trap 'unset key ticket' EXIT
[[ $key =~ ^[a-f0-9]{64}$ ]] || { echo 'Admission key unavailable' >&2; exit 1; }
printf '%s\n%s\n' "$key" "$ticket" | podman exec -i di-workspace-eigen bun -e "$1"
REMOTE
)
# Only source code, not the ticket or key, is in the remote command line. Ticket and derived key use stdin.
printf '%s\n' "$ticket" | ssh -T root@10.230.89.12 "bash -c $(printf '%q' "$remote") -- $(printf '%q' "$code")"
unset ticket
