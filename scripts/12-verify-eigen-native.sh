#!/bin/bash
set -euo pipefail
set +x
umask 077
mode=${1:-check}
case "$mode" in bootstrap|check) ;; *) echo 'Usage: 12-verify-eigen-native.sh [bootstrap|check]' >&2; exit 2;; esac
if [[ $mode == check ]]; then
 if [[ -t 0 ]]; then read -rs -p 'Paste fresh native diagnostic ticket: ' ticket; echo; else IFS= read -r ticket; fi
 [[ ${#ticket} -le 4096 && $ticket =~ ^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$ ]] || { echo 'Invalid ticket' >&2; exit 1; }
else ticket=''; fi
remote=$(cat <<'REMOTE'
set -euo pipefail
set +x
[[ $(hostname -s | tr '[:upper:]' '[:lower:]') == devnexusrepo01 ]] || exit 1
mode=$1
IFS= read -r ticket
trap 'unset ticket' EXIT
printf '%s\n%s\n' "$ticket" "$mode" | podman exec -i di-workspace-eigen bun -e '
 const [ticket,mode]= (await Bun.stdin.text()).split("\n");
 const r=await fetch("http://eigen/di-native/"+mode,{unix:"/run/eigen/control.sock",method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(mode==="check"?{ticket}:{})});
 if(!r.ok){console.error("FAIL | native control HTTP "+r.status+" | "+(await r.text()).slice(0,250));process.exit(1)}
 const o=await r.json();
 if(mode==="bootstrap" && ["initialized","already-initialized"].includes(o.status)){console.log("PASS | organization | "+o.status);process.exit(0)}
 if(o.status!=="pass"||o.session!=="verified-and-revoked"||o.nativeRole!=="member"){console.error("FAIL | unexpected result");process.exit(1)}
 console.log(`PASS | LDAP | ${o.role} | ${o.format.toUpperCase()} | version=${o.version} | native=${o.nativeRole} | identity=${o.identity} | ${o.session}`);
 '
REMOTE
)
printf '%s\n' "$ticket" | ssh -T root@10.230.89.12 "bash -c $(printf '%q' "$remote") -- $(printf '%q' "$mode")"
unset ticket
