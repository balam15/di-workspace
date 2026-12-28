import { NextResponse } from 'next/server';
import { guard } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { loadConfig } from '@/lib/config';
import { s3Get } from '@/lib/s3';
import { checkOfficeZip } from '@/lib/editor-archive';
import { AdmissionError, issueEigenAdmission, parseAdmissionRequest, type AdmissionFile } from '@/lib/eigen-admission';
import { deriveAdmissionKey as deriveCheckKey, verifyAdmission } from '@/lib/eigen-admission-wire.mjs';
import { deriveAdmissionKey, signAdmission } from '@/lib/eigen-native-wire.mjs';
import { EIGEN_TRANSPORT_CA } from '@/lib/eigen-transport-ca';
import { requestEigen, TransportError } from '@/lib/eigen-transport.mjs';
import { digest, importKey, MAX_OFFICE, signImport } from '@/lib/eigen-import-wire.mjs';
export const dynamic='force-dynamic';
export const runtime='nodejs';
const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'};
const fail=(error:string,status:number)=>NextResponse.json({error},{status,headers});
type Original=AdmissionFile & {object_key:string;bucket:string;endpoint:string};
async function original(project:string,id:string){
 return (await prisma.$queryRaw<Original[]>`SELECT f.id,f.project,f.name,f.kind,f.version,v.size,p.members,v.object_key,v.bucket,v.endpoint FROM public.workspace_files f JOIN public.workspace_projects p ON p.name=f.project JOIN public.workspace_versions v ON v.id=f.id AND v.version=f.version WHERE f.id=${id} AND f.project=${project} AND f.kind='file'`)[0];
}
// Limit expensive reads per replica. This is an operator validation path, not the future editor API.
let active=0;
export async function POST(req:Request){
 if(req.headers.get('origin')!=='https://repo.maybank.co.id'||req.headers.get('sec-fetch-site')==='cross-site')return fail('Invalid origin',403);
 if(!/^application\/json(?:\s*;|$)/i.test(req.headers.get('content-type')||''))return fail('JSON required',415);
 const g=await guard('Editor');if(!g.ok)return g.res;
 if(g.user.source!=='ldap'||g.user.status!=='Active')return fail('Active LDAP account required',403);
 if(active>=2)return fail('Import preparation busy; retry',429);active++;
 try{
  const reader=req.body?.getReader();if(!reader)return fail('Invalid document request',400);
  let total=0;const chunks:Uint8Array[]=[];
  try{while(true){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>4096){await reader.cancel();return fail('Request too large',413);}chunks.push(value);}}finally{reader.releaseLock();}
  let body:unknown;try{body=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{return fail('Invalid JSON',400);}
  if(!body||typeof body!=='object'||Array.isArray(body))return fail('Invalid document request',400);
  const b=body as Record<string,unknown>;
  if(Object.keys(b).some(k=>!['project','id','version'].includes(k))||typeof b.version!=='number'||!Number.isSafeInteger(b.version)||b.version<1)return fail('Invalid document version',400);
  const input=parseAdmissionRequest({project:b.project,id:b.id}),row=await original(input.project,input.id),secret=process.env.APP_SECRET||'';
  const checked=issueEigenAdmission(g.user,input,row,secret);
  const facts=verifyAdmission(checked.ticket,deriveCheckKey(secret));
  if(row&&row.version!==b.version)return fail('Document version changed; reopen the document',409);
  if(!row||row.size>MAX_OFFICE)return fail('Maximum Eigen POC file size 10 MiB',413);
  const {s3}=await loadConfig();if(!s3.enabled||!s3.endpoint||!s3.bucket||!s3.accessKey||!s3.secretKey||row.bucket!==s3.bucket||row.endpoint!==s3.endpoint)return fail('Storage configuration differs from original',409);
  const bytes=await s3Get(s3,row.object_key,MAX_OFFICE);
  if(bytes.byteLength!==row.size)return fail('Original size mismatch',409);
  try{checkOfficeZip(bytes,facts.format);}catch{return fail('Unsupported Office archive for this POC',422);}
  const again=await guard('Editor');if(!again.ok)return again.res;
  if(again.user.id!==g.user.id)return fail('Session changed',403);
  const current=await original(input.project,input.id);
  issueEigenAdmission(again.user,input,current,secret);
  if(!current||current.version!==row.version||current.size!==row.size||current.object_key!==row.object_key||current.bucket!==row.bucket||current.endpoint!==row.endpoint)return fail('Document changed; retry',409);
  const ticket=signImport({...facts,role:again.user.role as 'Editor'|'Admin',size:bytes.byteLength,sha256:digest(bytes)},importKey(deriveAdmissionKey(secret)));
  const native=signAdmission({...facts,role:again.user.role as 'Editor'|'Admin',username:again.user.username},deriveAdmissionKey(secret));
  const result=await requestEigen({ca:EIGEN_TRANSPORT_CA,bytes,proof:ticket,native:native.ticket,format:facts.format,version:row.version});
  // Re-authorize before handing a conversion result to the browser.
  const final=await guard('Editor');if(!final.ok)return final.res;
  if(final.user.id!==g.user.id)return fail('Session changed',403);
  const latest=await original(input.project,input.id);issueEigenAdmission(final.user,input,latest,secret);
  if(!latest||latest.version!==row.version||latest.object_key!==row.object_key||latest.size!==row.size||latest.bucket!==row.bucket||latest.endpoint!==row.endpoint)return fail('Document changed; reopen',409);
  // This is a separate test export; never publish a new S3 version.
  const mime={docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',pptx:'application/vnd.openxmlformats-officedocument.presentationml.presentation'}[facts.format];
  return new Response(Uint8Array.from(result.data),{headers:{...headers,'Content-Type':mime,'Content-Disposition':`attachment; filename=eigen-validation.${facts.format}`,'X-DI-Working-Copy':result.workingCopy,'X-DI-Export-SHA256':result.sha,'X-DI-Import-Warning':result.importWarning,'X-DI-Export-Warning':result.exportWarning}});
 }catch(e){if(e instanceof AdmissionError||e instanceof TransportError)return fail(e.message,e.status);console.error('[eigen-import-proof] preparation failed',e instanceof Error?e.name:'Unknown');return fail('Import preparation unavailable',503);}finally{active--;}
}
