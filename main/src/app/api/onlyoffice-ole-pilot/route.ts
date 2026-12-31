import {NextResponse} from 'next/server';
import {randomUUID} from 'node:crypto';
import {guard} from '@/lib/auth';
import {prisma} from '@/lib/prisma';
import {loadConfig} from '@/lib/config';
import {s3Get} from '@/lib/s3';
import {canAccess,validProject} from '@/lib/workspace';
import {attachment} from '@/lib/export-filename';
import {officeBranding} from '@/lib/office-branding';
import {ORIGIN,MAX_OFFICE,derive,sign,verify,documentKey,callbackPayload,checkDownload} from '@/lib/onlyoffice-wire.mjs';
import {prepareOlePilot,inspectOleBindings,oleChildDocument,isOleMarker,digest} from '@/lib/ole-pilot';
import {oleEmailReader} from '@/lib/ole-email-reader';
import {exactOleMatch,nativeOleCandidates} from '@/lib/ole-native-match';
export const runtime='nodejs';export const dynamic='force-dynamic';
const PILOT_BASE=ORIGIN+'/di-inventory/api/onlyoffice-ole-pilot';
const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'};
const reply=(x:Record<string,unknown>,status=200)=>NextResponse.json(x,{status,headers});
class Problem extends Error{constructor(message:string,readonly status:number){super(message);}}
const secret=()=>process.env.APP_SECRET||'';
const uuid=(s:unknown):s is string=>typeof s==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(s);
const hex=(s:unknown):s is string=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
type Row={id:string;project:string;name:string;version:number;size:number;members:string[];object_key:string;bucket:string;endpoint:string};
type PilotScope={uid:string;project:string;id:string;version:number;sourceKey:string;sourceDigest:string;nonce:string;key:string;marker:string|null;exp:number;aud:'di-ole-pilot'};
function token(s:PilotScope){return sign(s,derive(secret(),'ole-pilot-scope-v1'));}
function readToken(raw:unknown):PilotScope{try{if(typeof raw!=='string')throw Error();const p=verify(raw,derive(secret(),'ole-pilot-scope-v1'));if(p.aud!=='di-ole-pilot'||typeof p.uid!=='string'||!p.uid||!validProject(p.project)||!uuid(p.id)||!uuid(p.nonce)||!Number.isSafeInteger(p.version)||Number(p.version)<1||!hex(p.sourceKey)||!hex(p.sourceDigest)||!hex(p.key)||!Number.isSafeInteger(p.exp)||(p.marker!==null&&!isOleMarker(p.marker)))throw Error();return p as PilotScope;}catch{throw new Problem('OLE pilot session expired or invalid; reopen the pilot.',403);}}
function namespace(s:Pick<PilotScope,'sourceKey'|'nonce'>){return derive(secret(),'ole-pilot-markers:'+s.sourceKey+':'+s.nonce);}
function sessionKey(s:Pick<PilotScope,'sourceKey'|'nonce'|'marker'>){return derive(secret(),'ole-pilot-editor-v2:'+s.sourceKey+':'+s.nonce+':'+(s.marker??'parent'));}
async function source(project:string,id:string,uid:string){const row=(await prisma.$queryRaw<Row[]>`SELECT f.id,f.project,f.name,f.version,v.size,p.members,v.object_key,v.bucket,v.endpoint FROM public.workspace_files f JOIN public.workspace_projects p ON p.name=f.project JOIN public.workspace_versions v ON v.id=f.id AND v.version=f.version WHERE f.id=${id} AND f.project=${project} AND f.kind='file' AND f.deleted_at IS NULL`)[0];
 const u=await prisma.user.findUnique({where:{id:uid},select:{id:true,username:true,name:true,role:true,status:true,source:true}});if(!row||!u||u.status!=='Active'||u.source!=='ldap'||!['Editor','Admin'].includes(u.role)||!canAccess(u.role,u.username,row.members))throw new Problem('OLE pilot is restricted to authorized LDAP editors and administrators.',403);
 if(!/\.docx$/i.test(row.name)||row.size<1||row.size>MAX_OFFICE)throw new Problem('Pilot supports DOCX up to 10 MiB.',415);
 const {s3}=await loadConfig();if(!s3.enabled||!s3.accessKey||!s3.secretKey||s3.endpoint!==row.endpoint||s3.bucket!==row.bucket)throw new Problem('Storage configuration differs from original.',409);
 const bytes=await s3Get(s3,row.object_key,MAX_OFFICE);if(bytes.byteLength!==row.size)throw new Problem('Original size mismatch.',409);return {row,u,bytes,sourceKey:documentKey(secret(),row.id,row.version,row.object_key)};
}
async function bound(s:PilotScope){const x=await source(s.project,s.id,s.uid);if(x.row.version!==s.version||x.sourceKey!==s.sourceKey||digest(x.bytes)!==s.sourceDigest||sessionKey(s)!==s.key)throw new Problem('Source document changed. Reopen the OLE pilot.',409);return x;}
function prepare(bytes:Uint8Array,s:Pick<PilotScope,'sourceKey'|'nonce'>){try{return prepareOlePilot(bytes,namespace(s));}catch{throw new Problem('Cannot safely identify the embedded Word/MSG objects in this document.',422);}}
function bindings(bytes:Uint8Array,s:Pick<PilotScope,'sourceKey'|'nonce'>){try{return inspectOleBindings(bytes,namespace(s));}catch{throw new Problem('Cannot safely identify embedded Word/MSG files in this document.',422);}}
function config(s:PilotScope,name:string,user:{id:string;name:string;username:string}){const raw=token(s);const query='&scope='+encodeURIComponent(raw);const parent=s.marker===null;const branding=officeBranding(ORIGIN);const x={documentType:'word',type:'desktop',width:'100%',height:'100%',document:{fileType:'docx',key:s.key,title:name,url:PILOT_BASE+'?action=ole-pilot-content'+query,permissions:{edit:parent,download:false,print:false,review:false,comment:false,chat:false,protect:false}},editorConfig:{mode:parent?'edit':'view',lang:'en',...(parent?{callbackUrl:PILOT_BASE+'?action=ole-pilot-discard'+query,coEditing:{mode:'strict',change:false}}:{}),user:{id:user.id,name:user.name||user.username},customization:{...branding.customization,...(!parent?{zoom:-2,compactToolbar:true,hideRulers:true}:{}),autosave:false,forcesave:false,close:{visible:false},plugins:false,macros:false,macrosMode:'disable',help:false,feedback:false}}};return {config:{...x,token:sign({...x,iat:Math.floor(Date.now()/1000),exp:s.exp},derive(secret(),'jwt'))},scope:raw,name};}
async function body(req:Request,limit=16384){const reader=req.body?.getReader();if(!reader)throw new Problem('Missing request.',400);let size=0;const chunks:Uint8Array[]=[];try{while(true){const x=await reader.read();if(x.done)break;size+=x.value.byteLength;if(size>limit){await reader.cancel();throw new Problem('Request too large.',413);}chunks.push(x.value);}}finally{reader.releaseLock();}try{const x:unknown=JSON.parse(Buffer.concat(chunks).toString('utf8'));if(!x||typeof x!=='object'||Array.isArray(x))throw Error();return x as Record<string,unknown>;}catch{throw new Problem('Invalid JSON.',400);}}
function failure(e:unknown){if(e instanceof Problem){console.warn('[ole-pilot-transport] rejected',JSON.stringify({status:e.status,reason:e.message}));return reply({error:e.message},e.status);}console.error('[ole-pilot]',e instanceof Error?e.name:'Unknown');return reply({error:'OLE pilot operation failed.'},503);}
// Document Server only: content cannot be retrieved by a browser session or unsigned URL.
export async function GET(req:Request){try{const url=new URL(req.url);const q=url.searchParams;if(q.getAll('scope').length!==1||q.getAll('action').length!==1||q.get('action')!=='ole-pilot-content')throw new Problem('Invalid action.',400);const s=readToken(q.get('scope'));try{checkDownload(req.headers.get('authorization'),PILOT_BASE+'?action=ole-pilot-content&scope='+encodeURIComponent(q.get('scope')||''),secret());}catch{console.warn('[ole-pilot-transport] content rejected: '+(req.headers.has('authorization')?'invalid server JWT or URL':'missing Authorization header'));throw new Problem('Invalid Document Server token.',403);}
 const x=await bound(s);const b=s.marker===null?null:bindings(x.bytes,s).find(v=>v.marker===s.marker);if(s.marker!==null&&!b)throw new Problem('OLE identity not found.',404);const file=b?oleChildDocument(b):{bytes:prepare(x.bytes,s).bytes,title:'OLE-pilot-'+x.row.name};console.info('[ole-pilot-transport] content served',JSON.stringify({kind:s.marker===null?'parent':'child',bytes:file.bytes.byteLength}));return new Response(Uint8Array.from(file.bytes),{headers:{...headers,'Content-Type':'application/vnd.openxmlformats-officedocument.wordprocessingml.document','Content-Disposition':attachment(file.title),'Content-Length':String(file.bytes.byteLength)}});
 }catch(e){return failure(e);}}
