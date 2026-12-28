#!/bin/bash
set -euo pipefail
set +x
umask 077
tmp=$(mktemp)
trap 'rm -f -- "$tmp"' EXIT
python3 - > "$tmp" <<'PY'
import pathlib,json,re
s=pathlib.Path('03-di-applications/apps/di-workspace/main/src/lib/eigen-transport-ca.ts').read_text()
m=re.search(r'export const EIGEN_TRANSPORT_CA = (".*");',s)
if not m:raise SystemExit('Generate public certificate module first')
pem=json.loads(m.group(1));assert 'BEGIN CERTIFICATE' in pem and 'PRIVATE KEY' not in pem
print(pem,end='')
PY
nodecode=$(cat <<'JS'
const fs=require("node:fs"),https=require("node:https");const ca=fs.readFileSync(0,"utf8");
function check(path,method,want){return new Promise((resolve,reject)=>{const headers=method==="POST"?{"Content-Type":"application/octet-stream","Content-Length":0}:{};const r=https.request({hostname:"10.230.89.12",port:3203,path,method,ca,rejectUnauthorized:true,minVersion:"TLSv1.2",agent:false,headers},res=>{res.resume();res.on("end",()=>{if(res.statusCode!==want)reject(Error(`Unexpected HTTP ${res.statusCode} for ${path}`));else{console.log(`${method} ${path}: ${res.statusCode} PASS`);resolve();}});});r.setTimeout(5000,()=>r.destroy(Error("Timeout")));r.on("error",reject);r.end();});}
(async()=>{await check("/health","GET",404);await check("/auth/get-session","GET",404);await check("/prepare","POST",403);})().catch(e=>{console.error(e.message);process.exitCode=1;});
JS
)
# printf %q uses Bash-compatible quoting on the RHEL SSH targets.
for host in 10.230.89.12 10.230.89.13; do
 echo "=== Main App on $host ==="
 ssh -T root@"$host" "podman exec -i di-inventory-v130 node -e $(printf '%q' "$nodecode")" < "$tmp"
done
echo 'PASS | Both Main App containers reach pinned private TLS transport; native API and unsigned requests denied'
