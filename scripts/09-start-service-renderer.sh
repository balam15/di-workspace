#!/bin/bash
set -euo pipefail
set +x
umask 077
case "$(hostname -s | tr '[:upper:]' '[:lower:]')" in devnexusrepo01|devnexusrepo02) ;; *) echo 'Unexpected node'; exit 1;; esac
[[ $(findmnt -n -o FSTYPE --mountpoint /data-app) == gfs2 ]] || { echo 'GFS2 not mounted'; exit 1; }
tag=${1:?Image tag required}
[[ $tag =~ ^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$ ]] || exit 1
name=di-workspace-renderer
app=di-inventory-v130
network=di-office-preview
image=repo.maybank.co.id/docker-infra/di-workspace-renderer:$tag
source /data-app/config/di-inventory/credentials.sh
[[ ${APP_SECRET:-} =~ ^[[:xdigit:]]{64,128}$ ]] || { echo 'Invalid APP_SECRET'; exit 1; }
export GOTENBERG_API_BASIC_AUTH_USERNAME=workspace
export GOTENBERG_API_BASIC_AUTH_PASSWORD=$(printf '%s' di-office-renderer-v1 | openssl dgst -sha256 -hmac "$APP_SECRET" -r | awk '{print $1}')
unset APP_SECRET DB_PASSWORD ADMIN_PASSWORD
[[ $GOTENBERG_API_BASIC_AUTH_PASSWORD =~ ^[[:xdigit:]]{64}$ ]] || exit 1
podman pull "$image"
podman network exists "$network" || podman network create --internal --subnet 10.89.0.0/24 "$network"
[[ $(podman network inspect --format '{{.Internal}} {{range .Subnets}}{{.Subnet}}{{end}}' "$network") == 'true 10.89.0.0/24' ]] || { echo 'Internal network 10.89.0.0/24 required'; exit 1; }
# Existing Main App stays running and keeps its original network.
podman inspect "$app" >/dev/null
if ! podman inspect --format '{{json .NetworkSettings.Networks}}' "$app" | grep -Fq "\"$network\""; then
 podman network connect "$network" "$app"
fi
previous="${name}-rollback-$(date +%s)-$$"
had=0
if podman container exists "$name"; then
 podman stop --time 45 "$name" >/dev/null
 podman rename "$name" "$previous" || { podman start "$name" >/dev/null; exit 1; }
 had=1
fi
ready(){
 podman exec "$app" node -e 'const c=require("node:crypto");const p=c.createHmac("sha256",process.env.APP_SECRET).update("di-office-renderer-v1").digest("hex");fetch("http://10.89.0.250:3000/health",{headers:{Authorization:"Basic "+Buffer.from("workspace:"+p).toString("base64")},signal:AbortSignal.timeout(3000)}).then(r=>{if(!r.ok)process.exitCode=1}).catch(()=>{process.exitCode=1})'
}
if podman run -d --name "$name" --network "$network" --ip 10.89.0.250 --restart=unless-stopped \
 --memory=1024m --cpus=1 --pids-limit=256 --cap-drop=ALL --security-opt=no-new-privileges \
 -e GOTENBERG_API_BASIC_AUTH_USERNAME -e GOTENBERG_API_BASIC_AUTH_PASSWORD "$image"; then
 for i in $(seq 1 30); do if ready; then echo "Renderer ready: $name"; exit 0; fi; sleep 2; done
fi
podman logs --tail 30 "$name" 2>/dev/null || true
podman rm -f "$name" >/dev/null 2>&1 || true
if ((had)); then podman rename "$previous" "$name"; podman start "$name" >/dev/null; fi
echo 'Renderer not ready; previous renderer restored if present.' >&2
exit 1
