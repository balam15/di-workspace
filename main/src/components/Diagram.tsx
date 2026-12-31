"use client";
import {PagedRows} from "@/components/Pagination";
import {ActionBar,ActionButton,SelectionBox,ActionDialog} from "@/components/ActionToolbar";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Head } from "@/components/common";
import { ProjectSelect } from "@/components/RecordFields";
import { compareValues, family, projectName } from "@/lib/inventory-view";
import { TechnologyLabel } from "@/components/Technology";
import { type DiagramRec, matchesEnv } from "@/lib/model";
import { appPath } from "@/lib/paths";
import { trustedMessage } from "@/lib/plugin";
import { DiagramSaveSession, isSnapshotResponse } from "@/lib/diagram-session";
import styles from "./Diagram.module.css";

const BLANK_XML =
  '<mxfile><diagram name="Page-1"><mxGraphModel dx="800" dy="600" grid="1" gridSize="10" guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="1" pageScale="1" pageWidth="850" pageHeight="1100" math="0" shadow="0"><root><mxCell id="0"/><mxCell id="1" parent="0"/></root></mxGraphModel></diagram></mxfile>';
const drawioIcon = appPath("/icons/drawio.svg");
function looksLikeDrawio(xml: string): boolean {
  return /<mxfile[\s>]/.test(xml) || /<mxGraphModel[\s>]/.test(xml);
}
function download(name: string, content: string) {
  const url = URL.createObjectURL(new Blob([content], { type: "application/xml" }));
  const a = document.createElement("a");
  a.href = url; a.download = name; (document.querySelector("dialog[open]") || document.body).appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function dateLabel(value?: string) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });
}

export interface DiagramViewProps {
  drawioUrl: string;
  embeddedProject?: boolean;
  standalone?: boolean;
  onProject?: (name:string)=>void;
  projectNames:string[];
  diagrams: DiagramRec[];
  env: string;
  projectFilter: string;
  appFilter: string;
  platformFilter: string;
  query: string;
  selectedId: string;
  setSelectedId: (id: string) => void;
  canEdit: boolean;
  onAdd: (d: Partial<DiagramRec>) => Promise<DiagramRec | void>;
  onUpdateMeta: (id: string, meta: Partial<DiagramRec>) => Promise<DiagramRec>;
  onRemove: (id: string) => void;
  toast: (t: string) => void;
  confirm: (opts: { title: string; message?: string; confirmLabel?: string; danger?: boolean }) => Promise<boolean>;
  scopeNode?: (actions: React.ReactNode) => React.ReactNode;
}

