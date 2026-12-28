# DI Inventory Draw.io plugin — 1.0.0 release candidate

Independent Nginx static service, container port 8080. Host port 3201. `site/` is the exact static Draw.io bundle extracted from the supplied v1.2.1 source; it is not included in the Main App build. No PostgreSQL/S3 credentials or persistent volumes are required. The application embeds the site via `postMessage` and performs all file persistence in its authenticated backend.

Build context is this directory. Extract the separate Draw.io assets ZIP into the repository root before building. Verify `sha256sum -c SITE-SHA256SUMS` here. `FRAME_ANCESTORS` is a space-separated list of explicitly approved Inventory origins. Default denies all embedding. Use a dedicated HTTPS hostname in production, restrict external network calls via CSP and network policy, and do not cohost other trusted applications on the same plugin origin.

`/healthz` checks Nginx, not the browser editor. Real cross-origin embed, read-only zoom/pan, save, and fullscreen UAT are mandatory. Nginx CSP restricts external resources; diagrams referring to remote images/fonts and optional cloud/export features may not render as before. Review upstream Draw.io licensing/notices and the approved version/security scan before release. No upstream source changes were made to the supplied static bundle.
