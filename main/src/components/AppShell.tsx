"use client";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "@/lib/icons";
import { appPath } from "@/lib/paths";
import { useWorkspaceNavigation } from "@/lib/use-workspace-navigation";
import { api, type SessionUser } from "@/lib/api";
import { Pill, Stat, Charts, Bars, CellValue, Head } from "@/components/common";
import DiagramView from "@/components/Diagram";
import TrustedCertificates from "@/components/TrustedCertificates";
import { CertificateDetails } from "@/components/CertificateDetails";
import { ProjectSelect, SSLFilePicker } from "@/components/RecordFields";
import Workspace from "@/components/Workspace";
import { TechnologyLogo, TechnologySummary, type SummaryField } from "@/components/Technology";
import { MonitoringCell, MonitoringFields } from "@/components/Monitoring";
import { MONITORING_TOOLS, family, projectName, serverMatches, compareValues, capacity, monitoringSummary, monitoringState, monitoringTools, monitoringRecord } from "@/lib/inventory-view";
import {
  type Rec, type Kind, type Config, type DataSet, type UserRec, type DiagramRec, type ToolRec,
  titles, descr, DEFAULT_CONFIG, fieldsets, cols, approvalFields,
  norm, fmt, val, daysLeft, stateOf, reminder, matchesEnv, group, type FieldDef,
} from "@/lib/model";

