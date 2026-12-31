'use client';
import React,{useEffect,useState,useRef} from 'react';
import {appPath} from '@/lib/paths';
type Part={id:number;name:string;kind:string;size:number;preview:'pdf'|'email'|null;wrapped:boolean};
type Email={subject:string;from:string;to:string;body:string;note:string};
const MAX_PREVIEW=10*1024*1024;
// Reuse the sandboxed DI Editor PDF renderer, not the browser's PDF toolbar.
function AttachmentPdf({href,name,version}:{href:string;name:string;version:number}){
 const frame=useRef<HTMLIFrameElement>(null);
 const [nonce,setNonce]=useState(''),[status,setStatus]=useState('Opening preview…'),[error,setError]=useState('');
 useEffect(()=>{
  const session=crypto.randomUUID(),ac=new AbortController();let sent=false;
  setNonce(session);setError('');setStatus('Opening preview…');
  const receive=async(e:MessageEvent)=>{
   if(e.source!==frame.current?.contentWindow||e.origin!=='null'||e.data?.session!==session||ac.signal.aborted)return;
   if(e.data.type==='ready'&&!sent){
    sent=true;clearTimeout(timer);setStatus('Rendering attachment…');
    try{
     const u=new URL(href,location.origin);if(u.origin!==location.origin)throw Error('Invalid attachment URL');
     const r=await fetch(u,{cache:'no-store',signal:AbortSignal.any([ac.signal,AbortSignal.timeout(90000)])});
     if(!r.ok){const body=await r.json().catch(()=>null);throw Error(body?.error||`Preview failed (HTTP ${r.status})`);}
     if(!/^application\/pdf(?:;|$)/i.test(r.headers.get('content-type')||''))throw Error('Invalid preview response');
     if(Number(r.headers.get('content-length')||0)>MAX_PREVIEW)throw Error('Preview exceeds the supported size');
     const bytes=await r.arrayBuffer();if(bytes.byteLength>MAX_PREVIEW||new TextDecoder().decode(bytes.slice(0,5))!=='%PDF-')throw Error('Invalid or oversized preview');
     if(!ac.signal.aborted)frame.current?.contentWindow?.postMessage({type:'open',session,name:`${name}.pdf`,version,editable:false,bytes},'*',[bytes]);
    }catch(e){if(!ac.signal.aborted){setError((e as Error).message);setStatus('');}}
   }else if(e.data.type==='opened'){setStatus('');}
   else if(e.data.type==='error'){setError('Unable to render attachment preview.');setStatus('');}
  };
  const timer=window.setTimeout(()=>{if(!sent){setError('Internal preview viewer unavailable.');setStatus('');}},20000);
  window.addEventListener('message',receive);
  return()=>{ac.abort();clearTimeout(timer);window.removeEventListener('message',receive);};
 },[href,name,version]);
 return <div className="embedded-pdf">{status&&<p role="status">{status}</p>}{error&&<p className="notice" role="alert">{error}</p>}{nonce&&!error&&<iframe ref={frame} title={`Read-only preview of ${name}`} sandbox="allow-scripts" referrerPolicy="no-referrer" src={`/di-editor/#${encodeURIComponent(nonce)}`}/>}</div>;
}
export default function EmbeddedAttachments({project,id,version,onClose}:{project:string;id:string;version:number;onClose:()=>void}){
 const closeRef=useRef<HTMLButtonElement>(null),close=useRef(onClose);close.current=onClose;
 const [rows,setRows]=useState<Part[]>([]),[error,setError]=useState(''),[busy,setBusy]=useState(true),[email,setEmail]=useState<Email|null>(null),[selected,setSelected]=useState<Part|null>(null),[emailBusy,setEmailBusy]=useState(false);
 const url=(action:string,part?:number)=>appPath('/api/workspace')+'?'+new URLSearchParams({action,project,id,version:String(version),...(part===undefined?{}:{part:String(part)})});
 async function json<T>(href:string,signal?:AbortSignal){const r=await fetch(href,{cache:'no-store',signal});const value=await r.json().catch(()=>null);if(!r.ok)throw Error(value?.error||`HTTP ${r.status}`);return value as T;}
 useEffect(()=>{const previous=document.activeElement instanceof HTMLElement?document.activeElement:null;closeRef.current?.focus();const key=(e:KeyboardEvent)=>{if(e.key==='Escape'){e.preventDefault();close.current();}};document.addEventListener('keydown',key);return()=>{document.removeEventListener('keydown',key);previous?.focus();};},[]);
 useEffect(()=>{const ac=new AbortController();setBusy(true);setError('');setEmail(null);setSelected(null);void json<Part[]>(url('embedded-list'),ac.signal).then(x=>{if(!ac.signal.aborted)setRows(x);}).catch(e=>{if(!ac.signal.aborted)setError(e.message);}).finally(()=>{if(!ac.signal.aborted)setBusy(false);});return()=>ac.abort();},[project,id,version]);
 useEffect(()=>{setEmail(null);setEmailBusy(false);setError('');if(selected?.preview!=='email')return;const ac=new AbortController();setEmailBusy(true);void json<Email>(url('embedded-preview',selected.id),ac.signal).then(x=>{if(!ac.signal.aborted)setEmail(x);}).catch(e=>{if(!ac.signal.aborted)setError(e.message);}).finally(()=>{if(!ac.signal.aborted)setEmailBusy(false);});return()=>ac.abort();},[project,id,version,selected]);
 return <div className="embedded-overlay" onClick={onClose}><section className={`embedded-dialog${selected?' embedded-dialog-preview':''}`} role="dialog" aria-modal="true" aria-label="Embedded attachments" onClick={e=>e.stopPropagation()}><header><div><h2>{selected?selected.name:'Embedded attachments'}</h2><span>Saved document version {version} · Read-only</span></div><div className="embedded-actions">{selected&&<button type="button" onClick={()=>setSelected(null)}>‹ All attachments</button>}<button ref={closeRef} aria-label="Close attachments" onClick={onClose}>×</button></div></header><div className="embedded-body"><p>{selected?'Read-only browser preview.':'Open supported attachments directly in DI Workspace. Attachments are read from the saved DOCX version.'}</p>{error&&<p className="notice" role="alert">{error}</p>}{selected?selected.preview==='pdf'?<AttachmentPdf key={`${version}:${selected.id}`} href={url('embedded-preview',selected.id)} name={selected.name} version={version}/>:emailBusy?<p>Reading email…</p>:email&&<section className="embedded-email"><h3>{email.subject||selected.name}</h3>{email.from&&<p>From: {email.from}</p>}{email.to&&<p>To: {email.to}</p>}<p>{email.note}</p><pre>{email.body||'No plain-text body available for this email.'}</pre></section>:busy?<p>Reading document attachments…</p>:!rows.length?<p>No embedded file parts found.</p>:<div className="embedded-list">{rows.map(p=><div key={p.id} className="embedded-row"><div><strong>{p.name}</strong><small>{p.kind.toUpperCase()} · {(p.size/1024).toFixed(1)} KB{!p.preview?' · Browser preview unavailable':''}</small></div><div className="embedded-actions">{p.preview?<button type="button" onClick={()=>setSelected(p)}>Open</button>:<button type="button" disabled>Unsupported</button>}</div></div>)}</div>}</div></section></div>;
}
