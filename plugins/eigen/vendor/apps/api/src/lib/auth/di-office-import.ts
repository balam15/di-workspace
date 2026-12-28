import { getAuthDrizzleDb } from './auth';
import { getUserByEmail, getUserById, getOrgRole, isGuest } from '../user';
import { getLogins } from '../user/member';
import { getMailDomain, getServerConfig } from '../config/server-config';
import { getDrive } from '../drive/get-drive';
import { importIntoDocument } from '../import/import-document';
import { exportDocument } from '../export/export-document';
import { readBoundedBodyBytes } from '../core/http';
import { ApiError } from '../core/errors';
import { digest, importKey, MAX_OFFICE, verifyBytes, verifyImport } from './di-import-wire.mjs';
const MOUNT='default';
const TYPES={docx:'doc',xlsx:'sheets',pptx:'slides'} as const;
let busy=false;
type Mapping={sha256:string;size:number;format:string;owner_id:string;path_id:string|null;status:string;import_warning:string|null};
export async function importDiOffice(request:Request, metadataOnly=false):Promise<Response>{
 if(busy)throw new ApiError(409,'Office import busy');busy=true;
 try{
  if(getServerConfig()?.orgName!=='DI Workspace')throw new ApiError(409,'Initialize DI Workspace first');
  let claim;
  try{claim=verifyImport(request.headers.get('x-di-import-proof')||'',importKey(process.env['DI_NATIVE_CHECK_KEY']||''));}catch{throw new ApiError(403,'Office import proof invalid or expired');}
  const bytes=await readBoundedBodyBytes(request,MAX_OFFICE);
  try{verifyBytes(claim,bytes);}catch{throw new ApiError(422,'Original bytes do not match proof');}
  const db=getAuthDrizzleDb().$client;
  db.run('CREATE TABLE IF NOT EXISTS di_native_identity (di_uid TEXT PRIMARY KEY, eigen_uid TEXT UNIQUE NOT NULL)');
  const mapped=db.query<{eigen_uid:string},[string]>('SELECT eigen_uid FROM di_native_identity WHERE di_uid=?').get(claim.uid.toLowerCase());
  const member=mapped?await getUserById(mapped.eigen_uid):null;
  if(!member||member.email!==`di-${claim.uid.toLowerCase().replace(/-/g,'')}@${getMailDomain()}`||member.deactivatedAt||isGuest(member)||(await getOrgRole(member.id))!=='member'||getLogins(member.id).length!==0)throw new ApiError(403,'Run native session check for this LDAP account first');
  const owner=await getUserByEmail(`di-engine-owner@${getMailDomain()}`);
  if(!owner||owner.deactivatedAt||isGuest(owner)||(await getOrgRole(owner.id))!=='owner')throw new ApiError(409,'Internal owner unavailable');
  // Separate nonce domain from native authentication. Consume before any mutation.
  db.run('CREATE TABLE IF NOT EXISTS di_office_nonce (nonce TEXT PRIMARY KEY, expires INTEGER NOT NULL)');
  db.run('DELETE FROM di_office_nonce WHERE expires <= ?', [Math.floor(Date.now()/1000)]);
  // Recheck expiry after body and identity preparation.
  try{verifyImport(request.headers.get('x-di-import-proof')||'',importKey(process.env['DI_NATIVE_CHECK_KEY']||''));}catch{throw new ApiError(403,'Office import proof expired');}
  if(db.run('INSERT OR IGNORE INTO di_office_nonce(nonce,expires) VALUES (?,?)',[claim.nonce,claim.exp]).changes!==1)throw new ApiError(409,'Office import proof already used');
  db.run(`CREATE TABLE IF NOT EXISTS di_office_document (project TEXT NOT NULL,file_id TEXT NOT NULL,version INTEGER NOT NULL,sha256 TEXT NOT NULL,size INTEGER NOT NULL,format TEXT NOT NULL,owner_id TEXT NOT NULL,path_id TEXT UNIQUE,status TEXT NOT NULL,import_warning TEXT,PRIMARY KEY(project,file_id,version))`);
  const args:[string,string,number]=[claim.project,claim.fileId,claim.version];
  const query='SELECT sha256,size,format,owner_id,path_id,status,import_warning FROM di_office_document WHERE project=? AND file_id=? AND version=?';
  const drive=await getDrive(owner);
  return await drive.withHomeHeld(async()=>{
   let entry=db.query<Mapping,[string,string,number]>(query).get(...args);
   const existing=!!entry;
   if(entry){
    if(entry.status!=='ready'||!entry.path_id)throw new ApiError(409,'Previous import incomplete; operator recovery required');
    if(entry.sha256!==claim.sha256||entry.size!==claim.size||entry.format!==claim.format||entry.owner_id!==owner.id)throw new ApiError(409,'Stored source identity differs');
   }else{
    const root=await drive.getRootFolder(MOUNT);
    db.run('INSERT INTO di_office_document(project,file_id,version,sha256,size,format,owner_id,status) VALUES (?,?,?,?,?,?,?,?)',[...args,claim.sha256,claim.size,claim.format,owner.id,'pending']);
    let pathId:string|undefined;
    try{
     // Root-level deterministic name, no untrusted file name or path. Mapping shared by all future authorized editors.
     const name=`di-${digest(Buffer.from(claim.project)).slice(0,16)}-${claim.fileId.toLowerCase()}-v${claim.version}`;
     const path=await drive.create(MOUNT,root.id,name,TYPES[claim.format],owner);pathId=path.id;
     db.run('UPDATE di_office_document SET path_id=? WHERE project=? AND file_id=? AND version=?',[pathId,...args]);
     const warning=await importIntoDocument(drive,path,Buffer.from(bytes),{mode:'replace'},owner,'foreground');
     // This private stage has no editors attached. Flush and close the document before marking ready.
     await drive.closeCollabDocument(MOUNT,path.id);
     db.run("UPDATE di_office_document SET status='ready',import_warning=? WHERE project=? AND file_id=? AND version=?",[warning,...args]);
    }catch(e){
     // Never delete a pre-existing document. If cleanup fails, retain pending mapping for operator inspection.
     if(pathId){try{await drive.deletePath(MOUNT,pathId,owner);await drive.permanentlyDelete(MOUNT,pathId,owner);db.run("DELETE FROM di_office_document WHERE project=? AND file_id=? AND version=? AND status='pending'",args);}catch{console.warn('[di-office] failed import cleanup; pending mapping retained');}}
     // create() can fail after allocating a path; keep pending if no known ID rather than guessing.
     console.warn('[di-office] import failed',e instanceof Error?e.name:'Unknown');
     throw new ApiError(422,'Office conversion failed; check engine logs and pending mapping');
    }
    entry=db.query<Mapping,[string,string,number]>(query).get(...args);
   }
   if(!entry?.path_id||entry.status!=='ready')throw new ApiError(503,'Working document unavailable');
   const {mount,path}=await drive.resolveFile(MOUNT,entry.path_id);
   if(path.type!==TYPES[claim.format])throw new ApiError(409,'Working document type mismatch');
   if(metadataOnly)return Response.json({owner:owner.id,path:entry.path_id,warning:entry.import_warning||"",workingCopy:existing?"existing":"created"});
   // Force native export to validate the actual imported Yjs state; no S3 PUT and no external sharing.
   const result=await exportDocument(mount,path,claim.format,'foreground');
   if(!result.data.byteLength||result.data.byteLength>MAX_OFFICE*4)throw new ApiError(422,'Unexpected export size');
   const summary=(s:string|null)=>encodeURIComponent((s||'').slice(0,1000));
   return new Response(Uint8Array.from(result.data),{headers:{'Content-Type':result.contentType,'Cache-Control':'no-store','X-DI-Working-Copy':existing?'existing':'created','X-DI-Format':claim.format,'X-DI-Version':String(claim.version),'X-DI-Path-Id':entry.path_id,'X-DI-Export-SHA256':digest(result.data),'X-DI-Import-Warning':summary(entry.import_warning),'X-DI-Export-Warning':summary(result.summary)}});
  });
 }finally{busy=false;}
}
