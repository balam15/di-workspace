'use client';
import React,{useEffect,useRef,useState} from 'react';
import {action,embeddedChild,createEditor} from './OlePilotTab';
import OleEmbeddedReader,{type EmbeddedChild} from './OleEmbeddedReader';
import OleSavedChoice from './OleSavedChoice';
import {supportedGuid,originalPayloadHashes,savedChoice,type SavedChoice,type NativeSelection} from '../lib/ole-native-selection';
type Dict=Record<string,unknown>;
function record(x:unknown):Dict|undefined{return x&&typeof x==='object'?x as Dict:undefined;}
type Frame=Window & {Asc?:{editor?:Dict};editor?:Dict;AscCommon?:Dict};
function selected(frame:Frame):{guid:NativeSelection['guid'];payloads:unknown[]}|undefined{
 const api=frame.Asc?.editor||frame.editor;const fn=api?.['pluginMethod_GetSelectedOleObjects'];if(typeof fn!=='function')return;
 const v:unknown=fn.call(api);if(!Array.isArray(v)||v.length!==1)return;const item=record(v[0]);if(!item||!supportedGuid(item.guid))return;
 const id=item.objectId;const payloads=[item.data];
 // Optional known 10.0.0-169 registry layout. No writes or SDK patching. Unknown builds fall back.
 if((typeof id==='string'||typeof id==='number')&&/^\d{1,20}$/.test(String(id))){const registry=record(record(frame.AscCommon?.Ie)?.qHa);const o=registry&&Object.prototype.hasOwnProperty.call(registry,String(id))?record(registry[String(id)]):undefined;if(o&&o.Cwa===item.guid)payloads.push(o.vwa);}
 return {guid:item.guid,payloads};
}
export default function NativeOleBridge({host,project,id,version,config}:{host:HTMLDivElement;project:string;id:string;version:number;config:Dict}){
 const [child,setChild]=useState<EmbeddedChild|null>(null),[choice,setChoice]=useState<SavedChoice|null>(null),[loading,setLoading]=useState(false),[error,setError]=useState('');
 const busy=useRef(false),choosing=useRef(false),generation=useRef(0),wordHost=useRef<HTMLDivElement>(null);
 const documentKey=record(config.document)?.key;
 function close(){generation.current++;choosing.current=false;setChild(null);setChoice(null);setLoading(false);setError('');busy.current=false;}
 async function choose(marker:string){if(!choice||choosing.current||!choice.candidates.some(c=>c.marker===marker))return;const ticket=++generation.current;choosing.current=true;setLoading(true);setError('');try{const result=embeddedChild(await action({action:'child',scope:choice.scope,marker}));if(ticket!==generation.current)return;setChoice(null);setChild(result);}catch(e){if(ticket===generation.current)setError(e instanceof Error?e.message:'Embedded file unavailable');}finally{if(ticket===generation.current){choosing.current=false;setLoading(false);}}}
 useEffect(()=>()=>{generation.current++;},[]);
 useEffect(()=>{let stopped=false,cleanup=()=>{},retry:number|undefined,attempts=0;
 async function open(s:{guid:NativeSelection['guid'];payloads:unknown[]}){
  if(busy.current||stopped)return;busy.current=true;setError('');
  try{const hashes=await originalPayloadHashes(s.payloads,async b=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b.slice().buffer)),x=>x.toString(16).padStart(2,'0')).join(''));if(stopped)return;
   if(typeof documentKey!=='string')throw Error('Main document identity unavailable. Reopen the document.');
   const result=await action({action:'native-child',project,id,version,documentKey,guid:s.guid,hashes});if(stopped)return;
   const candidates=savedChoice(result);if(candidates){setChoice(candidates);return;}
   setChild(embeddedChild(result));

  }catch(e){if(!stopped){setError(e instanceof Error?e.message:'Embedded object unavailable');busy.current=false;}}
 }
 function attach(){if(stopped)return;for(const iframe of Array.from(host.querySelectorAll('iframe'))){try{const w=iframe.contentWindow as Frame|null;if(!w||w.location.origin!==location.origin)continue;const api=w.Asc?.editor||w.editor;if(typeof api?.['pluginMethod_GetSelectedOleObjects']!=='function')continue;
  let delay:number|undefined;const listener=(e:MouseEvent)=>{if(!e.isTrusted||busy.current)return;const target=e.target as Element|null;if(!target?.closest?.('canvas,#id_main,#id_main_view,[id^="id_viewer"],#id_target_cursor'))return;if(delay!==undefined)clearTimeout(delay);delay=window.setTimeout(()=>{try{const s=selected(w);if(s)void open(s);}catch{/* SDK unavailable; preserve normal editing. */}},150);};
  w.document.addEventListener('dblclick',listener,true);cleanup=()=>{w.document.removeEventListener('dblclick',listener,true);if(delay!==undefined)clearTimeout(delay);};return;
 }catch{/* no cross-origin access */}}if(++attempts<20)retry=window.setTimeout(attach,500);}
 attach();return()=>{stopped=true;if(retry!==undefined)clearTimeout(retry);cleanup();};
 },[host,project,id,version,documentKey]);
 useEffect(()=>{if(child?.kind!=='word'||!wordHost.current)return;const node=wordHost.current;let active=true;let editor:ReturnType<typeof createEditor>|undefined;try{editor=createEditor(node,child,{onRequestClose:()=>{if(active)close();},onError:()=>{if(active)setError('Embedded document could not be loaded.');}});}catch{setError('Embedded document editor unavailable.');}return()=>{active=false;try{editor?.destroyEditor();}finally{node.replaceChildren();}};},[child]);
 return <>{choice&&<OleSavedChoice choice={choice} onSelect={choose} onClose={close} loading={loading} error={error}/>} {child&&<OleEmbeddedReader child={child} onClose={close} wordHost={wordHost} error={error}/>} {!child&&!choice&&error&&<div role="alert" style={{position:'fixed',right:16,bottom:24,zIndex:1100,background:'#2b2b2b',color:'#fff',padding:12,borderRadius:6,maxWidth:480}}>{error} <button type="button" onClick={()=>setError('')}>Dismiss</button></div>}</>;
}
