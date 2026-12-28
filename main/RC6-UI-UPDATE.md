# DI Inventory RC6 — Workspace and reporting

Apply after the RC4 Technology Icons, Project Update and RC5 Diagram Table patches. This patch changes only the Main App. No SQL migration, new npm dependencies, Jenkinsfile, Dockerfile, Nginx, Draw.io or credentials changes are needed.

- Dashboard: click an OS, runtime platform or project summary row to open Server Inventory with that filter. Counts and drill-down use the same normalization; other active scope and search filters are retained.
- Server Inventory: list-only, combined environment/project/application/platform/OS/monitoring filters; sortable headers, pagination, export of filtered rows. Other inventory lists also have sortable headers; diagram and user tables are sortable.
- Header: page title, right-aligned search, bell and profile; collapse/expand navigation. On small screens controls wrap.
- Report: SVG bars/donuts, key findings, capacity completeness, Action Center with recommended actions, monitoring/data quality, selected scope/date, dataset preview. Print uses landscape A4 and vector chart shapes; CSV exports the full selected dataset. Report preview shows 15 rows, lifecycle action preview shows up to 12, and Dashboard can show all lifecycle alerts.
- Monitoring: edit Server Inventory Details and select any number of confirmed tools; if no tool is selected, mark Unknown or explicitly Not monitored. Selected tools take precedence over the no-tools setting. Data stored in existing server JSONB as `monitoringTools` and `monitoringStatus`; no DB migration. Existing records without coverage metadata remain Unknown. No live API polling. Monitoring-specific filters affect server records, not license/SSL lifecycle datasets.
- Brand marks: use existing pinned SVG asset collections, with no new external connection. If a supported monitoring mark cannot be resolved, use a matching local Tools Portal logo (upload approved logo there, e.g. ManageEngine), otherwise show a text abbreviation. No synthetic brand logo. A logo does not assert live status.

Validation: local Node regression tests, pure helper strict TypeScript check, TS/TSX syntax check and generator syntax. Full Next.js build and actual deployed browser/print test must be confirmed in Jenkins/non-prod.