const SIZE = 15;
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
  const { page, env, statusFilter, osFilter, monitorFilter, sortKey, ascending, pg, reportType, projectFilter, appFilter, platformFilter, settingsTab, workspaceProject, workspaceTab } = route;
  const { setPage, setEnv, setStatusFilter, setOsFilter, setMonitorFilter, setSortKey, setAscending, setPg, setReportType, setProjectFilter, setAppFilter, setPlatformFilter, setSettingsTab, setWorkspaceProject, setWorkspaceTab } = setters;
  const [query, setQuery] = useState("");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [userSort, setUserSort] = useState({ key: "username", asc: true });
  const [expanded, setExpanded] = useState("");
  const [formEnv, setFormEnv] = useState(""); // live environment in the open server form
  const [formPlatform, setFormPlatform] = useState(""); // live platform in the open server form
  const [platformOther, setPlatformOther] = useState(false); // platform is a free-typed "Other" value
  const [alertFilter, setAlertFilter] = useState("All");
  const [alertLimit, setAlertLimit] = useState(4);
  const [selectedDiagram, setSelectedDiagram] = useState("");
  const [userEdit, setUserEdit] = useState("");
  const [testBusy, setTestBusy] = useState("");
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [toastMsg, setToastMsg] = useState("");
  const [modal, setModal] = useState<{ kind: Kind; id?: string } | null>(null);
  const [toolModal, setToolModal] = useState<{ id?: string } | null>(null);
  const [toolLogo, setToolLogo] = useState("");
  const [manageTools, setManageTools] = useState(false);
  const [confirmState, setConfirmState] = useState<{ title: string; message?: string; confirmLabel?: string; danger?: boolean; resolve: (v: boolean) => void } | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Promise-based confirm dialog used by Add / Save / Test / Delete actions.
  const ask = useCallback((opts: { title: string; message?: string; confirmLabel?: string; danger?: boolean }) =>
    new Promise<boolean>((resolve) => setConfirmState({ ...opts, resolve })), []);

  const canEdit = user.role === "Editor" || user.role === "Admin";
  const isAdmin = user.role === "Admin";
  const navGroups = [
    { label:"Overview", items:["dashboard","actions"] },
    { label:"Project management", items:["projects"] },
    { label:"Infrastructure", items:["server","license","ssl","diagram","proxy"] },
    { label:"Document center", items:["documents"] },
    { label:"Operations", items:["tools","report"] },
    { label:"Administration", items:isAdmin?["users","settings"]:[] },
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

  // Runtime-platform choices: standard set + whatever already appears in the data.
  const platformChoices = useMemo(() => [...new Set(["Podman", "Docker", "Docker Swarm", "Openshift", "Kubernetes", "VM / Bare metal", ...data.server.map((s) => String(s.platform ?? "").trim()).filter(Boolean)])], [data.server]);

  // Non-admins cannot see Settings / User Management.
  useEffect(() => { if (!isAdmin && (page === "settings" || page === "users")) setPage("dashboard"); }, [isAdmin, page]);
  // Seed the env + platform controls (and thus the cluster pickers) from whichever server form just opened.
  const seedServerForm = useCallback((rec: Rec | undefined, newEnv: string) => {
    const p = String(rec?.platform ?? "");
    setFormPlatform(p); setPlatformOther(p !== "" && !platformChoices.includes(p));
    setFormEnv(String(rec?.env ?? newEnv ?? ""));
  }, [platformChoices]);
  useEffect(() => {
    if (modal?.kind === "server") seedServerForm(modal.id ? data.server.find((r) => r.id === modal.id) : undefined, env);
  }, [modal, data.server, env, seedServerForm]);

  // Back/forward restores URL state, not transient form or free-text search state.
  useEffect(() => {
    const restore = () => { setQuery(""); setExpanded(""); setModal(null); setToolModal(null); setUserMenuOpen(false); setSidebarOpen(false); setManageTools(false); };
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, []);

  // Close the profile menu on an outside click.
  useEffect(() => {
    if (!userMenuOpen) return;
    const onDoc = (e: MouseEvent) => { if (!(e.target as HTMLElement).closest(".profile")) setUserMenuOpen(false); };
    document.addEventListener("click", onDoc);
    return () => document.removeEventListener("click", onDoc);
  }, [userMenuOpen]);

  // ---- helpers -------------------------------------------------------------
  const toast = useCallback((t: string) => {
    setToastMsg(t);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToastMsg(""), 3300);
  }, []);

  const matchScope = useCallback((r: Rec) =>
    (!projectFilter || projectName(r) === projectFilter) &&
    (!appFilter || r.app === appFilter) &&
    (!platformFilter || family(r, "platform") === platformFilter),
    [projectFilter, appFilter, platformFilter]);

  const filtered = useCallback((k: Kind, includeStatus = true): Rec[] => {
    const q = query.trim().toLowerCase();
    return data[k].filter((r) =>
      matchesEnv(r, env) && matchScope(r) &&
      (k !== "server" || serverMatches(r, osFilter, monitorFilter)) &&
      (!q || Object.values(r).some((v) => String(v).toLowerCase().includes(q)) || stateOf(k,r,config).toLowerCase().includes(q) || (k === "server" && `${family(r,"os")} ${family(r,"platform")} ${monitoringState(r)}`.toLowerCase().includes(q))) &&
      (!includeStatus || page !== k || !statusFilter || stateOf(k, r, config) === statusFilter)
    );
  }, [data, env, matchScope, query, statusFilter, config, osFilter, monitorFilter, page]);

  const counts = useCallback((k: Kind): Record<string, number> =>
    filtered(k, false).reduce((a, r) => { const s = stateOf(k, r, config); a[s] = (a[s] || 0) + 1; return a; }, {} as Record<string, number>),
    [filtered, config]);

  const risk = useCallback((k: Kind) =>
    filtered(k, false).filter((r) => ["Expired", "Expiring soon"].includes(stateOf(k, r, config)))
      .sort((a, b) => (daysLeft(a.expiry) ?? 99999) - (daysLeft(b.expiry) ?? 99999)),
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
    setPage(k); if(k==="projects"||k==="documents"){setWorkspaceProject("");setWorkspaceTab(k==="documents"?"Documents":"Overview");} setExpanded(""); setStatusFilter(""); setManageTools(false); setSortKey(""); setPg(1); setSidebarOpen(false);
    if (!keep) setQuery("");
    if (!["dashboard", "server", "report"].includes(k)) { setOsFilter(""); setMonitorFilter(""); }
  }, []);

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
    return v;
  }

  // ---- CSV / backup --------------------------------------------------------
  function download(name: string, content: string, mime: string) {
    const url = URL.createObjectURL(new Blob([content], { type: mime }));
    const a = document.createElement("a");
    a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  function exportCSV(k: Kind) {
    const rows = sortedRows(k, filtered(k));
    let keys = [...new Set(rows.flatMap((r) => Object.keys(r)))];
    if (k === "server") keys = [...new Set([...keys,"monitoringTools","monitoringStatus"])];
    if (!keys.length) keys = (fieldsets[k] as FieldDef[]).map((x) => x[0]);
    const q = (x: unknown) => '"' + (Array.isArray(x) ? x.join("; ") : String(x ?? "")).replace(/^[\s]*[=+@-]/, (m) => "'" + m).replace(/"/g, '""') + '"';
    const csv = [keys.concat("computedStatus").map(q).join(","), ...rows.map((r) => keys.map((key) => q(k === "server" && key === "monitoringStatus" ? monitoringState(r) : k === "server" && key === "monitoringTools" ? monitoringTools(r) : r[key])).concat(q(stateOf(k, r, config))).join(","))].join("\r\n");
    download(`DI-Inventory-${k}.csv`, "\uFEFF" + csv, "text/csv;charset=utf-8");
    toast("CSV export prepared");
  }

  // ---- review (jump to a record) ------------------------------------------
  const review = useCallback((k: Kind, id: string) => {
    setModal(null); setProjectFilter(""); setAppFilter(""); setPlatformFilter("");
    setPage(k); setEnv(""); setQuery(""); setStatusFilter(""); setSortKey(""); setOsFilter(""); setMonitorFilter("");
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
    const payload: Partial<ToolRec> = { name: v.name.trim(), url: v.url.trim(), category: (v.category || "").trim(), logo: toolLogo };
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
  function onLogoFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = "";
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
  const sortCol = (key: string) => { if (sortKey === key) setAscending((a) => !a); else { setSortKey(key); setAscending(true); } setPg(1); };

  function sortValue(k: Kind, r: Rec, key: string) {
    if (key === "status" || key === "state") return stateOf(k, r, config);
    if (key === "reminder") return daysLeft(r.expiry);
    if (key === "monitoringTools") return monitoringTools(r).length ? monitoringTools(r).join(", ") : monitoringState(r);
    return r[key];
  }
  function sortedRows(k: Kind, rows: Rec[]) {
    return sortKey ? rows.slice().sort((a,b) => compareValues(sortValue(k,a,sortKey), sortValue(k,b,sortKey), ascending)) : rows.slice();
  }
  // ---- Docker network auto-fill (server form) ------------------------------
  // env → first octet: DC/DR* = 1, DEV/UAT = 3. Bridge (docker0) = {fo}.0.N.1/24
  // with N = highest existing + 1 (flat). Platform decides which fields fill:
  //   Podman           → bridge only
  //   Docker           → bridge + gwbridge (= same N)
  //   Docker Swarm     → bridge + gwbridge + swarm + ingress (/16 block)
  const envFirstOctet = (envVal: string): string => {
    const e = (envVal || "").trim().toUpperCase();
    if (e.startsWith("DEV") || e.startsWith("UAT")) return "3"; // DEV, UAT
    if (e.startsWith("DC") || e.startsWith("DR")) return "1"; // DC, DR, DRC
    return "";
  };
  const platformKind = (p: string): "swarm" | "podman" | "docker" | "openshift" | "other" => {
    const x = (p || "").toLowerCase();
    if (x.includes("swarm")) return "swarm";
    if (x.includes("openshift") || x.includes("ocp")) return "openshift";
    if (x.includes("podman")) return "podman";
    if (x.includes("docker")) return "docker";
    return "other";
  };
  const nextBridgeN = (fo: string): number => {
    const re = new RegExp("^" + fo + "\\.0\\.(\\d+)\\.");
    let max = 0;
    for (const s of data.server) { const m = String(s.docker0 ?? "").match(re); if (m) max = Math.max(max, +m[1]); }
    return max + 1;
  };
  // Next free /16 block base (multiple of 16) above everything already used.
  const nextSwarmBase = (fo: string): number => {
    const re = new RegExp("^" + fo + "\\.(\\d+)\\.");
    let max = 0;
    for (const s of data.server) for (const f of ["docker_gwbridge", "docker_swarm", "docker_ingress"]) {
      const m = String(s[f] ?? "").match(re); if (m) max = Math.max(max, +m[1]);
    }
    return Math.max(16, Math.ceil((max + 1) / 16) * 16);
  };
  const isAutoBridge = (v: string) => /^(1|3)\.0\.\d+\.1\/24$/.test(v.trim());
  const isAuto16 = (v: string) => /^(1|3)\.\d+\.0\.0\/16$/.test(v.trim());
  // Fill the docker fields from the form's current env + platform. Only touches
  // a field that is empty or still holds a previous auto-suggestion.
  const autofillDocker = (form: HTMLFormElement | null, platformOverride?: string, envOverride?: string) => {
    if (!form) return;
    const el = (n: string) => form.elements.namedItem(n) as HTMLInputElement | null;
    const fo = envFirstOctet(envOverride ?? (el("env")?.value || ""));
    const kind = platformKind(platformOverride ?? (el("platform")?.value || ""));
    const d0 = el("docker0"), gw = el("docker_gwbridge"), sw = el("docker_swarm"), ing = el("docker_ingress");
    const settable = (inp: HTMLInputElement | null, test: (v: string) => boolean) => inp && (!inp.value.trim() || test(inp.value));
    // only container platforms (podman/docker/swarm) with a known env prefix
    if (!fo || kind === "other") {
      if (d0 && isAutoBridge(d0.value)) d0.value = "";
      for (const inp of [gw, sw, ing]) if (inp && isAuto16(inp.value)) inp.value = "";
      return;
    }
    // bridge — podman / docker / swarm
    let N = nextBridgeN(fo);
    if (settable(d0, isAutoBridge)) { d0!.value = N <= 254 ? `${fo}.0.${N}.1/24` : ""; }
    else { const m = String(d0?.value || "").match(new RegExp("^" + fo + "\\.0\\.(\\d+)\\.")); if (m) N = +m[1]; }
    // gateway bridge — for Docker AND Docker Swarm (Podman doesn't use it)
    if (kind === "docker" || kind === "swarm") {
      if (settable(gw, isAuto16)) gw!.value = `${fo}.${N}.0.0/16`;
    } else if (gw && isAuto16(gw.value)) gw.value = "";
    // swarm + ingress overlay networks — Docker Swarm only
    if (kind === "swarm") {
      const base = nextSwarmBase(fo);
      if (settable(sw, isAuto16)) sw!.value = `${fo}.${base}.0.0/16`;
      if (settable(ing, isAuto16)) ing!.value = `${fo}.${base + 1}.0.0/16`;
    } else {
      for (const inp of [sw, ing]) if (inp && isAuto16(inp.value)) inp.value = "";
    }
  };

  // Distinct swarm clusters already in the data = unique (swarm, ingress) pairs.
  const swarmClusters = useMemo(() => {
    const acc: Record<string, { sw: string; ing: string; n: number }> = {};
    for (const s of data.server) {
      const sw = String(s.docker_swarm ?? "").trim();
      if (!sw) continue;
      const ing = String(s.docker_ingress ?? "").trim();
      const key = sw + "|" + ing;
      (acc[key] ||= { sw, ing, n: 0 }).n++;
    }
    return Object.values(acc).sort((a, b) => a.sw.localeCompare(b.sw, undefined, { numeric: true }));
  }, [data.server]);

  // Distinct OpenShift clusters = unique docker0 bridges among OpenShift nodes
  // (every node in one OCP cluster shares the same bridge).
  const openshiftClusters = useMemo(() => {
    const acc: Record<string, { bridge: string; env: string; n: number }> = {};
    for (const s of data.server) {
      if (platformKind(String(s.platform ?? "")) !== "openshift") continue;
      const bridge = String(s.docker0 ?? "").trim();
      if (!bridge) continue;
      (acc[bridge] ||= { bridge, env: norm(s.env), n: 0 }).n++;
    }
    return Object.values(acc).sort((a, b) => a.bridge.localeCompare(b.bridge, undefined, { numeric: true }));
  }, [data.server]);

  function fieldInputs(k: Kind, r: Rec) {
    const envChoices = [...new Set(["DC", "DRC", "DR", "DEV", "UAT", ...data.server.map((s) => norm(s.env)).filter(Boolean)])];
    return (fieldsets[k] as FieldDef[]).flatMap(([key, label, type]) => {
      const cur = r[key] != null ? String(r[key]) : "";
      if(k==="ssl" && ["cn","expiry","type"].includes(key) && r.certificateInfo) return <label className="field" key={key}>{label}<input name={key} type={type==="date"?"date":"text"} value={cur} readOnly/><span className="sub">Detected from uploaded certificate</span></label>;
      if(key==="project")return <label className="field" key={key}>Project<ProjectSelect names={projectNames} value={cur||projectFilter}/></label>;
      if(k==="ssl"&&["cert","key","csr"].includes(key)){
        const m=r["file_"+key] as {name?:string;status?:string}|undefined;
        return <div className="field" key={key}><label>{label}<select name={key} defaultValue={m?.status==="Uploaded to S3"?"Stored":cur||"Unverified"}>{["Unverified","Stored","Not stored"].map(x=><option key={x}>{x}</option>)}</select></label>
          <SSLFilePicker key={`${r.id||"new"}-${key}`} slot={key} accept={key==="cert"?".crt,.cer,.cert,.pem":key==="key"?".key,.pem":".csr,.pem"} disabled={!canEdit||!s3Ready||(key==="key"&&!isAdmin)}/>
          {m?.name&&<span className="sub">{m.name} {m.status==="Uploaded to S3"&&(key!=="key"||isAdmin)&&<a href={appPath(`/api/s3/download?id=${encodeURIComponent(String(r.id))}&scope=${key}`)} download>Download</a>}</span>}
          {key==="key"&&<span className="sub">Admin only · AES-256-GCM application encryption</span>}{!s3Ready&&<span className="sub">Configure S3 first</span>}</div>;
      }
      const field = (
        <label className={`field ${type === "long" ? "wide" : ""}`} key={key}>
          {key === "os" || key === "appPlatform"
            ? <span className="technology-field-heading">{label} <TechnologyLogo value={cur} kind={key === "os" ? "os" : "platform"} size={18} /></span>
            : key === "platform"
            ? <span className="technology-field-heading">{label} <TechnologyLogo value={formPlatform} kind="platform" size={18} /></span>
            : label}
          {k === "server" && key === "env" ? (
            <select name="env" value={formEnv} onChange={(e) => { const v = e.currentTarget.value; setFormEnv(v); autofillDocker(e.currentTarget.form, formPlatform, v); }}>
              <option value="">— Select environment —</option>
              {[...new Set([...envChoices, ...(cur ? [cur] : [])])].map((x) => <option key={x} value={x}>{x}</option>)}
            </select>
          ) : k === "server" && key === "platform" ? (
            <>
              <select value={platformOther ? "__other__" : formPlatform} onChange={(e) => {
                const v = e.currentTarget.value;
                const form = e.currentTarget.form;
                if (v === "__other__") { setPlatformOther(true); setFormPlatform(""); autofillDocker(form, "", formEnv); }
                else { setPlatformOther(false); setFormPlatform(v); autofillDocker(form, v, formEnv); }
              }}>
                <option value="">— Select platform —</option>
                {platformChoices.map((x) => <option key={x} value={x}>{x}</option>)}
                <option value="__other__">Other (type manually)…</option>
              </select>
              {platformOther && (
                <input type="text" placeholder="Type platform…" value={formPlatform} autoFocus style={{ marginTop: 6 }}
                  onChange={(e) => { setFormPlatform(e.currentTarget.value); autofillDocker(e.currentTarget.form, e.currentTarget.value, formEnv); }} />
              )}
              <input type="hidden" name="platform" value={formPlatform} />
            </>
          ) : Array.isArray(type) ? (
            <select name={key} defaultValue={cur}>
              {[...new Set([...type, ...(cur ? [cur] : [])])].map((x) => <option key={x} value={x}>{x}</option>)}
            </select>
          ) : type === "long" ? (
            <textarea name={key} defaultValue={cur} key={k==="ssl"&&key==="dns"?cur:undefined} />
          ) : (
            <input name={key} type={type === "date" ? "date" : "text"} defaultValue={cur}
              required={key === (k === "proxy" ? "name" : "app")} readOnly={key === "updated"} />
          )}
        </label>
      );
      // Before the Docker-bridge field, offer an OpenShift cluster picker — every
      // node in one OCP cluster shares the same bridge, so reuse it when existing.
      if (k === "server" && key === "docker0" && openshiftClusters.length && platformKind(formPlatform) === "openshift") {
        const picker = (
          <label className="field" key="__ocpcluster">
            OpenShift cluster (reuse existing)
            <select defaultValue="" onChange={(e) => {
              const form = e.currentTarget.form;
              const v = e.currentTarget.value;
              if (v && form) {
                const d0Inp = form.elements.namedItem("docker0") as HTMLInputElement | null;
                if (d0Inp) d0Inp.value = v;
              }
              e.currentTarget.selectedIndex = 0;
            }}>
              <option value="">+ New cluster (auto)</option>
              {openshiftClusters.map((c) => (
                <option key={c.bridge} value={c.bridge}>{c.env ? `${c.env} · ` : ""}{c.bridge} · {c.n} node</option>
              ))}
            </select>
          </label>
        );
        return [picker, field];
      }
      // Before the Docker-swarm field, offer a reuse picker for existing clusters
      // — only when the chosen platform is Docker Swarm.
      if (k === "server" && key === "docker_swarm" && swarmClusters.length && platformKind(formPlatform) === "swarm") {
        const picker = (
          <label className="field" key="__swarmcluster">
            Swarm cluster (reuse existing)
            <select defaultValue="" onChange={(e) => {
              const form = e.currentTarget.form;
              const v = e.currentTarget.value;
              if (v && form) {
                const [sw, ing] = v.split("|");
                const swInp = form.elements.namedItem("docker_swarm") as HTMLInputElement | null;
                const ingInp = form.elements.namedItem("docker_ingress") as HTMLInputElement | null;
                if (swInp) swInp.value = sw;
                if (ingInp) ingInp.value = ing || "";
              }
              e.currentTarget.selectedIndex = 0;
            }}>
              <option value="">+ New cluster (auto)</option>
              {swarmClusters.map((c) => (
                <option key={c.sw + "|" + c.ing} value={c.sw + "|" + c.ing}>
                  {c.sw}{c.ing ? ` + ${c.ing}` : ""} · {c.n} server
                </option>
              ))}
            </select>
          </label>
        );
        return [picker, field];
      }
      return [field];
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
            <button type="button" onClick={() => { const match = [...diagrams].find((x) => norm(x.app) === norm(r.app) && norm(x.project || "Unassigned") === norm((r.project as string) || "Unassigned")); setProjectFilter((r.project as string) || ""); setAppFilter((r.app as string) || ""); setPlatformFilter(""); setSelectedDiagram(match?.id || ""); nav("diagram"); if (!match) { setQuery(String(r.app || "")); toast("No linked diagram. Import a Draw.io file and set its application."); } }}>View architecture diagram →</button>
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

  function DataTable({ k, rows, preview }: { k: Kind; rows: Rec[]; preview: boolean }) {
    const c = cols(k, preview);
    return (
      <div className="tablewrap">
        <table className={preview ? "preview" : ""}>
          <thead>
            <tr>
              {c.map(([key, label]) => (
                <th key={key} aria-sort={!preview || page === "report" ? sortKey === key ? ascending ? "ascending" : "descending" : "none" : undefined}>
                  {!preview || page === "report" ? <button type="button" className="sort-heading" title={`Sort ${label} ${sortKey === key && ascending ? "descending" : "ascending"}`} onClick={() => sortCol(key)}>{label}<span aria-hidden="true">{sortKey === key ? ascending ? "↑" : "↓" : "↕"}</span></button> : label}
                </th>
              ))}
              {!preview && <th>Action</th>}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <React.Fragment key={String(r.id)}>
                <tr className={expanded === r.id ? "selectedrow" : ""}>
                  {c.map(([key]) => <td key={key}>{key === "monitoringTools" ? <MonitoringCell row={r} portal={tools} /> : <CellValue k={k} r={r} colKey={key} config={config} />}</td>)}
                  {!preview && (
                    <td>
                      <button className="mini" aria-expanded={expanded === r.id} onClick={() => {
                        const opening=expanded!==r.id;
                        setExpanded(opening?String(r.id):"");
                        if(opening&&k==="ssl"&&!r.certificateInfo&&(r.file_cert as {status?:string}|undefined)?.status==="Uploaded to S3")void inspectStored(r);
                      }}>
                        {expanded === r.id ? "▴ Close" : k === "ssl" ? "▾ Files / Details" : "▾ Details"}
                      </button>
                    </td>
                  )}
                </tr>
                {!preview && expanded === r.id && (
                  <tr className="detailrow"><td colSpan={c.length + 1}>{inlineDetail(k, r)}</td></tr>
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
      <section className="panel">
        <div className="panelhead">
          <h2><Icon k={k} />{titles[k]}</h2>
          <button className="link" onClick={() => nav(k, true)}>View all →</button>
        </div>
        {DataTable({k, rows: rows.slice(0,5), preview: true})}
      </section>
    );
  }

  // ---- Action Center -------------------------------------------------------
  function AlertPanel(report = false) {
    const a = allAlerts();
    const f = report || alertFilter === "All" ? a : a.filter((x) => x.level === alertFilter);
    const limit = report ? a.length : alertLimit;
    const levels = ["All", "Expired", "Expiring soon", "Missing expiry", "Upcoming"];
    return (
      <section className="panel alertpanel">
        <div className="panelhead">
          <h2><Icon k="bell" /> Action Center <span className="alertcount">{a.length}</span></h2>
          {report ? <span className="sub">Priority order · lifecycle alerts</span> : <button className="link" onClick={() => setAlertLimit(alertLimit === 4 ? 999999 : 4)}>{alertLimit === 4 ? "View all" : "Show fewer"}</button>}
        </div>
        <div className="alerttabs">
          {levels.map((l) => report ? <span key={l} className={`alert-level ${l === "Expired" ? "critical" : l === "Expiring soon" || l === "Missing expiry" ? "warning" : ""}`}>{l} <b>{l === "All" ? a.length : a.filter(x=>x.level===l).length}</b></span> : (
            <button key={l} className={alertFilter === l ? "chosen" : ""} onClick={() => { setAlertFilter(l); setAlertLimit(4); }}>
              {l} {l === "All" ? a.length : a.filter((x) => x.level === l).length}
            </button>
          ))}
        </div>
        <div className="tablewrap">
          <table>
            <thead><tr><th>Alert / Application</th><th>Due</th><th>PIC</th><th>Next action</th></tr></thead>
            <tbody>
              {f.slice(0, limit).map(({ k, r, level }, i) => (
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
        <div className="pagination">{Math.min(limit, f.length)} / {f.length} alerts{report && f.length > limit ? " · View Dashboard Action Center for all alerts" : ""}</div>
      </section>
    );
  }

  // ---- Scope bar -----------------------------------------------------------
  function clearFilters() {
    setProjectFilter(""); setAppFilter(""); setPlatformFilter(""); setEnv(""); setOsFilter(""); setMonitorFilter(""); setStatusFilter(""); setQuery(""); setPg(1); setExpanded("");
  }
  function selectSummary(field: SummaryField, label: string) {
    nav("server", true);
    if (field === "os") setOsFilter(label);
    if (field === "platform") setPlatformFilter(label);
    if (field === "project") setProjectFilter(label);
  }
  function openMonitoring(label: string) { nav("server", true); setMonitorFilter(label); }
  function ScopeBar(actions?: React.ReactNode) {
    const serverScope = ["dashboard", "server", "report"].includes(page);
    const pool: Rec[] = page === "diagram" ? ([...diagrams] as unknown as Rec[]) : (data[page as Kind] || Object.values(data).flat());
    const scoped = pool.filter(r=>matchesEnv(r,env));
    const projects = [...new Set([...projectNames, ...scoped.map(projectName)])].sort();
    const apps = [...new Set([...scoped,...data.server.filter(r=>matchesEnv(r,env))].filter(r=>!projectFilter || projectName(r)===projectFilter).map(r=>String(r.app || "")).filter(Boolean))].sort();
    const platforms = [...new Set(scoped.filter(r=>(!projectFilter || projectName(r)===projectFilter) && (!appFilter || r.app===appFilter)).map(r=>family(r,"platform")))].sort();
    const osOptions = [...new Set(data.server.map(r=>family(r,"os")))].sort();
    const sel = (value: string, label: string, items: string[], onChange: (v: string) => void) => {
      const opts = value && !items.includes(value) ? [...items, value] : items;
      return <select aria-label={label} value={value} onChange={e=>{onChange(e.target.value);setPg(1);setExpanded("");}}><option value="">All {label}</option>{opts.map(x=><option key={x} value={x}>{x}</option>)}</select>;
    };
    const active = [env, projectFilter, appFilter, platformFilter, serverScope ? osFilter : "", serverScope ? monitorFilter : "", statusFilter, query].filter(Boolean);
    return <div className="scope scope-v2">
      <strong>FILTER BY</strong>
      {sel(env, "environments", envOptions, setEnv)}
      {sel(projectFilter, "projects", projects, v=>{setProjectFilter(v);setAppFilter("");setPlatformFilter("");})}
      {sel(appFilter, "applications", apps, v=>{setAppFilter(v);setPlatformFilter("");})}
      <span className="technology-filter"><TechnologyLogo value={platformFilter} kind="platform" size={16}/>{sel(platformFilter,"platforms",platforms,setPlatformFilter)}</span>
      {serverScope && sel(osFilter,"OS",osOptions,setOsFilter)}
      {serverScope && <select aria-label="Monitoring filter" value={monitorFilter} onChange={e=>{setMonitorFilter(e.target.value);setPg(1);setExpanded("");}}><option value="">All monitoring</option>{["Recorded","Unknown","Not monitored"].map(x=><option key={x}>{x}</option>)}{MONITORING_TOOLS.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select>}
      <button onClick={clearFilters}>Clear all{active.length ? ` (${active.length})` : ""}</button>
      {actions && <div className="scope-actions actions">{actions}</div>}
    </div>;
  }
  function CoveragePanel(rows: Rec[], report = false) {
    const m = monitoringSummary(rows);
    const unknownOs = rows.filter(r=>["Unknown","TBC"].includes(family(r,"os"))).length;
    const missingCapacity = rows.filter(r=>capacity([r],"cpu").missing || capacity([r],"memory").missing).length;
    const items = [
      { label:"Monitoring not confirmed", count:m.unknown, note:"Confirm which monitoring tools cover these resources.", action:()=>openMonitoring("Unknown"), severity:"warning" },
      { label:"Confirmed not monitored", count:m.notMonitored, note:"Review onboarding requirements with the owner.", action:()=>openMonitoring("Not monitored"), severity:"critical" },
      { label:"OS information incomplete", count:unknownOs, note:"Check Unknown / TBC operating system records.", action:undefined, severity:"warning" },
      { label:"Capacity information incomplete", count:missingCapacity, note:"Complete missing vCPU or memory before capacity planning.", action:undefined, severity:"warning" },
    ];
    return <section className="panel coverage-panel"><div className="panelhead"><h2>Monitoring &amp; data quality</h2><span className="sub">Recorded inventory · not live monitoring</span></div><div className="coverage-content">
      <div className="coverage-totals"><span><b>{fmt(m.recorded)}</b> Recorded</span><span><b>{fmt(m.notMonitored)}</b> Not monitored</span><span><b>{fmt(m.unknown)}</b> Unknown</span></div>
      <div className="quality-grid">{items.map(item=><div className={`quality-item ${item.count ? item.severity : ""}`} key={item.label}><div><b>{item.label}</b><strong>{fmt(item.count)}</strong></div><p>{item.note}</p>{item.action && !report && <button className="link" disabled={!item.count} onClick={item.action}>Review resources →</button>}</div>)}</div>
    </div></section>;
  }

  // ==========================================================================
  //  Views
  // ==========================================================================
  function Dashboard() {
    const l = counts("license"), s = counts("ssl");
    const a = filtered("server");
    const p = filtered("proxy");
    const priority = (k: Kind) => filtered(k).slice().sort((x, y) => {
      const rank: Record<string, number> = { Expired: 0, "Expiring soon": 1, Unknown: 2, Active: 3, "No SSL": 4 };
      return (rank[stateOf(k, x, config)] ?? 9) - (rank[stateOf(k, y, config)] ?? 9);
    });
    return (
      <>
        <Head title="Dashboard overview" description={descr.dashboard} />
        {ScopeBar(<button onClick={() => nav("report", true)}>View report</button>)}
        <div className="summary">
          <Stat k="server" label="Total resources" n={a.length} sub="On-prem / GCP + AWS" onClick={() => nav("server")} />
          <Stat k="license" label="License records" n={filtered("license").length} sub={`${l.Active || 0} active · ${l.Expired || 0} expired · ${l["Expiring soon"] || 0} expiring`} onClick={() => nav("license")} />
          <Stat k="ssl" label="SSL records" n={filtered("ssl").length} sub={`${s.Expired || 0} expired · ${s.Unknown || 0} unknown`} onClick={() => nav("ssl")} />
          <Stat k="proxy" label="Proxy mappings" n={p.length} sub="Connectivity not live-verified" onClick={() => nav("proxy")} />
        </div>
        <TechnologySummary rows={a} onSelect={selectSummary} selected={{os:osFilter,platform:platformFilter,project:projectFilter}} />
        <div className="notice"><b>Inventory snapshot:</b> Click any OS, runtime or project above to open the filtered server list. Alerts are based on recorded expiry dates, not live validation.</div>
        <div className="dashboard-priority">{AlertPanel()}{CoveragePanel(a)}</div>
        <div className="panels">{PanelPreview({k:"license",rows:priority("license")})}{PanelPreview({k:"server",rows:a})}</div>
        <div className="panels">
          <PanelPreview k="ssl" rows={priority("ssl")} />
          <PanelPreview k="proxy" rows={p} />
        </div>
        <section className="panel">
          <div className="panelhead"><h2><Icon k="report" /> Reports &amp; analytics</h2><button className="link" onClick={() => nav("report", true)}>Explore reports →</button></div>
          <Charts serverRows={filtered("server", false)} licenseCounts={counts("license")} sslCounts={counts("ssl")} />
        </section>
      </>
    );
  }

  function ListPage({ k }: { k: Kind }) {
    const all = sortedRows(k,filtered(k));
    const n = Math.max(1,Math.ceil(all.length/SIZE)), cur=Math.min(pg,n);
    const statusOpts=[...new Set(data[k].map(r=>stateOf(k,r,config)))].sort();
    return <>
      <Head title={titles[k]} description={descr[k]}/>
      {ScopeBar(<><button onClick={()=>exportCSV(k)}>↓ Export CSV</button><button className="primary" disabled={!canEdit} onClick={()=>setModal({kind:k})}>+ Add record</button></>)}
      {k === "license" && <div className="notice"><b>Owner</b> = accountable application/license owner. <b>PIC renewal</b> = person handling renewal.</div>}
      {k === "ssl" && <div className="notice">Add or edit a record to upload files. Certificate metadata is detected automatically. Open Files / Details to inspect existing stored certificates. {s3Ready ? "S3 configured." : "Enable S3 in Settings first."}</div>}
      <section className="panel">
        <div className="toolbar"><b>{titles[k]} records</b><select aria-label="Status filter" value={statusFilter} onChange={e=>{setStatusFilter(e.target.value);setPg(1);setExpanded("");}}><option value="">All statuses</option>{statusOpts.map(x=><option key={x}>{x}</option>)}</select><span className="sub">Click column headers to sort A–Z / Z–A</span><span className="count">{fmt(all.length)} matching records</span></div>
        {DataTable({k,rows:all.slice((cur-1)*SIZE,cur*SIZE),preview:false})}
        <div className="pagination"><span>{all.length ? (cur-1)*SIZE+1 : 0}–{Math.min(cur*SIZE,all.length)} of {all.length}</span><button disabled={cur===1} onClick={()=>setPg(cur-1)}>‹ Prev</button><span>Page {cur} / {n}</span><button disabled={cur===n} onClick={()=>setPg(cur+1)}>Next ›</button></div>
      </section>
    </>;
  }

  function Report() {
    const a = filtered("server", false), cpu = capacity(a,"cpu"), memory = capacity(a,"memory");
    const l = filtered("license",false), ssl = filtered("ssl",false);
    const expiry = risk("license").length + risk("ssl").length;
    const scope = [env || "All environments", projectFilter || "All projects", appFilter || "All applications", platformFilter || "All platforms", osFilter && `OS: ${osFilter}`, monitorFilter && `Monitoring: ${monitorFilter}`, query && `Search: ${query}`].filter(Boolean).join(" · ");
    const dataset = sortedRows(reportType,filtered(reportType));
    const sheet = (number:string,title:string,description:string,body:React.ReactNode) => <section className="report-sheet" key={number}><div className="report-sheet-heading"><span>DI WORKSPACE · DIGITAL INFRASTRUCTURE</span><h2>{number} / {title}</h2><p>{description}</p><small>{scope} · {new Date().toLocaleDateString("en-GB")}</small></div>{body}<div className="report-sheet-footer">Internal use only · {title} · Recorded inventory, not live validation</div></section>;
    return <div className="report-page report-book">
      <Head title="Report" description={descr.report}/>
      {ScopeBar(<><button onClick={()=>exportCSV(reportType)}>↓ Export CSV</button><button className="primary" onClick={()=>window.print()}>Print report</button></>)}
      {sheet("01","Executive summary","Scope, capacity, lifecycle and management priorities",<><div className="report-heading"><div><div className="report-eyebrow">DIGITAL INFRASTRUCTURE / INVENTORY REPORT</div><h2>Infrastructure inventory &amp; risk overview</h2><p>{scope}</p></div><span className="sub">Generated {new Date().toLocaleDateString("en-GB",{day:"2-digit",month:"short",year:"numeric"})}</span></div>
      <div className="summary report-metrics">
        <Stat k="server" label="Resource records" n={a.length} sub="Inventory records, not unique physical hosts"/>
        <Stat k="server" label="Recorded vCPU" n={cpu.total} sub={`${fmt(cpu.known)} of ${fmt(a.length)} records have numeric values`}/>
        <Stat k="server" label="Recorded memory" n={memory.total} sub={`GB / GiB · ${fmt(memory.known)} of ${fmt(a.length)} records`}/>
        <Stat k="license" label="Expiry alerts" n={expiry} sub={`${fmt(l.length)} license · ${fmt(ssl.length)} SSL records assessed`}/>
      </div>
      <section className="report-highlight"><h2>Key findings &amp; recommended actions</h2><p><b>{fmt(a.length)} resources</b> are in the selected scope. {cpu.missing || memory.missing ? `Capacity is partial: ${fmt(cpu.missing)} records lack numeric vCPU and ${fmt(memory.missing)} lack numeric memory. Confirm missing values before sizing.` : a.length ? "All selected records have numeric vCPU and memory." : "No resource records available in this scope."}</p><p><b>Lifecycle:</b> {l.length+ssl.length ? `${fmt(expiry)} records expired or due soon. Review expiry dates and assign renewal owners.` : "No license or SSL records available in this scope; expiry risk is not assessed."}</p><p><b>Monitoring:</b> {fmt(monitoringSummary(a).unknown)} resources have no confirmed monitoring information. Unknown is not equivalent to unmonitored.</p></section>
      </>)}
      {sheet("02","Action Center","Review and assign renewal actions in priority order. Expired items require escalation; missing expiry dates require verification.",<>{AlertPanel(true)}<div className="report-narrative"><h3>Management action</h3><p>{l.length+ssl.length ? "Confirm each due date with its owner, assign a renewal PIC and document evidence of closure. Upcoming items are planning reminders, not expired items." : "License and SSL records are absent in the selected scope. Populate the registers before treating lifecycle exposure as low."}</p></div></>)}
      {sheet("03","Monitoring & data quality","Recorded tool coverage, missing inventory attributes and remediation priorities.",<>{CoveragePanel(a,true)}<section className="panel report-section"><div className="panelhead"><h2>Coverage distribution</h2></div><div className="report-bars"><Bars items={[["Recorded",monitoringSummary(a).recorded],["Not monitored",monitoringSummary(a).notMonitored],["Unknown",monitoringSummary(a).unknown]]}/></div></section><div className="report-narrative"><h3>Interpretation</h3><p>Unknown means monitoring has not been confirmed. Verify against monitoring inventories and record the tool names per resource. Complete missing operating systems, CPU and memory before reporting capacity or lifecycle risks.</p></div></>)}
      {sheet("04","Infrastructure distribution","Environment, operating systems, runtime and lifecycle breakdown. Bars show recorded resource counts, not physical host counts.",<><section className="panel report-section"><div className="panelhead"><h2>Inventory overview</h2><span className="sub">Distribution and lifecycle</span></div><Charts serverRows={a} licenseCounts={counts("license")} sslCounts={counts("ssl")}/></section><TechnologySummary rows={a} report/><div className="report-narrative"><h3>Scope notes</h3><p>Top projects are ranked by resource count; remaining project counts are indicated below the chart. Unknown and TBC are recorded categories, not inferred technologies.</p></div></>)}
      {sheet("05","Project & application distribution","Recorded project and application footprint; progress is maintained separately in Project Workspace.",<><section className="panel report-section"><div className="panelhead"><h2>Projects by resource count</h2></div><div className="report-bars"><Bars items={group(a.map(r=>({...r,project:projectName(r)})),"project").slice(0,10)}/></div></section><section className="panel report-section"><div className="panelhead"><h2>Top 10 applications by resource count</h2></div><div className="report-bars"><Bars items={group(a,"app").slice(0,10)}/></div></section></>)}
      {sheet("06","Inventory detail","Selected dataset: complete printable register with repeating column headers. CSV provides the same filtered records for further analysis.",<section className="panel report-section"><div className="toolbar"><b>Report dataset</b><select aria-label="Report dataset" value={reportType} onChange={e=>{setReportType(e.target.value as Kind);setSortKey("");}}>{(Object.keys(data) as Kind[]).map(k=><option key={k} value={k}>{titles[k]}</option>)}</select><span className="count">{Math.min(15,dataset.length)} of {fmt(dataset.length)} preview · print includes all</span></div><div className="report-dataset-label">{titles[reportType]} · {fmt(dataset.length)} records</div><div className="report-screen-only">{DataTable({k:reportType,rows:dataset.slice(0,15),preview:true})}</div><div className="report-print-only">{DataTable({k:reportType,rows:dataset,preview:true})}</div></section>)}
      <p className="report-footer">Source: DI Workspace · counts reflect recorded data and the selected filters. Monitoring and lifecycle data are not live validation.</p>
    </div>;
  }

  function ToolsView() {
    const q = query.trim().toLowerCase();
    const shown = tools.filter((t) => !q || `${t.name} ${t.category} ${t.url}`.toLowerCase().includes(q));
    // group by category (blank category -> "Tools")
    const groups = new Map<string, ToolRec[]>();
    shown.forEach((t) => {
      const key = t.category.trim() || "Tools";
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(t);
    });
    const open = (url: string) => window.open(url, "_blank", "noopener,noreferrer");
    return (
      <>
        <Head title={titles.tools} description={descr.tools}
          actions={canEdit ? (
            <>
              <button className={manageTools ? "primary" : ""} disabled={tools.length === 0} onClick={() => setManageTools((v) => !v)}>
                {manageTools ? "✓ Done" : "⚙ Manage"}
              </button>
              <button className="primary" onClick={() => openToolModal()}>+ Add tool</button>
            </>
          ) : undefined} />
        {canEdit && manageTools && <div className="notice">Manage mode: click <b>Edit</b> or <b>Remove</b> on a card. Click <b>Done</b> when finished.</div>}
        {tools.length === 0 ? (
          <div className="empty">No tools yet.{canEdit ? " Click " : " Ask an editor to use "}<b>+ Add tool</b> to add one (logo, name &amp; link).</div>
        ) : shown.length === 0 ? (
          <div className="empty">No tools match “{query}”.</div>
        ) : (
          [...groups.entries()].map(([cat, list]) => (
            <section className="panel toolsection" key={cat}>
              <div className="panelhead"><h2>{cat}</h2><span className="count">{list.length} tool{list.length > 1 ? "s" : ""}</span></div>
              <div className="toolgrid">
                {list.map((t) => (
                  <div className={`toolcard ${canEdit && manageTools ? "managing" : ""}`} key={t.id}>
                    <button className="toollaunch" title={canEdit && manageTools ? "Open Manage actions below" : t.url}
                      onClick={() => (canEdit && manageTools ? openToolModal(t.id) : open(t.url))}>
                      <span className="toollogo">
                        {t.logo
                          // eslint-disable-next-line @next/next/no-img-element
                          ? <img src={t.logo} alt={t.name} />
                          : <span className="toolinitial">{t.name.slice(0, 2).toUpperCase()}</span>}
                      </span>
                      <span className="toolname">{t.name}</span>
                    </button>
                    {canEdit && manageTools && (
                      <div className="toolmanage">
                        <button className="mini" onClick={() => openToolModal(t.id)}>Edit</button>
                        <button className="mini danger" onClick={() => removeTool(t)}>Remove</button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </section>
          ))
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
              <button disabled={!isAdmin} onClick={async () => { if (await ask({ title: "Load sample dataset", message: "Replace ALL current inventory with the sample demo dataset (~522 servers, licenses, SSL, proxies)? Users and settings are kept.", confirmLabel: "Load", danger: true })) { try { const response = await fetch(appPath("/api/admin/reseed"), { method: "POST" }); if (!response.ok) throw new Error("Reseed disabled or failed"); await reload(); setProjectFilter(""); setAppFilter(""); setPlatformFilter(""); setEnv(""); toast("Sample dataset loaded"); } catch { toast("Load failed"); } } }}>Load sample dataset</button>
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
    const userForm = (u: Partial<UserRec>, isNew: boolean) => (
      <form className="userform" onSubmit={async (e) => {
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
        <label className="field">Password{isNew ? "" : " (blank = keep)"}<input name="password" type="password" autoComplete="new-password" placeholder={isNew ? "Required for local accounts" : "••••••"} /></label>
        <div><button type="submit" className="primary">Save</button> <button type="button" onClick={() => setUserEdit("")}>Cancel</button></div>
      </form>
    );
    return (
      <>
        <Head title="User Management" description="Role-based access control · local and directory accounts" actions={<button className="primary" disabled={!isAdmin} onClick={() => setUserEdit("new")}>+ Add user</button>} />
        <div className="notice">Admin manages settings, users and inventory. Editor manages inventory and uploads. Viewer is read-only. Access is enforced by the server on every request.</div>
        <section className="panel">
          <div className="panelhead"><h2>User list · {rows.length}</h2></div>
          <div className="tablewrap">
            <table>
              <thead><tr>{[["username","Username"],["name","Name"],["email","Email"],["role","Role"],["status","Status"],["source","Source"],["lastLogin","Last login"]].map(([key,label])=><th key={key} aria-sort={userSort.key===key ? userSort.asc ? "ascending" : "descending" : "none"}><button className="sort-heading" onClick={()=>setUserSort(old=>({key,asc:old.key===key ? !old.asc : true}))}>{label}<span>{userSort.key===key ? userSort.asc ? "↑" : "↓" : "↕"}</span></button></th>)}<th>Action</th></tr></thead>
              <tbody>
                {rows.map((u) => (
                  <React.Fragment key={u.id}>
                    <tr>
                      <td>{u.username}{u.id === user.id ? " (you)" : ""}</td><td>{u.name}</td><td>{u.email}</td><td><Pill value={u.role} /></td><td><Pill value={u.status} /></td>
                      <td><Pill value={u.source === "ldap" ? "LDAP" : "Local"} /></td>
                      <td className="sub">{u.lastLogin ? new Date(u.lastLogin).toLocaleString() : "—"}</td>
                      <td style={{ whiteSpace: "nowrap" }}>
                        <button className="mini" disabled={!isAdmin} onClick={() => setUserEdit(u.id)}>Edit</button>{" "}
                        <button className="mini" disabled={!isAdmin || u.id === user.id} onClick={async () => { if (await ask({ title: "Delete user", message: `Delete user "${u.username}"? This cannot be undone.`, confirmLabel: "Delete", danger: true })) { try { await api.removeUser(u.id); setUsers((p) => p.filter((x) => x.id !== u.id)); toast("User deleted"); } catch (err) { toast(err instanceof Error ? err.message : "Delete failed"); } } }}>Delete</button>
                      </td>
                    </tr>
                    {userEdit === u.id && <tr className="detailrow"><td colSpan={8}>{userForm(u, false)}</td></tr>}
                  </React.Fragment>
                ))}
              </tbody>
            </table>
          </div>
          {userEdit === "new" && userForm({}, true)}
        </section>
        <section className="panel" style={{ marginTop: 10 }}>
          <div className="panelhead"><h2>Role permission matrix</h2></div>
          <table>
            <thead><tr><th>Permission</th><th>Admin</th><th>Editor</th><th>Viewer</th></tr></thead>
            <tbody>
              {[["View inventory / reports", "✓", "✓", "✓"], ["Edit inventory / renewal", "✓", "✓", "—"], ["Upload diagrams / certificate files", "✓", "✓", "—"], ["Manage users / roles", "✓", "—", "—"], ["Configure LDAP / SMTP / S3", "✓", "—", "—"]].map((r, i) => (
                <tr key={i}>{r.map((x, j) => <td key={j}>{x}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </section>
      </>
    );
  }

  // ---- Add / edit drawer ---------------------------------------------------
  function Drawer() {
    if (!modal) return null;
    const k = modal.kind;
    const existing = modal.id ? data[k].find((r) => r.id === modal.id) : undefined;
    const r: Rec = existing || { project:projectFilter||"Unassigned", app:appFilter||"", platform:platformFilter||"", env: env || "", status: "Unverified", update: "Not reviewed", cert: "Unverified", key: "Unverified", csr: "Unverified", enabled: "Unknown" };
    return (
      <div className="overlay" onClick={(e) => { if (!recordBusy&&(e.target as HTMLElement).classList.contains("overlay")) setModal(null); }}>
        <div className="drawer" role="dialog" aria-modal="true" aria-label="Record details">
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
  const alertCount = loaded ? allAlerts().length : 0;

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
        <div className="sidebarfooter"><b>Digital Infrastructure</b><br />Infrastructure Workspace<br />Version 2.0.0 RC2 Navigation</div>
      </aside>
      <div>
        <header className="top">
          <button className="sidebar-toggle" aria-label={sidebarCollapsed ? "Expand navigation" : "Collapse navigation"} aria-controls="sidebar" aria-expanded={sidebarOpen || !sidebarCollapsed} onClick={()=>{if(window.matchMedia("(max-width: 700px)").matches) setSidebarOpen(v=>!v); else setSidebarCollapsed(v=>!v);}}>☰</button>
          <h1 className="top-title">{page === "dashboard" ? "Dashboard overview" : titles[page]}</h1>
          <span className="spacer"/>
          <div className="search" id="searchbox"><span><Icon k="search"/></span><input value={query} onChange={e=>{setQuery(e.target.value);setPg(1);setExpanded("");}} placeholder={page==="projects"||page==="documents"?"Search projects…":"Search inventory…"} aria-label={page==="projects"||page==="documents"?"Search projects":"Search inventory"}/>{query && <button className="clearx" aria-label="Clear search" onClick={()=>{setQuery("");setPg(1);}}>✕</button>}</div>
          <button aria-label="Notifications" onClick={notifications}><Icon k="bell" /> <b style={{ fontSize: 11, color: "#966900" }}>{alertCount}</b></button>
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
          {!loaded || !navigationReady ? (
            <div className="empty">Loading inventory from PostgreSQL…</div>
          ) : (
            <>
              {page === "dashboard" && Dashboard()}
              {page === "actions" && <><Head title="Action Center" description="Recorded lifecycle alerts and inventory quality"/>{ScopeBar()}{AlertPanel()}{CoveragePanel(filtered("server",false))}</>}
              {(page === "projects" || page === "documents") && <Workspace key={page} projectNames={projectNames} onDirectoryChange={refreshProjects} tools={tools} data={data} diagrams={diagrams} isAdmin={isAdmin} canEdit={canEdit} mode={page} query={query} initialProject={workspaceProject} onProject={setWorkspaceProject} activeTab={workspaceTab} onTab={setWorkspaceTab} onNavigate={(destination,project)=>{clearFilters();nav(destination,true);setProjectFilter(project);}}/>}
              {page === "report" && Report()}
              {page === "settings" && SettingsView()}
              {page === "users" && UsersView()}
              {page === "diagram" && (
                <DiagramView
                  drawioUrl={drawioUrl} projectNames={projectNames}
                  diagrams={diagrams} env={env} projectFilter={projectFilter} appFilter={appFilter} platformFilter={platformFilter} query={query}
                  selectedId={selectedDiagram} setSelectedId={setSelectedDiagram} canEdit={canEdit}
                  onAdd={addDiagram} onUpdateMeta={updateDiagram} onRemove={removeDiagram} toast={toast} confirm={ask}
                  scopeNode={ScopeBar}
                />
              )}
              {page === "tools" && ToolsView()}
              {(["license", "server", "ssl", "proxy"] as Kind[]).includes(page as Kind) && ListPage({ k: page as Kind })}
            </>
          )}
        </main>
      </div>
      {Drawer()}
      {toolModal && (() => {
        const t = toolModal.id ? tools.find((x) => x.id === toolModal.id) : undefined;
        return (
          <div className="overlay" onClick={(e) => { if (e.target === e.currentTarget) { setToolModal(null); setToolLogo(""); } }}>
            <form className="drawer" role="dialog" aria-modal="true" onSubmit={saveTool}>
              <div className="drawerhead">
                <h2>{t ? "Edit tool" : "Add tool"}</h2>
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
                  <input id="toollogofile" type="file" accept="image/*" hidden onChange={onLogoFile} />
                  <button type="button" onClick={() => document.getElementById("toollogofile")?.click()}>Upload logo…</button>
                  {toolLogo && <button type="button" className="mini" onClick={() => setToolLogo("")}>Remove logo</button>}
                  <div className="sub">PNG, SVG or JPG · max 512 KB</div>
                </div>
              </div>
              <div className="fields">
                <label className="field wide">Tool name<input name="name" required defaultValue={t?.name || ""} placeholder="e.g. Jenkins Dev" /></label>
                <label className="field wide">Link (URL)<input name="url" required defaultValue={t?.url || ""} placeholder="https://jenkins.dev.corp.local" /></label>
                <label className="field wide">Category <span className="sub">(optional — groups the cards)</span><input name="category" defaultValue={t?.category || ""} placeholder="e.g. Jenkins, OCP CaaS" /></label>
              </div>
              <div className="drawerfoot">
                <button type="button" onClick={() => { setToolModal(null); setToolLogo(""); }}>Cancel</button>
                <button type="submit" className="primary">{t ? "Save tool" : "Add tool"}</button>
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
