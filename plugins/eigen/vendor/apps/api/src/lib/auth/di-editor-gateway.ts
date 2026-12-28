import {randomBytes,timingSafeEqual} from 'node:crypto';
import {eq} from 'drizzle-orm';
import {session} from '../../../auth-schema';
import {auth,getAuthDrizzleDb} from './auth';
import {getUserById} from '../user';
import {getDrive} from '../drive/get-drive';
import {checkDiNative} from './di-native-check';
import {importDiOffice} from './di-office-import';
import {importKey,MAX_OFFICE,verifyBytes,verifyImport,digest} from './di-import-wire.mjs';
import {verifyAdmission} from './di-native-wire.mjs';
import {verifyEditor,matchScope,classify,type EditorClaim} from './di-editor-wire.mjs';
import {INTERNAL_EDITOR_HEADER} from './di-editor-internal';
import {readBoundedBodyBytes} from '../core/http';
import {readCollabStateVersion} from '../document/transform/collab-source';
import {exportDocument} from '../export/export-document';
import {ApiError} from '../core/errors';
const ORIGIN='https://repo.maybank.co.id', COOKIE='di_eigen_grant', LEASE=100000;
const MAX_FRAME=32*1024*1024, MAX_GRANTS=100;
const routeTypes={docx:['docs','doc'],xlsx:['sheets','sheet'],pptx:['slides','slide']} as const;
type Grant={id:string;secret:string;claim:EditorClaim;owner:string;path:string;user:string;cookie:string;sid:string;expires:number;url:string;sockets:Set<any>};
const grants=new Map<string,Grant>();
const reply=(text:string,status:number)=>new Response(text,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const json=(x:unknown)=>Response.json(x,{headers:{'Cache-Control':'no-store'}});
const db=()=>getAuthDrizzleDb().$client;
const alive=(g:Grant)=>grants.get(g.id)===g&&Date.now()<g.expires;
let busy=false;
function consume(c:EditorClaim){const d=db();d.run('CREATE TABLE IF NOT EXISTS di_editor_nonce (nonce TEXT PRIMARY KEY, expires INTEGER NOT NULL)');d.run('DELETE FROM di_editor_nonce WHERE expires <= ?',[Math.floor(Date.now()/1000)]);if(d.run('INSERT OR IGNORE INTO di_editor_nonce VALUES (?,?)',[c.nonce,c.exp]).changes!==1)throw new ApiError(409,'Editor proof already used');}
function revoke(g:Grant){grants.delete(g.id);for(const ws of g.sockets){try{ws.close(1008,'Editor lease ended');}catch{}}g.sockets.clear();try{db().run('DELETE FROM session WHERE id=?',[g.sid]);}catch{console.warn('[di-editor] session cleanup failed');}}
export function stopDiEditors(){for(const g of grants.values())revoke(g);}
const timer=setInterval(()=>{for(const g of grants.values())if(!alive(g))revoke(g);},5000);timer.unref();
function browserGrant(r:Request){const tokens=(r.headers.get('cookie')||'').split(';').map(x=>x.trim()).filter(x=>x.startsWith(COOKIE+'='));if(tokens.length!==1)return null;const value=tokens[0].slice(COOKIE.length+1),[id,secret]=value.split('.');if(!/^[a-f0-9]{32}$/.test(id||'')||!/^[a-f0-9]{64}$/.test(secret||'')||value!==id+'.'+secret)return null;const g=grants.get(id);return g&&alive(g)&&timingSafeEqual(Buffer.from(secret),Buffer.from(g.secret))?g:null;}
function validOrigin(r:Request){return r.headers.get('origin')===ORIGIN&&r.headers.get('sec-fetch-site')!=='cross-site';}
function internalHeaders(g:Grant,r?:Request){const h=new Headers({'cookie':g.cookie,'x-di-editor-internal':INTERNAL_EDITOR_HEADER,'origin':ORIGIN,'host':'repo.maybank.co.id'});for(const n of ['content-type','content-length','if-none-match','range','accept']){const v=r?.headers.get(n);if(v)h.set(n,v);}return h;}
async function ownerDrive(g:Grant){const owner=await getUserById(g.owner);if(!owner||owner.deactivatedAt)throw new ApiError(403,'Editor owner unavailable');return getDrive(owner);}
function mapped(c:EditorClaim){return db().query<{owner_id:string;path_id:string;status:string},[string,string,number]>('SELECT owner_id,path_id,status FROM di_office_document WHERE project=? AND file_id=? AND version=?').get(c.project,c.fileId,c.version);}
async function revision(drive:Awaited<ReturnType<typeof getDrive>>,pathId:string){const {mount,path}=await drive.resolveFile('default',pathId);const v=await readCollabStateVersion(mount,path);return {mount,path,rev:`${v.snapshotId}:${v.lastUpdateId}`};}
async function open(r:Request,c:EditorClaim,key:string){
 if(grants.size>=MAX_GRANTS)throw new ApiError(429,'Too many active editor sessions');
 const proof=r.headers.get('x-di-import-proof')||'',native=r.headers.get('x-di-native-proof')||'';
 const i=verifyImport(proof,importKey(key)),n=verifyAdmission(native,key);
 if(!matchScope(c,i)||!matchScope(c,n)||r.headers.get('content-length')!==String(i.size))throw new ApiError(403,'Editor import scope mismatch');
 const bytes=await readBoundedBodyBytes(r,MAX_OFFICE);verifyBytes(i,bytes);verifyEditor(r.headers.get('x-di-editor-proof')||'',key);consume(c);
 if(r.headers.get('x-di-existing-required')==='1'){const entry=mapped(c);if(!entry||entry.status!=='ready'||!entry.path_id)throw new ApiError(409,'Saved working copy missing; restore Eigen backup first');}
 await checkDiNative({ticket:native});
 const m=await importDiOffice(new Request('http://eigen/di-office/import',{method:'POST',headers:{'content-type':'application/octet-stream','x-di-import-proof':proof,'content-length':String(bytes.byteLength)},body:Uint8Array.from(bytes)}),true);
 if(!m.ok)throw new ApiError(422,'Office import failed');
 const meta=await m.json() as {owner:string;path:string;warning:string;workingCopy:string};
 const member=db().query<{eigen_uid:string},[string]>('SELECT eigen_uid FROM di_native_identity WHERE di_uid=?').get(c.uid.toLowerCase());
 const user=member?await getUserById(member.eigen_uid):null, owner=await getUserById(meta.owner);
 if(!user||!owner||user.deactivatedAt||owner.deactivatedAt)throw new ApiError(403,'Mapped identity unavailable');
 const drive=await getDrive(owner);
 await drive.withHomeHeld(async()=>{
  await drive.updateACLDelta('default',meta.path,{add:[{id:user.id,read:true,write:true}]},'private',true,owner,{suppressShareEmail:'registered'});
  const a=await drive.readerAccess('default',meta.path,user);if(!a.live||!a.canWrite)throw new ApiError(403,'Native document permission unavailable');
  const v=await revision(drive,meta.path);const d=db();d.run('CREATE TABLE IF NOT EXISTS di_editor_baseline (path_id TEXT PRIMARY KEY, revision TEXT NOT NULL)');d.run('INSERT OR IGNORE INTO di_editor_baseline VALUES (?,?)',[meta.path,v.rev]);
 });
 const res=await auth.api.diNativeSessionCheck({body:{userId:user.id},asResponse:true});if(!res.ok)throw new ApiError(503,'Native session unavailable');
 const payload=await res.json() as {sessionId?:string};const sid=payload.sessionId;
 const cookie=res.headers.getSetCookie().find(x=>x.split('=')[0].endsWith('.session_token'))?.split(';')[0];
 if(!sid||!cookie){if(sid)db().run('DELETE FROM session WHERE id=?',[sid]);throw new ApiError(503,'Native session cookie unavailable');}
 const actual=await auth.api.getSession({headers:new Headers({cookie}),query:{disableRefresh:true,disableCookieCache:true}});
 if(actual?.user.id!==user.id||actual.session.id!==sid){db().run('DELETE FROM session WHERE id=?',[sid]);throw new ApiError(503,'Native session mismatch');}
 const [app,kind]=routeTypes[c.format], id=randomBytes(16).toString('hex'),secret=randomBytes(32).toString('hex');
 const url=`/di-eigen/${app}/${kind}/${meta.owner}/default/${meta.path}`;
 const g:Grant={id,secret,claim:c,owner:meta.owner,path:meta.path,user:user.id,cookie,sid,expires:Date.now()+LEASE,url,sockets:new Set()};grants.set(id,g);
 return json({grant:id,token:id+'.'+secret,url,warning:meta.warning,workingCopy:meta.workingCopy});
}
async function privateAction(r:Request,key:string){
 const p=new URL(r.url).pathname;if(r.method!=='POST'||r.headers.has('origin')||r.headers.has('cookie')||r.headers.has('upgrade'))return reply('Server transport only',403);
 let c:EditorClaim;try{c=verifyEditor(r.headers.get('x-di-editor-proof')||'',key);}catch{return reply('Invalid editor proof',403);}
 if(p!=='/editor/'+c.action)return reply('Action mismatch',403);
 if(c.action==='open'){
  if(busy)return reply('Office preparation busy; retry',409);busy=true;try{return await open(r,c,key);}finally{busy=false;}
 }
 const g=grants.get(c.grant);if(!g||!alive(g)||!matchScope(c,g.claim))return reply('Editor session expired or document changed',403);
 if(r.headers.get('content-length')!=='0')return reply('Invalid body',400);consume(c);
 if(c.action==='close'){revoke(g);return json({closed:true});}
 if(c.action==='renew'){
  const user=await getUserById(g.user);if(!user||user.deactivatedAt){revoke(g);return reply('Native account unavailable',403);}
  await getAuthDrizzleDb().update(session).set({expiresAt:new Date(Date.now()+120000)}).where(eq(session.id,g.sid));
  const a=await auth.api.getSession({headers:new Headers({cookie:g.cookie}),query:{disableRefresh:true,disableCookieCache:true}});if(a?.session.id!==g.sid){revoke(g);return reply('Native session ended',403);}
  g.expires=Date.now()+LEASE;return json({renewed:true});
 }
 const drive=await ownerDrive(g);return drive.withHomeHeld(async()=>{
  const v=await revision(drive,g.path);const base=db().query<{revision:string},[string]>('SELECT revision FROM di_editor_baseline WHERE path_id=?').get(g.path)?.revision;
  if(!base)throw new ApiError(409,'Working copy baseline unavailable');
  // Never checkpoint a document which has not changed since its import.
  if(v.rev===base)return new Response(null,{status:204,headers:{'X-DI-Revision':v.rev,'Cache-Control':'no-store'}});
  const result=await exportDocument(v.mount,v.path,c.format,'foreground');const after=await revision(drive,g.path);
  if(after.rev!==v.rev)throw new ApiError(409,'Document changed during export; retry save');
  if(!alive(g))throw new ApiError(403,'Editor lease expired');
  if(!result.data.length||result.data.length>MAX_OFFICE)throw new ApiError(422,'Export exceeds 10 MiB editor limit');
  return new Response(Uint8Array.from(result.data),{headers:{'Content-Type':'application/octet-stream','Cache-Control':'no-store','X-DI-Revision':v.rev,'X-DI-Export-SHA256':digest(result.data),'X-DI-Export-Warning':encodeURIComponent((result.summary||'').slice(0,1000))}});
 });
}
async function scopeCheck(g:Grant,rule:{kind:string;id?:string},r:Request){
 if(['global','doc','ws'].includes(rule.kind))return true;
 const drive=await ownerDrive(g);
 return drive.withHomeHeld(async()=>{
  if(rule.kind==='people'||rule.kind==='person'){
   const list=new Set([g.user,g.owner,...[...grants.values()].filter(x=>alive(x)&&x.path===g.path&&x.owner===g.owner).map(x=>x.user)]);
   if(rule.kind==='person')return list.has(rule.id||'');
   const b=await readBoundedBodyBytes(r.clone(),8192);const data=JSON.parse(Buffer.from(b).toString('utf8')) as {ids?:unknown};return Array.isArray(data.ids)&&data.ids.length<=100&&data.ids.every(x=>typeof x==='string'&&list.has(x));
  }
  if(!rule.id)return false;
  const chain=await drive.breadCrumb('default',rule.id);const i=chain.findIndex(x=>x.id===g.path);if(i<0)return false;
  const last=chain[chain.length-1];if(!last||last.trashedAt)return false;
  if(i===chain.length-1)return rule.kind==='child';
  const branch=chain[i+1].name;
  // Only user media and comment threads; never data.db/comments.db or internal metadata.
  if(rule.kind==='child')return ['media','chat'].includes(branch)&&!chain.slice(i+1).some(x=>x.name.endsWith('.db'));
  if(rule.kind==='media')return branch==='media'&&last.id===chain[i+1].id;
  if(rule.kind==='chatfolder')return branch==='chat'&&last.id===chain[i+1].id;
  if(rule.kind==='comment')return branch==='chat'&&chain.length>i+2;
  return false;
 });
}
// Only the three document routes and their bundled assets. No directory browsing or generic SPA fallback.
async function staticPage(r:Request,g:Grant,path:string){
 if(r.method!=='GET'&&r.method!=='HEAD')return reply('Not found',404);
 const [app]=routeTypes[g.claim.format];const prefix='/'+app+'/';if(!path.startsWith(prefix))return reply('Not found',404);
 const relative=path.slice(prefix.length);const editorPath=g.url.slice('/di-eigen'.length);
 let filename:string;
 if(path===editorPath)filename='index.html';
 else if(/^assets\/[A-Za-z0-9_.@/+-]+$/.test(relative)&&!relative.split('/').some(x=>!x||x==='.'||x==='..'))filename=relative;
 else return reply('Not found',404);
 const file=Bun.file('/app/dist/'+app+'/'+filename);if(!(await file.exists()))return reply('Not found',404);
 return new Response(r.method==='HEAD'?null:file,{headers:{'Content-Type':file.type||'application/octet-stream','Cache-Control':'private, no-store','X-Frame-Options':'SAMEORIGIN','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'}});
}
export async function editorFetch(r:Request,server:any,key:string):Promise<Response|undefined>{
 try{
  const url=new URL(r.url);if(url.pathname.startsWith('/editor/'))return await privateAction(r,key);
  const g=browserGrant(r);if(!g)return reply('Open this document from DI Workspace',403);
  if(r.headers.get('sec-fetch-site')==='cross-site')return reply('Invalid origin',403);
  if(!url.pathname.startsWith('/api/'))return await staticPage(r,g,url.pathname);
  const p=url.pathname.slice(4);const rule=classify(p,r.method,g);
  if(!rule||!(await scopeCheck(g,rule,r)))return reply('Not available in DI Workspace',403);
  if(rule.kind==='ws'){
   if(!validOrigin(r)||r.headers.get('upgrade')?.toLowerCase()!=='websocket'||g.sockets.size>=3)return reply('WebSocket refused',403);
   if(!alive(g))return reply('Lease ended',403);
   return server.upgrade(r,{data:{grant:g,target:p+url.search,queue:[],queued:0}})?undefined:reply('Upgrade failed',400);
  }
  if(r.headers.has('upgrade')||(!['GET','HEAD'].includes(r.method)&&!validOrigin(r)))return reply('Invalid origin',403);
  const body=['GET','HEAD'].includes(r.method)?undefined:await readBoundedBodyBytes(r,MAX_OFFICE);
  if(rule.kind==='comment'&&body&&body.length){let value:any;try{value=JSON.parse(Buffer.from(body).toString('utf8'));}catch{return reply('Invalid comment',400);}if(value.whisperTo||value.attachments?.length||value.type&&value.type!=='message')return reply('Only document comments are supported',403);}
  if(!alive(g))return reply('Lease ended',403);
  const headers=internalHeaders(g,r);headers.delete('content-length');
  const result=await fetch('http://127.0.0.1:8000'+p+url.search,{method:r.method,headers,body:body?Uint8Array.from(body):undefined,redirect:'manual',signal:r.signal});
  if(result.status>=300&&result.status<400&&result.status!==304)return reply('Redirect not allowed',403);
  if(!alive(g))return reply('Lease ended',403);
  const h=new Headers({'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'});
  for(const n of ['content-type','content-range','accept-ranges','etag','content-disposition','content-security-policy']){const v=result.headers.get(n);if(v)h.set(n,v);}
  if(p==='/auth/get-session'&&result.ok){const data=await result.json() as any;if(!data?.user||data.user.id!==g.user)return reply('Native session ended',403);if(data.session)delete data.session.token;return Response.json(data,{headers:{'Cache-Control':'no-store'}});}
  return new Response(result.body,{status:result.status,headers:h});
 }catch(e){if(e instanceof ApiError)return reply(e.status<500?e.message:'Editor unavailable',e.status);console.error('[di-editor]',e instanceof Error?e.name:'Unknown');return reply('Editor operation failed',503);}
}
// Relay native Yjs protocol only. Native cookies never reach the browser. Lease closes both ends.
export const editorWebsocket={
 maxPayloadLength:MAX_FRAME,backpressureLimit:MAX_FRAME,closeOnBackpressureLimit:true,
 open(ws:any){const d=ws.data,g:Grant=d.grant;if(!alive(g)){ws.close(1008,'Lease ended');return;}g.sockets.add(ws);
  const headers=Object.fromEntries(internalHeaders(g).entries());const upstream=new WebSocket('ws://127.0.0.1:8000'+d.target,{headers} as any);d.upstream=upstream;upstream.binaryType='arraybuffer';
  upstream.onopen=()=>{if(!alive(g)){ws.close(1008,'Lease ended');return;}for(const msg of d.queue)upstream.send(msg);d.queue=[];d.queued=0;};
  upstream.onmessage=(event)=>{if(!alive(g)||!(event.data instanceof ArrayBuffer)){ws.close(1008,'Lease ended');return;}if(ws.send(new Uint8Array(event.data))===0)ws.close(1013,'Backpressure');};
  upstream.onclose=()=>{try{ws.close(1012,'Native socket closed');}catch{}};upstream.onerror=()=>{try{ws.close(1011,'Native socket failed');}catch{}};
 },
 message(ws:any,msg:string|Buffer){const d=ws.data;if(!alive(d.grant)||typeof msg==='string'){ws.close(1008,'Lease ended');return;}if(d.upstream?.readyState===WebSocket.OPEN){if(d.upstream.bufferedAmount>MAX_FRAME){ws.close(1013,'Backpressure');return;}d.upstream.send(msg);}else if(d.upstream?.readyState===WebSocket.CONNECTING&&d.queued+msg.byteLength<=MAX_FRAME){d.queue.push(Buffer.from(msg));d.queued+=msg.byteLength;}else ws.close(1013,'Native socket not ready');},
 close(ws:any){const d=ws.data;d.grant.sockets.delete(ws);d.queue=[];try{d.upstream?.close();}catch{}}
};
