"use client";
import {Pagination,PagedRows} from "@/components/Pagination";
import type {PageSize} from "@/lib/pagination";
import {ActionBar,ActionButton,ActionGlyph,SelectionBox,ActionDialog,saveBlob} from "@/components/ActionToolbar";
import {duplicateRecord,sslDownloadPlan} from "@/lib/record-actions";
import {makeZip,zipFilename} from "@/lib/bulk-download";
import {DocumentFileIcon} from "@/components/DocumentFileIcon";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "@/lib/icons";
import { appPath } from "@/lib/paths";
import { useWorkspaceNavigation } from "@/lib/use-workspace-navigation";
import { api, type SessionUser } from "@/lib/api";
import { Pill, Stat, Charts, CellValue, Head } from "@/components/common";
import DiagramView from "@/components/Diagram";
import TrustedCertificates from "@/components/TrustedCertificates";
import { CertificateDetails } from "@/components/CertificateDetails";
import { ProjectSelect, SSLFilePicker } from "@/components/RecordFields";
import Workspace from "@/components/Workspace";
import {SSL_TRUST_TYPES,sslTrustLabel,sslTrustColor} from '@/lib/ssl-trust';
import {LicenseBrand} from '@/components/LicenseBrand';
import {ServerTypeField} from "@/components/ServerTypeField";
import ContainerNetworkFields from "@/components/ContainerNetworkFields";
import {inventoryXlsx} from "@/lib/inventory-xlsx";
import KnowledgeCenter from "@/components/KnowledgeCenter";
import ServerImport from "@/components/ServerImport";
import {ManagementPortfolio} from "@/components/ManagementReport";
import {ReportFindings,focusFinding} from "@/components/ReportFindings";
import {evidenceTarget} from "@/lib/report-evidence";
import {balancedFindings,lifecycleRows,reportSnapshot,priorityCounts,type ReportSnapshot} from "@/lib/balanced-report";
import {BalancedOverview,Assessment,LifecycleAssessment,MonitoringVisibility,PrioritySummary,DashboardLifecycle,DashboardValidation} from "@/components/BalancedReport";
import {DashboardIcon} from "@/components/DashboardVisual";
import MeetingCenter from "@/components/MeetingCenter";
import InventoryAudit from "@/components/InventoryAudit";
import RoleMatrix from "@/components/RoleMatrix";
import {pagePermission,permitsEditor} from "@/lib/role-policy";
import { technology, platformFamilies } from "@/lib/technology";
import { TechnologyLogo, DashboardDistribution, type SummaryField } from "@/components/Technology";
import { MonitoringCell, MonitoringFields } from "@/components/Monitoring";
import { duplicateIndex, qualityMatches, qualitySummary, qualityFindings, QUALITY_FILTERS, RESOURCE_CLASSES, projectOrder, stagingSites, isMonitoringEligible, resourceClass, combineQuality, qualityParts } from "@/lib/inventory-quality";
import { MONITORING_TOOLS, family, projectName, serverMatches, compareValues, monitoringState, monitoringTools, monitoringRecord } from "@/lib/inventory-view";
import {
  type Rec, type Kind, type Config, type DataSet, type UserRec, type DiagramRec, type ToolRec,
  titles, descr, DEFAULT_CONFIG, fieldsets, cols, approvalFields,
  norm, fmt, val, daysLeft, stateOf, reminder, matchesEnv, type FieldDef,
} from "@/lib/model";


const ALERT_RANK: Record<string, number> = { Expired: 0, "Expiring soon": 1, "Missing expiry": 2, Upcoming: 3 };

const emptyData: DataSet = { server: [], license: [], ssl: [], proxy: [] };

