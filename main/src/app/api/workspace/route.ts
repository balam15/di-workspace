import {resolveNames} from "@/lib/display-name-server";
import {displayName} from "@/lib/display-name";
import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { guard } from "@/lib/auth";
import {permitsEditor} from "@/lib/role-policy";
import { loadConfig } from "@/lib/config";
import { s3Get, s3Put } from "@/lib/s3";
import { canAccess, validName, validProject, SYSTEM_FOLDERS, MAX_FILE, MAX_UPLOAD_FILE, PROJECT_FOLDERS, PROJECT_STATES, PROJECT_TYPES, isEditableText, type ProjectProfile, type WorkspaceFile } from "@/lib/workspace";
import { checkOfficeZip } from "@/lib/editor-archive";
import { cachedOfficePreview } from "@/lib/office-preview-cache";
import { OfficePreviewError, officePreviewKind, renderOfficePreview } from "@/lib/office-preview";
import { uploadMeta, readUploadBody, UploadBodyError } from "@/lib/workspace-upload";
export const dynamic = "force-dynamic";
const fail=(error:string,status=400)=>NextResponse.json({error},{status});
class RequestError extends Error {constructor(message:string,public status=400){super(message);}}
async function profile(name:string){return (await prisma.$queryRaw<ProjectProfile[]>`SELECT * FROM public.workspace_projects WHERE name=${name}`)[0];}
async function allowed(name:string,user:{role:string;username:string}){const p=await profile(name);if(!p||!canAccess(user.role,user.username,p.members))throw new RequestError("Project access not granted. Ask an administrator to configure project membership.",403);return p;}
async function storage(){const {s3}=await loadConfig();if(!s3.enabled||!s3.endpoint||!s3.bucket||!s3.accessKey||!s3.secretKey)throw new RequestError("Configure internal S3 in Settings before uploading documents.",409);return s3;}
function err(e:unknown){if(e instanceof RequestError||e instanceof UploadBodyError||e instanceof OfficePreviewError)return fail(e.message,e.status); console.error("Workspace operation failed",e instanceof Error?e.name:"Unknown");return fail("Workspace operation failed. Check database, storage and duplicate names.",500);}
export async function GET(req:Request){
 const g=await guard();if(!g.ok)return g.res;
 const q=new URL(req.url).searchParams;const project=q.get("project")||"";const action=q.get("action")||"projects";
 try{
  if(action==="directory") return NextResponse.json((await prisma.$queryRaw<{name:string}[]>`SELECT name FROM public.workspace_projects ORDER BY name`).map(r=>r.name));
  if(action==="projects") { const rows=await prisma.$queryRaw<ProjectProfile[]>`SELECT * FROM public.workspace_projects ORDER BY name`;const visible=rows.filter(p=>canAccess(g.user.role,g.user.username,p.members));const names=await resolveNames(visible.flatMap(p=>[p.owner,...(p.pic||[])]));return NextResponse.json(visible.map(p=>({...p,members:g.user.role==="Admin"?p.members:[],owner_display:displayName(p.owner,names),pic_display:(p.pic||[]).map(id=>displayName(id,names))}))); }
  if(action==="profile-users"){
   if(g.user.role!=="Admin"&&g.user.role!=="Editor")return fail("Editor access required",403);
   const members=g.user.role==="Admin"?null:project?(await allowed(project,g.user)).members:[g.user.username];
   const users=await prisma.user.findMany({where:{status:"Active"},select:{username:true,name:true},orderBy:{username:"asc"}});
   return NextResponse.json(users.filter(u=>!members||members.some(m=>m.toLowerCase()===u.username.toLowerCase())));
  }
  await allowed(project,g.user);
  if(action==="files"){const rows=await prisma.$queryRaw<WorkspaceFile[]>`SELECT * FROM public.workspace_files WHERE project=${project} AND deleted_at IS NULL ORDER BY kind DESC,name`;const names=await resolveNames(rows.map(r=>r.owner));return NextResponse.json(rows.map(r=>({...r,owner_display:displayName(r.owner,names)})));}
  const id=q.get("id")||"";
  const file=(await prisma.$queryRaw<WorkspaceFile[]>`SELECT * FROM public.workspace_files WHERE project=${project} AND id=${id} AND kind='file' AND deleted_at IS NULL`)[0];if(!file)throw new RequestError("File not found",404);
  if(action==="versions"){const rows=await prisma.$queryRaw<{version:number;size:number;owner:string;createdAt:string}[]>`SELECT version,size,owner,"createdAt" FROM public.workspace_versions WHERE id=${id} ORDER BY version DESC`;const names=await resolveNames(rows.map(r=>r.owner));return NextResponse.json(rows.map(r=>({...r,owner_display:displayName(r.owner,names)})));}
  if(!["download","preview"].includes(action))return fail("Unknown action");
  const version=Number(q.get("version")||file.version);if(!Number.isInteger(version)||version<1)return fail("Invalid version");
  const v=(await prisma.$queryRaw<{object_key:string;bucket:string;endpoint:string}[]>`SELECT object_key,bucket,endpoint FROM public.workspace_versions WHERE id=${id} AND version=${version}`)[0];if(!v)throw new RequestError("Version not found",404);
  const cfg=await storage();if(v.bucket!==cfg.bucket||v.endpoint!==cfg.endpoint)throw new RequestError("Storage configuration differs from original upload; restore its settings.",409);
  if(action==="preview"){
   const kind=officePreviewKind(file.name);if(!kind)return fail("Office preview supports DOCX and PPTX only",415);
   if(req.headers.get("sec-fetch-site")==="cross-site")return fail("Invalid preview origin",403);
   const start=performance.now();
   const cacheKey=JSON.stringify([project,id,version,v.endpoint,v.bucket,v.object_key,kind]);
   const {pdf,hit}=await cachedOfficePreview(cacheKey,req.signal,()=>renderOfficePreview(kind,()=>s3Get(cfg,v.object_key,MAX_FILE),req.signal));
   const elapsed=Math.round(performance.now()-start);
   console.info("[office-preview]",JSON.stringify({stage:"complete",cache:hit?"hit":"miss",ms:elapsed,bytes:pdf.byteLength}));
   return new Response(pdf,{headers:{"Content-Type":"application/pdf","Content-Disposition":"attachment; filename=preview.pdf","Server-Timing":`preview;dur=${elapsed};desc="${hit?"cache hit":"cache miss"}"`,"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"}});
  }
  const bytes=await s3Get(cfg,v.object_key,MAX_UPLOAD_FILE);
  return new Response(Uint8Array.from(bytes),{headers:{"Content-Type":"application/octet-stream","Content-Disposition":`attachment; filename*=UTF-8''${encodeURIComponent(file.name).replace(/['()*]/g,c=>`%${c.charCodeAt(0).toString(16)}`)}`,"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"}});
 }catch(e){return err(e);}
}
export async function POST(req:Request){
 const g=await guard("Editor");if(!g.ok)return g.res;
 // Reject cross-origin browser writes; API uses existing same-origin session.
 const origin=req.headers.get("origin");if(origin){try{const o=new URL(origin);if(o.host!==req.headers.get("host")||o.protocol!=="https:")return fail("Invalid origin",403);}catch{return fail("Invalid origin",403);}}
 try{
  const len=Number(req.headers.get("content-length")||0);if(len>MAX_UPLOAD_FILE+65536)return fail("Maximum upload 25 MiB per file",413);
  let form:FormData;
  if(req.headers.has("x-workspace-upload")){
   const meta=uploadMeta(req.headers);
   await allowed(meta.project,g.user);
   // Fail early on unavailable storage; the transactional path still rechecks ACL and destination.
   await storage();
   const bytes=await readUploadBody(req,meta);
   form=new FormData();form.set("action","upload");form.set("project",meta.project);form.set("parent",meta.parent);form.set("file",new File([bytes],meta.name,{type:"application/octet-stream"}));
  }else{
   form=await req.formData().catch(()=>{throw new RequestError("Invalid or incomplete multipart upload. Please select the file again.",400);});
  }
  const action=String(form.get("action")||"");const project=String(form.get("project")||"");
  if(!validProject(project))return fail("Invalid project name");
  if(action==="delete-project"){
   if(g.user.role!=="Admin")return fail("Only Admin can delete projects",403);
   await prisma.$transaction(async tx=>{
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${"di-workspace:"+project},0))`;
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended('di-workspace-project-directory',0))`;
    const existing=await tx.$queryRaw<{name:string}[]>`SELECT name FROM public.workspace_projects WHERE name=${project} FOR UPDATE`;if(!existing.length)throw new RequestError("Project not found",404);
    const refs=await tx.$queryRaw<{n:bigint}[]>`SELECT (SELECT count(*) FROM public.servers WHERE project=${project})+(SELECT count(*) FROM public.licenses WHERE project=${project})+(SELECT count(*) FROM public.ssl_certs WHERE project=${project})+(SELECT count(*) FROM public.proxies WHERE project=${project})+(SELECT count(*) FROM public.diagrams WHERE project=${project})+(SELECT count(*) FROM public.tools WHERE project=${project})+(SELECT count(*) FROM public.workspace_knowledge WHERE project=${project})+(SELECT count(*) FROM public.workspace_files WHERE project=${project} AND NOT (kind='folder' AND parent='' AND name IN ('Knowledge Base','Procurement'))) AS n`;
    if(refs[0].n>0n)throw new RequestError("Project contains linked resources, documents or retained knowledge. Delete/move resources or contact the administrator; no cascade allowed.",409);
    await tx.$executeRaw`DELETE FROM public.workspace_files WHERE project=${project} AND kind='folder' AND parent='' AND name IN ('Knowledge Base','Procurement')`;
    await tx.$executeRaw`DELETE FROM public.workspace_projects WHERE name=${project}`;
   });return NextResponse.json({ok:true});
  }
  if(action==="profile"){
   if(!permitsEditor(g.user,"projects"))return fail("Forbidden by role policy",403);
   const admin=g.user.role==="Admin",createOnly=String(form.get("createOnly"))==="yes";
   const status=String(form.get("status")||"Not assessed"), progressText=String(form.get("progress")||"");const progress=progressText===""?null:Number(progressText);
   if(!(PROJECT_STATES as readonly string[]).includes(status)|| (progress!==null&&(!Number.isInteger(progress)||progress<0||progress>100)))return fail("Invalid status or progress");
   const description=String(form.get("description")||"").slice(0,4000),target=String(form.get("target")||""),startDate=String(form.get("start_date")||""),projectType=String(form.get("project_type")||"");
   const validDate=(v:string)=>!v||(/^\d{4}-\d{2}-\d{2}$/.test(v)&&!Number.isNaN(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v);
   if(!validDate(target)||!validDate(startDate)||(startDate&&target&&startDate>target)|| (projectType&&!(PROJECT_TYPES as readonly string[]).includes(projectType)))return fail("Invalid project type or dates");
   const requestedMembers=[...new Set(String(form.get("members")||"").split(/[,\n]/).map(s=>s.trim()).filter(Boolean))];if(requestedMembers.length>100||requestedMembers.some(m=>m.length>160))return fail("Invalid membership");
   const requestedPic=[...new Set(form.getAll("pic").flatMap(v=>String(v).split(",")).map(s=>s.trim()).filter(Boolean))];if(requestedPic.length>100||requestedPic.some(m=>m.length>160))return fail("Invalid PIC");
   await prisma.$transaction(async tx=>{
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${"di-workspace:"+project},0))`;
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended('di-workspace-project-directory',0))`;
    const existing=(await tx.$queryRaw<ProjectProfile[]>`SELECT * FROM public.workspace_projects WHERE lower(btrim(name))=lower(${project}) FOR UPDATE`)[0];
    if(existing&&(existing.name!==project||createOnly))throw new RequestError(`Project already exists: ${existing.name}`,409);
    if(existing&&!canAccess(g.user.role,g.user.username,existing.members))throw new RequestError("Project access not granted",403);
    if(!existing&&!admin&&!createOnly)throw new RequestError("Project not found",404);
    const members=admin?requestedMembers:existing?existing.members:[g.user.username];
    const owner=(!admin&&!existing?g.user.username:String(form.get("owner")||"")).slice(0,160);
    const pic=!admin&&!existing?[g.user.username]:requestedPic;
    const active=await tx.user.findMany({where:{status:"Active"},select:{username:true}});
    const selectable=(name:string)=>active.some(u=>u.username===name)&&(admin||members.some(m=>m.toLowerCase()===name.toLowerCase()));
    if(owner&&owner!==existing?.owner&&!selectable(owner))throw new RequestError("Select an active authorized project owner",400);
    if(pic.some(n=>!existing?.pic?.includes(n)&&!selectable(n)))throw new RequestError("Select active authorized project PICs",400);
    await tx.$executeRaw`INSERT INTO public.workspace_projects(name,owner,description,status,progress,target,members,pic,project_type,start_date) VALUES(${project},${owner},${description},${status},${progress},${target},ARRAY(SELECT jsonb_array_elements_text(${JSON.stringify(members)}::jsonb)),ARRAY(SELECT jsonb_array_elements_text(${JSON.stringify(pic)}::jsonb)),${projectType},${startDate}) ON CONFLICT(name) DO UPDATE SET owner=EXCLUDED.owner,description=EXCLUDED.description,status=EXCLUDED.status,progress=EXCLUDED.progress,target=EXCLUDED.target,members=EXCLUDED.members,pic=EXCLUDED.pic,project_type=EXCLUDED.project_type,start_date=EXCLUDED.start_date`;
    for(const folder of SYSTEM_FOLDERS)await tx.$executeRaw`INSERT INTO public.workspace_files(id,project,parent,name,kind,owner) VALUES(${randomUUID()},${project},'',${folder},'folder','system') ON CONFLICT(project,parent,name) DO NOTHING`;
   });
   return NextResponse.json({ok:true});
  }
  await allowed(project,g.user);
  const parent=String(form.get("parent")||"");const name=String(form.get("name")||"");const id=String(form.get("id")||"");
  // Serialize writes to a project (including version checks across both replicas).
  const result=await prisma.$transaction(async tx=>{
   await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${"di-workspace:"+project},0))`;
   const p=(await tx.$queryRaw<ProjectProfile[]>`SELECT * FROM public.workspace_projects WHERE name=${project}`)[0];if(!p||!canAccess(g.user.role,g.user.username,p.members))throw new RequestError("Project access revoked",403);
   if(parent&&!(await tx.$queryRaw<{id:string}[]>`SELECT id FROM public.workspace_files WHERE project=${project} AND id=${parent} AND kind='folder' AND deleted_at IS NULL`).length)throw new RequestError("Folder not found",404);
   const actor=g.user.username;
   if(action==="template") {if(parent&&!(await tx.$queryRaw<{id:string}[]>`SELECT id FROM public.workspace_files WHERE project=${project} AND id=${parent} AND parent='' AND name='Procurement' AND kind='folder'`).length)throw new RequestError("Template is available at project root or in Procurement");for(const folder of PROJECT_FOLDERS)await tx.$executeRaw`INSERT INTO public.workspace_files(id,project,parent,name,kind,owner) VALUES(${randomUUID()},${project},${parent},${folder},'folder',${actor}) ON CONFLICT(project,parent,name) DO NOTHING`;return {ok:true};}
   if(action==="folder") {if(!validName(name))throw new RequestError("Invalid folder name");await tx.$executeRaw`INSERT INTO public.workspace_files(id,project,parent,name,kind,owner) VALUES(${randomUUID()},${project},${parent},${name},'folder',${actor})`;return {ok:true};}
   if(action==="rename") {if(!validName(name))throw new RequestError("Invalid name");const file=(await tx.$queryRaw<WorkspaceFile[]>`SELECT * FROM public.workspace_files WHERE project=${project} AND id=${id} AND deleted_at IS NULL`)[0];if(!file)throw new RequestError("File not found",404);if(file.kind==="folder"&&!file.parent&&(SYSTEM_FOLDERS as readonly string[]).includes(file.name))throw new RequestError("System folder cannot be renamed");if(file.kind==="file"&&file.name.split('.').pop()!==name.split('.').pop())throw new RequestError("File extension cannot be changed");await tx.$executeRaw`UPDATE public.workspace_files SET name=${name},"updatedAt"=now() WHERE project=${project} AND id=${id} AND deleted_at IS NULL`;return {ok:true};}
   if(action==="delete-file"){
    const file=(await tx.$queryRaw<WorkspaceFile[]>`SELECT * FROM public.workspace_files WHERE project=${project} AND id=${id} AND parent=${parent} AND deleted_at IS NULL FOR UPDATE`)[0];if(!file)throw new RequestError("File not found",404);
    if(file.kind==='folder'&&!file.parent&&(SYSTEM_FOLDERS as readonly string[]).includes(file.name))throw new RequestError("System folders cannot be deleted");
    if(file.kind==='folder'&&(await tx.$queryRaw<{id:string}[]>`SELECT id FROM public.workspace_files WHERE project=${project} AND parent=${id} AND deleted_at IS NULL LIMIT 1`).length)throw new RequestError("Folder is not empty",409);
    if(file.version!==Number(form.get('version')))throw new RequestError("File changed; refresh before deleting",409);
    await tx.$executeRaw`UPDATE public.workspace_files SET deleted_at=now(),deleted_by=${actor},deleted_name=name,name=${".deleted-"+id} WHERE project=${project} AND id=${id}`;return {ok:true};
   }
   if(action!=="upload"&&action!=="save")throw new RequestError("Unknown action");
   const content=form.get("file");if(!(content instanceof File))throw new RequestError("Select a file",400);
   if(content.size>(action==="save"?MAX_FILE:MAX_UPLOAD_FILE))throw new RequestError(action==="save"?"Editor save limit is 10 MiB":"Maximum upload is 25 MiB per file",413);
   const existing=action==="save"?(await tx.$queryRaw<WorkspaceFile[]>`SELECT * FROM public.workspace_files WHERE project=${project} AND id=${id} AND kind='file' AND deleted_at IS NULL`)[0]:null;
   if(action==="save"&&(!existing||!(isEditableText(existing.name)||/\.(xlsx|docx)$/i.test(existing.name))))throw new RequestError("Editable document not found",404);
   if(existing&&existing.version!==Number(form.get("version")))throw new RequestError("Document changed in another session. Reopen it before saving.",409);
   const filename=existing?.name||content.name;if(!validName(filename))throw new RequestError("Invalid file name");
   if(!existing&&(await tx.$queryRaw<{id:string}[]>`SELECT id FROM public.workspace_files WHERE project=${project} AND parent=${parent} AND name=${filename}`).length)throw new RequestError("A file or folder with this name already exists. Rename the file before uploading.",409);
   const fileId=existing?.id||randomUUID(),version=(existing?.version||0)+1;
   if(!existing)await tx.$executeRaw`INSERT INTO public.workspace_files(id,project,parent,name,kind,size,version,owner) VALUES(${fileId},${project},${parent},${filename},'file',${content.size},${version},${actor})`;
   const bytes=Buffer.from(await content.arrayBuffer());
   if(action==="save"&&/\.(xlsx|docx)$/i.test(filename)){try{checkOfficeZip(bytes,/\.xlsx$/i.test(filename)?"xlsx":"docx");}catch{throw new RequestError("Invalid or unsupported Office document",400);}}
   const cfg=await storage(),key=`${cfg.prefix.replace(/\/+$/,'')||'di-workspace'}/workspace/${fileId}/${randomUUID()}`;
   const put=await s3Put(cfg,key,bytes,"application/octet-stream");if(!put.ok){const reason=/access denied|forbidden|403/i.test(put.message)?"Access denied":/certificate|ssl|tls/i.test(put.message)?"TLS certificate verification failed":/timeout|timed out|abort|ETIMEDOUT/i.test(put.message)?"Connection timed out":/credentials|signature/i.test(put.message)?"Invalid storage credentials":/bucket not found/i.test(put.message)?"Bucket not found":/cannot reach/i.test(put.message)?"Endpoint unreachable":"Storage rejected the request";console.error("Workspace S3 upload failed",reason);throw new RequestError(`S3 upload failed: ${reason}. No document version committed.`,502);}
   await tx.$executeRaw`INSERT INTO public.workspace_versions(id,version,size,object_key,bucket,endpoint,owner) VALUES(${fileId},${version},${content.size},${key},${cfg.bucket},${cfg.endpoint},${actor})`;
   if(existing)await tx.$executeRaw`UPDATE public.workspace_files SET size=${content.size},version=${version},"updatedAt"=now() WHERE id=${fileId}`;
   return {ok:true,id:fileId,version};
  },{timeout:45000,maxWait:5000});
  return NextResponse.json(result);
 }catch(e){return err(e);}
}
