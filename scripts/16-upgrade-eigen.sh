#!/bin/bash
set -euo pipefail
set +x
umask 077
[[ $(hostname -s | tr '[:upper:]' '[:lower:]') == devnexusrepo01 ]]
mountpoint -q /data
root=/data/di-workspace-eigen
name=di-workspace-eigen
tag=${1:?Image tag required}
[[ $tag =~ ^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$ ]]
[[ -d "$root" && ! -L "$root" ]]
case "$(findmnt -n -o FSTYPE -T "$root")" in xfs|ext4|btrfs) ;; *) exit 1;; esac
exec 9>"$root/.upgrade.lock"
flock -n 9 || { echo 'Another Eigen upgrade is running'; exit 1; }

podman() { command podman "$@" 9>&-; }
scriptdir=$(cd "$(dirname "$0")" && pwd)
podman pull "repo.maybank.co.id/docker-infra/di-workspace-eigen:$tag"
if ! podman container exists "$name"; then
  bash "$scriptdir/10-start-service-eigen.sh" "$tag" 9>&-
  exit
fi
stamp=$(date +%Y%m%d-%H%M%S)-$$
old="$name-pre-$stamp"
backup="/data/eigen-pre-office-$stamp.tar.gz"
was_running=$(podman inspect --format '{{.State.Running}}' "$name")
# Prevent two writers; take a clean, stopped backup of the complete persistent tree.
if [[ $was_running == true ]]; then podman stop --time 90 "$name"; fi
if ! tar -czf "$backup" -C "$root" data backups || ! gzip -t "$backup"; then
  [[ $was_running != true ]] || podman start "$name"
  echo 'Backup failed; previous container retained' >&2; exit 1
fi
if ! podman rename "$name" "$old"; then
  [[ $was_running != true ]] || podman start "$name"
  exit 1
fi
if bash "$scriptdir/10-start-service-eigen.sh" "$tag" 9>&-; then
  # Keep stopped container and archive for explicit recovery. Never restore over newer edits.
  echo "Backup: $backup; previous stopped container: $old"
else
  if podman container exists "$name"; then
    podman logs --tail 80 "$name" || true
    podman stop --time 90 "$name" || true
    podman rm "$name" || { echo 'Failed replacement still exists; manual recovery required'; exit 1; }
  fi
  podman rename "$old" "$name"
  # The replacement may have made additive DB changes. Preserve data; previous binary restart is best effort.
  if [[ $was_running == true ]]; then podman start "$name" || true; fi
  echo "Upgrade failed; previous container restored; backup $backup" >&2
  exit 1
fi
