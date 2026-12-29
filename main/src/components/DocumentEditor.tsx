"use client";
import React,{useEffect,useRef,useState} from "react";
import EigenEditorPanel,{eigenAction,type EigenSession} from "./EigenEditorPanel";
import {MAX_FILE,isEditableText,type WorkspaceFile} from "@/lib/workspace";
export default function DocumentEditor({file,downloadUrl,canEdit,onSave,onExit,onVersionChange,autoCollaborate=false,onCollaborate}:{file:WorkspaceFile;downloadUrl:string;canEdit:boolean;onSave:(bytes:ArrayBuffer,version:number)=>Promise<number>;onExit:()=>void;onVersionChange?:()=>void;autoCollaborate?:boolean;onCollaborate?:()=>void}){
 const panel=useRef<HTMLDivElement>(null),frame=useRef<HTMLIFrameElement>(null),session=useRef(""),loaded=useRef(false),saving=useRef(false),dirty=useRef(false),version=useRef(file.version),alive=useRef(true);
 const [nonce,setNonce]=useState(""),[status,setStatus]=useState("Connecting editor…"),[error,setError]=useState(""),[busy,setBusy]=useState(false),[fullscreen,setFullscreen]=useState(false);
 const [preparing,setPreparing]=useState(false),[importStatus,setImportStatus]=useState("");
 const callbacks=useRef({onSave,onExit});callbacks.current={onSave,onExit};
 const officePreview=/\.(docx|pptx)$/i.test(file.name);
 const editable=canEdit&&!officePreview&&(isEditableText(file.name)||/\.xlsx$/i.test(file.name));
 const eigenCandidate=canEdit&&/\.(docx|xlsx|pptx)$/i.test(file.name)&&file.size<=MAX_FILE;
 const [eigen,setEigen]=useState<EigenSession|null>(null);
 const mounted=useRef(false),autoAttempt=useRef(false);
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
 async function prepareEigen(){
  if(preparing||saving.current||dirty.current){setImportStatus("Save or discard current changes first.");return;}
  setPreparing(true);setImportStatus("");
  try{const u=new URL(downloadUrl,location.origin);if(u.origin!==location.origin)throw Error("Invalid document URL");
   const project=u.searchParams.get('project'),id=u.searchParams.get('id');if(!project||!id)throw Error('Invalid document URL');
   const result=await eigenAction('open',project,id,{version:version.current});if(typeof result.url!=="string"||!result.url.startsWith('/di-eigen/')||!result.grant)throw Error('Invalid editor session');if(mounted.current){setEigen(result);onCollaborate?.();}
  }catch(e){setImportStatus(e instanceof Error?e.message:'Editor preparation failed');}finally{setPreparing(false);}
 }

 useEffect(()=>{if(!autoCollaborate){autoAttempt.current=false;if(eigen)setEigen(null);return;}if(eigenCandidate&&!eigen&&!autoAttempt.current){autoAttempt.current=true;void prepareEigen();}},[autoCollaborate,eigenCandidate,eigen]);
 useEffect(()=>{const change=()=>setFullscreen(document.fullscreenElement===panel.current);document.addEventListener("fullscreenchange",change);return()=>document.removeEventListener("fullscreenchange",change);},[]);
 useEffect(()=>{const n=crypto.randomUUID();session.current=n;setNonce(n);},[]);
 useEffect(()=>{if(!nonce||eigen)return;alive.current=true;loaded.current=false;const ac=new AbortController();let openStarted=0;
  const send=(m:Record<string,unknown>,transfer:Transferable[]=[])=>frame.current?.contentWindow?.postMessage({...m,session:nonce},"*",transfer);
  const timeout=window.setTimeout(()=>{if(!loaded.current)setError("Editor unavailable. Check /di-editor/healthz and Nginx routing.");},20000);
  const receive=async(e:MessageEvent)=>{if(e.source!==frame.current?.contentWindow||e.origin!=="null"||!e.data||e.data.session!==nonce)return;const m=e.data;
   if(m.type==="ready"&&!loaded.current){loaded.current=true;openStarted=performance.now();clearTimeout(timeout);setStatus(officePreview?"Rendering original layout…":"Loading document…");try{const u=new URL(downloadUrl,window.location.origin);if(u.origin!==window.location.origin)throw Error("Invalid document URL");if(officePreview)u.searchParams.set("action","preview");if(officePreview||/\.pdf$/i.test(file.name))send({type:"prepare-pdf"});const start=performance.now();const r=await fetch(u,{cache:"no-store",signal:AbortSignal.any([ac.signal,AbortSignal.timeout(90000)])});if(!r.ok){const detail=await r.json().catch(()=>null);throw Error(typeof detail?.error==="string"?detail.error:`Unable to open file (HTTP ${r.status})`);}const bytes=await r.arrayBuffer();if(bytes.byteLength>MAX_FILE)throw Error("File exceeds 10 MiB");if(ac.signal.aborted)return;setStatus(`Opening viewer · file received in ${((performance.now()-start)/1000).toFixed(1)}s`);send({type:"open",name:officePreview?`${file.name}.pdf`:file.name,version:version.current,editable,bytes},[bytes]);}catch(err){if(!ac.signal.aborted)setError((err as Error).message);}}
   else if(m.type==="opened"){setStatus(`Version ${version.current}${officePreview?" · Rendered preview · Read-only":""}`);if(openStarted)console.info("[document-viewer]",{openMs:Math.round(performance.now()-openStarted)});}
   else if(m.type==="dirty"){dirty.current=m.value===true;setStatus(dirty.current?"Unsaved changes":`Version ${version.current} · Saved`);}
   else if(m.type==="save"&&editable&&loaded.current&&!saving.current){if(!(m.bytes instanceof ArrayBuffer)||m.bytes.byteLength>MAX_FILE||m.version!==version.current){send({type:"save-error",message:"Invalid file size or version"});return;}saving.current=true;setBusy(true);setError("");try{const v=await callbacks.current.onSave(m.bytes,version.current);version.current=v;dirty.current=false;if(alive.current){send({type:"saved",version:v});setStatus(`Version ${v} · Saved`);}}catch(err){if(alive.current)send({type:"save-error",message:(err as Error).message});}finally{saving.current=false;if(alive.current)setBusy(false);}}
   else if(m.type==="error"&&typeof m.message==="string"){setError(m.message.slice(0,300));}
  };
  const warn=(e:BeforeUnloadEvent)=>{if(dirty.current||saving.current){e.preventDefault();e.returnValue="";}};
  window.addEventListener("message",receive);window.addEventListener("beforeunload",warn);
  return()=>{alive.current=false;ac.abort();clearTimeout(timeout);window.removeEventListener("message",receive);window.removeEventListener("beforeunload",warn);};
 },[nonce,downloadUrl,file.name,editable,officePreview,eigen]);
 if(eigen){const u=new URL(downloadUrl,location.origin);return <EigenEditorPanel session={eigen} project={u.searchParams.get('project')||''} id={u.searchParams.get('id')||''} name={file.name} downloadUrl={downloadUrl} onExit={onExit} onVersionChange={onVersionChange}/>;}
 return <div ref={panel} className="workspace-fullscreen" role="dialog" aria-modal="true" aria-label="DI Workspace document editor" style={{display:"flex",flexDirection:"column",padding:12}}><div className="workspace-heading"><div><h2>{file.name}</h2><span className="sub">{status}</span></div><div className="workspace-inline"><a href={downloadUrl}>Download original</a>{eigenCandidate&&<button disabled={busy||preparing} onClick={prepareEigen}>{preparing?"Preparing…":"Edit document"}</button>}<button onClick={async()=>{try{if(document.fullscreenElement===panel.current)await document.exitFullscreen();else if(panel.current?.requestFullscreen)await panel.current.requestFullscreen();else throw Error("Fullscreen unavailable");}catch{setError("Fullscreen unavailable. Use browser F11 instead.");}}}>{fullscreen?"Exit fullscreen":"⛶ Full screen"}</button><button disabled={busy} onClick={()=>{if(!saving.current&&(!dirty.current||window.confirm("Discard unsaved changes?")))onExit();}}>✕ Exit</button></div></div>{error&&<p className="notice" role="alert">{error}</p>}{importStatus&&<p className="notice" role="status">{importStatus}</p>}{nonce&&<iframe ref={frame} title="DI Editor" sandbox="allow-scripts" referrerPolicy="no-referrer" src={`/di-editor/#${encodeURIComponent(nonce)}`} style={{flex:1,minHeight:0,width:"100%",border:0,background:"#fff"}}/>}</div>;
}
