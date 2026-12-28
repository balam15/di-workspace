# RC2 test report
- 18 local Node regression tests passed (actual application authentication/crypto, simulated Next.js/Prisma boundaries, path helper, plugin URL/origin and diagram storage).
- Bash syntax checked; Jenkins triple-quoted shell blocks checked with `bash -n` (not a full Jenkins/Groovy compilation).
- Reverse proxy configuration validated with real `nginx -t` in an isolated config; no production server touched.
- No local Podman/Docker engine or access to Maybank registries, so full Next.js build, real PostgreSQL integration, browser end-to-end, actual F5, S3, LDAP and SMTP remain pending. Jenkins gates and manual acceptance steps are provided. Do not call this stable or zero-bug yet.
- Actual isolated Nginx HTTP forwarding test with mock upstream passed: Nexus root and health route unchanged, Main exact path/API/static path preserved, Draw.io prefix stripped, Nexus cookie and Authorization not forwarded to Main or plugin, only DI session cookie forwarded to Main. This does not prove real Next.js/Draw.io browser integration.
