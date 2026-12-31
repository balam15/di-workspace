import { technology, primaryPlatform } from "./technology.ts";
import type { Rec } from "./model.ts";

export const MONITORING_TOOLS = [
  { id: "manageengine", name: "ManageEngine", short: "ME" },
  { id: "grafana", name: "Grafana", short: "GF" },
  { id: "elastic", name: "Elastic", short: "ELK" },
  { id: "dynatrace", name: "Dynatrace", short: "DT" },
  { id: "prometheus", name: "Prometheus", short: "PROM" },
  { id: "zabbix", name: "Zabbix", short: "ZBX" },
] as const;
export type MonitoringTool = typeof MONITORING_TOOLS[number]["id"];
export function monitoringTools(row: Rec): MonitoringTool[] {
  const raw = Array.isArray(row.monitoringTools) ? row.monitoringTools : [];
  return MONITORING_TOOLS.map(t => t.id).filter(id => raw.includes(id));
}
export function monitoringState(row: Rec) {
  return monitoringTools(row).length ? "Recorded" : row.monitoringStatus === "Not monitored" ? "Not monitored" : "Unknown";
}
export function monitoringMatches(row: Rec, filter: string) {
  return !filter || monitoringState(row) === filter || monitoringTools(row).some(id => id === filter);
}
export function monitoringRecord(values: unknown[], status: unknown) {
  const tools = monitoringTools({ monitoringTools: values });
  return { monitoringTools: tools, monitoringStatus: tools.length ? "Recorded" : status === "Not monitored" ? "Not monitored" : "Unknown" };
}
export const projectName = (row: Rec) => String(row.project ?? "").trim() || "Unassigned";
export const family = (row: Rec, kind: "os" | "platform") => technology(kind === "platform" ? primaryPlatform(row[kind]) : row[kind], kind).family;
export function serverMatches(row: Rec, os: string, monitoring: string) {
  return (!os || family(row, "os") === os) && monitoringMatches(row, monitoring);
}
export function compareValues(a: unknown, b: unknown, ascending = true): number {
  // Missing data is always last, regardless of direction.
  const missing = (v: unknown) => v == null || /^(?:\s*|[-–—]+|unknown|tbc|n\/?a)$/i.test(String(v).trim());
  const ma = missing(a), mb = missing(b);
  if (ma || mb) return ma === mb ? 0 : ma ? 1 : -1;
  const na = Number(a), nb = Number(b);
  const numeric = (typeof a === "number" || typeof a === "string") && (typeof b === "number" || typeof b === "string") && Number.isFinite(na) && Number.isFinite(nb);
  return (numeric ? na - nb : String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: "base" })) * (ascending ? 1 : -1);
}
export function capacity(rows: Rec[], key: "cpu" | "memory") {
  let total = 0, known = 0;
  for (const row of rows) {
    const raw = row[key];
    if ((typeof raw !== "string" && typeof raw !== "number") || String(raw).trim() === "") continue;
    const n = Number(raw);
    if (Number.isFinite(n) && n >= 0) { total += n; known++; }
  }
  return { total, known, missing: rows.length - known };
}
export function monitoringSummary(rows: Rec[]) {
  const result = { recorded: 0, notMonitored: 0, unknown: 0 };
  for (const row of rows) {
    const status = monitoringState(row);
    if (status === "Recorded") result.recorded++;
    else if (status === "Not monitored") result.notMonitored++;
    else result.unknown++;
  }
  return result;
}
