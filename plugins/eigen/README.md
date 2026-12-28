# DI Workspace Eigen 0.5.2 — Stage 1 (isolated engine)

This is a deployment preparation and engine staging package, NOT a user-facing Office integration.
No production data, LDAP passwords, APP_SECRET, S3 credentials, existing PostgreSQL configuration or user-facing route is connected. The three compiled frontend apps are not exposed. The backend retains the shared upstream API type graph, including internal dependencies. The API is loopback-only and accepts only GET /health; the Podman container has no network and no published ports. The native auth endpoints (local login, OIDC, signup) are blocked. Mail is disabled. No other frontend apps are built. This staging patch is intentionally not an authentication bypass or a full collaborative editor.

## Prepare source
Use original eigen-0.5.2.zip, reconstructed SHA256:
486348ec673b2cfbec6cdb36328d400f553f0c5472f9bafd9e740bc15db2463d

From the Git checkout, run:
```
python3 03-di-applications/apps/di-workspace/plugins/eigen/prepare-eigen.py /data/projects/temp/eigen-0.5.2.zip 03-di-applications/apps/di-workspace/plugins/eigen
```
The script verifies archive hash/CRC, retains only editor/API source, shared packages, root build configuration and other workspaces' manifests for frozen-lockfile, and patches HTTP entry points for staging. Upstream fonts and licenses are obtained from your own archive, not this patch. It refuses to overwrite an existing vendor directory. Do not remove the other manifests or alter the lockfile.

## Build & deploy
Pipeline 08, imageTag 0.5.2-di-rc1, DEVNEXUSREPO01 only. Requires internal mirror of oven/bun:1.4.5-slim, registry.npmjs.org access for the frozen install, and >=15 GiB free local storage under /var/lib. No apt/PyPI/GitHub fetches. The Vite build runs with network disabled. The upstream optional system PDF/video/EXIF utilities are not included in this staging build; existing Gotenberg remains the preview service. No claim is made that upstream optional export features work in this image.

SQLite is embedded. Persistent local data /var/lib/di-workspace-eigen/data and backups /var/lib/di-workspace-eigen/backups. Do not put the DB on GFS2 or run a second instance with this state. Rootless runtime user UID:GID 1000:1000 inside container. Runtime limit 2 CPU/4GiB. Never remove DB directories as a routine retry. The deployment script refuses to replace an existing container.

## Acceptance before enabling users
- Confirm stage1 build, health, and forbidden-route smoke check on the actual host.
- Native Eigen signInWithoutPassword only accepts guests or demo mode. Do not enable either as an LDAP workaround. Implement an authenticated server-to-server session exchange using current DI Workspace LDAP-backed session, stable user IDs and short-lived signed grants, without forwarding passwords. Keep Eigen session expiry/revocation linked to DI authorization.
- Map project/file/version to a shared canonical Eigen editing document. Authorize every HTTP and WebSocket access for current DI permissions; revoke active connections on logout/access removal. Keep working state private and do not enable native public links, mail, contacts, chat, calendar, admin or drive browsing for users. Comments must retain their necessary internal APIs if enabled.
- Import one version once, synchronize Yjs sessions to the same document, export to a NEW original-format version in S3 using optimistic concurrency/version conflict protection and audit metadata. Never silently overwrite source bytes. Verify native import/export format fidelity and maintain old versions.
- Add a tightly scoped reverse proxy with WebSocket support only after these controls pass testing; no Nginx edits in stage1. Do not advertise this as ready for collaborative user editing yet.

Validation completed locally: source ZIP integrity, pinned SHA256, deterministic source extraction, preserved workspace manifest graph, and shell syntax. Bun/Podman and dependency registry integration not available in the authoring runtime; build, boot, actual collaboration, authentication and round trip not validated.
