#!/bin/bash
# Run as root on DEVNEXUSREPO01. Initial deployment only; do not discard existing work.
set -euo pipefail
umask 077
[[ $(id -u) == 0 && $(hostname -s | tr '[:upper:]' '[:lower:]') == devnexusrepo01 ]] || { echo 'Run on DEVNEXUSREPO01 as root'; exit 1; }
tag=${1:?Specify approved ONLYOFFICE Community image tag}; [[ $tag =~ ^[0-9][A-Za-z0-9_.-]{0,80}$ ]] || { echo 'Invalid image tag'; exit 1; }
name=di-workspace-onlyoffice
root=/data/di-workspace-onlyoffice
creds=/data-app/config/di-inventory/credentials.sh
image=repo.maybank.co.id/docker-proxy/onlyoffice/documentserver:$tag
mountpoint -q /data || { echo '/data is not mounted'; exit 1; }
[[ $(df -PB1 /data | awk 'NR==2{print $4}') -ge $((40*1024*1024*1024)) ]] || { echo 'Need at least 40 GiB free on local /data'; exit 1; }
[[ $(awk '/MemAvailable:/{print $2}' /proc/meminfo) -ge $((4*1024*1024)) ]] || { echo 'Need at least 4 GiB available host RAM before allocating 4 GiB to ONLYOFFICE'; exit 1; }
[[ $(podman info --format '{{.Store.GraphRoot}}') == /data/* ]] || { echo 'Podman graphroot must be on /data'; exit 1; }
if podman ps --format '{{.Names}}' | grep -qx di-workspace-eigen; then echo 'Close and save all Eigen sessions, then stop Eigen before deployment'; exit 1; fi
if podman container exists "$name"; then echo 'ONLYOFFICE container already exists; preserve it. Use podman start if it is stopped.'; exit 1; fi
[[ -r "$creds" ]] || { echo 'Missing application credentials'; exit 1; }
# Existing shared APP_SECRET is not rotated or printed. Only a domain-separated HMAC reaches ONLYOFFICE.
source "$creds"
[[ ${#APP_SECRET} -ge 32 ]] || { echo 'Invalid application secret'; exit 1; }
install -d -m 700 "$root" "$root/secrets" "$root/data" "$root/data/certs" "$root/data/custom-fonts" "$root/lib" "$root/postgresql" "$root/log" "$root/rabbitmq" "$root/redis"
APP_SECRET="$APP_SECRET" python3 - <<'PY' > "$root/secrets/jwt.tmp"
import os,hmac,hashlib
print(hmac.new(os.environ['APP_SECRET'].encode(),b'di-workspace-onlyoffice-v1:jwt',hashlib.sha256).hexdigest())
PY
mv "$root/secrets/jwt.tmp" "$root/secrets/jwt"
unset APP_SECRET DB_PASSWORD ADMIN_PASSWORD
certs=$root/data/certs
if [[ ! -s "$certs/tls.crt" && ! -e "$certs/tls.key" ]]; then
 openssl req -x509 -newkey rsa:3072 -sha256 -nodes -days 365 -subj '/CN=10.230.89.12' -addext 'subjectAltName=IP:10.230.89.12' -addext 'keyUsage=digitalSignature,keyEncipherment' -addext 'extendedKeyUsage=serverAuth' -keyout "$certs/tls.key" -out "$certs/tls.crt"
fi
[[ -s "$certs/tls.key" && -s "$certs/tls.crt" ]]
openssl verify -CAfile "$certs/tls.crt" -verify_ip 10.230.89.12 "$certs/tls.crt"
openssl x509 -in "$certs/tls.crt" -checkend 86400 -noout
if [[ ! -s "$certs/dhparam.pem" ]]; then openssl genpkey -genparam -algorithm DH -pkeyopt group:ffdhe2048 -out "$certs/dhparam.pem"; fi
chmod 600 "$certs/tls.key"; chmod 644 "$certs/tls.crt" "$certs/dhparam.pem"
for f in calibri.ttf calibrib.ttf consola.ttf hpsimplifiedhans-regular.ttf; do [[ -s "$root/data/custom-fonts/$f" ]] || { echo "Missing approved font $f"; exit 1; }; done
find "$root/data/custom-fonts" -maxdepth 1 -type f -name '*.ttf' -exec chmod 644 {} +
chmod 755 "$root/data" "$root/data/certs" "$root/data/custom-fonts"
cat > "$root/runtime.env" <<'ENV'
JWT_ENABLED=true
JWT_HEADER=Authorization
JWT_IN_BODY=true
WOPI_ENABLED=false
PLUGINS_ENABLED=false
WELCOME_PAGE_ENABLED=false
EXAMPLE_ENABLED=false
GENERATE_FONTS=true
ALLOW_PRIVATE_IP_ADDRESS=true
ALLOW_META_IP_ADDRESS=false
IP_FILTER_RULES=allow repo.maybank.co.id; deny all
USE_UNAUTHORIZED_STORAGE=false
SSL_CERTIFICATE_PATH=/var/www/onlyoffice/Data/certs/tls.crt
SSL_KEY_PATH=/var/www/onlyoffice/Data/certs/tls.key
SSL_DHPARAM_PATH=/var/www/onlyoffice/Data/certs/dhparam.pem
NGINX_WORKER_PROCESSES=2
NGINX_ACCESS_LOG=false
ENV
printf 'JWT_SECRET=%s\n' "$(cat "$root/secrets/jwt")" >> "$root/runtime.env"
chmod 600 "$root/runtime.env"
# If corporate trust is needed, place the approved CA bundle at data/certs/extra-ca-certs.pem before starting.
podman pull "$image"
image_id=$(podman image inspect --format '{{.Id}}' "$image")
podman image inspect --format 'Using image {{.Id}} digest {{.Digest}}' "$image"
# Rootful official image needs its standard capabilities for its bundled services. No privileged mode or host networking.
podman run -d --name "$name" --restart=unless-stopped --cpus=2 --memory=4g --memory-swap=6g --shm-size=512m \
 --publish 10.230.89.12:3204:443 --env-file "$root/runtime.env" \
 -v "$root/secrets:/run/di-secrets:ro,Z" \
 -v "$root/data:/var/www/onlyoffice/Data:Z" \
 -v "$root/lib:/var/lib/onlyoffice:Z" \
 -v "$root/postgresql:/var/lib/postgresql:Z" \
 -v "$root/log:/var/log/onlyoffice:Z" \
 -v "$root/rabbitmq:/var/lib/rabbitmq:Z" \
 -v "$root/redis:/var/lib/redis:Z" \
 "$image_id"
for ((i=0;i<180;i++)); do
 if [[ $(curl --noproxy '*' --cacert "$certs/tls.crt" -fsS --max-time 5 https://10.230.89.12:3204/healthcheck 2>/dev/null || true) == true ]]; then
  echo 'PASS | ONLYOFFICE engine healthy'; podman ps --filter name="$name"; exit 0
 fi
 if [[ $(podman inspect --format '{{.State.Running}}' "$name") != true ]]; then echo 'ONLYOFFICE stopped during startup; inspect logs'; exit 1; fi
 sleep 5
done
echo 'ONLYOFFICE healthcheck failed; existing container/data retained for diagnosis'; exit 1