export async function POST(req:Request){const q=new URL(req.url).searchParams;try{
 // The temporary parent editor may emit native save callbacks. Acknowledge only signed callbacks for its isolated key; NEVER retrieve or persist the exported content.
 if(q.get('action')==='ole-pilot-discard'){if(q.getAll('scope').length!==1||q.getAll('action').length!==1)throw new Problem('Invalid pilot callback query.',403);const s=readToken(q.get('scope'));if(s.marker!==null||sessionKey(s)!==s.key)throw new Problem('Invalid pilot callback.',403);let event;try{event=callbackPayload(await body(req,128*1024),req.headers.get('authorization'),secret());}catch{throw new Problem('Invalid callback signature.',403);}if(event.key!==s.key||![1,2,4,6].includes(event.status))throw new Problem('Invalid pilot callback.',403);return reply({error:0});}
 if(req.headers.get('origin')!==ORIGIN||req.headers.get('sec-fetch-site')==='cross-site'||!/^application\/json(?:\s*;|$)/i.test(req.headers.get('content-type')||''))throw new Problem('Invalid origin or content type.',403);
 const g=await guard();if(!g.ok)return g.res;const b=await body(req);
 if(b.action==='open'){if(!validProject(b.project)||!uuid(b.id))throw new Problem('Invalid document.',400);const x=await source(b.project,b.id,g.user.id);const s:PilotScope={aud:'di-ole-pilot',uid:g.user.id,project:x.row.project,id:x.row.id,version:x.row.version,sourceKey:x.sourceKey,sourceDigest:digest(x.bytes),nonce:randomUUID(),key:'',marker:null,exp:Math.floor(Date.now()/1000)+3600};s.key=sessionKey(s);const p=prepare(x.bytes,s);return reply({...config(s,'OLE pilot — '+x.row.name,x.u),version:s.version,markers:p.bindings.map(v=>v.marker)});}
 // Direct normal-editor path: exact original payload hash or no match. Scope remains isolated.
 if(b.action==='native-child'){
  if(!validProject(b.project)||!uuid(b.id)||!Number.isSafeInteger(b.version)||!hex(b.documentKey)||typeof b.guid!=='string'||!['Word.Document.12','Package'].includes(b.guid)||!Array.isArray(b.hashes)||b.hashes.length>4||!b.hashes.every(hex))throw new Problem('Invalid native OLE selection.',400);
  const x=await source(b.project,b.id,g.user.id);if(x.row.version!==b.version||x.sourceKey!==b.documentKey)throw new Problem('The saved revision changed. Reopen the main document before opening embedded files.',409);
  const parent:PilotScope={aud:'di-ole-pilot',uid:g.user.id,project:x.row.project,id:x.row.id,version:x.row.version,sourceKey:x.sourceKey,sourceDigest:digest(x.bytes),nonce:randomUUID(),key:'',marker:null,exp:Math.floor(Date.now()/1000)+3600};
  const p={bindings:bindings(x.bytes,parent)},selected=exactOleMatch(x.bytes,p.bindings,b.guid,b.hashes);
  if(!selected){const candidates=nativeOleCandidates(p.bindings,b.guid);if(!candidates.length)throw new Problem('No matching embedded files in the saved document.',404);parent.key=sessionKey(parent);return reply({kind:'choose',scope:token(parent),candidates});}
  if(selected.attachment.kind==='msg')return reply({kind:'email',name:selected.attachment.name,email:oleEmailReader(selected.attachment)});
  const child:PilotScope={...parent,marker:selected.marker,key:''};child.key=sessionKey(child);const file=oleChildDocument(selected);return reply({kind:'word',...config(child,file.title,x.u)});
 }
 if(b.action==='child'){const parent=readToken(b.scope);if(parent.uid!==g.user.id||parent.marker!==null||!isOleMarker(b.marker))throw new Problem('Invalid OLE selection.',403);const x=await bound(parent);const selected=bindings(x.bytes,parent).find(v=>v.marker===b.marker);if(!selected)throw new Problem('OLE marker not found.',404);if(selected.attachment.kind==='msg')return reply({kind:'email',name:selected.attachment.name,email:oleEmailReader(selected.attachment)});const child:PilotScope={...parent,marker:selected.marker,key:''};child.key=sessionKey(child);const file=oleChildDocument(selected);return reply({kind:'word',...config(child,file.title,x.u)});}
 throw new Problem('Invalid action.',400);
 }catch(e){return failure(e);}}
