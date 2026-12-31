#!/bin/bash
# Run on DEVNEXUSREPO01 only after Main App RC2 is deployed and editors have closed.
set -euo pipefail
[[ $(hostname -s | tr '[:upper:]' '[:lower:]') == devnexusrepo01 ]] || { echo 'Run on DEVNEXUSREPO01'; exit 1; }
root=/data/di-workspace-onlyoffice
name=di-workspace-onlyoffice
podman container exists "$name"
python3 - "$root/data/runtime.json" <<'INNER'
import json, os, sys, shutil, time
from pathlib import Path
p=Path(sys.argv[1]); x=json.loads(p.read_text()) if p.exists() else {}
if p.exists(): shutil.copy2(p,str(p)+'.bak.'+str(int(time.time())))
a=x.setdefault('services',{}).setdefault('CoAuthoring',{}).setdefault('autoAssembly',{})
a.update({'enable':True,'interval':'2m','step':'1m'})
# In-place update preserves ownership and SELinux context for an existing file.
p.write_text(json.dumps(x,indent=2)+'\n'); p.chmod(0o644)
print('PASS | periodic checkpoint configured (2m, 1m check)')
INNER
podman restart --time 90 "$name"
for ((i=0;i<90;i++)); do
 if [[ $(curl --noproxy '*' --cacert "$root/data/certs/tls.crt" -fsS --max-time 5 https://10.230.89.12:3204/healthcheck 2>/dev/null || true) == true ]]; then echo 'PASS | ONLYOFFICE healthy'; exit 0; fi
 sleep 3
done
echo 'Healthcheck failed; inspect logs' >&2; exit 1
