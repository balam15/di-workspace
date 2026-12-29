import {NextResponse} from 'next/server';
import {randomUUID} from 'node:crypto';
import {guard} from '@/lib/auth';
import {prisma} from '@/lib/prisma';
import {loadConfig} from '@/lib/config';
import {s3Get,s3Put} from '@/lib/s3';
import {checkOfficeZip} from '@/lib/editor-archive';
import {AdmissionError,issueEigenAdmission,parseAdmissionRequest,type AdmissionFile} from '@/lib/eigen-admission';
import {deriveAdmissionKey as deriveCheckKey,verifyAdmission} from '@/lib/eigen-admission-wire.mjs';
import {deriveAdmissionKey,signAdmission} from '@/lib/eigen-native-wire.mjs';
import {digest,importKey,MAX_OFFICE,signImport} from '@/lib/eigen-import-wire.mjs';
import {signEditor,type EditorFacts} from '@/lib/eigen-editor-wire.mjs';
import {editorRequest,EditorTransportError} from '@/lib/eigen-editor-client';
export const dynamic='force-dynamic';export const runtime='nodejs';
const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'};
const fail=(error:string,status:number)=>NextResponse.json({error},{status,headers});
const cookie='di_eigen_grant';
type Db=Pick<typeof prisma,'$queryRaw'|'$executeRaw'>;
type Original=AdmissionFile & {object_key:string;bucket:string;endpoint:string;base_version:number|null;revision:string|null};
let schemaPromise:Promise<unknown>|undefined;
function schema(){return schemaPromise??=(async()=>{await prisma.$executeRaw`CREATE TABLE IF NOT EXISTS public.workspace_eigen_versions (id text NOT NULL, version integer NOT NULL, base_version integer NOT NULL, revision text NOT NULL, PRIMARY KEY(id,version))`;})().catch(e=>{schemaPromise=undefined;throw e;});}
async function current(db:Db,project:string,id:string){return (await db.$queryRaw<Original[]>`SELECT f.id,f.project,f.name,f.kind,f.version,v.size,p.members,v.object_key,v.bucket,v.endpoint,e.base_version,e.revision FROM public.workspace_files f JOIN public.workspace_projects p ON p.name=f.project JOIN public.workspace_versions v ON v.id=f.id AND v.version=f.version LEFT JOIN public.workspace_eigen_versions e ON e.id=f.id::text AND e.version=f.version WHERE f.id=${id} AND f.project=${project} AND f.kind='file' AND f.deleted_at IS NULL`)[0];}
async function source(db:Db,id:string,version:number){return (await db.$queryRaw<{size:number;object_key:string;bucket:string;endpoint:string}[]>`SELECT size,object_key,bucket,endpoint FROM public.workspace_versions WHERE id=${id} AND version=${version}`)[0];}
function unchanged(a:Original,b:Original){return a.version===b.version&&a.object_key===b.object_key&&a.bucket===b.bucket&&a.endpoint===b.endpoint&&a.base_version===b.base_version;}
function signed(user:Parameters<typeof issueEigenAdmission>[0],input:ReturnType<typeof parseAdmissionRequest>,row:Original|undefined,action:EditorFacts['action'],grant:string,secret:string){const a=issueEigenAdmission(user,input,row,secret);const f=verifyAdmission(a.ticket,deriveCheckKey(secret));const facts={uid:f.uid,project:f.project,fileId:f.fileId,format:f.format,version:row?.base_version??f.version,action,grant};return {facts,proof:signEditor(facts,deriveAdmissionKey(secret))};}
async function configFor(row:{bucket:string;endpoint:string}){const {s3}=await loadConfig();if(!s3.enabled||!s3.endpoint||!s3.bucket||!s3.accessKey||!s3.secretKey||row.bucket!==s3.bucket||row.endpoint!==s3.endpoint)throw new AdmissionError('Storage configuration differs from original',409);return s3;}
async function bodyOf(req:Request){const reader=req.body?.getReader();if(!reader)throw new AdmissionError('Invalid editor request',400);let n=0;const chunks:Uint8Array[]=[];try{while(true){const {done,value}=await reader.read();if(done)break;n+=value.byteLength;if(n>4096){await reader.cancel();throw new AdmissionError('Request too large',413);}chunks.push(value);}}finally{reader.releaseLock();}try{const b=JSON.parse(Buffer.concat(chunks).toString('utf8'));if(!b||typeof b!=='object'||Array.isArray(b))throw Error();return b as Record<string,unknown>;}catch{throw new AdmissionError('Invalid JSON',400);}}
let openings=0;
export async function POST(req:Request){
 if(req.headers.get('origin')!=='https://repo.maybank.co.id'||req.headers.get('sec-fetch-site')==='cross-site')return fail('Invalid origin',403);
 if(!/^application\/json(?:\s*;|$)/i.test(req.headers.get('content-type')||''))return fail('JSON required',415);
 const g=await guard('Editor');if(!g.ok)return g.res;if(g.user.source!=='ldap'||g.user.status!=='Active')return fail('Active LDAP account required',403);
 try{
  const b=await bodyOf(req);if(Object.keys(b).some(k=>!['action','project','id','version','grant'].includes(k)))return fail('Invalid editor request',400);
  const input=parseAdmissionRequest({project:b.project,id:b.id}),action=b.action,secret=process.env.APP_SECRET||'';
  if(action!=='open'&&action!=='renew'&&action!=='save'&&action!=='close')return fail('Invalid action',400);
  const grant=action==='open'?'':b.grant;if(typeof grant!=='string'||(action!=='open'&&!/^[a-f0-9]{32}$/.test(grant)))return fail('Invalid editor session',400);
  await schema();const row=await current(prisma,input.project,input.id);const {facts,proof}=signed(g.user,input,row,action,grant,secret);if(!row)return fail('Document unavailable',403);
  if(action==='open'){
   if(row.version!==b.version)return fail('Document version changed; reopen',409);
   if(openings>=2)return fail('Office editor busy; retry',429);openings++;
   try{
    const base=await source(prisma,input.id,facts.version);if(!base||base.size>MAX_OFFICE)return fail('Maximum Office editor file size 10 MiB',413);
    const cfg=await configFor(base);await configFor(row);const bytes=await s3Get(cfg,base.object_key,MAX_OFFICE);if(bytes.byteLength!==base.size)return fail('Original size mismatch',409);
    try{checkOfficeZip(bytes,facts.format);}catch{return fail('Unsupported Office archive',422);}
    const fresh=await guard('Editor');if(!fresh.ok)return fresh.res;if(fresh.user.id!==g.user.id)return fail('Session changed',403);
    const before=await current(prisma,input.project,input.id);const scope=signed(fresh.user,input,before,'open','',secret);if(!before||!unchanged(row,before))return fail('Document changed; reopen',409);
    const k=deriveAdmissionKey(secret),native=signAdmission({...scope.facts,role:fresh.user.role as 'Editor'|'Admin',username:fresh.user.username},k);
    const imp=signImport({...scope.facts,role:fresh.user.role as 'Editor'|'Admin',size:bytes.byteLength,sha256:digest(bytes)},importKey(k));
    const resp=await editorRequest('open',scope.proof,bytes,{'X-DI-Import-Proof':imp,'X-DI-Native-Proof':native.ticket,'X-DI-Existing-Required':row.base_version?'1':'0'});
    const result=JSON.parse(resp.data.toString('utf8')) as {grant:string;token:string;url:string;warning:string;workingCopy:string};
    if(!/^[a-f0-9]{32}$/.test(result.grant)||!new RegExp('^'+result.grant+'\\.[a-f0-9]{64}$').test(result.token)||!/^\/di-eigen\/(docs\/doc|sheets\/sheet|slides\/slide)\/[A-Za-z0-9_-]+\/default\/[A-Za-z0-9_-]+$/.test(result.url))throw new EditorTransportError('Invalid editor response');
    const last=await guard('Editor');const latest=await current(prisma,input.project,input.id);
    try{if(!last.ok||last.user.id!==g.user.id||!latest||!unchanged(row,latest))throw new AdmissionError('Document or session changed',409);signed(last.user,input,latest,'open','',secret);}catch(e){await editorRequest('close',signEditor({...scope.facts,action:'close',grant:result.grant},k)).catch(()=>null);throw e;}
    const res=NextResponse.json({grant:result.grant,url:result.url,warning:String(result.warning||'').slice(0,2000),version:row.version},{headers});res.cookies.set(cookie,result.token,{httpOnly:true,secure:true,sameSite:'strict',path:'/di-eigen',maxAge:12*3600});return res;
   }finally{openings--;}
  }
  if(action==='renew'||action==='close'){
   await editorRequest(action,proof);const res=NextResponse.json({ok:true,version:row.version},{headers});if(action==='close')res.cookies.set(cookie,'',{httpOnly:true,secure:true,sameSite:'strict',path:'/di-eigen',maxAge:0});return res;
  }
  // The original workspace save path takes the same per-project advisory lock. One save transaction across both replicas.
  const result=await prisma.$transaction(async tx=>{
   await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${'di-workspace:'+input.project},0))`;
   const now=await current(tx,input.project,input.id);const scope=signed(g.user,input,now,'save',grant,secret);if(!now||scope.facts.version!==facts.version)throw new AdmissionError('Document changed outside Eigen; reopen',409);
   const output=await editorRequest('save',scope.proof);const rev=output.headers['x-di-revision'];if(typeof rev!=='string'||!/^\d+:\d+$/.test(rev))throw new EditorTransportError('Invalid native revision');
   if(output.status===204||now.revision===rev)return {version:now.version,changed:false,warning:''};
   if(output.data.byteLength<1||output.data.byteLength>MAX_OFFICE)throw new EditorTransportError('Invalid native export size',422);
   try{checkOfficeZip(output.data,scope.facts.format);}catch{throw new EditorTransportError('Invalid native Office export',422);}
   const fresh=await guard('Editor');if(!fresh.ok||fresh.user.id!==g.user.id)throw new AdmissionError('Session expired',403);signed(fresh.user,input,now,'save',grant,secret);
   const cfg=await configFor(now),key=`${cfg.prefix.replace(/\/+$/,'')||'di-workspace'}/workspace/${input.id}/${randomUUID()}`,version=now.version+1;
   const put=await s3Put(cfg,key,output.data,'application/octet-stream');if(!put.ok)throw new AdmissionError('S3 upload failed; no new version committed',502);
   await tx.$executeRaw`INSERT INTO public.workspace_versions(id,version,size,object_key,bucket,endpoint,owner) VALUES(${input.id},${version},${output.data.byteLength},${key},${cfg.bucket},${cfg.endpoint},${fresh.user.username})`;
   await tx.$executeRaw`INSERT INTO public.workspace_eigen_versions(id,version,base_version,revision) VALUES(${input.id},${version},${scope.facts.version},${rev})`;
   await tx.$executeRaw`UPDATE public.workspace_files SET size=${output.data.byteLength},version=${version},"updatedAt"=now() WHERE id=${input.id} AND project=${input.project}`;
   let warning='';try{warning=decodeURIComponent(String(output.headers['x-di-export-warning']||'')).slice(0,2000);}catch{}return {version,changed:true,warning};
  },{timeout:145000,maxWait:10000});
  return NextResponse.json(result,{headers});
 }catch(e){if(e instanceof AdmissionError||e instanceof EditorTransportError)return fail(e.message,e.status);console.error('[eigen-editor]',e instanceof Error?e.name:'Unknown');return fail('Office editor unavailable; check Main App and Eigen logs',503);}
}
