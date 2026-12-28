#!/bin/bash
set -euo pipefail
set +x
umask 077
[[ $(hostname -s | tr '[:upper:]' '[:lower:]') == devnexusrepo01 ]] || { echo 'Only DEVNEXUSREPO01 is authorized for staging'; exit 1; }
tag=${1:?Image tag required}
[[ $tag =~ ^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$ ]] || exit 1
name=di-workspace-eigen
image=repo.maybank.co.id/docker-infra/di-workspace-eigen:$tag
root=/data/di-workspace-eigen
# SQLite WAL needs local filesystem semantics. Never share this directory over GFS2/NFS.
[[ ! -L $root ]] || { echo 'Refusing symlink data root'; exit 1; }
mountpoint -q /data || { echo "ERROR: /data is not mounted"; exit 1; }
fs=$(findmnt -n -o FSTYPE -T /data)
case "$fs" in xfs|ext4|btrfs) ;; *) echo "Unsupported local data filesystem: $fs"; exit 1;; esac
free=$(df -PB1 /data | awk 'END{print $4}')
((free >= 15*1024*1024*1024)) || { echo 'Need at least 15 GiB free on local /data'; exit 1; }
install -d -m 0700 -o 1000 -g 1000 "$root"
for d in data backups run; do
 [[ ! -L "$root/$d" ]] || { echo 'Refusing symlink'; exit 1; }
 install -d -m 0700 -o 1000 -g 1000 "$root/$d"
 case "$(findmnt -n -o FSTYPE -T "$root/$d")" in xfs|ext4|btrfs) ;; *) echo 'Non-local data mount'; exit 1;; esac
done
if podman container exists "$name"; then
 echo 'Existing Eigen container detected; not replacing automatically. Preserve SQLite data and review upgrade first.'; exit 1
fi
# Derive a separate diagnostic signing key from the running Main App; never print APP_SECRET.
DI_NATIVE_CHECK_KEY=$(podman exec di-inventory-v130 node -e 'const s=process.env.APP_SECRET;if(!s||s.length<32)process.exit(1);process.stdout.write(require("node:crypto").createHmac("sha256",s).update("di-eigen-native-session-check-v1").digest("hex"));')
[[ $DI_NATIVE_CHECK_KEY =~ ^[a-f0-9]{64}$ ]] || { echo 'Native key unavailable' >&2; exit 1; }
export DI_NATIVE_CHECK_KEY
trap 'unset DI_NATIVE_CHECK_KEY' EXIT
# DI Eigen private TLS import transport
# Only 8443 is published, on the Node 01 internal IP; native API 8000 stays loopback-only.
for f in server.crt server.key; do
 [[ -f "$root/tls/$f" && ! -L "$root/tls/$f" ]] || { echo 'Missing TLS material; run 14-prepare-eigen-tls.sh' >&2; exit 1; }
done
[[ $(stat -c '%u:%g:%a' "$root/tls/server.key") == 1000:1000:600 ]] || { echo 'Unsafe TLS key ownership or mode' >&2; exit 1; }
openssl x509 -in "$root/tls/server.crt" -checkend 86400 -noout || exit 1
podman pull "$image"
podman run -d --name "$name" --network bridge --publish 10.230.89.12:3203:8443/tcp --env DI_NATIVE_CHECK_KEY --env DI_IMPORT_GATEWAY=1 --restart=unless-stopped --stop-timeout 90 \
 --memory=4g --cpus=2 --pids-limit=512 --ulimit nofile=65536:65536 \
 --cap-drop=ALL --security-opt=no-new-privileges --read-only --init \
 --tmpfs /tmp:rw,nosuid,nodev,size=512m,mode=1777 \
 -v "$root/run:/run/eigen:Z" -v "$root/tls:/run/di-import-tls:ro,Z" \
 -v "$root/data:/app/data:Z" -v "$root/backups:/app/backups:Z" "$image"
for i in $(seq 1 60); do
 if podman exec "$name" bun -e 'const r=await fetch("http://127.0.0.1:8000/health",{signal:AbortSignal.timeout(2000)});if(!r.ok||await r.text()!=="OK")process.exit(1);const denied=await fetch("http://127.0.0.1:8000/auth/get-session");if(denied.status!==404)process.exit(1);' >/dev/null 2>&1 \
   && [[ $(curl --noproxy '*' --proto '=https' --cacert "$root/tls/server.crt" --max-time 4 -sS -o /dev/null -w '%{http_code}' https://10.230.89.12:3203/health) == 404 ]] \
   && [[ $(curl --noproxy '*' --proto '=https' --cacert "$root/tls/server.crt" --max-time 4 -sS -o /dev/null -w '%{http_code}' -H 'Content-Type: application/octet-stream' --data-binary '' https://10.230.89.12:3203/prepare) == 403 ]]; then
   echo 'Eigen engine ready; private TLS import active; native user API blocked'; exit 0
 fi
 sleep 2
done
podman logs --tail 50 "$name" || true
podman stop --time 90 "$name" || true
echo 'Engine not ready; container stopped for investigation. Data preserved.' >&2
exit 1
