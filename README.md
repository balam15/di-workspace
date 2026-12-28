# DI Inventory v1.3.0 RC2 — Nexus HTTPS path deployment

Main App: `https://repo.maybank.co.id/di-inventory` (port 3210 on each Nexus node).
Draw.io: `https://repo.maybank.co.id/di-drawio/` (port 3201 on each node).
Database: DEVDBGITLAB01 / 10.230.89.11:5437, Docker, separate data directory. Existing 5436 and 3200 services are untouched.

This is a release candidate, not a zero-bug or stable release. See `docs/DEPLOYMENT.md` and `docs/TEST-REPORT.md`.
The separate RC1 Draw.io asset archive is still required; extract it into the same repository root. The Dockerfile applies only the new base URL at image build.
