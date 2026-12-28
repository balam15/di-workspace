#!/bin/bash
set -euo pipefail
set +x
umask 077
if [[ $# != 2 ]]; then echo 'Usage: 13-import-eigen-office.sh <private-import-bundle.bin> <new-export.docx|xlsx|pptx>' >&2; exit 2; fi
bundle=$1
output=$2
[[ -f $bundle && ! -L $bundle && -r $bundle ]] || { echo 'Bundle unavailable' >&2; exit 1; }
[[ ! -e $output && ! -L $output ]] || { echo 'Output already exists; choose another name' >&2; exit 1; }
case "$output" in *.docx|*.xlsx|*.pptx) ;; *) echo 'Office extension required' >&2; exit 1;; esac
size=$(stat -c %s -- "$bundle")
((size>0 && size<=10489857)) || { echo 'Bundle too large or empty' >&2; exit 1; }
chmod 600 -- "$bundle"
tmp=$(mktemp -- "$(dirname -- "$output")/.eigen-export.XXXXXXXX")
trap 'rm -f -- "$tmp"' EXIT
remote=$(cat <<'REMOTE'
set -euo pipefail
set +x
[[ $(hostname -s | tr '[:upper:]' '[:lower:]') == devnexusrepo01 ]] || exit 1
podman exec -i di-workspace-eigen bun -e '
const all=Buffer.from(await Bun.stdin.arrayBuffer());
const end=all.indexOf(10);
if(all.length>10489857||end<1||end>4096||all.length<=end+1)throw Error("Invalid bundle");
const proof=all.subarray(0,end).toString("ascii");
if(!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/.test(proof))throw Error("Invalid proof encoding");
const r=await fetch("http://eigen/di-office/import",{unix:"/run/eigen/control.sock",method:"POST",headers:{"Content-Type":"application/octet-stream","x-di-import-proof":proof},body:all.subarray(end+1)});
if(!r.ok){console.error("FAIL | Office control HTTP "+r.status+" | "+(await r.text()).slice(0,200));process.exit(1)}
const bytes=Buffer.from(await r.arrayBuffer());
const sha=new Bun.CryptoHasher("sha256").update(bytes).digest("hex");
const fmt=r.headers.get("x-di-format"), version=r.headers.get("x-di-version"), status=r.headers.get("x-di-working-copy");
if(!["docx","xlsx","pptx"].includes(fmt)||!/^\d+$/.test(version||"")||!["created","existing"].includes(status)||!bytes.length||bytes.length>41943040||sha!==r.headers.get("x-di-export-sha256"))throw Error("Unexpected or corrupt export");
console.error(`PASS | Native ${fmt.toUpperCase()} | version=${version} | working-copy=${status} | export-bytes=${bytes.length}`);
for(const name of ["import","export"]){const warning=r.headers.get(`x-di-${name}-warning`);if(warning)console.error(`${name} warning: ${decodeURIComponent(warning).replace(/[\x00-\x1f\x7f]/g," ")}`)}
process.stdout.write(bytes);
'
REMOTE
)
ssh -T root@10.230.89.12 "bash -c $(printf '%q' "$remote")" < "$bundle" > "$tmp"
python3 - "$tmp" "${output##*.}" <<'PY'
import sys,zipfile
p,fmt=sys.argv[1:]; required={'docx':'word/document.xml','xlsx':'xl/workbook.xml','pptx':'ppt/presentation.xml'}[fmt]
with zipfile.ZipFile(p) as z:
    infos=z.infolist()
    if len(infos)>10000 or sum(i.file_size for i in infos)>512*1024*1024: raise SystemExit('Export exceeds validation limits')
    if required not in z.namelist() or '[Content_Types].xml' not in z.namelist() or z.testzip() is not None: raise SystemExit('Invalid export archive or extension')
print('PASS | Export OOXML ZIP integrity')
PY
# Atomic no-clobber publication, including concurrent callers.
ln -- "$tmp" "$output"
echo "Saved private export: $output"