export default function AppShell({ user, drawioUrl }: { user: SessionUser; drawioUrl: string }) {
  const router = useRouter();
  const [data, setData] = useState<DataSet>(emptyData);
  const [users, setUsers] = useState<UserRec[]>([]);
  const [diagrams, setDiagrams] = useState<DiagramRec[]>([]);
  const [tools, setTools] = useState<ToolRec[]>([]);
  const [config, setConfig] = useState<Config>(DEFAULT_CONFIG);
  const [loaded, setLoaded] = useState(false);
  const [projectNames,setProjectNames]=useState<string[]>([]);
  const [recordBusy,setRecordBusy]=useState(false);
  async function refreshProjects(){const r=await fetch(appPath("/api/workspace?action=directory"),{cache:"no-store"});if(!r.ok)throw new Error("Project master unavailable");setProjectNames(await r.json());}

  const { route, setters, ready: navigationReady } = useWorkspaceNavigation(user.role === "Admin");
  const { page, env, statusFilter, osFilter, monitorFilter, qualityFilter, sortKey, ascending, pg, reportType, projectFilter, appFilter, platformFilter, serverTypeFilter, settingsTab, workspaceProject, workspaceTab } = route;
  const { setPage, setEnv, setStatusFilter, setOsFilter, setMonitorFilter, setQualityFilter, setSortKey, setAscending, setPg, setReportType, setProjectFilter, setAppFilter, setPlatformFilter, setServerTypeFilter, setSettingsTab, setWorkspaceProject, setWorkspaceTab } = setters;
  const [query, setQuery] = useState("");
  const [SIZE,setInventorySize]=useState<PageSize>(20);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const headerRef=useRef<HTMLElement>(null);
  useEffect(()=>{const header=headerRef.current;if(!header)return;const update=()=>header.parentElement?.style.setProperty("--di-top-height",`${Math.ceil(header.getBoundingClientRect().height)}px`);update();const observer=new ResizeObserver(update);observer.observe(header);return()=>observer.disconnect();},[]);
  const [userTab,setUserTab]=useState<"users"|"matrix">("users");
  const [proxyTab,setProxyTab]=useState<"connections"|"vip">("connections");
  const [userSort, setUserSort] = useState({ key: "username", asc: true });
  const projectKind=(page==='projects'||page==='documents')&&workspaceProject?({Inventory:'server',License:'license',SSL:'ssl','Proxy MBB':'proxy'} as Record<string,Kind>)[workspaceTab]:undefined;
  useEffect(()=>{setSelection({});},[page,workspaceProject,workspaceTab]);
  const expanded = projectKind||["server","license","ssl","proxy"].includes(page)?route.detailId:"";
  const setExpanded = useCallback((id:string)=>setters.setDetail({detailId:id}),[setters]);
  const [alertFilter, setAlertFilter] = useState("All");
  const [alertPage,setAlertPage]=useState(1),[alertSize,setAlertSize]=useState<PageSize>(10);
  const selectedDiagram = page==="diagram"||((page==='projects'||page==='documents')&&workspaceTab==='Diagrams')?route.detailId:"";
  const setSelectedDiagram = useCallback((id:string)=>setters.setDetail({detailId:id}),[setters]);
  const [userEdit, setUserEdit] = useState("");
  const [testBusy, setTestBusy] = useState("");
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [toastMsg, setToastMsg] = useState("");
  const [modal, setModal] = useState<{ kind: Kind; id?: string; copy?:Rec } | null>(null);
  const [selection,setSelection]=useState<Record<string,string[]>>({});
  const [actionBusy,setActionBusy]=useState(false);
  const detailTool=page==="tools"?tools.find(t=>t.id===route.detailId):undefined;
  const detailUser=page==="users"?users.find(u=>u.id===route.detailId):undefined;
  const actionDetail:{title:string;rows:[string,string][]}|null=detailTool?{title:detailTool.name,rows:[['Project',detailTool.project||'Unassigned'],['Tag',detailTool.category],['URL',detailTool.url]]}:detailUser?{title:detailUser.username,rows:[['Name',detailUser.name],['Role',detailUser.role],['Status',detailUser.status],['Source',detailUser.source||'local']]}:null;
  const picked=(key:string)=>selection[key]||[];
  function togglePick(key:string,id:string,checked:boolean){setSelection(old=>({...old,[key]:checked?[...new Set([...(old[key]||[]),id])]: (old[key]||[]).filter(x=>x!==id)}));}
  function clearPick(key:string){setSelection(old=>({...old,[key]:[]}));}
  const [toolModal, setToolModal] = useState<{ id?: string;copy?:ToolRec } | null>(null);
  const [toolLogo, setToolLogo] = useState("");
  const [logoOpen,setLogoOpen]=useState(false);
  const [manageTools, setManageTools] = useState(false);
  const reportFocus=useRef("");
  const [reportPrint, setReportPrint] = useState<"summary" | "detail" | "unified" | null>(null);

  const [confirmState, setConfirmState] = useState<{ title: string; message?: string; confirmLabel?: string; danger?: boolean; resolve: (v: boolean) => void } | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Promise-based confirm dialog used by Add / Save / Test / Delete actions.
  const ask = useCallback((opts: { title: string; message?: string; confirmLabel?: string; danger?: boolean }) =>
    new Promise<boolean>((resolve) => setConfirmState({ ...opts, resolve })), []);

  const [editorPermissions,setEditorPermissions]=useState(user.editorPermissions);
  useEffect(()=>{if(user.role!=="Editor")return;let alive=true;const refresh=()=>api.me().then(u=>{if(alive)setEditorPermissions(u.editorPermissions);}).catch(()=>{if(alive)setEditorPermissions(undefined);});void refresh();const onVisible=()=>{if(document.visibilityState==="visible")void refresh();};document.addEventListener("visibilitychange",onVisible);return()=>{alive=false;document.removeEventListener("visibilitychange",onVisible);};},[user.role,page,workspaceTab]);
  const cap=pagePermission(page,workspaceTab);
  const canEdit = cap?permitsEditor({...user,editorPermissions},cap):user.role === "Editor" || user.role === "Admin";
  const isAdmin = user.role === "Admin";
  const navGroups = [
    { label:"Overview", items:["dashboard","actions"] },
    { label:"Project management", items:["projects"] },
    { label:"Infrastructure", items:["server","license","ssl","diagram","proxy"] },
    { label:"Knowledge", items:["documents","wiki"] },
    { label:"Operations", items:["incidents","meetings","tools","report"] },
    { label:"Administration", items:isAdmin?["audit","users","settings"]:[] },
  ];
  const [closedGroups,setClosedGroups] = useState<string[]>([]);

  async function logout() {
    try { await api.logout(); } catch { /* ignore */ }
    router.replace("/login");
    router.refresh();
  }

  // ---- data loading --------------------------------------------------------
  const reload = useCallback(async () => {
    const [server, license, ssl, proxy, u, d, t, cfg, directory] = await Promise.all([
      api.list("server"), api.list("license"), api.list("ssl"), api.list("proxy"),
      isAdmin ? api.users() : Promise.resolve([]), api.diagrams(), api.tools(), api.config(),
      fetch(appPath("/api/workspace?action=directory"),{cache:"no-store"}).then(r=>{if(!r.ok)throw new Error("Project master unavailable");return r.json() as Promise<string[]>;}),
    ]);
    setProjectNames(directory);
    setData({ server, license, ssl, proxy });
    setUsers(u);
    setDiagrams(d);
    setTools(t);
    setConfig({ ...DEFAULT_CONFIG, ...cfg });
    setLoaded(true);
  }, [isAdmin]);

  useEffect(() => { reload().catch((e) => { console.error(e); setToastMsg("Failed to load data from server."); }); }, [reload]);

  // Non-admins cannot see Settings / User Management.
  useEffect(() => { if (!isAdmin && (page === "settings" || page === "users" || page === "audit")) setPage("dashboard"); }, [isAdmin, page]);

  // Leaving the Tools Portal exits its Manage mode, so it always opens clean.
  useEffect(() => { if (page !== "tools" && !(page==="projects"&&workspaceTab==="Tools") && manageTools) { setManageTools(false); setSelection(old=>({...old,tools:[]})); } }, [page, workspaceTab, manageTools]);

  // Back/forward restores URL state, not transient form or free-text search state.
  useEffect(() => {
    const restore = () => { setQuery(""); setModal(null); setToolModal(null); setUserMenuOpen(false); setSidebarOpen(false); setManageTools(false); setSelection(old=>({...old,tools:[]}));  };
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, []);

  useEffect(()=>{if(!loaded||!navigationReady||!expanded)return;const f=requestAnimationFrame(()=>document.querySelector("tr.selectedrow")?.scrollIntoView({block:"nearest"}));return()=>cancelAnimationFrame(f);},[loaded,navigationReady,expanded,page]);
  // Close the profile menu on an outside click.
  useEffect(() => {
    if (!userMenuOpen) return;
    const onDoc = (e: MouseEvent) => { if (!(e.target as HTMLElement).closest(".profile")) setUserMenuOpen(false); };
    document.addEventListener("click", onDoc);
    return () => document.removeEventListener("click", onDoc);
  }, [userMenuOpen]);

  useEffect(()=>{if(page!=="report"||!reportFocus.current)return;const key=reportFocus.current;reportFocus.current="";const frame=requestAnimationFrame(()=>focusFinding(key));return ()=>cancelAnimationFrame(frame);},[page]);

  // Print only the selected report band (summary 01–03 or detail 04).
  // The band class is applied to the report book; reset once the print dialog closes.
  useEffect(() => {
    if (!reportPrint) return;
    const originalTitle=document.title;
    const date=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Jakarta",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
    const datasetName=reportPrint==="summary"||reportPrint==="unified"?"Infrastructure-Inventory-Report":`${titles[reportType].replace(/[^a-zA-Z0-9]+/g,"-")}-Detail`;
    const projectNamePart=projectFilter?"-"+projectFilter.replace(/[^a-zA-Z0-9]+/g,"-").slice(0,64):"";
    document.title=`DI-Workspace-${datasetName}${projectNamePart}-${date}`;
    const done = () => {document.title=originalTitle;setReportPrint(null);};
    window.addEventListener("afterprint", done);
    const f = requestAnimationFrame(() => window.print());
    return () => { window.removeEventListener("afterprint", done); cancelAnimationFrame(f); document.title=originalTitle; };
  }, [reportPrint,reportType,projectFilter]);

  // ---- helpers -------------------------------------------------------------
  const toast = useCallback((t: string) => {
    setToastMsg(t);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToastMsg(""), 3300);
  }, []);

  const duplicates = useMemo(()=>duplicateIndex(data.server),[data.server]);
  const matchScope = useCallback((r: Rec) =>
    (!projectFilter || projectName(r) === projectFilter) &&
    (!appFilter || r.app === appFilter) &&
    (!platformFilter || platformFamilies(r.platform).includes(platformFilter)),
    [projectFilter, appFilter, platformFilter]);

  const filtered = useCallback((k: Kind, includeStatus = true): Rec[] => {
    const q = query.trim().toLowerCase();
    return data[k].filter((r) =>
      matchesEnv(r, env) && matchScope(r) &&
      (k !== "server" || (serverMatches(r, osFilter, monitorFilter) && (!monitorFilter || isMonitoringEligible(r)) && qualityMatches(r,qualityFilter,duplicates) && (!serverTypeFilter || technology(r.virtualization,"platform").family===serverTypeFilter))) &&
      (!q || Object.values(r).some((v) => String(v).toLowerCase().includes(q)) || stateOf(k,r,config).toLowerCase().includes(q) || (k === "server" && `${family(r,"os")} ${family(r,"platform")} ${monitoringState(r)}`.toLowerCase().includes(q))) &&
      (!includeStatus || page !== k || !statusFilter || stateOf(k, r, config) === statusFilter)
    );
  }, [data, env, matchScope, query, statusFilter, config, osFilter, monitorFilter, serverTypeFilter, qualityFilter, duplicates, page]);

  const counts = useCallback((k: Kind): Record<string, number> =>
    filtered(k, false).reduce((a, r) => { const s = stateOf(k, r, config); a[s] = (a[s] || 0) + 1; return a; }, {} as Record<string, number>),
    [filtered, config]);

  type Alert = { k: Kind; r: Rec; level: string };
  const allAlerts = useCallback((): Alert[] => {
    return (["license", "ssl"] as Kind[]).flatMap((k) =>
      filtered(k, false)
        .filter((r) => {
          const st = stateOf(k, r, config);
          return ["Expired", "Expiring soon", "Unknown"].includes(st) || (st === "Active" && (daysLeft(r.expiry) ?? 99999) <= config.early);
        })
        .map((r) => {
          const st = stateOf(k, r, config);
          return { k, r, level: st === "Unknown" ? "Missing expiry" : st === "Active" ? "Upcoming" : st };
        })
    ).sort((a, b) => (ALERT_RANK[a.level] - ALERT_RANK[b.level]) || ((daysLeft(a.r.expiry) ?? 99999) - (daysLeft(b.r.expiry) ?? 99999)));
  }, [filtered, config]);

  // ---- navigation ----------------------------------------------------------
  const nav = useCallback((k: string, keep = false) => {
    setPage(k); if(k==="projects"||k==="documents"){setWorkspaceProject("");setWorkspaceTab(k==="documents"?"Root":"Overview");} setters.setDetail({detailId:''}); setStatusFilter("");  setSortKey(""); setPg(1); setSidebarOpen(false);
    if (!keep) setQuery("");
    if (!["dashboard", "server", "report", "actions"].includes(k)) { setOsFilter(""); setMonitorFilter(""); setServerTypeFilter(""); setQualityFilter(""); }
  }, []);

  function openProject(name:string){clearFilters();nav("projects");setWorkspaceProject(name);setWorkspaceTab("Overview");setProjectFilter(name);}

  // ---- persistence ---------------------------------------------------------
  async function persist(kind: Kind, rec: Rec, isNew: boolean) {
    try {
      const saved = isNew ? await api.create(kind, rec) : await api.update(kind, String(rec.id), rec);
      setData((prev) => {
        const arr = prev[kind].slice();
        const idx = arr.findIndex((x) => x.id === saved.id);
        if (idx >= 0) arr[idx] = saved; else arr.push(saved);
        return { ...prev, [kind]: arr };
      });
      toast("Record saved");
      return saved;
    } catch (e) { toast(e instanceof Error ? e.message : "Save failed — check the server/database."); }
  }

  function buildRecord(k: Kind, base: Rec, form: HTMLFormElement): Rec {
    const v: Rec = { ...base, ...Object.fromEntries([...new FormData(form)].filter(([key,value])=>!key.startsWith("ssl_upload_") && typeof value==="string")) };
    if (k === "license") for (const [key] of approvalFields) v[key] = (form.elements.namedItem(key) as HTMLInputElement | null)?.checked ? "Yes" : "No";
    if (k === "server") {
      if (typeof v.env === "string") v.env = v.env.toUpperCase();
      Object.assign(v, monitoringRecord(new FormData(form).getAll("monitoringTools"), v.monitoringStatus));
    }
    if (k === "proxy") v.recordType = typeof base.recordType === "string" && base.recordType ? base.recordType : (proxyTab === "vip" ? "vip" : "connection");
    return v;
  }

  // ---- CSV / backup --------------------------------------------------------
  function download(name: string, content: string, mime: string) {
    const url = URL.createObjectURL(new Blob([content], { type: mime }));
    const a = document.createElement("a");
    a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  const [exportBusy,setExportBusy]=useState(false);
  async function exportInventory(k:Kind,format:string,scopeRows?:Rec[]){
    if(format==='csv'){exportCSV(k,scopeRows);return;}if(exportBusy)return;setExportBusy(true);
    try{const records=scopeRows??sortedRows(k,filtered(k));let keys=[...new Set(records.flatMap(r=>Object.keys(r)))];if(k==='server')keys=[...new Set([...keys.filter(x=>x!=='appPlatform'),'monitoringTools','monitoringStatus'])];if(!keys.length)keys=(fieldsets[k] as FieldDef[]).map(x=>x[0]);if(k==='proxy')keys=[...new Set([...keys,'sourceNAT','destNAT'])];
      const columns:[string,string][]=format==='pdf'?(k==='proxy'?cols(k).flatMap(([key,label]):[string,string][]=>key==='sourceIP'?[[key,label],['sourceNAT','Source NAT']]:key==='destIP'?[[key,label],['destNAT','Destination NAT']]:[[key,label]]):cols(k)):keys.map(x=>[x,k==='server'&&x==='virtualization'?'Server Type':k==='server'&&x==='platform'?'Platform':x]);
      const value=(r:Rec,key:string)=>{const v=key==='computedStatus'||(format==='pdf'&&['status','state'].includes(key))?stateOf(k,r,config):k==='server'&&key==='monitoringStatus'?monitoringState(r):k==='server'&&key==='monitoringTools'?monitoringTools(r).map(id=>MONITORING_TOOLS.find(t=>t.id===id)?.name||id):r[key];return Array.isArray(v)?v.join('; '):String(v??'');};
      if(format==='xlsx'){
        if(!columns.some(c=>c[0]==='computedStatus'))columns.push(['computedStatus','computedStatus']);
        const bytes=inventoryXlsx(columns.map(c=>c[1]),records.map(r=>columns.map(c=>value(r,c[0]))));
        const url=URL.createObjectURL(new Blob([bytes],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));const a=document.createElement('a');a.href=url;a.download=`DI-Inventory-${k}-${new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Jakarta",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date())}.xlsx`;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);toast('Excel export prepared');return;
      }
      const res=await fetch(appPath('/api/inventory-export'),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({kind:k,format,headers:columns.map(c=>c[1]),rows:records.map(r=>columns.map(c=>value(r,c[0]))),scope:(scopeRows?[workspaceProject,statusFilter,query]:[env||'All environments',projectFilter||'All projects',appFilter,platformFilter,serverTypeFilter,osFilter,monitorFilter,statusFilter,query]).filter(Boolean).join(' · ')})});
      if(!res.ok)throw Error((await res.json().catch(()=>null))?.error||`HTTP ${res.status}`);const url=URL.createObjectURL(await res.blob());const a=document.createElement('a');a.href=url;a.download=`DI-Inventory-${k}-${new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Jakarta",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date())}.${format}`;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);toast('Export prepared');
    }catch(e){toast((e as Error).message);}finally{setExportBusy(false);}
  }
  function ExportMenu(k:Kind,scopeRows?:Rec[]){return <details className="export-menu"><summary aria-disabled={exportBusy} aria-label="Export inventory" title="Export inventory"><svg viewBox="0 0 24 24" width="19" height="19" stroke="currentColor" fill="none" strokeWidth="1.7"><path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/></svg></summary><div>{[['xlsx','Excel (.xlsx)'],['pdf','PDF (.pdf)'],['csv','CSV (.csv)']].map(([format,label])=><button key={format} disabled={exportBusy} onClick={e=>{e.currentTarget.closest('details')?.removeAttribute('open');void exportInventory(k,format,scopeRows);}}><DocumentFileIcon name={"export."+format}/> {label}</button>)}</div></details>;}
  function exportCSV(k: Kind,scopeRows?:Rec[]) {
    const rows = scopeRows??sortedRows(k, filtered(k));
    let keys = [...new Set(rows.flatMap((r) => Object.keys(r)))];
    if (k === "server") keys = [...new Set([...keys.filter(x=>x!=="appPlatform"),"monitoringTools","monitoringStatus"])];
    if (!keys.length) keys = (fieldsets[k] as FieldDef[]).map((x) => x[0]);
    if(k=== "proxy")keys=[...new Set([...keys,"sourceNAT","destNAT"])];
    const q = (x: unknown) => '"' + (Array.isArray(x) ? x.join("; ") : String(x ?? "")).replace(/^[\s]*[=+@-]/, (m) => "'" + m).replace(/"/g, '""') + '"';
    const csv = [keys.concat("computedStatus").map(q).join(","), ...rows.map((r) => keys.map((key) => q(k === "server" && key === "monitoringStatus" ? monitoringState(r) : k === "server" && key === "monitoringTools" ? monitoringTools(r) : r[key])).concat(q(stateOf(k, r, config))).join(","))].join("\r\n");
    download(`DI-Inventory-${k}-${new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Jakarta",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date())}.csv`, "\uFEFF" + csv, "text/csv;charset=utf-8");
    toast("CSV export prepared");
  }

  // ---- review (jump to a record) ------------------------------------------
  const review = useCallback((k: Kind, id: string) => {
    setModal(null); setProjectFilter(""); setAppFilter(""); setPlatformFilter("");
    setPage(k); setEnv(""); setQuery(""); setStatusFilter(""); setSortKey(""); setOsFilter(""); setMonitorFilter(""); setQualityFilter(""); setServerTypeFilter("");
    // env/scope filters were just cleared, so the displayed list is the full set.
    const index = data[k].findIndex((r) => r.id === id);
    setPg(index < 0 ? 1 : Math.floor(index / SIZE) + 1);
    setExpanded(id);
    requestAnimationFrame(() => document.querySelector(".selectedrow")?.scrollIntoView({ behavior: "smooth", block: "start" }));
  }, [data]);

  // ---- diagram actions -----------------------------------------------------
  const addDiagram = useCallback(async (d: Partial<DiagramRec>) => {
    try { const created = await api.createDiagram(d); setDiagrams((p) => [...p, created]); return created; }
    catch (e) { toast(e instanceof Error ? e.message : "Diagram upload failed."); }
  }, [toast]);
  const updateDiagram = useCallback(async (id: string, meta: Partial<DiagramRec>) => {
    const up = await api.updateDiagram(id, meta); setDiagrams((p) => p.map((x) => (x.id === id ? up : x))); return up;
  }, [toast]);
  const removeDiagram = useCallback(async (id: string) => {
    try { await api.removeDiagram(id); setDiagrams((p) => p.filter((x) => x.id !== id)); }
    catch (e) { toast(e instanceof Error ? e.message : "Diagram remove failed."); }
  }, [toast]);

  // ---- tools portal --------------------------------------------------------
  const openToolModal = (id?: string) => {
    setLogoOpen(false);
    setToolLogo(id ? (tools.find((t) => t.id === id)?.logo || "") : "");
    setToolModal({ id });
  };
  async function saveTool(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const v = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    const editing = toolModal?.id;
    if (!v.name?.trim()) { toast("Tool name is required."); return; }
    if (!v.url?.trim()) { toast("Tool link is required."); return; }
    if (!(await ask({ title: editing ? "Save tool" : "Add tool", message: `${editing ? "Save changes to" : "Add"} "${v.name.trim()}" to the portal?`, confirmLabel: editing ? "Save" : "Add" }))) return;
    const payload: Partial<ToolRec> = { name: v.name.trim(), url: v.url.trim(), category: (v.category || "").trim(), project: v.project || null, logo: toolLogo };
    try {
      if (editing) { const up = await api.updateTool(editing, payload); setTools((p) => p.map((x) => (x.id === editing ? up : x))); }
      else { const created = await api.createTool(payload); setTools((p) => [...p, created]); }
      setToolModal(null); setToolLogo(""); toast("Tool saved");
    } catch (err) { toast(err instanceof Error ? err.message : "Save failed"); }
  }
  async function removeTool(t: ToolRec) {
    if (!(await ask({ title: "Remove tool", message: `Remove "${t.name}" from the portal?`, confirmLabel: "Remove", danger: true }))) return;
    try { await api.removeTool(t.id); setTools((p) => p.filter((x) => x.id !== t.id)); toast("Tool removed"); }
    catch (err) { toast(err instanceof Error ? err.message : "Remove failed"); }
  }
  function onLogoFile(f?:File) {
    setLogoOpen(false);
    if (!f) return;
    if (!/^image\//.test(f.type)) { toast("Please choose an image file (PNG, SVG, JPG…)."); return; }
    if (f.size > 512 * 1024) { toast("Logo is too large (max 512 KB)."); return; }
    const reader = new FileReader();
    reader.onload = () => setToolLogo(String(reader.result || ""));
    reader.onerror = () => toast("Could not read that image.");
    reader.readAsDataURL(f);
  }

  // ==========================================================================
  //  Shared render helpers
  // ==========================================================================
  const sortCol = (key: string, k:Kind) => { if (!sortKey && k === "server" && key === "project") {setSortKey(key);setAscending(false);} else if (sortKey === key) setAscending((a) => !a); else { setSortKey(key); setAscending(true); } setPg(1); };

  function sortValue(k: Kind, r: Rec, key: string) {
    if (key === "status" || key === "state") return stateOf(k, r, config);
    if (key === "reminder") return daysLeft(r.expiry);
    if (key === "monitoringTools") return monitoringTools(r).length ? monitoringTools(r).join(", ") : monitoringState(r);
    return key === "project" ? r.project : r[key];
  }
  function sortedRows(k: Kind, rows: Rec[]) {
    return sortKey ? rows.slice().sort((a,b) => compareValues(sortValue(k,a,sortKey), sortValue(k,b,sortKey), ascending) || (k === "server" ? projectOrder(a,b) : 0)) : k === "server" ? rows.slice().sort(projectOrder) : rows.slice();
  }
  function fieldInputs(k: Kind, r: Rec) {
    const vipForm=k==="proxy"&&(String(r.recordType)==="vip"||proxyTab==="vip");
    const defs:FieldDef[]=vipForm?[["project","Project"],["app","Application"],["name","Connection name"],["type","Type",["Incoming","Outgoing"]],["vip","VIP"],["env","Environment"],["status","Status",["Unverified","Verified","Inactive","Down"]],["remark","Remark","long"]]:(fieldsets[k] as FieldDef[]);
    const fields=defs.map(([key,label,type]):FieldDef=>{const caption=k==='license'&&key==='app'?'Product':k==='license'&&key==='type'?'License type / SKU':k==='ssl'&&key==='type'?'Certificate scope':label;return type===undefined?[key,caption]:[key,caption,type];});
    if(k==='ssl')fields.splice(fields.findIndex(x=>x[0]==='type')+1,0,['trustType','Trust type',[...SSL_TRUST_TYPES]]);
    return fields.map(([key, label, type]) => {
      const cur = r[key] != null ? String(r[key]) : "";
      if(k==="server" && key==="virtualization")return <ServerTypeField key={`server-type-${r.id||"new"}`} value={cur} options={Array.isArray(type)?type:[]} canEdit={canEdit}/>;
      if(k==="server" && key==="platform")return <ContainerNetworkFields key={`network-${r.id||"new"}`} row={r} rows={data.server} canEdit={canEdit}/>;
      if(k==="server" && ["docker0","docker_gwbridge","docker_swarm","docker_ingress"].includes(key))return null;
      if(k==="ssl" && ["cn","expiry","type"].includes(key) && r.certificateInfo) return <label className="field" key={key}>{label}<input name={key} type={type==="date"?"date":"text"} value={cur} readOnly/><span className="sub">Detected from uploaded certificate</span></label>;
      if(key==="project")return <label className="field" key={key}>Project<ProjectSelect names={projectNames} value={cur||projectFilter}/></label>;
      if(k==="ssl"&&["cert","key","csr"].includes(key)){
        const m=r["file_"+key] as {name?:string;status?:string}|undefined;
        return <div className="field" key={key}><label>{label}<select name={key} defaultValue={m?.status==="Uploaded to S3"?"Stored":cur||"Unverified"}>{["Unverified","Stored","Not stored"].map(x=><option key={x}>{x}</option>)}</select></label>
          <SSLFilePicker key={`${r.id||"new"}-${key}`} slot={key} accept={key==="cert"?".crt,.cer,.cert,.pem":key==="key"?".key,.pem":".csr,.pem"} disabled={!canEdit||!s3Ready||(key==="key"&&!isAdmin)}/>
          {m?.name&&<span className="sub">{m.name} {m.status==="Uploaded to S3"&&(key!=="key"||isAdmin)&&<a href={appPath(`/api/s3/download?id=${encodeURIComponent(String(r.id))}&scope=${key}`)} download>Download</a>}</span>}
          {key==="key"&&<span className="sub">Admin only · AES-256-GCM application encryption</span>}{!s3Ready&&<span className="sub">Configure S3 first</span>}</div>;
      }
      return (
        <label className={`field ${type === "long" ? "wide" : ""}`} key={key}>
          {key === "os" || key === "platform" || key === "virtualization" ? <span className="technology-field-heading">{label} <TechnologyLogo value={cur} kind={key === "os" ? "os" : "platform"} size={18} /></span> : label}
          {Array.isArray(type) ? (
            <select name={key} defaultValue={key==='trustType'?sslTrustLabel(cur):cur}>
              {[...new Set([...type, ...(cur && key!=='trustType' ? [cur] : [])])].map((x) => <option key={x} value={x}>{x}</option>)}
            </select>
          ) : type === "long" ? (
            <textarea name={key} defaultValue={cur} key={k==="ssl"&&key==="dns"?cur:undefined} />
          ) : (
            <input name={key} type={type === "date" ? "date" : "text"} defaultValue={cur}
              required={key === (k === "proxy" ? "name" : "app")} readOnly={key === "updated"} />
          )}
        </label>
      );
    });
  }

  function ApprovalBox({ r }: { r: Rec }) {
    return (
      <div className="sectionbox">
        <b>Renewal approval checklist</b>
        <div className="sub">Editable workflow example · check only verified approvals. FPPB number is recorded separately above.</div>
        <div className="checkgrid">
          {approvalFields.map(([k, label]) => (
            <label key={k}><input name={k} type="checkbox" defaultChecked={r[k] === "Yes"} />{label}</label>
          ))}
        </div>
      </div>
    );
  }

  const s3Ready = config.s3.enabled && Boolean(config.s3.bucket);

  async function stageFile(r: Rec, kind: "cert" | "key" | "csr", f: File):Promise<string | null> {
    const allowed: Record<string, RegExp> = { cert: /\.(crt|cer|cert|pem)$/i, key: /\.(key|pem)$/i, csr: /\.(csr|pem)$/i };
    if (!allowed[kind].test(f.name) || f.size > 10 * 1024 * 1024) return "Invalid file extension or size exceeds 10 MB";

    if (s3Ready) {
      try {
        const form = new FormData();
        form.append("file", f);
        form.append("scope", "ssl/" + kind);
        form.append("recordId", String(r.id));
        const res = await api.uploadS3(form);
        setData(prev => ({ ...prev, ssl: prev.ssl.map(row => row.id === r.id ? res.record : row) }));
        return null;
      } catch (e) { return e instanceof Error ? e.message : "S3 upload failed."; }
    }

    return "S3 not configured — enable S3 before uploading files.";
  }
  function selectedSslFiles(form:HTMLFormElement){const fd=new FormData(form);return (["cert","key","csr"] as const).flatMap(slot=>{const file=fd.get(`ssl_upload_${slot}`);return file instanceof File&&file.size>0?[{slot,file}]:[];});}
  async function saveWithFiles(k:Kind,v:Rec,isNew:boolean,files:ReturnType<typeof selectedSslFiles>){
    setRecordBusy(true);
    try {
      const saved=await persist(k,v,isNew);
      const errors:string[]=[];
      if(!saved)return {saved,complete:false,errors};
      for(const {slot,file} of files){const error=await stageFile(saved,slot,file);if(error)errors.push(`${slot.toUpperCase()}: ${error}`);}
      if(files.length&&!errors.length)toast("All selected files uploaded to S3");
      return {saved,complete:errors.length===0,errors};
    } finally {setRecordBusy(false);}
  }

  async function inspectStored(r: Rec) {
    if(recordBusy || !canEdit || !s3Ready || !r.id)return;
    setRecordBusy(true);
    try {
      const updated=await api.inspectCertificate(String(r.id));
      setData(prev=>({...prev,ssl:prev.ssl.map(row=>row.id===r.id?updated:row)}));
      toast("Certificate metadata detected from S3");
    } catch(e){toast(e instanceof Error?e.message:"Certificate inspection failed");}
    finally{setRecordBusy(false);}
  }
  function inlineDetail(k: Kind, r: Rec) {
    return (
      <div className="inline-detail">
        <div className="detail-heading">
          <div>
            <h3>Record details · {val(r.host || r.app || r.name)}</h3>
            <div className="sub">{String(r.id)}{r.source ? " · " + String(r.source) : ""}</div>
          </div>
          {k === "server" && (
            <button type="button" onClick={() => { const match = [...diagrams].find((x) => norm(x.app) === norm(r.app) && norm(x.project || "Unassigned") === norm((r.project as string) || "Unassigned")); setProjectFilter((r.project as string) || ""); setAppFilter((r.app as string) || ""); setPlatformFilter(""); nav("diagram"); setSelectedDiagram(match?.id || ""); if (!match) { setQuery(String(r.app || "")); toast("No linked diagram. Import a Draw.io file and set its application."); } }}>View architecture diagram →</button>
          )}
        </div>
        {k==="ssl" && <CertificateDetails row={r} canInspect={canEdit&&s3Ready&&!recordBusy} onInspect={()=>void inspectStored(r)}/>}
        <form onSubmit={async (e) => {
          e.preventDefault();
          if(recordBusy)return;
          const form = e.currentTarget;
          const files=k==="ssl"?selectedSslFiles(form):[];
          const v=buildRecord(k,r,form);
          if (!(await ask({ title: "Save changes", message: `Save changes to this ${titles[k]} record?`, confirmLabel: "Save" }))) return;
          if (k === "license" && ["pic", "update", "note"].some((key) => String(v[key] ?? "") !== String(r[key] ?? ""))) v.updated = new Date().toISOString().slice(0, 10);
          const result=await saveWithFiles(k,v,false,files);
          if(!result.complete&&result.saved)toast(`Record saved; upload failed. ${result.errors.join("; ")}. Re-select the failed file and retry.`);
        }}>
          <div className="fields">{fieldInputs(k, r)}</div>
          {k === "server" && <MonitoringFields row={r} portal={tools} canEdit={canEdit} />}
          {k === "license" && ApprovalBox({r})}
          <div className="detail-actions">
            <button type="button" onClick={() => setExpanded("")}>Collapse</button>
            <button className="primary" type="submit" disabled={!canEdit||recordBusy}>Save changes</button>
          </div>
        </form>

      </div>
    );
  }

  function copyRecord(k:Kind,r:Rec){setModal({kind:k,copy:duplicateRecord(k,r,approvalFields.map(([key])=>key))});}
  async function deleteRecords(k:Kind,rows:Rec[]){if(actionBusy||!canEdit||!rows.length)return;if(!(await ask({title:'Delete records',message:`Delete ${rows.length} selected ${titles[k]} record(s)? Existing S3 objects are not purged.`,confirmLabel:'Delete',danger:true})))return;setActionBusy(true);let done=0;try{for(const r of rows){await api.remove(k,String(r.id));setData(prev=>({...prev,[k]:prev[k].filter(x=>x.id!==r.id)}));togglePick(k,String(r.id),false);done++;}toast(`${done} record(s) deleted`);}catch(e){toast(`${done}/${rows.length} deleted. ${(e as Error).message}`);}finally{setActionBusy(false);setExpanded('');}}
  async function downloadSsl(r:Rec){if(actionBusy)return;setActionBusy(true);try{const entries:{name:string;data:ArrayBuffer}[]=[];for(const {scope,name} of sslDownloadPlan(r,isAdmin)){const res=await fetch(appPath(`/api/s3/download?id=${encodeURIComponent(String(r.id))}&scope=${scope}`),{cache:'no-store'});if(!res.ok)throw Error((await res.json().catch(()=>null))?.error||`HTTP ${res.status}`);entries.push({name,data:await res.arrayBuffer()});}if(!entries.length)throw Error('No accessible stored SSL files.');saveBlob(makeZip(entries),zipFilename(`${r.project||'Unassigned'}-${r.app||'SSL'}.zip`,new Set()));}catch(e){toast((e as Error).message);}finally{setActionBusy(false);}}
  function DataTable({ k, rows, preview, columns }: { k: Kind; rows: Rec[]; preview: boolean; columns?: [string, string][] }) {
    const effectiveSort = sortKey || (k === "server" ? "project" : "");
    const effectiveAsc = sortKey ? ascending : true;
    const compactProxy=k==="proxy"&&!preview&&!columns;
    const proxyCols:[string,string][]=[["project","Project / Application"],["name","Connection"],["env","Env."],["type","Type"],["source","Source · IP / NAT"],["dest","Destination · IP / NAT"],["port","Port / Protocol"],["status","Status"]];
    const c: [string,string][] = (compactProxy?proxyCols:columns ?? cols(k, preview)).map(([key,label])=>[key,k==='license'&&key==='app'?'Product':k==='license'&&key==='type'?'License type / SKU':k==='ssl'&&key==='type'?'Certificate scope':label]);
    if(k==='ssl'&&!preview&&!c.some(([key])=>key==='trustType'))c.splice(c.findIndex(([key])=>key==='type')+1,0,['trustType','Trust type']);
    return (
      <div className="tablewrap">
        <table className={compactProxy ? "rc13-proxy-table" : preview ? "preview" : ""}>
          <thead>
            <tr>
              {!preview&&<th className="di-select-col"><SelectionBox label="Select all visible records" checked={rows.length>0&&rows.every(r=>picked(k).includes(String(r.id)))} onChange={v=>setSelection(old=>({...old,[k]:v?rows.map(r=>String(r.id)):[]}))}/></th>}
              {c.map(([key, label]) => (
                <th key={key} aria-sort={!preview || page === "report" ? effectiveSort === key ? effectiveAsc ? "ascending" : "descending" : "none" : undefined}>
                  {!preview || page === "report" ? <button type="button" className="sort-heading" title={`Sort ${label} ${effectiveSort === key && effectiveAsc ? "descending" : "ascending"}`} onClick={() => sortCol(key,k)}>{label}<span aria-hidden="true">{effectiveSort === key ? effectiveAsc ? "↑" : "↓" : "↕"}</span></button> : label}
                </th>
              ))}
              {!preview && <th>Action</th>}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <React.Fragment key={String(r.id)}>
                <tr className={expanded === r.id || (!preview&&picked(k).includes(String(r.id))) ? "selectedrow" : ""}>
                  {!preview&&<td className="di-select-col"><SelectionBox label={`Select ${val(r.host||r.app||r.name)}`} checked={picked(k).includes(String(r.id))} onChange={v=>togglePick(k,String(r.id),v)}/></td>}
                  {c.map(([key]) => <td key={key}>{compactProxy&&key==="project"?<div className="rc13-proxy-stack">{projectName(r)==="Unassigned"?<b>Unassigned</b>:<button type="button" className="link" onClick={()=>openProject(projectName(r))}>{projectName(r)}</button>}<small>{val(r.app)}</small></div>:compactProxy&&(key==="source"||key==="dest")?<div className="rc13-proxy-stack"><strong>{val(r[key])}</strong><span><small>IP</small> {val(r[key+"IP"])}</span><span className="rc13-nat"><small>NAT</small> {val(r[key+"NAT"])}</span></div>:compactProxy&&key==="port"?<div className="rc13-proxy-stack"><b>{val(r.port)}</b><small>{val(r.protocol)}</small></div>:key === "project" && projectName(r)!=="Unassigned" ? <button type="button" className="link" onClick={()=>openProject(projectName(r))}>{projectName(r)}</button> : key === "monitoringTools" ? isMonitoringEligible(r) ? <MonitoringCell row={r} portal={tools} /> : <span title={RESOURCE_CLASSES[resourceClass(r)]} className="sub">{resourceClass(r)==="unclassified"?"Review type":resourceClass(r)==="pending"?"Pending inventory":"N/A"} · {RESOURCE_CLASSES[resourceClass(r)]}</span> : k==='license'&&key==='app'?<LicenseBrand row={r} field={key} portal={tools}/>:k==='ssl'&&key==='app'?<span className="technology-label"><Icon k="ssl"/><span>{val(r.app)}</span></span>:k==='ssl'&&key==='trustType'?<span className={'di-cert-kind '+sslTrustColor(r.trustType)}>{sslTrustLabel(r.trustType)}</span>: <CellValue k={k} r={r} colKey={key} config={config} />}{k==="server"&&key==="host"&&<span className="inventory-quality-tags">{duplicates.has(r)&&<span className={`inventory-flag ${duplicates.get(r)?.differentIp?"red":"amber"}`} title={`${duplicates.get(r)?.count} records · ${duplicates.get(r)?.ips.join(", ")||"IP unknown"}`}>{duplicates.get(r)?.differentIp?"Duplicate · different IP":"Duplicate hostname"}</span>}{stagingSites(r).map(site=><span className="inventory-flag amber" key={site}>Staging {site}</span>)}</span>}</td>)}
                  {!preview && (
                    <td>
                      <ActionButton icon="detail" label="View details" onClick={()=>{const opening=expanded!==r.id;setExpanded(opening?String(r.id):'');if(opening&&k==='ssl'&&!r.certificateInfo&&(r.file_cert as {status?:string}|undefined)?.status==='Uploaded to S3')void inspectStored(r);}}/>
                    </td>
                  )}
                </tr>
                {!preview && expanded === r.id && (
                  <tr className="detailrow"><td colSpan={c.length + 2}>{inlineDetail(k, r)}</td></tr>
                )}
              </React.Fragment>
            ))}
          </tbody>
        </table>
        {rows.length ? null : <div className="empty">No records match your filters.</div>}
      </div>
    );
  }

  function PanelPreview({ k, rows }: { k: Kind; rows: Rec[] }) {
    return (
      <section className={k==="server"?"panel dashboard-server-preview":"panel"}>
        <div className="panelhead">
          <h2><Icon k={k} />{titles[k]}</h2>
          <button className="link" onClick={() => nav(k, true)}>View all →</button>
        </div>
        <PagedRows rows={rows}>{paged=>DataTable({k,rows:paged,preview:true,columns:k==="server"?cols(k,true).filter(([key])=>["project","app","host","env","platform","virtualization"].includes(key)):undefined})}</PagedRows>
      </section>
    );
  }

  // ---- Action Center -------------------------------------------------------
  function AlertPanel(report = false) {
    const a = allAlerts();
    const f = report || alertFilter === "All" ? a : a.filter((x) => x.level === alertFilter);
    const alertPages=Math.max(1,Math.ceil(f.length/alertSize)),currentAlertPage=Math.min(alertPage,alertPages);
    const start=report?0:(currentAlertPage-1)*alertSize,end=report?f.length:start+alertSize;
    const levels = ["All", "Expired", "Expiring soon", "Missing expiry", "Upcoming"];
    return (
      <section className="panel alertpanel">
        <div className="panelhead">
          <h2><Icon k="bell" /> Lifecycle alerts <span className="alertcount">{a.length}</span></h2>
          {report ? <span className="sub">Priority order · lifecycle alerts</span> : <span className="sub">Lifecycle alerts</span>}
        </div>
        <div className="alerttabs">
          {levels.map((l) => report ? <span key={l} className={`alert-level ${l === "Expired" ? "critical" : l === "Expiring soon" || l === "Missing expiry" ? "warning" : ""}`}>{l} <b>{l === "All" ? a.length : a.filter(x=>x.level===l).length}</b></span> : (
            <button key={l} className={alertFilter === l ? "chosen" : ""} onClick={() => { setAlertFilter(l); setAlertPage(1); }}>
              {l} {l === "All" ? a.length : a.filter((x) => x.level === l).length}
            </button>
          ))}
        </div>
        <div className="tablewrap">
          <table>
            <thead><tr><th>Alert / Application</th><th>Due</th><th>PIC</th><th>Next action</th></tr></thead>
            <tbody>
              {f.slice(start,end).map(({ k, r, level }, i) => (
                <tr key={i}>
                  <td><Pill value={level} /><div><b>{String(r.app)}</b></div><div className="sub">{(r.project as string) || "Unassigned"} · {titles[k]} · {val(r.env)}</div></td>
                  <td>{reminder(r, config)}<div className="sub">{val(r.expiry)}</div></td>
                  <td>{val(r.pic)}</td>
                  <td><span className="alert-action-text">{level === "Missing expiry" ? "Confirm expiry date" : level === "Expired" ? "Escalate renewal" : "Coordinate renewal"}</span> <button className="mini no-print" onClick={() => review(k, String(r.id))}>Review</button></td>
                </tr>
              ))}
            </tbody>
          </table>
          {f.length ? null : <div className="empty">{!report && alertFilter !== "All" && a.length ? "No alerts at this priority." : filtered("license",false).length + filtered("ssl",false).length ? "No recorded expiry alerts in this scope." : "No license or SSL records in this scope. Expiry risk cannot be assessed."}</div>}
        </div>
        {report?<div className="pagination">{f.length} alerts</div>:<Pagination total={f.length} page={currentAlertPage} size={alertSize} onPage={setAlertPage} onSize={s=>{setAlertSize(s);setAlertPage(1);}}/>}
      </section>
    );
  }

  // ---- Scope bar -----------------------------------------------------------
  function clearFilters() {
    setProjectFilter(""); setAppFilter(""); setPlatformFilter(""); setServerTypeFilter(""); setEnv(""); setOsFilter(""); setMonitorFilter(""); setQualityFilter(""); setStatusFilter(""); setQuery(""); setPg(1); setExpanded("");
  }
  function selectSummary(field: SummaryField, label: string) {
    nav("server", true);
    if (field === "os") setOsFilter(label);
    if (field === "platform") setPlatformFilter(label);
    if (field === "virtualization") setServerTypeFilter(label);
    if (field === "project") setProjectFilter(label);
  }
  function openQuality(key: string) { nav("server", true); setQualityFilter(previous=>combineQuality(previous,key)); }
  function openLifecycle(k:Kind,label:string){nav(k,true);setStatusFilter(label);}
  function qualityLabel(key:string){return qualityParts(key).map(part=>QUALITY_FILTERS[part] || (part.startsWith("env:")?`Environment: ${part.slice(4)}`:part.startsWith("app:")?`Application: ${part.slice(4)}`:part)).join(" + ");}
  function chartProps(){return {onEnvironment:(label:string)=>openQuality("env:"+label),onLicense:(label:string)=>openLifecycle("license",label),onSsl:(label:string)=>openLifecycle("ssl",label)};}

  function ScopeBar(actions?: React.ReactNode) {
    const serverScope = ["dashboard", "server", "report", "actions"].includes(page);
    const pool: Rec[] = page === "diagram" ? ([...diagrams] as unknown as Rec[]) : (data[page as Kind] || Object.values(data).flat());
    const scoped = pool.filter(r=>matchesEnv(r,env));
    const projects = [...new Set([...projectNames, ...scoped.map(projectName)])].sort();
    const apps = [...new Set([...scoped,...data.server.filter(r=>matchesEnv(r,env))].filter(r=>!projectFilter || projectName(r)===projectFilter).map(r=>String(r.app || "")).filter(Boolean))].sort();
    const platformRows = scoped.filter(r=>(!projectFilter || projectName(r)===projectFilter) && (!appFilter || r.app===appFilter));
    const platforms = [...new Set(platformRows.flatMap(r=>platformFamilies(r.platform)))].sort();
    const serverTypes=[...new Set(data.server.map(r=>technology(r.virtualization,"platform").family))].sort();
    const osOptions = [...new Set(data.server.map(r=>family(r,"os")))].sort();
    const sel = (value: string, label: string, items: string[], onChange: (v: string) => void) => {
      const opts = value && !items.includes(value) ? [...items, value] : items;
      return <select aria-label={label} value={value} onChange={e=>{onChange(e.target.value);setPg(1);setExpanded("");}}><option value="">All {label}</option>{opts.map(x=><option key={x} value={x}>{x}</option>)}</select>;
    };
    const active = [env, projectFilter, appFilter, platformFilter, serverScope ? serverTypeFilter : "", serverScope ? osFilter : "", serverScope ? monitorFilter : "", serverScope ? qualityFilter : "", statusFilter, query].filter(Boolean);
    return <div className="scope scope-v2">
      <strong>FILTER BY</strong>
      {sel(env, "environments", envOptions, setEnv)}
      {sel(projectFilter, "projects", projects, v=>{setProjectFilter(v);setAppFilter("");setPlatformFilter("");})}
      {sel(appFilter, "applications", apps, v=>{setAppFilter(v);setPlatformFilter("");})}
      <span className="technology-filter"><TechnologyLogo value={platformFilter} kind="platform" size={16}/>{sel(platformFilter,"platforms",platforms,setPlatformFilter)}</span>
      {serverScope && sel(serverTypeFilter,"server types",serverTypes,setServerTypeFilter)}
      {serverScope && sel(osFilter,"OS",osOptions,setOsFilter)}
      {serverScope && <select aria-label="Monitoring filter" value={monitorFilter} onChange={e=>{setMonitorFilter(e.target.value);setPg(1);setExpanded("");}}><option value="">All monitoring</option>{["Recorded","Unknown","Not monitored"].map(x=><option key={x}>{x}</option>)}{MONITORING_TOOLS.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select>}
      {serverScope && <select aria-label="Inventory quality filter" value={qualityFilter} onChange={e=>{setQualityFilter(e.target.value);setPg(1);setExpanded("");}}><option value="">All quality / resource types</option>{Object.entries(QUALITY_FILTERS).map(([key,label])=><option key={key} value={key}>{label}</option>)}{qualityFilter&&!Object.hasOwn(QUALITY_FILTERS,qualityFilter)&&<option value={qualityFilter}>{qualityLabel(qualityFilter)}</option>}</select>}
      <button onClick={clearFilters}>Clear all{active.length ? ` (${active.length})` : ""}</button>
      {actions && <div className="scope-actions actions">{actions}</div>}
    </div>;
  }
  function CoveragePanel(rows: Rec[]) {
    const m=qualitySummary(rows,duplicates);
    const totals=[{key:"recorded",label:"Monitoring recorded",n:m.recorded},{key:"unmonitored",label:"Not monitored",n:m.notMonitored,red:true},{key:"unknown",label:"Unknown coverage",n:m.unknown,red:true},{key:"excluded",label:"Excluded / pending",n:m.excluded}];
    return <section className="panel coverage-panel"><div className="panelhead"><h2><DashboardIcon name="recorded"/> Monitoring &amp; data quality</h2><button type="button" className="link" onClick={()=>openQuality("actionable")}>{fmt(m.affected)} resources requiring review →</button><span className="sub">{fmt(m.eligible)} applicable · recorded, not live</span></div><div className="coverage-content">
      <div className="coverage-totals quality-totals">{totals.map(t=><button key={t.key} type="button" className={`quality-total ${t.red&&t.n>1?"quality-red":""}`} onClick={()=>openQuality(t.key)}><span className="quality-metric-top"><DashboardIcon name={t.key}/><b>{fmt(t.n)}</b></span><span>{t.label}</span></button>)}</div>
      <div className="quality-grid">{qualityFindings(m).filter(f=>!["unmonitored","unknown"].includes(f.key)).map(item=><button type="button" className={`quality-item quality-click ${item.count?(item.priority==="High"?"critical":"warning"):""}`} key={item.key} onClick={()=>openQuality(item.key)}><div><span className="quality-icon-label"><DashboardIcon name={item.key}/><b>{item.label}</b></span><strong className={item.priority==="High"&&item.count>1?"quality-red-text":""}>{fmt(item.count)}</strong></div><p>{item.action}</p></button>)}</div><p className="quality-footnote">Virtual endpoints, pending scopes and unclassified resources are excluded from monitoring gaps. Managed services use service-level coverage, not host agents. Counts can overlap.</p>
    </div></section>;
  }

  // ==========================================================================
  //  Views
  // ==========================================================================
  function Dashboard() {
    const l = counts("license"), s = counts("ssl");
    const a = filtered("server");
    const p = filtered("proxy").filter(r=>String(r.recordType??"")!=="vip");
    const dashboardAlerts=allAlerts();
    const dashboardFindings=balancedFindings(a,duplicates,dashboardAlerts);
    const dashboardLife=lifecycleRows(filtered("license",false),filtered("ssl",false),dashboardAlerts,r=>stateOf("ssl",r,config)==="No SSL");
    return (
      <>
        <Head title="Dashboard" description={descr.dashboard} />
        {ScopeBar(<button onClick={() => nav("report", true)}>View report</button>)}
        <div className="summary dashboard-summary">
          <Stat k="server" label="Total resources" n={a.length} sub="On-prem / Cloud" onClick={() => nav("server")} />
          <Stat k="license" label="License records" n={filtered("license").length} sub={`${l.Active || 0} active · ${l.Expired || 0} expired · ${l["Expiring soon"] || 0} expiring`} onClick={() => nav("license")} />
          <Stat k="ssl" label="SSL records" n={filtered("ssl").length} sub={`${s.Expired || 0} expired · ${s.Unknown || 0} unknown`} onClick={() => nav("ssl")} />
          <Stat k="proxy" label="Proxy mappings" n={p.length} sub="Connectivity not live-verified" onClick={() => nav("proxy")} />
        </div>
        <PrioritySummary findings={dashboardFindings} onOpen={key=>{reportFocus.current=key;nav("report",true);}}/>
        <div className="rc13-dashboard-overview"><MonitoringVisibility rows={a} duplicates={duplicates} onOpen={openQuality}/><DashboardLifecycle life={dashboardLife} onOpen={level=>{nav("actions",true);setAlertFilter(level);setAlertPage(1);}}/></div>
        <DashboardValidation findings={dashboardFindings} onOpen={openQuality}/>
        <h2 className="rc13-section-title">Inventory distribution</h2>
        <DashboardDistribution rows={a} proxyRows={p} onSelect={selectSummary} onEnvironment={label=>openQuality("env:"+label)} onProxy={label=>{nav("proxy",true);setAppFilter(label==="Unknown"?"":label);}}/>
      </>
    );
  }

  function ListPage({ k, project }: { k: Kind; project?:string }) {
    const scoped=project?data[k].filter(r=>projectName(r)===project&&(!query||Object.values(r).some(v=>String(v).toLowerCase().includes(query.toLowerCase())))&&(!statusFilter||stateOf(k,r,config)===statusFilter)&& (k!=="server"||(!serverTypeFilter||technology(r.virtualization,"platform").family===serverTypeFilter))):filtered(k);
    const vipView = k === "proxy" && !project && proxyTab === "vip";
    const vipCols: [string, string][] = [["project","Project"],["app","Application"],["name","Connection"],["type","Type"],["vip","VIP"]];
    const proxyScoped = k === "proxy" ? scoped.filter((r) => (String(r.recordType ?? "") === "vip") === vipView) : scoped;
    const all = sortedRows(k, proxyScoped);
    const n = Math.max(1,Math.ceil(all.length/SIZE)), detailIndex=expanded?all.findIndex(r=>String(r.id)===expanded):-1, cur=detailIndex>=0?Math.floor(detailIndex/SIZE)+1:Math.min(pg,n);
    const statusOpts=[...new Set(data[k].map(r=>stateOf(k,r,config)))].sort();
    const chosen=all.slice((cur-1)*SIZE,cur*SIZE).filter(r=>picked(k).includes(String(r.id))),one=chosen.length===1?chosen[0]:undefined;
    return <>
      {!project&&<Head title={titles[k]} description={descr[k]}/>}
      {k==="proxy"&&!project&&<div className="workspace-tabs" role="tablist" aria-label="Proxy MBB"><button role="tab" aria-selected={proxyTab==="connections"} className={proxyTab==="connections"?"chosen":""} onClick={()=>{setProxyTab("connections");setPg(1);clearPick("proxy");setExpanded("");}}>Connections</button><button role="tab" aria-selected={proxyTab==="vip"} className={proxyTab==="vip"?"chosen":""} onClick={()=>{setProxyTab("vip");setPg(1);clearPick("proxy");setExpanded("");}}>VIP List</button></div>}
      {!project&&ScopeBar()}
      {k === "license" && <div className="notice"><b>Owner</b> = accountable application/license owner. <b>PIC renewal</b> = person handling renewal.</div>}
      {k === "ssl" && <div className="notice">Add or edit a record to upload files. Certificate metadata is detected automatically. Open Files / Details to inspect existing stored certificates. {s3Ready ? "S3 configured." : "Enable S3 in Settings first."}</div>}
      {expanded&&detailIndex<0&&<p className="notice" role="alert">Record unavailable in the current scope. <button onClick={()=>setExpanded("")}>Close detail</button></p>}
      <section className="panel">
        <div className="toolbar di-record-toolbar"><b>{vipView?"VIP inventory":`${titles[k]} records`}</b>{project&&k==="server"&&<select aria-label="Server Type filter" value={serverTypeFilter} onChange={e=>{setServerTypeFilter(e.target.value);setPg(1);setExpanded("");}}><option value="">All server types</option>{[...new Set(data.server.filter(r=>projectName(r)===project).map(r=>technology(r.virtualization,"platform").family))].sort().map(t=><option key={t}>{t}</option>)}</select>}<select aria-label="Status filter" value={statusFilter} onChange={e=>{setStatusFilter(e.target.value);setPg(1);setExpanded("");}}><option value="">All statuses</option>{statusOpts.map(x=><option key={x}>{x}</option>)}</select><div className="di-record-actions"><>{!project&&k==="server"&&canEdit&&<ServerImport onImported={reload}/>} {ExportMenu(k,project?all:undefined)}<ActionBar count={chosen.length} onClear={()=>clearPick(k)}><ActionButton icon="add" label="Add record" disabled={!canEdit||actionBusy} onClick={()=>setModal({kind:k})}/><ActionButton icon="edit" label="Edit selected record" disabled={!canEdit||!one||actionBusy} onClick={()=>one&&setModal({kind:k,id:String(one.id)})}/><ActionButton icon="duplicate" label="Duplicate as new draft" disabled={!canEdit||!one||actionBusy} onClick={()=>one&&copyRecord(k,one)}/><ActionButton icon="detail" label="Show details" disabled={!one} onClick={()=>one&&setExpanded(String(one.id))}/>{k==='ssl'&&<ActionButton icon="download" label={isAdmin?'Download SSL ZIP (certificate, CSR and key)':'Download SSL ZIP (certificate and CSR only)'} disabled={!one||actionBusy} onClick={()=>one&&void downloadSsl(one)}/>}<ActionButton icon="delete" label="Delete selected records" danger disabled={!canEdit||!chosen.length||actionBusy} onClick={()=>void deleteRecords(k,chosen)}/></ActionBar></></div></div>
        {DataTable({k,rows:all.slice((cur-1)*SIZE,cur*SIZE),preview:false,columns:vipView?vipCols:undefined})}
        <Pagination total={all.length} page={cur} size={SIZE} onPage={p=>{setExpanded("");clearPick(k);setPg(p);}} onSize={size=>{setInventorySize(size);setExpanded("");clearPick(k);setPg(1);}}/>
      </section>
    </>;
  }

  function Report() {
    const a = filtered("server", false);
    const l = filtered("license",false), ssl = filtered("ssl",false);
    const lifecycle=allAlerts();
    const reportFindings=balancedFindings(a,duplicates,lifecycle);
    const life=lifecycleRows(l,ssl,lifecycle,r=>stateOf("ssl",r,config)==="No SSL");
    const priorities=priorityCounts(reportFindings);
    const openEvidenceInventory=(key:string)=>{if(key.startsWith("lifecycle:")){nav("actions",true);setAlertFilter(key.slice(10));setAlertPage(1);}else openQuality(key);};
    const reportOpen=(key:string)=>{if(key==="actionable")openQuality(key);else if(key==="all-records")nav("server",true);else if(["High","Review","Upcoming"].includes(key)||reportFindings.some(f=>f.key===key))focusFinding(key);else openQuality(key);};
    const scope = [env || "All environments", projectFilter || "All projects", appFilter || "All applications", platformFilter || "All platforms", serverTypeFilter && `Server Type: ${serverTypeFilter}`, osFilter && `OS: ${osFilter}`, monitorFilter && `Monitoring: ${monitorFilter}`, qualityFilter && qualityLabel(qualityFilter), query && `Search: ${query}`].filter(Boolean).join(" · ");
    const snapshot=()=>reportSnapshot(a,duplicates,reportFindings,life,scope,new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Jakarta",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date()));
    async function exportReport(format:string){if(format==='pdf'){setReportPrint("unified");return;}if(format==='csv'){exportCSV("server",a);return;}if(exportBusy)return;setExportBusy(true);try{const body:ReportSnapshot=snapshot();const res=await fetch(appPath('/api/report-export'),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({format,snapshot:body})});if(!res.ok)throw Error((await res.json().catch(()=>null))?.error||`HTTP ${res.status}`);const url=URL.createObjectURL(await res.blob());const link=document.createElement('a');link.href=url;link.download=`DI-Workspace-Infrastructure-Inventory-Report-${body.date}.${format}`;document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);toast('Report export prepared');}catch(e){toast((e as Error).message);}finally{setExportBusy(false);}}
    const sheet = (number:string,title:string,description:string,body:React.ReactNode) => <section className={"report-sheet sheet-"+number} key={number}><div className="report-sheet-heading"><span>DI WORKSPACE · DIGITAL INFRASTRUCTURE · {"INFRASTRUCTURE INVENTORY REPORT"}</span><h2>{number} / {title}</h2><p>{description}</p><small>{scope} · {new Date().toLocaleDateString("en-GB",{timeZone:"Asia/Jakarta"})} WIB</small></div>{body}<div className="report-sheet-footer">Internal use only · {title} · Recorded inventory, not live validation</div></section>;
    return <div className={"report-page report-book" + (reportPrint ? " print-" + reportPrint : "")}>
      <Head title="Report" description="Prioritized inventory findings, renewal alerts and recommended actions."/>
      {ScopeBar(<details className="export-menu"><summary className="primary flat-icon-label" aria-label="Export report"><ActionGlyph icon="download"/>Export report</summary><div>{[['pptx','PowerPoint (.pptx)'],['docx','Word (.docx)'],['xlsx','Excel (.xlsx)'],['pdf','PDF (print report)'],['csv','CSV (server inventory)']].map(([format,label])=><button key={format} disabled={exportBusy} onClick={e=>{e.currentTarget.closest('details')?.removeAttribute('open');void exportReport(format);}}><DocumentFileIcon name={'report.'+format}/> {label}</button>)}</div></details>)}
      {sheet("01","Executive summary","Recorded strengths, exceptions and recommended management focus.",<><BalancedOverview rows={a} duplicates={duplicates} findings={reportFindings} life={life} onOpen={reportOpen}/><Assessment rows={a} duplicates={duplicates} onOpen={openQuality}/></>)}
      {sheet("02","License & SSL lifecycle","Full recorded lifecycle, including unexpired records and upcoming renewals.",<LifecycleAssessment life={life} onRecord={review}/>)}
      {sheet("03","Findings & recommended actions","Priority, cases, evidence and recommended owner.",<><section className="panel report-section evidence-summary" id={evidenceTarget("summary")} tabIndex={-1}><div className="panelhead"><h2>Key findings &amp; recommended actions</h2><span className="sub">Categories may overlap</span></div><div className="evidence-quick-links no-print">{(['High','Review','Upcoming'] as const).map(p=><button key={p} type="button" className={'evidence-priority-link '+p.toLowerCase()} onClick={()=>focusFinding(p)}>{p} · {priorities[p]} cases →</button>)}<button type="button" onClick={()=>focusFinding("all")}>All evidence ↓</button></div><div className="tablewrap"><table className="quality-findings"><thead><tr><th>Finding ID</th><th>Priority</th><th>Finding</th><th>Cases / records</th><th>Recommended action</th><th>Suggested owner</th></tr></thead><tbody>{reportFindings.map(f=><tr key={f.key}><td>{f.id}</td><td><button type="button" className={'evidence-priority-link '+f.priority.toLowerCase()} onClick={()=>focusFinding(f.priority)}>{f.priority}</button></td><td><button className="link" onClick={()=>focusFinding(f.key)}>{f.label}</button></td><td><button className="link" onClick={()=>focusFinding(f.key)}>{f.cases} / {f.count} →</button></td><td>{f.action}</td><td>{f.owner}</td></tr>)}</tbody></table>{!reportFindings.length&&<div className="empty">No recorded findings in this scope.</div>}</div></section><ReportFindings findings={reportFindings} onRecord={review} onInventory={openEvidenceInventory} scope={scope}/></>)}
      {sheet("04","Inventory distribution","Technology and project distribution in the selected scope.",<><ManagementPortfolio rows={a} onEnvironment={e=>openQuality("env:"+e)} onProject={p=>selectSummary("project",p)} onServerType={v=>selectSummary("virtualization",v)} onOS={v=>selectSummary("os",v)} onPlatform={v=>selectSummary("platform",v)}/><p className="quality-footnote">Platform membership may exceed inventory count. Excel includes full inventory and lifecycle registers. Inventory records are not unique physical hosts.</p></>)}
      <p className="report-footer">Source: DI Workspace · counts reflect recorded data and the selected filters. Monitoring and lifecycle data are not live validation.</p>
    </div>;
  }

  function ToolsView(project?:string) {
    const q = query.trim().toLowerCase();
    const shown = tools.filter((t) => (!project||t.project===project) && (!q || `${t.name} ${t.category} ${t.url} ${t.project||""}`.toLowerCase().includes(q)));
    const open = (url: string) => window.open(url, "_blank", "noopener,noreferrer");
    const chosen=shown.filter(t=>picked("tools").includes(t.id)),one=chosen.length===1?chosen[0]:undefined;
    // Clean, read-only list by default. Editors toggle "Manage" to reveal
    // selection checkboxes and the edit / delete action bar.
    const manage = canEdit && manageTools;
    const leaveManage = () => { setManageTools(false); clearPick("tools"); };
    const actions = !canEdit ? undefined : manageTools ? (
      <ActionBar count={chosen.length} onClear={()=>clearPick('tools')}>
        <ActionButton icon="add" label="Add tool" disabled={!canEdit||actionBusy} onClick={()=>openToolModal()}/>
        <ActionButton icon="edit" label="Edit tool" disabled={!canEdit||!one||actionBusy} onClick={()=>one&&openToolModal(one.id)}/>
        <ActionButton icon="duplicate" label="Duplicate tool" disabled={!canEdit||!one||actionBusy} onClick={()=>{if(one){setToolLogo(one.logo);setToolModal({copy:one});}}}/>
        {!project&&<ActionButton icon="detail" label="Tool details" disabled={!one} onClick={()=>one&&setters.setDetail({detailId:one.id})}/>}
        <ActionButton icon="open" label="Open tool" disabled={!one} onClick={()=>one&&open(one.url)}/>
        <ActionButton icon="delete" label="Delete selected tool" danger disabled={!canEdit||!one||actionBusy} onClick={()=>one&&void removeTool(one)}/>
        <button type="button" className="di-tool-manage-toggle active" onClick={leaveManage}>Done</button>
      </ActionBar>
    ) : (
      <div className="di-action-bar">
        <ActionButton icon="add" label="Add tool" disabled={!canEdit||actionBusy} onClick={()=>openToolModal()}/>
        <ActionButton icon="manage" label="Manage tools" pressed={manageTools} onClick={()=>setManageTools(true)}/>
      </div>
    );
    return (
      <>
        {project?<div className="toolbar di-record-toolbar"><b>Tools · {project}</b><div className="di-record-actions">{actions}</div></div>:<Head title={titles.tools} description={descr.tools} actions={actions} />}
        {tools.length === 0 ? (
          <div className="empty">No tools yet.{canEdit ? " Click " : " Ask an editor to use "}<b>the add icon</b> to add one (logo, name &amp; link).</div>
        ) : shown.length === 0 ? (
          <div className="empty">{project&&!q?"No tools linked to this project.":`No tools match “${query}”.`}</div>
        ) : (
          <section className="panel toolsection">

            <PagedRows rows={shown} onChange={()=>clearPick("tools")} key={query}>{paged=><div className="tablewrap"><table className="di-tool-directory">
              <thead><tr>{manage && <th className="di-select-col"/>}<th>Application name</th><th>Project</th><th>URL</th><th>Tag</th></tr></thead>
              <tbody>{paged.map((t) => (
                <tr key={t.id}>
                  {manage && <td className="di-select-col"><SelectionBox label={`Select ${t.name}`} checked={picked("tools").includes(t.id)} onChange={v=>setSelection(old=>({...old,tools:v?[t.id]:[]}))}/></td>}
                  <td><a className="di-tool-link" href={t.url} target="_blank" rel="noopener noreferrer" title={t.url}>
                    <span className="toollogo">
                      {/manage\s*engine/i.test(t.name) ? <img src={appPath("/icons/manageengine.webp")} alt="ManageEngine"/> : t.logo
                        ? <img src={t.logo} alt={t.name} />
                        : <span className="toolinitial">{t.name.slice(0, 2).toUpperCase()}</span>}
                    </span><strong>{t.name}</strong>
                  </a></td>
                  <td>{t.project?<button type="button" className="link" onClick={()=>openProject(t.project!)}>{t.project}</button>:<span className="sub">Unassigned</span>}</td><td><a className="toolrow-url" href={t.url} target="_blank" rel="noopener noreferrer">{t.url}</a></td>
                  <td>{t.category.trim() && <span className="kc-tag category">{t.category.trim()}</span>}</td>
                </tr>
              ))}</tbody>
            </table></div>}</PagedRows>
          </section>
        )}
      </>
    );
  }

  // Apply the server's (masked) config response to local state.
  const applyConfig = (saved: Config) => setConfig({ ...DEFAULT_CONFIG, ...saved });

  async function saveSection(section: "ldap" | "smtp" | "s3", values: Record<string, unknown>) {
    if (!(await ask({ title: `Save ${section.toUpperCase()} settings`, message: "Apply and store these integration settings?", confirmLabel: "Save" }))) return;
    try {
      const saved = await api.saveConfig({ [section]: values });
      applyConfig(saved);
      toast(section.toUpperCase() + " settings saved");
    } catch (e) { toast(e instanceof Error ? e.message : "Save failed"); }
  }

  async function runTest(target: "ldap" | "smtp" | "s3", values: Record<string, unknown>, extra: Record<string, unknown> = {}) {
    const isSend = extra.action === "send";
    if (!(await ask({ title: isSend ? "Send test email" : `Test ${target.toUpperCase()} connection`, message: isSend ? "Send a test email to the configured recipients?" : "Attempt a live connection with these settings?", confirmLabel: isSend ? "Send" : "Run test" }))) return;
    setTestBusy(target + (extra.action ? ":" + extra.action : ""));
    try {
      const res = await api.testIntegration(target, { [target]: values, ...extra });
      toast((res.ok ? "✓ " : "✗ ") + res.message);
    } catch (e) { toast(e instanceof Error ? e.message : "Test failed"); }
    finally { setTestBusy(""); }
  }

  const formValues = (id: string) => Object.fromEntries(new FormData(document.getElementById(id) as HTMLFormElement)) as Record<string, string>;
  const checked = (id: string, name: string) => ((document.getElementById(id) as HTMLFormElement).elements.namedItem(name) as HTMLInputElement).checked;

  function SettingsView() {
    const ldap = config.ldap, smtp = config.smtp, s3 = config.s3;
    return (
      <>
        <Head title="Settings" description={descr.settings} />
        <div className="subtabs">
          {([["reminder", "Reminders"], ["ldap", "LDAP"], ["certificates","Certificates"], ["smtp", "SMTP"], ["s3", "S3 Storage"], ["data", "Data"]] as const).map(([k, label]) => (
            <button key={k} className={settingsTab === k ? "active" : ""} onClick={() => setSettingsTab(k)}>{label}</button>
          ))}
        </div>
        {settingsTab === "reminder" && (
        <section className="panel">
          <div className="panelhead"><h2>Expiry reminder configuration</h2></div>
          <form className="setting" onSubmit={async (e) => {
            e.preventDefault();
            const form = e.currentTarget;
            const a = Number((form.elements.namedItem("warnDays") as HTMLInputElement).value);
            const b = Number((form.elements.namedItem("earlyDays") as HTMLInputElement).value);
            if (!Number.isInteger(a) || !Number.isInteger(b) || a < 1 || b < a || b > 365) { toast("Use thresholds from 1–365, with early ≥ expiry."); return; }
            if (!(await ask({ title: "Save preferences", confirmLabel: "Save" }))) return;
            api.saveConfig({ days: a, early: b }).then(applyConfig).then(() => toast("Preferences saved")).catch((err) => toast(err instanceof Error ? err.message : "Save failed"));
          }}>
            <label htmlFor="warnDays">Expiring soon threshold (days)</label>
            <input id="warnDays" name="warnDays" type="number" min={1} max={365} defaultValue={config.days} />
            <label htmlFor="earlyDays">Early reminder threshold (days)</label>
            <input id="earlyDays" name="earlyDays" type="number" min={1} max={365} defaultValue={config.early} />
            <p>The Action Center uses these thresholds. Enable SMTP below to also email reminders.</p>
            <div><button className="primary" type="submit" disabled={!isAdmin}>Save preferences</button></div>
          </form>
        </section>
        )}
        {settingsTab === "data" && (
        <section className="panel">
          <div className="panelhead"><h2>Data management</h2></div>
          <div className="setting">
            <p>All records are stored in PostgreSQL. Export downloads the current inventory as JSON. Loading the sample dataset replaces all inventory with the original ~522-server demo snapshot (users and settings are kept).</p>
            <div className="actions">
              <button disabled={!isAdmin} onClick={() => download("DI-Inventory-backup.json", JSON.stringify({ data, config, diagrams }, null, 2), "application/json")}>Export JSON backup</button>
              <button disabled={!isAdmin} onClick={async () => { if (await ask({ title: "Load sample dataset", message: "Replace ALL current inventory with the sample demo dataset (~522 servers, licenses, SSL, proxies)? Users and settings are kept.", confirmLabel: "Load", danger: true })) { try { const response = await fetch(appPath("/api/admin/reseed"), { method: "POST" }); if (!response.ok) throw new Error("Reseed disabled or failed"); await reload(); setProjectFilter(""); setAppFilter(""); setPlatformFilter(""); setServerTypeFilter(""); setEnv(""); toast("Sample dataset loaded"); } catch { toast("Load failed"); } } }}>Load sample dataset</button>
            </div>
          </div>
        </section>
        )}
        {settingsTab === "ldap" && (
          <section className="panel">
            <div className="panelhead"><div><h2><Icon k="settings" /> LDAP / Active Directory</h2><div className="sub">Directory authentication and group mapping</div></div><Pill value={ldap.enabled ? "Enabled" : "Disabled"} /></div>
            <form id="ldap-form" className="setting integration" onSubmit={(e) => {
              e.preventDefault();
              const fd = formValues("ldap-form");
              saveSection("ldap", { enabled: checked("ldap-form", "enabled"), tls: checked("ldap-form", "tls"), url: fd.url, baseDN: fd.baseDN, bindDN: fd.bindDN, bindPassword: fd.bindPassword || "", userFilter: fd.userFilter, groupDN: fd.groupDN, defaultRole: fd.defaultRole });
            }}>
              <div className="fields">
                <label className="field checkfield wide"><input type="checkbox" name="enabled" defaultChecked={ldap.enabled} /> Enable LDAP authentication</label>
                <label className="field wide">LDAP / LDAPS server URL<input name="url" defaultValue={ldap.url} placeholder="ldaps://ad.corp.local:636" /></label>
                <label className="field">Base DN<input name="baseDN" defaultValue={ldap.baseDN} placeholder="DC=corp,DC=local" /></label>
                <label className="field">Bind DN / service account<input name="bindDN" defaultValue={ldap.bindDN} placeholder="CN=svc-ldap,OU=Svc,DC=corp,DC=local" /></label>
                <label className="field">Bind password<input type="password" name="bindPassword" autoComplete="off" placeholder={ldap.hasBindPassword ? "•••••• (leave blank to keep)" : "Service-account password"} /></label>
                <label className="field">User search filter<input name="userFilter" defaultValue={ldap.userFilter} /></label>
                <label className="field">Authorized group DN (optional)<input name="groupDN" defaultValue={ldap.groupDN} /></label>
                <label className="field">Default role for new LDAP users<select name="defaultRole" defaultValue={ldap.defaultRole}>{["Viewer", "Editor", "Admin"].map((x) => <option key={x}>{x}</option>)}</select></label>
                <label className="field checkfield wide"><input type="checkbox" name="tls" defaultChecked={ldap.tls} /> Verify TLS certificate</label>
              </div>
              <p>Credentials are encrypted at rest (AES-256-GCM). When enabled, users sign in with their directory username and password.</p>
              <div className="actions">
                <button className="primary" type="submit" disabled={!isAdmin}>Save LDAP settings</button>
                <button type="button" onClick={()=>setSettingsTab("certificates")}>+ Trusted CA certificates</button>
                <button type="button" disabled={!isAdmin || testBusy === "ldap"} onClick={() => { const fd = formValues("ldap-form"); runTest("ldap", { url: fd.url, baseDN: fd.baseDN, bindDN: fd.bindDN, bindPassword: fd.bindPassword || "", userFilter: fd.userFilter, groupDN: fd.groupDN, tls: checked("ldap-form", "tls") }); }}>{testBusy === "ldap" ? "Testing…" : "Test connection"}</button>
              </div>
            </form>
          </section>
        )}
        {settingsTab === "certificates" && <TrustedCertificates/>}
        {settingsTab === "smtp" && (
          <section className="panel">
            <div className="panelhead"><div><h2><Icon k="bell" /> SMTP Email</h2><div className="sub">Email relay for expiry notifications</div></div><Pill value={smtp.enabled ? "Enabled" : "Disabled"} /></div>
            <form id="smtp-form" className="setting integration" onSubmit={(e) => {
              e.preventDefault();
              const fd = formValues("smtp-form");
              const port = Number(fd.port);
              if (!Number.isInteger(port) || port < 1 || port > 65535) { toast("Enter a valid SMTP port"); return; }
              saveSection("smtp", { enabled: checked("smtp-form", "enabled"), host: fd.host, port, security: fd.security, sender: fd.sender, username: fd.username, password: fd.password || "", recipients: fd.recipients });
            }}>
              <div className="fields">
                <label className="field checkfield wide"><input type="checkbox" name="enabled" defaultChecked={smtp.enabled} /> Enable SMTP notifications</label>
                <label className="field">SMTP hostname<input name="host" defaultValue={smtp.host} placeholder="smtp.corp.local" /></label>
                <label className="field">SMTP port<input name="port" type="number" min={1} max={65535} defaultValue={smtp.port} /></label>
                <label className="field">Transport security<select name="security" defaultValue={smtp.security}>{["STARTTLS", "TLS", "None"].map((x) => <option key={x}>{x}</option>)}</select></label>
                <label className="field">From email address<input name="sender" defaultValue={smtp.sender} placeholder="di-inventory@corp.local" /></label>
                <label className="field">SMTP username (optional)<input name="username" defaultValue={smtp.username} autoComplete="off" /></label>
                <label className="field">SMTP password<input type="password" name="password" autoComplete="off" placeholder={smtp.hasPassword ? "•••••• (leave blank to keep)" : "SMTP password"} /></label>
                <label className="field wide">Default notification recipients<input name="recipients" defaultValue={smtp.recipients} placeholder="ops@corp.local, team@corp.local" /></label>
              </div>
              <p>Credentials are encrypted at rest. &ldquo;Send test email&rdquo; delivers to the default recipients above.</p>
              <div className="actions">
                <button className="primary" type="submit" disabled={!isAdmin}>Save SMTP settings</button>
                <button type="button" disabled={!isAdmin || testBusy.startsWith("smtp")} onClick={() => { const fd = formValues("smtp-form"); runTest("smtp", { host: fd.host, port: Number(fd.port), security: fd.security, sender: fd.sender, username: fd.username, password: fd.password || "", recipients: fd.recipients }); }}>{testBusy === "smtp" ? "Verifying…" : "Verify connection"}</button>
                <button type="button" disabled={!isAdmin || testBusy.startsWith("smtp")} onClick={() => { const fd = formValues("smtp-form"); runTest("smtp", { host: fd.host, port: Number(fd.port), security: fd.security, sender: fd.sender, username: fd.username, password: fd.password || "", recipients: fd.recipients }, { action: "send" }); }}>{testBusy === "smtp:send" ? "Sending…" : "Send test email"}</button>
              </div>
            </form>
          </section>
        )}
        {settingsTab === "s3" && (
        <section className="panel">
          <div className="panelhead"><div><h2><Icon k="server" /> S3 Object Storage</h2><div className="sub">Private bucket for certificate and key files</div></div><Pill value={s3.enabled ? "Enabled" : "Disabled"} /></div>
          <form id="s3-form" className="setting integration" onSubmit={(e) => {
            e.preventDefault();
            const fd = formValues("s3-form");
            saveSection("s3", { enabled: checked("s3-form", "enabled"), versioning: checked("s3-form", "versioning"), endpoint: fd.endpoint, region: fd.region, bucket: fd.bucket, prefix: fd.prefix, kms: fd.kms, accessKey: fd.accessKey, secretKey: fd.secretKey || "" });
          }}>
            <div className="fields">
              <label className="field checkfield wide"><input type="checkbox" name="enabled" defaultChecked={s3.enabled} /> Enable S3 uploads</label>
              <label className="field">S3 endpoint (optional)<input name="endpoint" defaultValue={s3.endpoint} placeholder="https://s3.ap-southeast-3.amazonaws.com or MinIO URL" /></label>
              <label className="field">Region<input name="region" defaultValue={s3.region} /></label>
              <label className="field">Private bucket name<input name="bucket" defaultValue={s3.bucket} placeholder="di-inventory-certs" /></label>
              <label className="field">Object key prefix<input name="prefix" defaultValue={s3.prefix} /></label>
              <label className="field">KMS key ARN / reference (optional)<input name="kms" defaultValue={s3.kms} /></label>
              <label className="field">Access key ID<input name="accessKey" defaultValue={s3.accessKey} autoComplete="off" /></label>
              <label className="field">Secret access key<input type="password" name="secretKey" autoComplete="off" placeholder={s3.hasSecretKey ? "•••••• (leave blank to keep)" : "Secret access key"} /></label>
              <label className="checkfield field wide"><input name="versioning" type="checkbox" defaultChecked={s3.versioning} /> Bucket versioning required</label>
            </div>
            <p>Use a private bucket with least-privilege access. Private keys are encrypted by DI Workspace before upload. S3 KMS is optional. The S3 secret key is encrypted at rest and never returned to the browser.</p>
            <div className="actions">
              <button className="primary" type="submit" disabled={!isAdmin}>Save S3 configuration</button>
              <button type="button" disabled={!isAdmin || testBusy === "s3"} onClick={() => { const fd = formValues("s3-form"); runTest("s3", { endpoint: fd.endpoint, region: fd.region, bucket: fd.bucket, prefix: fd.prefix, kms: fd.kms, accessKey: fd.accessKey, secretKey: fd.secretKey || "" }); }}>{testBusy === "s3" ? "Testing…" : "Test S3 connection"}</button>
            </div>
          </form>
        </section>
        )}
      </>
    );
  }

  function UsersView() {
    const rows = users.filter((u) => !query || Object.values(u).some((v) => String(v).toLowerCase().includes(query.toLowerCase()))).sort((a,b)=>compareValues(a[userSort.key as keyof UserRec],b[userSort.key as keyof UserRec],userSort.asc));
    const one=rows.find(u=>picked("users").includes(u.id));
    async function changeUserStatus(u:UserRec){const status=u.status==="Active"?"Inactive":"Active";if(!(await ask({title:status==="Inactive"?"Deactivate user":"Activate user",message:`${u.username}: ${status}?`,danger:status==="Inactive"})))return;try{const saved=await api.updateUser(u.id,{status});setUsers(p=>p.map(x=>x.id===u.id?saved:x));toast("User status updated");}catch(e){toast((e as Error).message);}}
    const userForm = (u: Partial<UserRec>, isNew: boolean) => (
      <form className={`userform userform-wide ${isNew?"userform-new":""}`} onSubmit={async (e) => {
        e.preventDefault();
        const v = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
        const source = isNew ? (v.source || "local") : (u.source || "local");
        if (isNew && source === "local" && !v.password) { toast("Password is required for local accounts."); return; }
        if (users.some((x) => x.username.toLowerCase() === v.username.toLowerCase() && x.id !== u.id)) { toast("Username already exists."); return; }
        if (!(await ask({ title: isNew ? "Add user" : "Save user", message: isNew ? `Create account "${v.username}" (${v.role})?` : `Save changes to "${v.username}"?`, confirmLabel: isNew ? "Add" : "Save" }))) return;
        const payload: Partial<UserRec> = { username: v.username, name: v.name, email: v.email, role: v.role, status: v.status };
        if (isNew) payload.source = source;
        if (v.password) payload.password = v.password;
        try {
          if (u.id) { const up = await api.updateUser(u.id, payload); setUsers((p) => p.map((x) => (x.id === u.id ? up : x))); }
          else { const created = await api.createUser(payload); setUsers((p) => [...p, created]); }
          setUserEdit(""); toast("User saved");
        } catch (err) { toast(err instanceof Error ? err.message : "Save failed"); }
      }}>
        {[["username", "Username"], ["name", "Full name"], ["email", "Email"]].map(([key, l]) => (
          <label className="field" key={key}>{l}<input name={key} defaultValue={String((u as Record<string, unknown>)[key] ?? "")} required={key !== "email"} type={key === "email" ? "email" : "text"} /></label>
        ))}
        <label className="field">Role<select name="role" defaultValue={u.role || "Viewer"}>{["Admin", "Editor", "Viewer"].map((x) => <option key={x}>{x}</option>)}</select></label>
        <label className="field">Status<select name="status" defaultValue={u.status || "Active"}>{["Active", "Inactive"].map((x) => <option key={x}>{x}</option>)}</select></label>
        {isNew && <label className="field">Account type<select name="source" defaultValue="local"><option value="local">Local</option><option value="ldap">LDAP / Directory</option></select></label>}
        <label className="field">Password{isNew ? "" : u.source==="ldap"?" (LDAP)":" (blank = keep)"}<input name="password" type="password" disabled={!isNew&&u.source==="ldap"} autoComplete="new-password" placeholder={!isNew&&u.source==="ldap"?"Managed by AD":isNew ? "Required for local accounts" : "••••••"} /></label>
        <div className="userform-actions"><button type="submit" className="primary">Save</button> <button type="button" onClick={() => setUserEdit("")}>Cancel</button></div>
      </form>
    );
    return (
      <>
        <Head title="User Management" description="Role-based access control · local and directory accounts" actions={userTab==="users"?<ActionBar count={one?1:0} onClear={()=>clearPick('users')}><ActionButton icon="add" label="Add user" disabled={!isAdmin} onClick={()=>setUserEdit('new')}/><ActionButton icon="edit" label="Edit user" disabled={!isAdmin||!one} onClick={()=>one&&setUserEdit(one.id)}/><ActionButton icon="detail" label="User details" disabled={!one} onClick={()=>one&&setters.setDetail({detailId:one.id})}/><ActionButton icon="lock" label={one?.status==='Inactive'?'Activate account':'Deactivate account'} disabled={!isAdmin||!one||one.id===user.id} onClick={()=>one&&void changeUserStatus(one)}/><ActionButton icon="delete" label="Delete local account" danger disabled={!isAdmin||!one||one.id===user.id||one.source==='ldap'} onClick={async()=>{if(one&&await ask({title:'Delete local user',message:`Delete ${one.username}?`,confirmLabel:'Delete',danger:true})){try{await api.removeUser(one.id);setUsers(p=>p.filter(x=>x.id!==one.id));clearPick('users');toast('User deleted');}catch(e){toast((e as Error).message);}}}}/></ActionBar>:undefined} />
        <div className="workspace-tabs" role="tablist" aria-label="User management"><button role="tab" aria-selected={userTab==="users"} className={userTab==="users"?"chosen":""} onClick={()=>setUserTab("users")}>Users</button><button role="tab" aria-selected={userTab==="matrix"} className={userTab==="matrix"?"chosen":""} onClick={()=>{setUserEdit("");clearPick("users");setUserTab("matrix");}}>Role Matrix</button></div>
        {userTab==="users"&&<><div className="notice">Admin manages settings, users and inventory. Editor write access follows Role Matrix and existing project permissions. Viewer is read-only. Access is enforced by the server on every request.</div>
        <section className="panel">
          <div className="panelhead"><h2>User list · {rows.length}</h2></div>
          <PagedRows rows={rows} onChange={()=>clearPick("users")} key={query+userSort.key+String(userSort.asc)}>{paged=><div className="tablewrap">
            <table>
              <thead><tr><th className="di-select-col"/>{[["username","Username"],["name","Name"],["email","Email"],["role","Role"],["status","Status"],["source","Source"],["lastLogin","Last login"]].map(([key,label])=><th key={key} aria-sort={userSort.key===key ? userSort.asc ? "ascending" : "descending" : "none"}><button className="sort-heading" onClick={()=>setUserSort(old=>({key,asc:old.key===key ? !old.asc : true}))}>{label}<span>{userSort.key===key ? userSort.asc ? "↑" : "↓" : "↕"}</span></button></th>)}<th>Action</th></tr></thead>
              <tbody>
                {paged.map((u) => (
                  <React.Fragment key={u.id}>
                    <tr>
                      <td><SelectionBox label={`Select ${u.username}`} checked={one?.id===u.id} onChange={v=>setSelection(old=>({...old,users:v?[u.id]:[]}))}/></td><td>{u.username}{u.id === user.id ? " (you)" : ""}</td><td>{u.name}</td><td>{u.email}</td><td><Pill value={u.role} /></td><td><Pill value={u.status} /></td>
                      <td><Pill value={u.source === "ldap" ? "LDAP" : "Local"} /></td>
                      <td className="sub">{u.lastLogin ? new Date(u.lastLogin).toLocaleString() : "—"}</td>
                      <td><ActionButton icon="edit" label="Edit user" disabled={!isAdmin} onClick={()=>setUserEdit(u.id)}/></td>
                    </tr>

                  </React.Fragment>
                ))}
              </tbody>
            </table>
          </div>}</PagedRows>
          {userEdit&&<div className="overlay" style={{justifyContent:"center",alignItems:"center"}}><section className="di-action-dialog user-edit-dialog" role="dialog" aria-modal="true" aria-label="User form"><header><h2>{userEdit==="new"?"Add user":"Edit user"}</h2><ActionButton icon="close" label="Close" onClick={()=>setUserEdit("")}/></header><div className="di-dialog-body">{userForm(users.find(u=>u.id===userEdit)||{},userEdit==="new")}</div></section></div>}
        </section></>}
        {userTab==="matrix"&&isAdmin&&<RoleMatrix/>}
      </>
    );
  }

  // ---- Add / edit drawer ---------------------------------------------------
  function Drawer() {
    if (!modal) return null;
    const k = modal.kind;
    const existing = modal.id ? data[k].find((r) => r.id === modal.id) : undefined;
    const r: Rec = existing || modal.copy || { project:(projectKind?workspaceProject:projectFilter)||"Unassigned", app:projectKind?"":appFilter||"", platform:projectKind?"":platformFilter||"", env:projectKind?"":env||"", virtualization:projectKind?"":serverTypeFilter||"", status: "Unverified", update: "Not reviewed", cert: "Unverified", key: "Unverified", csr: "Unverified", enabled: "Unknown" };
    return (
      <div className="overlay di-record-overlay" onClick={(e) => { if (!recordBusy&&(e.target as HTMLElement).classList.contains("overlay")) setModal(null); }}>
        <div key={`${k}-${modal.id||"new"}`} className="drawer di-record-drawer" role="dialog" aria-modal="true" aria-label="Record details">
          <div className="drawerhead">
            <div><h2>{existing ? "Record details" : "Add record"} · {titles[k]}</h2><p>{existing?.id ? String(existing.id) : "New record"}</p></div>
            <button disabled={recordBusy} onClick={() => setModal(null)} aria-label="Close">✕</button>
          </div>
          {k === "ssl" && <div className="notice">Select SSL, key or CSR files below. Save uploads files to private S3 and automatically extracts certificate metadata (CN, SAN, expiry, issuer).</div>}
          <form onSubmit={async (e) => {
            e.preventDefault();
            if(recordBusy)return;
            const files=k==="ssl"?selectedSslFiles(e.currentTarget):[];
            const v=buildRecord(k,r,e.currentTarget);
            if (!(await ask({ title: existing ? "Save changes" : "Add record", message: `${existing ? "Save changes to" : "Add a new"} ${titles[k]} record?`, confirmLabel: existing ? "Save" : "Add" }))) return;
            if (k === "license") v.updated = new Date().toISOString().slice(0, 10);
            const result=await saveWithFiles(k,v,!existing,files);
            if(result.complete)setModal(null);
            else if(result.saved){setModal({kind:k,id:String(result.saved.id)});toast(`Record saved; upload failed. ${result.errors.join("; ")}. Re-select the failed file and retry.`);}
          }}>
            <div className="fields">{fieldInputs(k, r)}</div>
          {k === "server" && <MonitoringFields row={r} portal={tools} canEdit={canEdit} />}
            {k === "license" && ApprovalBox({r})}
            <div className="drawerfoot">
              <button type="button" disabled={recordBusy} onClick={() => setModal(null)}>Cancel</button>
              <button className="primary" type="submit" disabled={recordBusy}>{recordBusy?"Saving…":"Save record"}</button>
            </div>
          </form>
        </div>
      </div>
    );
  }

  // ---- role selector + bell count ------------------------------------------
  const lifecycleAlertCount = loaded ? allAlerts().length : 0;
  const affectedResourceCount = loaded ? filtered("server",false).filter(r=>qualityMatches(r,"actionable",duplicates)).length : 0;
  const alertCount = lifecycleAlertCount + affectedResourceCount;

  const notifications = () => nav("actions");

  // ---- environment options -------------------------------------------------
  const envOptions = useMemo(() => [...new Set([...Object.values(data).flat(), ...diagrams].flatMap(r=>norm(r.env).split("/")).filter(v=>v && v!=="ALL"))].sort(), [data,diagrams]);

  // ==========================================================================
  //  Layout
  // ==========================================================================
  return (
    <div className={`layout ${sidebarCollapsed ? "sidebar-collapsed" : ""}`}>
      <aside className={`sidebar ${sidebarOpen ? "open" : ""}`} id="sidebar">
        <div className="brand workspace-brand"><img className="workspace-mark" src={appPath("/icons/di-workspace.svg")} alt="" width={36} height={36} draggable={false}/><span className="brand-full" aria-hidden="true">DI Workspace<small>DIGITAL INFRASTRUCTURE</small></span><span className="workspace-sr-only">DI Workspace</span></div>
        <nav id="nav" className="grouped-nav">
          {navGroups.filter(g=>g.items.length).map(g=><div className="navgroup" key={g.label}>
            <button className="navgroup-title" aria-expanded={sidebarCollapsed||!closedGroups.includes(g.label)} onClick={()=>setClosedGroups(old=>old.includes(g.label)?old.filter(x=>x!==g.label):[...old,g.label])}><span>{g.label}</span><span aria-hidden="true">{closedGroups.includes(g.label)?"▸":"▾"}</span></button>
            {(sidebarCollapsed||!closedGroups.includes(g.label))&&g.items.map(k=><button key={k} title={titles[k]} aria-label={titles[k]} aria-current={page===k?"page":undefined} className={`nav ${page===k?"active":""}`} onClick={()=>nav(k)}><Icon k={k}/><span className="nav-text">{titles[k]}</span></button>)}
          </div>)}
        </nav>
        <div className="sidebarfooter"><b>Digital Infrastructure</b><br />Infrastructure Workspace<br />Version 2.0.0 RC14</div>
      </aside>
      <div>
        <header className="top" ref={headerRef}>
          <button className="sidebar-toggle" aria-label={sidebarCollapsed ? "Expand navigation" : "Collapse navigation"} aria-controls="sidebar" aria-expanded={sidebarOpen || !sidebarCollapsed} onClick={()=>{if(window.matchMedia("(max-width: 700px)").matches) setSidebarOpen(v=>!v); else setSidebarCollapsed(v=>!v);}}>☰</button>
          <h1 className="top-title">{page === "dashboard" ? "Dashboard" : titles[page]}</h1>
          <span className="spacer"/>
          <div className="search" id="searchbox"><span><Icon k="search"/></span><input value={query} onChange={e=>{setQuery(e.target.value);setPg(1);setExpanded("");}} placeholder={projectKind?"Search project records…":page==="projects"||page==="documents"?"Search projects…":"Search inventory…"} aria-label={page==="projects"||page==="documents"?"Search projects":"Search inventory"}/>{query && <button className="clearx" aria-label="Clear search" onClick={()=>{setQuery("");setPg(1);}}>✕</button>}</div>
          <button aria-label="Notifications" title={`${lifecycleAlertCount} lifecycle alerts · ${affectedResourceCount} resources requiring review (current scope)`} onClick={notifications}><Icon k="bell" /> <b style={{ fontSize: 11, color: alertCount>1?"#b42318":"#966900" }}>{alertCount}</b></button>
          <div className="profile">
            <button className="avatarbtn" aria-haspopup="menu" aria-expanded={userMenuOpen} title={user.name || user.username} onClick={() => setUserMenuOpen((v) => !v)}>
              <div className="avatar">{(user.name || user.username).slice(0, 2).toUpperCase()}</div>
            </button>
            {userMenuOpen && (
              <div className="profilemenu" role="menu">
                <div className="phead">
                  <b>{user.name || user.username}</b>
                  <small>{user.email || "No email set"}</small>
                  <div className="prole"><Pill value={user.role} /> <span className="sub">{user.source === "ldap" ? "Directory (LDAP)" : "Local account"}</span></div>
                </div>
                <button className="pitem" role="menuitem" onClick={() => { setUserMenuOpen(false); logout(); }}>↩ Sign out</button>
              </div>
            )}
          </div>
        </header>
        <main className="main" id="main">
        {<iframe title="Preload document editor assets" src="/di-office/web-apps/apps/api/documents/preload.html" style={{display:"none"}} aria-hidden="true" tabIndex={-1}/>}
          {!loaded || !navigationReady ? (
            <div className="empty">Loading inventory from PostgreSQL…</div>
          ) : (
            <>
              {page === "dashboard" && Dashboard()}
              {page === "actions" && <><Head title="Action Center" description="Recorded lifecycle alerts and inventory quality"/>{ScopeBar()}{AlertPanel()}{CoveragePanel(filtered("server",false))}</>}
              {(page === "projects" || page === "documents") && <Workspace key={page} projectNames={projectNames} onDirectoryChange={refreshProjects} tools={tools} data={data} diagrams={diagrams} isAdmin={isAdmin} canEdit={canEdit} mode={page} query={query} initialProject={workspaceProject} onProject={n=>{setQuery('');setWorkspaceProject(n);}} activeTab={workspaceTab} onTab={t=>{setQuery('');setWorkspaceTab(t);}} location={route} onLocation={setters.setDetail} onNavigate={(destination,project)=>{clearFilters();nav(destination,true);setProjectFilter(project);}} renderTools={project=>ToolsView(project)} renderRecords={(k,project)=>ListPage({k,project})} renderDiagrams={project=><DiagramView key={project} drawioUrl={drawioUrl} projectNames={projectNames} diagrams={diagrams.filter(d=>d.project===project)} env="" projectFilter={project} appFilter="" platformFilter="" query={query} selectedId={selectedDiagram} setSelectedId={setSelectedDiagram} canEdit={canEdit} onAdd={addDiagram} onUpdateMeta={updateDiagram} onRemove={removeDiagram} toast={toast} confirm={ask} embeddedProject onProject={openProject}/>}/>}
              {(page === "incidents" || page === "wiki") && <KnowledgeCenter key={page} mode={page === "incidents" ? "incident" : "wiki"} canEdit={canEdit} query={query} projects={projectNames} location={route} onLocation={setters.setDetail}/>}
              {page === "meetings" && <MeetingCenter isAdmin={isAdmin} canEdit={canEdit} projects={projectNames} detailId={route.detailId} onDetail={id=>setters.setDetail({detailId:id})}/>}
              {page === "audit" && isAdmin && <InventoryAudit/>}
              {page === "report" && Report()}
              {page === "settings" && SettingsView()}
              {page === "users" && UsersView()}
              {page === "diagram" && (
                <DiagramView
                  drawioUrl={drawioUrl} projectNames={projectNames}
                  diagrams={diagrams} env={env} projectFilter={projectFilter} appFilter={appFilter} platformFilter={platformFilter} query={query}
                  selectedId={selectedDiagram} setSelectedId={setSelectedDiagram} canEdit={canEdit}
                  onAdd={addDiagram} onUpdateMeta={updateDiagram} onRemove={removeDiagram} toast={toast} confirm={ask}
                  scopeNode={ScopeBar} standalone={route.detailView==='editor'} onProject={openProject}
                />
              )}
              {page === "tools" && ToolsView()}
              {(["license", "server", "ssl", "proxy"] as Kind[]).includes(page as Kind) && ListPage({ k: page as Kind })}
            </>
          )}
        </main>
      </div>
      {Drawer()}
      {actionDetail&&<ActionDialog title={actionDetail.title} onClose={()=>setters.setDetail({detailId:""})}>{actionDetail.rows.map(([k,v])=><p key={k}><b>{k}</b><br/>{v}</p>)}</ActionDialog>}
      {toolModal && (() => {
        const t = toolModal.id ? tools.find((x) => x.id === toolModal.id) : toolModal.copy?{...toolModal.copy,name:toolModal.copy.name+" - Copy"}:undefined;
        return (
          <div className="overlay" onClick={(e) => { if (e.target === e.currentTarget) { setToolModal(null); setToolLogo(""); } }}>
            <form className="drawer" role="dialog" aria-modal="true" onSubmit={saveTool}>
              <div className="drawerhead">
                <h2>{toolModal.id ? "Edit tool" : "Add tool"}</h2>
                <button type="button" onClick={() => { setToolModal(null); setToolLogo(""); }}>✕</button>
              </div>
              <div className="toolpreview">
                <span className="toollogo lg">
                  {toolLogo
                    // eslint-disable-next-line @next/next/no-img-element
                    ? <img src={toolLogo} alt="logo preview" />
                    : <span className="toolinitial">LOGO</span>}
                </span>
                <div className="logocontrols">
                  <ActionButton icon="upload" label="Upload logo" onClick={()=>setLogoOpen(true)}/>
                  {toolLogo&&<ActionButton icon="delete" label="Remove logo" onClick={()=>setToolLogo("")}/>}
                  {logoOpen&&<ActionDialog title="Upload tool logo" onClose={()=>setLogoOpen(false)}><div className="di-upload-target" onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();onLogoFile(e.dataTransfer.files[0]);}}><div><ActionButton icon="upload" label="Choose logo" onClick={()=>document.getElementById('toollogofile')?.click()}/><p>Drop a logo here or choose a file.</p><input id="toollogofile" type="file" accept="image/*" hidden onChange={e=>onLogoFile(e.currentTarget.files?.[0])}/></div></div></ActionDialog>}
                  <div className="sub">PNG, SVG or JPG · max 512 KB</div>
                </div>
              </div>
              <div className="fields">
                <label className="field wide">Tool name<input name="name" required defaultValue={t?.name || ""} placeholder="e.g. Jenkins Dev" /></label>
                <label className="field wide">Link (URL)<input name="url" required defaultValue={t?.url || ""} placeholder="https://jenkins.dev.corp.local" /></label>
                <label className="field wide">Project<select name="project" defaultValue={t?.project??(page==="projects"&&workspaceTab==="Tools"?workspaceProject:"")}><option value="">Unassigned</option>{projectNames.filter(n=>n!=="Unassigned").map(n=><option key={n}>{n}</option>)}</select></label><label className="field wide">Tag <span className="sub">(optional — shown as a tag on the right of the list)</span><input name="category" defaultValue={t?.category || ""} placeholder="e.g. Jenkins, OCP CaaS" /></label>
              </div>
              <div className="drawerfoot">
                <button type="button" onClick={() => { setToolModal(null); setToolLogo(""); }}>Cancel</button>
                <button type="submit" className="primary">{toolModal.id ? "Save tool" : "Add tool"}</button>
              </div>
            </form>
          </div>
        );
      })()}
      {confirmState && (
        <div className="overlay" style={{ justifyContent: "center", alignItems: "center" }} onClick={(e) => { if ((e.target as HTMLElement).classList.contains("overlay")) { confirmState.resolve(false); setConfirmState(null); } }}>
          <div className="confirmcard" role="dialog" aria-modal="true" aria-label={confirmState.title}>
            <h3>{confirmState.title}</h3>
            {confirmState.message && <p>{confirmState.message}</p>}
            <div className="actions">
              <button type="button" onClick={() => { confirmState.resolve(false); setConfirmState(null); }}>Cancel</button>
              <button type="button" className={confirmState.danger ? "danger" : "primary"} autoFocus onClick={() => { confirmState.resolve(true); setConfirmState(null); }}>{confirmState.confirmLabel || "Confirm"}</button>
            </div>
          </div>
        </div>
      )}
      {toastMsg && <div id="toast"><div className="toast" role="status">{toastMsg}</div></div>}
    </div>
  );
}
