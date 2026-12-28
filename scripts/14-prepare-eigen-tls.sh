#!/bin/bash
# Run on DEVJENKINS01, in the repository root. Only the public certificate enters Git.
set -euo pipefail
set +x
umask 077
[[ -f 03-di-applications/apps/di-workspace/main/src/lib/eigen-transport-ca.ts ]] || { echo 'Apply source patch first'; exit 1; }
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
ssh -T root@10.230.89.12 'bash -s' > "$tmp/remote.txt" <<'REMOTE'
set -euo pipefail
set +x
umask 077
[[ $(hostname -s | tr '[:upper:]' '[:lower:]') == devnexusrepo01 ]] || exit 1
mountpoint -q /data
root=/data/di-workspace-eigen/tls
[[ ! -L $root ]] || exit 1
install -d -m 0700 -o 1000 -g 1000 "$root"
if [[ ! -e "$root/server.key" && ! -e "$root/server.crt" ]]; then
 tmp=$(mktemp -d "$root/.generate.XXXXXX")
 trap 'rm -rf -- "$tmp"' EXIT
 openssl req -x509 -newkey rsa:3072 -nodes -sha256 -days 365 \
  -subj '/CN=10.230.89.12' -addext 'subjectAltName=IP:10.230.89.12' \
  -addext 'basicConstraints=critical,CA:FALSE' -addext 'keyUsage=critical,digitalSignature,keyEncipherment' \
  -addext 'extendedKeyUsage=serverAuth' -keyout "$tmp/server.key" -out "$tmp/server.crt" 2>/dev/null
 install -m 0600 -o 1000 -g 1000 "$tmp/server.key" "$root/server.key"
 install -m 0644 -o 1000 -g 1000 "$tmp/server.crt" "$root/server.crt"
fi
for f in server.crt server.key; do [[ -f "$root/$f" && ! -L "$root/$f" ]] || exit 1; done
[[ $(stat -c '%u:%g:%a' "$root/server.key") == 1000:1000:600 ]] || exit 1
openssl x509 -in "$root/server.crt" -checkend 86400 -noout >&2
openssl verify -trusted "$root/server.crt" -partial_chain -verify_ip 10.230.89.12 "$root/server.crt" >&2
[[ $(openssl x509 -in "$root/server.crt" -pubkey -noout | sha256sum) == $(openssl pkey -in "$root/server.key" -pubout | sha256sum) ]] || exit 1
cat "$root/server.crt"
REMOTE
awk '/^-----BEGIN CERTIFICATE-----$/{p=1} p{print} /^-----END CERTIFICATE-----$/{p=0}' "$tmp/remote.txt" > "$tmp/server.crt"
[[ $(grep -c '^-----BEGIN CERTIFICATE-----$' "$tmp/server.crt") == 1 ]] || exit 1
openssl verify -trusted "$tmp/server.crt" -partial_chain -verify_ip 10.230.89.12 "$tmp/server.crt"
openssl x509 -in "$tmp/server.crt" -noout -fingerprint -sha256
python3 - "$tmp/server.crt" <<'PYCODE'
import json,sys,pathlib
pem=pathlib.Path(sys.argv[1]).read_text()
assert 'PRIVATE KEY' not in pem
p=pathlib.Path('03-di-applications/apps/di-workspace/main/src/lib/eigen-transport-ca.ts')
p.write_text('// Public TLS trust anchor for private Eigen gateway. Never commit private keys.\nexport const EIGEN_TRANSPORT_CA = '+json.dumps(pem)+';\n')
PYCODE
echo 'Public TLS certificate configured; private key remains on Node 01.'
