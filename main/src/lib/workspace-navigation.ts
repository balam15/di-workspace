// The URL contains navigation state only. Never include credentials or free-text search.
export const PAGE_SLUGS: Record<string, string> = {
  dashboard: "dashboard", actions: "action-center", projects: "projects",
  server: "server-inventory", license: "license", ssl: "ssl", diagram: "inventory-diagram",
  proxy: "proxy-mbb", documents: "document-center", tools: "tools-portal", report: "report",
  users: "user-management", settings: "settings", meetings: "meeting-center", audit: "infrastructure-audit", incidents: "incident-center", wiki: "wiki",
};
export const WORKSPACE_TABS = ["Overview", "Inventory", "License", "SSL", "Proxy MBB", "Diagrams", "Documents", "Knowledge Base", "Procurement", "Tools", "Progress"] as const;
const SETTINGS_TABS = ["reminder", "ldap", "certificates", "smtp", "s3", "data"] as const;
const REPORT_TYPES = ["server", "license", "ssl", "proxy"] as const;
export type SettingsTab = typeof SETTINGS_TABS[number];
export type ReportType = typeof REPORT_TYPES[number];
export type NavigationState = {
  page: string; env: string; projectFilter: string; appFilter: string; platformFilter: string; serverTypeFilter: string;
  osFilter: string; monitorFilter: string; qualityFilter: string; statusFilter: string; sortKey: string; ascending: boolean;
  pg: number; reportType: ReportType; settingsTab: SettingsTab; workspaceProject: string; workspaceTab: string;
  folderId: string; detailId: string; detailView: string; revision: string;
};
export const DEFAULT_NAVIGATION: NavigationState = {
  page: "dashboard", env: "", projectFilter: "", appFilter: "", platformFilter: "", serverTypeFilter: "",
  osFilter: "", monitorFilter: "", qualityFilter: "", statusFilter: "", sortKey: "", ascending: true,
  pg: 1, reportType: "server", settingsTab: "reminder", workspaceProject: "", workspaceTab: "Overview", folderId: "", detailId: "", detailView: "", revision: "",
};
const slug = (value: string) => value.toLowerCase().replace(/ /g, "-");
const isWorkspace = (page: string) => page === "projects" || page === "documents";
const isServerScope = (page: string) => ["dashboard", "server", "report", "actions"].includes(page);
const isInventory = (page: string) => ["server", "license", "ssl", "proxy"].includes(page);
const projectRecords=(n:Pick<NavigationState,'page'|'workspaceProject'|'workspaceTab'>)=>isWorkspace(n.page)&&!!n.workspaceProject&&['Inventory','License','SSL','Proxy MBB'].includes(n.workspaceTab);
const projectDiagram=(n:Pick<NavigationState,'page'|'workspaceProject'|'workspaceTab'>)=>isWorkspace(n.page)&&!!n.workspaceProject&&n.workspaceTab==='Diagrams';
const safe = (s: string | null) => (s && s.length <= 256 && !/[\u0000-\u001f\u007f]/.test(s) ? s : "");
const integer = (s: string | null) => s && /^\d{1,6}$/.test(s) ? Math.max(1, Number(s)) : 1;
const detailPages = ["server", "license", "ssl", "proxy", "diagram", "wiki", "incidents", "tools", "users", "meetings"];
const documentTabs = ["Documents", "Knowledge Base", "Procurement", "Root"];
export const EMPTY_DETAIL = { folderId: "", detailId: "", detailView: "", revision: "" };
export type DetailLocation = typeof EMPTY_DETAIL;
export function detailLocation(n: NavigationState): DetailLocation {
  const workspace = isWorkspace(n.page) && !!n.workspaceProject && documentTabs.includes(n.workspaceTab) && n.workspaceTab!=="Root";
  const folderId = workspace ? safe(n.folderId) : "";
  const detailId = workspace || projectRecords(n) || projectDiagram(n) || detailPages.includes(n.page) ? safe(n.detailId) : "";
  const detailView = detailId && (n.page==='diagram'||projectDiagram(n)) && n.detailView==='editor' ? 'editor' : detailId && workspace && ["file", "collaborate", "info", "history"].includes(n.detailView) ? n.detailView : detailId && workspace ? "file" : detailId && ["wiki","incidents"].includes(n.page) && n.detailView==="edit" && !n.revision ? "edit" : "";
  const revision = detailId && ["wiki", "incidents"].includes(n.page) && /^\d{1,9}$/.test(n.revision) && Number(n.revision)>0 ? n.revision : "";
  return {folderId, detailId, detailView, revision};
}
export function updateNavigation<K extends keyof NavigationState>(prev: NavigationState,key: K,value: NavigationState[K]): NavigationState {
  if (Object.is(prev[key], value)) return prev;
  const reset = key === "page" || key === "workspaceProject" || key === "workspaceTab";
  return {...prev, ...(key==="page" && value==="documents"?{workspaceTab:"Root"}:{}), ...(reset ? EMPTY_DETAIL : {}), ...(key==='workspaceTab'||key==='workspaceProject'?{pg:1,sortKey:'',ascending:true,statusFilter:''}:{}), [key]:value};
}
export function parseNavigation(search: string, isAdmin: boolean): NavigationState {
  const p = new URLSearchParams(search);
  const raw = p.get("page");
  const page = Object.keys(PAGE_SLUGS).find(k => PAGE_SLUGS[k] === raw || k === raw) || "dashboard";
  if (!isAdmin && ["users", "settings", "audit"].includes(page)) return { ...DEFAULT_NAVIGATION };
  const n: NavigationState = {
    ...DEFAULT_NAVIGATION, page,
    env: safe(p.get("env")), projectFilter: safe(p.get("project")), appFilter: safe(p.get("app")), platformFilter: safe(p.get("platform")).startsWith("Infrastructure: ") ? "" : safe(p.get("platform")), serverTypeFilter: safe(p.get("serverType")) || (safe(p.get("platform")).startsWith("Infrastructure: ") ? safe(p.get("platform")).slice(16) : ""),
    osFilter: isServerScope(page) ? safe(p.get("os")) : "", monitorFilter: isServerScope(page) ? safe(p.get("monitoring")) : "", qualityFilter: isServerScope(page) ? safe(p.get("quality")) : "",
    statusFilter: isInventory(page) ? safe(p.get("status")) : "", sortKey: isInventory(page) || page === "report" ? safe(p.get("sort")) : "",
    ascending: p.get("order") !== "desc", pg: isInventory(page) ? integer(p.get("p")) : 1,
  };
  if (page === "report") n.reportType = REPORT_TYPES.find(t => t === p.get("dataset")) || "server";
  if (page === "settings") n.settingsTab = SETTINGS_TABS.find(t => t === p.get("tab")) || "reminder";
  if (isWorkspace(page)) {
    n.workspaceProject = safe(p.get("workspace"));
    n.workspaceTab = (page === "documents" ? documentTabs : WORKSPACE_TABS).find(t => slug(t) === p.get("tab")) || (page === "documents" ? (!p.has("tab")&&(p.has("folder")||p.has("id"))?"Documents":"Root") : "Overview");
  }
  if(page==="documents" && p.has("tab") && !documentTabs.some(t=>slug(t)===p.get("tab"))) return {...n,...EMPTY_DETAIL};
  if(!isServerScope(n.page)&&!projectRecords(n))n.serverTypeFilter="";
  if(projectRecords(n)){n.statusFilter=safe(p.get('status'));n.sortKey=safe(p.get('sort'));n.pg=integer(p.get('p'));}
  return {...n,...detailLocation({...n,folderId:safe(p.get("folder")),detailId:safe(p.get("id")),detailView:safe(p.get("view")),revision:safe(p.get("revision"))})};
}
export function navigationSearch(n: NavigationState): string {
  const p = new URLSearchParams();
  p.set("page", PAGE_SLUGS[n.page] || "dashboard");
  const set = (key: string, value: string) => { if (value) p.set(key, value); };
  set("env", n.env); set("project", n.projectFilter); set("app", n.appFilter); set("platform", n.platformFilter); if(isServerScope(n.page)||projectRecords(n))set("serverType",n.serverTypeFilter);
  if (isServerScope(n.page)) { set("os", n.osFilter); set("monitoring", n.monitorFilter); set("quality", n.qualityFilter); }
  if (isInventory(n.page)||projectRecords(n)) { set("status", n.statusFilter); if (n.pg > 1) set("p", String(n.pg)); }
  if (isInventory(n.page) || projectRecords(n) || n.page === "report") {
    set("sort", n.sortKey); if (n.sortKey && !n.ascending) set("order", "desc");
  }
  if (n.page === "report" && n.reportType !== "server") set("dataset", n.reportType);
  if (n.page === "settings") set("tab", n.settingsTab);
  if (isWorkspace(n.page) && n.workspaceProject) { set("workspace", n.workspaceProject); set("tab", slug(n.workspaceTab)); }
  const d=detailLocation(n); set("folder",d.folderId); set("id",d.detailId); set("view",d.detailView); set("revision",d.revision);
  return `?${p.toString()}`;
}
// Menu and project/tab changes get a history entry; filter/sort changes update it in place.
export function historyAction(before: NavigationState, after: NavigationState): "push" | "replace" {
  if (before.page !== after.page) return "push";
  if (after.page === "settings" && before.settingsTab !== after.settingsTab) return "push";
  if (isWorkspace(after.page) && (before.workspaceProject !== after.workspaceProject || (after.workspaceProject && before.workspaceTab !== after.workspaceTab))) return "push";
  const a=detailLocation(before), b=detailLocation(after);
  if(a.folderId!==b.folderId||a.detailId!==b.detailId||a.detailView!==b.detailView||a.revision!==b.revision) return "push";
  return "replace";
}