type Snapshot = { requestId: string; resolve: (xml: string) => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout> };
export default function DiagramView(props: DiagramViewProps) {
  const { drawioUrl, diagrams, env, projectFilter, appFilter, platformFilter, query, selectedId, setSelectedId, canEdit, onAdd, onUpdateMeta, onRemove, toast, confirm, scopeNode } = props;
  const [metaId, setMetaId] = useState("");
  const [chosenId,setChosenId]=useState("");const [uploadOpen,setUploadOpen]=useState(false);const [info,setInfo]=useState<DiagramRec|null>(null);
  const [editor, setEditor] = useState<DiagramRec | null>(null);
  const [localSearch, setLocalSearch] = useState("");
  const [sort, setSort] = useState<{ key: keyof DiagramRec; asc: boolean }>({key:"project",asc:true});
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const session = useRef<DiagramSaveSession | null>(null);
  const snapshot = useRef<Snapshot | null>(null);
  const readyRef = useRef(false);
  const initialized = useRef(false);
  const busyRef = useRef(false);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saveStatus, setSaveStatus] = useState("");
  const [problem, setProblem] = useState("");
  const [allowDiscard, setAllowDiscard] = useState(false);
  const [participants,setParticipants]=useState<{id:string;name:string;editing:boolean}[]>([]);
  const [presenceOK,setPresenceOK]=useState(false);
  useEffect(()=>{
    if(!editor||!ready)return;
    let active=true,busy=false;const tab=crypto.randomUUID();
    const endpoint=appPath('/api/diagram-presence');
    const payload=(action:string)=>JSON.stringify({action,id:editor.id,tab});
    const ping=async()=>{if(!active||busy)return;busy=true;try{const r=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:payload('presence'),cache:'no-store',signal:AbortSignal.timeout(10000)});if(!r.ok)throw Error('Presence unavailable');const v=await r.json();if(active){setParticipants(v.users);setPresenceOK(true);}}catch{if(active)setPresenceOK(false);}finally{busy=false;}};
    const leave=()=>{void fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:payload('leave'),keepalive:true,cache:'no-store'}).catch(()=>{});};
    void ping();const timer=setInterval(ping,20000);window.addEventListener('pagehide',leave);
    return()=>{active=false;clearInterval(timer);window.removeEventListener('pagehide',leave);leave();};
  },[editor,ready]);
  useEffect(()=>{if(!editor)return;const warn=(e:BeforeUnloadEvent)=>{if(session.current?.pending||session.current?.error){e.preventDefault();e.returnValue='';}};window.addEventListener('beforeunload',warn);return()=>window.removeEventListener('beforeunload',warn);},[editor]);

  const items = useMemo(() => diagrams.filter(d => {
    const haystack = `${d.name} ${d.filename} ${d.project} ${d.app} ${d.platform} ${d.env}`.toLowerCase();
    return matchesEnv(d as unknown as Record<string, unknown>, env) &&
      (!projectFilter || projectName(d as unknown as Record<string,unknown>) === projectFilter) &&
      (!appFilter || d.app === appFilter) && (!platformFilter || family(d as unknown as Record<string,unknown>, "platform") === platformFilter) &&
      haystack.includes(query.trim().toLowerCase()) && haystack.includes(localSearch.trim().toLowerCase());
  }).sort((a,b) => compareValues(a[sort.key],b[sort.key],sort.asc) || a.name.localeCompare(b.name)), [diagrams, env, projectFilter, appFilter, platformFilter, query, localSearch, sort]);
  const selected = diagrams.find(d => d.id === metaId);
  const drawioOrigin = useMemo(() => { try { return new URL(drawioUrl).origin; } catch { return ""; } }, [drawioUrl]);
  const editorSrc = useMemo(() => {
    if (!drawioOrigin) return "";
    const base = `${drawioUrl}/index.html?embed=1&proto=json&spin=1&libraries=1&ui=simple&noExitBtn=1&offline=1`;
    return canEdit ? base : `${base}&chromeless=1&nav=1&toolbar=1`;
  }, [drawioUrl, drawioOrigin, canEdit]);
  const post = useCallback((msg: Record<string, unknown>) => {
    if (drawioOrigin) iframeRef.current?.contentWindow?.postMessage(JSON.stringify(msg), drawioOrigin);
  }, [drawioOrigin]);
  const notify = useCallback((s: DiagramSaveSession) => {
    if (session.current !== s) return;
    setSaveStatus(s.error ? "Save failed" : s.pending ? "Saving…" : "Saved");
    if (s.error) { setProblem(s.error); setAllowDiscard(true); }
  }, []);

  useEffect(() => {
    function onMsg(e: MessageEvent) {
      if (!trustedMessage(e, drawioOrigin, iframeRef.current?.contentWindow)) return;
      let msg: { event?: string; format?: string; xml?: string; message?: { requestId?: string } } | null = null;
      try { msg = typeof e.data === "string" ? JSON.parse(e.data) : null; } catch { return; }
      const s = session.current;
      if (!msg || !s || !editor || editor.id !== s.id) return;
      if (msg.event === "init" && !initialized.current) {
        initialized.current = true;
        post({ action: "load", autosave: canEdit ? 1 : 0, readOnly: canEdit ? 0 : 1, xml: s.latestXml, title: editor.name });
      } else if (msg.event === "load" && initialized.current) {
        readyRef.current = true;
        setReady(true);
      } else if ((msg.event === "autosave" || msg.event === "save") && canEdit && typeof msg.xml === "string") {
        s.enqueue(msg.xml, onUpdateMeta, () => notify(s));
      } else if (snapshot.current && isSnapshotResponse(msg, snapshot.current.requestId)) {
        const pending = snapshot.current;
        snapshot.current = null;
        clearTimeout(pending.timer);
        pending.resolve(msg.xml);
      }
    }
    window.addEventListener("message", onMsg);
    return () => window.removeEventListener("message", onMsg);
  }, [editor, canEdit, post, onUpdateMeta, notify, drawioOrigin]);

  useEffect(() => {
    if (!editor) return;
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => { if (dialog?.open) dialog.close(); };
  }, [editor]);
  useEffect(() => () => {
    if (snapshot.current) { clearTimeout(snapshot.current.timer); snapshot.current.reject(new Error("Editor closed")); snapshot.current = null; }
    session.current = null;
  }, []);

  function openNewTab(d:DiagramRec){window.open(appPath('/?'+new URLSearchParams({page:'inventory-diagram',id:d.id,view:'editor'})), '_blank','noopener,noreferrer');}
  function openEditor(d: DiagramRec) {
    if (session.current) return;
    session.current = new DiagramSaveSession(d.id, d.xml || BLANK_XML, d.updatedAt);
    readyRef.current = false;
    initialized.current = false;
    busyRef.current = false;
    setReady(false); setBusy(false); setSaveStatus(""); setProblem(""); setAllowDiscard(false);
    setSelectedId(d.id); setEditor(d);
  }
  function closeEditor() {
    if (snapshot.current) { clearTimeout(snapshot.current.timer); snapshot.current.reject(new Error("Editor closed")); snapshot.current = null; }
    session.current = null; readyRef.current = false; initialized.current = false;
    if (dialogRef.current?.open) dialogRef.current.close();
    setEditor(null); setReady(false); setSelectedId(""); setParticipants([]);setPresenceOK(false);if(props.standalone)window.close();
  }
  useEffect(()=>{if(editor&&editor.id!==selectedId){if(snapshot.current){clearTimeout(snapshot.current.timer);snapshot.current.reject(new Error("Editor closed"));snapshot.current=null;}session.current=null;readyRef.current=false;initialized.current=false;dialogRef.current?.close();setEditor(null);setReady(false);return;}if(!editor&&selectedId){const d=diagrams.find(x=>x.id===selectedId);if(d)openEditor(d);}},[selectedId,editor,diagrams]);
  function captureXml(): Promise<string> {
    if (!readyRef.current || !iframeRef.current?.contentWindow) return Promise.reject(new Error("Draw.io is not connected."));
    if (snapshot.current) return Promise.reject(new Error("A diagram export is already in progress."));
    const requestId = crypto.randomUUID();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        snapshot.current = null;
        reject(new Error("Draw.io did not return the latest diagram. Try again or download your changes before exiting."));
      }, 8000);
      snapshot.current = { requestId, resolve, reject, timer };
      post({ action: "export", format: "xml", requestId });
    });
  }
  async function requestExit() {
    const s = session.current;
    if (!s || busyRef.current) return;
    if (!canEdit || !readyRef.current) { closeEditor(); return; }
    busyRef.current = true; setBusy(true); setProblem(""); setAllowDiscard(false);
    try {
      // Get the editor's actual XML, including changes not yet emitted by autosave.
      const xml = await captureXml();
      s.enqueue(xml, onUpdateMeta, () => notify(s));
      await s.drain();
      if (session.current === s) closeEditor();
    } catch (error) {
      if (session.current === s) { setProblem(error instanceof Error ? error.message : "Cannot save diagram"); setAllowDiscard(true); }
    } finally { busyRef.current = false; setBusy(false); }
  }
  async function downloadEditor() {
    const s = session.current;
    if (!s || !editor || busyRef.current) return;
    busyRef.current = true; setBusy(true);
    try {
      const xml = readyRef.current ? await captureXml() : s.latestXml;
      s.latestXml = xml;
      download(editor.filename || "diagram.drawio", xml);
    } catch (error) {
      setProblem(`${error instanceof Error ? error.message : "Export failed"} Only the last received copy is available for download.`);
      download(editor.filename || "diagram.drawio", s.latestXml);
    } finally { busyRef.current = false; setBusy(false); }
  }

  async function newDiagram() {
    if (!(await confirm({ title: "Create new diagram", message: "Start a new blank diagram?", confirmLabel: "Create" }))) return;
    const created = await onAdd({ name: "Untitled diagram", filename: "untitled.drawio", app: appFilter || "Unassigned", project: projectFilter || "Unassigned", platform: platformFilter || "", env: env || "ALL", xml: BLANK_XML });
    if (created) { setMetaId(created.id); }
  }
  async function importDiagram(f:File|undefined) {
    setUploadOpen(false);
    if (!f) return;
    try {
      if (f.size > 5 * 1024 * 1024) throw Error("File limit is 5 MB");
      const xml = await f.text();
      if (!looksLikeDrawio(xml)) throw Error("Not a Draw.io file (.drawio / .xml)");
      if (!(await confirm({ title: "Import diagram", message: `Import "${f.name}" as a new diagram?`, confirmLabel: "Import" }))) return;
      const created = await onAdd({ name: f.name.replace(/\.(drawio|xml)$/i, ""), filename: f.name, app: appFilter || "Unassigned", project: projectFilter || "Unassigned", platform: platformFilter || "", env: env || "ALL", xml });
      if (created) { setMetaId(created.id); }
    } catch (error) { toast("Cannot import: " + (error as Error).message); }
  }

  const chosen=items.find(d=>d.id===chosenId);
  const actions=<ActionBar count={chosen?1:0} onClear={()=>setChosenId('')}><ActionButton icon="add" label="New diagram" disabled={!canEdit} onClick={()=>void newDiagram()}/><ActionButton icon="upload" label="Import diagram" disabled={!canEdit} onClick={()=>setUploadOpen(true)}/><ActionButton icon="edit" label="Edit diagram" disabled={!canEdit||!chosen} onClick={()=>chosen&&openNewTab(chosen)}/><ActionButton icon="duplicate" label="Duplicate diagram" disabled={!canEdit||!chosen} onClick={async()=>{if(!chosen||!await confirm({title:'Duplicate diagram',message:`Create a copy of ${chosen.name}?`}))return;const d=await onAdd({name:chosen.name+' - Copy',filename:'copy-'+chosen.filename,project:chosen.project,app:chosen.app,env:chosen.env,platform:chosen.platform,xml:chosen.xml});if(d)setChosenId(d.id);}}/><ActionButton icon="detail" label="Diagram details" disabled={!chosen} onClick={()=>chosen&&setInfo(chosen)}/><ActionButton icon="download" label="Download diagram" disabled={!chosen} onClick={()=>chosen&&download(chosen.filename||'diagram.drawio',chosen.xml)}/><ActionButton icon="delete" label="Delete diagram" danger disabled={!canEdit||!chosen} onClick={async()=>{if(chosen&&await confirm({title:'Delete diagram',message:`Delete ${chosen.name}?`,danger:true,confirmLabel:'Delete'})){await onRemove(chosen.id);setChosenId('');}}}/></ActionBar>;
  return <>
    {!props.embeddedProject&&!props.standalone&&<Head title="Inventory Diagram" description="Browse architecture diagrams. Click a diagram name to open a new tab."/>}
    {!props.embeddedProject&&!props.standalone&&scopeNode?.(null)}
    {uploadOpen&&<ActionDialog title="Import diagram" onClose={()=>setUploadOpen(false)}><div className="di-upload-target" onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();void importDiagram(e.dataTransfer.files[0]);}}><div><ActionButton icon="upload" label="Choose diagram file" onClick={()=>fileRef.current?.click()}/><p>Drag and drop a Draw.io file here, or choose a file.</p><small>.drawio / .xml · 5 MiB maximum</small><input ref={fileRef} type="file" accept=".drawio,.xml" hidden onChange={e=>void importDiagram(e.currentTarget.files?.[0])}/></div></div></ActionDialog>}
    {info&&<ActionDialog title={info.name} onClose={()=>setInfo(null)}><p>Project: {info.project}</p><p>Application: {info.app}</p><p>Environment: {info.env}</p><p>Platform: {info.platform}</p><p>File: {info.filename}</p>{canEdit&&<ActionButton icon="edit" label="Edit diagram metadata" onClick={()=>{setMetaId(info.id);setInfo(null);}}/>}</ActionDialog>}
    <section className="panel">
      <div className="panelhead">
        <div className="actions"><h2>Diagram library</h2><input className={styles.search} aria-label="Search diagrams" placeholder="Search diagram, project, application…" value={localSearch} onChange={e => setLocalSearch(e.target.value)} />{localSearch && <button onClick={() => setLocalSearch("")}>Clear</button>}</div>
        <div className="di-record-actions">{actions}</div>
      </div>
      <PagedRows rows={items} onChange={()=>setChosenId("")} key={localSearch+sort.key+String(sort.asc)}>{paged=><div className="tablewrap">
        <table className={styles.table}>
          <thead><tr><th className="di-select-col"/>{([["project","Project"],["name","Diagram name"],["app","Application"],["env","Environment"],["platform","Platform"],["updatedAt","Last updated"]] as const).map(([key,label])=><th key={key} aria-sort={sort.key===key ? sort.asc ? "ascending" : "descending" : "none"}><button className="sort-heading" onClick={()=>setSort(old=>({key,asc:old.key===key ? !old.asc : true}))}>{label}<span aria-hidden="true">{sort.key===key ? sort.asc ? "↑" : "↓" : "↕"}</span></button></th>)}<th>Action</th></tr></thead>
          <tbody>{paged.map(d => <tr key={d.id} className={chosenId===d.id?"selectedrow":""}><td><SelectionBox label={`Select ${d.name}`} checked={chosenId===d.id} onChange={v=>setChosenId(v?d.id:"")}/></td>
            <td>{d.project&&d.project!=="Unassigned"&&props.onProject?<button className="link" type="button" onClick={()=>props.onProject?.(d.project)}>{d.project}</button>:d.project||"Unassigned"}</td>
            <td><button type="button" className={styles.name} onClick={() => openNewTab(d)} title={`Open ${d.name}`}><img src={drawioIcon} alt="" width={18} height={18} />{d.name}</button></td>
            <td>{d.app || "Unassigned"}</td><td><span className="pill">{d.env || "ALL"}</span></td>
            <td>{d.platform ? <TechnologyLabel value={d.platform} kind="platform" size={16} /> : "—"}</td>
            <td>{dateLabel(d.updatedAt)}</td>
            <td><ActionButton icon="detail" label="Diagram details" onClick={()=>setInfo(d)}/>{canEdit&&<ActionButton icon="edit" label="Edit metadata" onClick={()=>setMetaId(d.id)}/>}</td>
          </tr>)}</tbody>
        </table>
        {!items.length && <div className="empty">{diagrams.length ? "No diagrams match the current filters." : "No diagrams yet. Import a file or create a new diagram."}</div>}
      </div>}</PagedRows>
    </section>
    {editor && <dialog ref={dialogRef} className={styles.modal} aria-label={`Draw.io — ${editor.name}`} onCancel={e => { e.preventDefault(); void requestExit(); }}>
      <header className="office-statusbar di-diagram-bar">
        <span className="office-brand"><img src={appPath('/icons/di-workspace.svg')} width={20} height={20} alt=""/>DI Workspace</span><span className="di-editor-title" title={editor.name}>{editor.name}</span><span className="office-status-spacer"/>
        <span className="office-status-text" role="status" title={problem||saveStatus}>{busy||saveStatus==='Saving…'?<span className="office-spinner"/>:<span className="office-sync-dot" style={{background:problem?'#ef7777':ready?'#74c69d':'#a1a1aa'}}/>}{problem?'Save failed':busy?'Saving…':ready?(canEdit?(saveStatus||'Autosave'):'Read-only'):'Loading…'}</span>
        <div className="office-participants" aria-label={presenceOK?'Active diagram users':'Presence connecting'}>{presenceOK&&participants.slice(0,8).map(u=><span key={u.id} className="office-avatar" style={{background:['#3568b7','#166f59','#9959b1','#9b4a16'][Array.from(u.id).reduce((n,c)=>(n+c.charCodeAt(0))%4,0)]}} title={u.name+(u.editing?' · editor':' · viewer')}>{u.name.trim().split(/\s+/).slice(0,2).map(x=>x[0]).join('').toUpperCase()}</span>)}{presenceOK&&participants.length>8&&<span>+{participants.length-8}</span>}</div>
        <button disabled={busy} onClick={downloadEditor} title="Download diagram">↓</button>{allowDiscard&&<button disabled={busy} onClick={()=>{if(window.confirm('Exit without saving remaining changes?'))closeEditor();}}>Discard</button>}<button className="office-close" disabled={busy} onClick={requestExit} title="Close diagram" aria-label="Close diagram">×</button>
      </header>
      {problem&&<div className={`${styles.status} ${styles.error}`} role="alert">{problem}</div>}
      <div className={styles.canvas}>
        {editorSrc ? <iframe key={editor.id} ref={iframeRef} className={styles.frame} title={`Draw.io editor — ${editor.name}`} src={editorSrc} referrerPolicy="no-referrer" sandbox="allow-scripts allow-same-origin allow-downloads allow-modals" /> : <div className={styles.empty}>Draw.io is not configured. Download remains available.</div>}
        {busy && <div className={styles.busy}>Please wait…</div>}
      </div>
    </dialog>}
    {selected && <div className="overlay" onClick={e => { if (e.target === e.currentTarget) setMetaId(""); }}>
      <form key={selected.id} className="drawer" role="dialog" aria-modal="true" aria-label="Diagram details" onSubmit={async e => {
        e.preventDefault();
        const v = Object.fromEntries(new FormData(e.currentTarget)) as Record<string,string>;
        if (!(await confirm({ title: "Save details", confirmLabel: "Save" }))) return;
        try { await onUpdateMeta(selected.id, { name: v.name, project: v.project, platform: v.platform, app: v.app, env: (v.env || "ALL").toUpperCase(), updatedAt: selected.updatedAt }); setMetaId(""); toast("Diagram details saved"); } catch (error) { toast(error instanceof Error ? error.message : "Save failed"); }
      }}>
        <div className="drawerhead"><h2>Diagram details</h2><button type="button" onClick={() => setMetaId("")}>✕</button></div>
        <div className="fields">
          <label className="field wide">Diagram name<input name="name" required defaultValue={selected.name} /></label>
          <label className="field">Project<ProjectSelect names={props.projectNames} value={selected.project}/></label>
          <label className="field">Platform<input name="platform" defaultValue={selected.platform || ""} /></label>
          <label className="field">Application (match inventory)<input name="app" required defaultValue={selected.app} /></label>
          <label className="field">Environment<input name="env" defaultValue={selected.env} /></label>
        </div>
        <div className="drawerfoot"><button type="button" onClick={() => setMetaId("")}>Cancel</button><button className="primary" type="submit">Save details</button></div>
      </form>
    </div>}
  </>;
}
