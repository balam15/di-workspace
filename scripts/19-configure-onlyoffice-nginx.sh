#!/bin/bash
# Run once from DEVJENKINS01 after deploying engine, before pipeline 04. Shared config, both nodes validated before reload.
set -euo pipefail
umask 077
base=$(cd "$(dirname "$0")/../plugins/onlyoffice/nginx" && pwd)
a=root@10.230.89.12
b=root@10.230.89.13
conf=/data-app/volumes/nginx/conf.d
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
for h in "$a" "$b"; do
 ssh -T "$h" 'findmnt -n -o FSTYPE --mountpoint /data-app | grep -qx gfs2'
done
# Find the running Nginx by its existing nexus configuration, not an assumed container name.
find_nginx(){
 ssh -T "$1" 'for c in $(podman ps --format "{{.Names}}"); do
  if podman exec "$c" test -r /etc/nginx/conf.d/nexus.conf >/dev/null 2>&1 && podman exec "$c" nginx -t >/dev/null 2>&1; then printf "%s\n" "$c"; fi
 done' | awk '/^[A-Za-z0-9][A-Za-z0-9_.-]*$/ {print}'
}
n1=$(find_nginx "$a"); n2=$(find_nginx "$b")
[[ $n1 =~ ^[A-Za-z0-9][A-Za-z0-9_.-]*$ && $n2 =~ ^[A-Za-z0-9][A-Za-z0-9_.-]*$ ]] || { echo 'Cannot identify exactly one existing Nginx per node'; exit 1; }
ssh -T "$a" 'cat /data/di-workspace-onlyoffice/data/certs/tls.crt' | sed -n '/^-----BEGIN CERTIFICATE-----$/,/^-----END CERTIFICATE-----$/p' >"$work/di-office-ca.pem"
openssl x509 -in "$work/di-office-ca.pem" -checkend 86400 -noout
openssl verify -CAfile "$work/di-office-ca.pem" -verify_ip 10.230.89.12 "$work/di-office-ca.pem"
stamp=$(date +%Y%m%d-%H%M%S)-$$
remote=/data-app/config/di-inventory/nginx-office-$stamp
ssh "$a" "install -d -m 700 '$remote' '$remote/stage' '$remote/backup'"
scp "$base/di-office-location.inc" "$base/di-office-websocket.conf" "$work/di-office-ca.pem" "$a:$remote/stage/"
ssh -T "$a" bash -s -- "$conf" "$remote" <<'REMOTE'
set -euo pipefail
conf=$1; remote=$2
files=(nexus.conf di-office-location.inc di-office-websocket.conf di-office-ca.pem)
[[ -f "$conf/nexus.conf" && ! -L "$conf/nexus.conf" ]]
python3 - "$conf/nexus.conf" "$remote/stage/nexus.conf" <<'PY2'
import re,sys,pathlib
p,q=map(pathlib.Path,sys.argv[1:]);s=p.read_text()
new='include /etc/nginx/conf.d/di-office-location.inc;'
if s.count(new)>1: raise SystemExit('Duplicate ONLYOFFICE include')
if new not in s:
 a=r'(?m)^([ \t]*)include[ \t]+/etc/nginx/conf.d/di-editor-location\.inc;[ \t]*$'
 s,n=re.subn(a,lambda m:m.group(0)+'\n'+m.group(1)+new,s)
 if n!=1: raise SystemExit('Expected one existing DI Editor include; no config changed')
q.write_text(s)
PY2
for f in "${files[@]}"; do
 [[ ! -L "$conf/$f" ]]
 if [[ -e "$conf/$f" ]]; then cp -a "$conf/$f" "$remote/backup/$f"; fi
done
rollback(){ for f in "${files[@]}"; do if [[ -f "$remote/backup/$f" ]]; then cp -a "$remote/backup/$f" "$conf/$f"; else rm -f "$conf/$f"; fi; done; }
trap rollback ERR
for f in "${files[@]}"; do install -m 644 "$remote/stage/$f" "$conf/$f"; done
trap - ERR
REMOTE
restore(){
 ssh -T "$a" bash -s -- "$conf" "$remote" <<'REMOTE'
set -e
for f in nexus.conf di-office-location.inc di-office-websocket.conf di-office-ca.pem; do
 if [[ -f "$2/backup/$f" ]]; then cp -a "$2/backup/$f" "$1/$f"; else rm -f "$1/$f"; fi
done
REMOTE
}
if ! ssh "$a" "podman exec '$n1' nginx -t" || ! ssh "$b" "podman exec '$n2' nginx -t"; then
 restore; echo 'Nginx config rejected; previous shared config restored'; exit 1
fi
if ! ssh "$a" "podman exec '$n1' nginx -s reload" || ! ssh "$b" "podman exec '$n2' nginx -s reload"; then
 restore
 ssh "$a" "podman exec '$n1' nginx -s reload" || true
 ssh "$b" "podman exec '$n2' nginx -s reload" || true
 echo 'Reload failed; previous config restored, check both nodes'; exit 1
fi
echo "ONLYOFFICE Nginx config installed on both nodes; backup: $remote/backup"
