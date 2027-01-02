import {resolveNames} from "@/lib/display-name-server";
import {displayName} from "@/lib/display-name";
import {validPageSize} from "@/lib/pagination";
import {NextResponse} from 'next/server';
import {randomUUID,createHash} from 'node:crypto';
import {manifest,partLength,joinImageParts,IMAGE_CHUNK_JSON_MAX} from '@/lib/knowledge-upload';
import {prisma} from '@/lib/prisma';
import {guard} from '@/lib/auth';
import {permitsEditor} from '@/lib/role-policy';
import {canAccess,type ProjectProfile} from '@/lib/workspace';
import {validateEntry,entryNumber,CATEGORIES,type KnowledgeKind,type KnowledgeEntry} from '@/lib/knowledge';
import {exportFilename,attachment} from '@/lib/export-filename';
import {IMAGE_ID,MAX_ARTICLE_IMAGE_BYTES,MAX_ARTICLE_IMAGES,MAX_IMAGE_BYTES,payloadImageRefs,pngSize} from '@/lib/knowledge-images';
import {getKnowledge,putKnowledge,metadataPayload,MAX_CONTENT_BYTES,KnowledgeStorageError,type ObjectRef} from '@/lib/knowledge-storage';
import {knowledgeDocx} from '@/lib/office-export';
import {renderOfficePreview,OfficePreviewError} from '@/lib/office-preview';
import type {Prisma} from '@prisma/client';
export const dynamic='force-dynamic';
class EntryError extends Error { constructor(message:string,public status=400){super(message);} }
const fail=(error:string,status=400)=>NextResponse.json({error},{status});
const kindOf=(v:unknown):KnowledgeKind=>{if(v!=='incident'&&v!=='wiki')throw new EntryError('Unknown knowledge dataset.');return v;};
const idOf=(v:unknown)=>{if(typeof v!=='string'||!/^\d{1,18}$/.test(v))throw new EntryError('Invalid entry ID.');return v;};
const noCache={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'};
function err(e:unknown){if(e instanceof EntryError||e instanceof OfficePreviewError||e instanceof KnowledgeStorageError)return fail(e.message,e.status);console.error('Knowledge operation failed',e instanceof Error?e.name:'Unknown',typeof e==='object'&&e&&'code' in e?e.code:'');return fail('Knowledge operation failed. Check the application log.',500);}
type User={role:string;username:string};
type ImageRow=ObjectRef&{image_id:string;width:number;height:number;data:Uint8Array|null};
type Stage=ObjectRef&{token:string;image_id:string;width:number;height:number};
async function access(tx:Prisma.TransactionClient,project:string,user:User,lock=false){if(!project)return;const rows=lock?await tx.$queryRaw<ProjectProfile[]>`SELECT * FROM public.workspace_projects WHERE name=${project} FOR SHARE`:await tx.$queryRaw<ProjectProfile[]>`SELECT * FROM public.workspace_projects WHERE name=${project}`;if(!rows.length||!canAccess(user.role,user.username,rows[0].members))throw new EntryError('Project access not granted.',403);}
async function getEntry(tx:Prisma.TransactionClient,id:string,kind:KnowledgeKind,lock=false){const rows=lock?await tx.$queryRaw<KnowledgeEntry[]>`SELECT id::text,kind,title,category,state,project,revision,created_by,updated_by,created_at,updated_at,payload FROM public.workspace_knowledge WHERE id=${id}::bigint AND kind=${kind} AND deleted_at IS NULL FOR UPDATE`:await tx.$queryRaw<KnowledgeEntry[]>`SELECT id::text,kind,title,category,state,project,revision,created_by,updated_by,created_at,updated_at,payload FROM public.workspace_knowledge WHERE id=${id}::bigint AND kind=${kind} AND deleted_at IS NULL`;if(!rows[0])throw new EntryError('Entry not found.',404);return rows[0];}
async function scope(tx:Prisma.TransactionClient,user:User,kind:KnowledgeKind,project:string,id:string,lock=false){await access(tx,project,user,lock);if(id){const old=await getEntry(tx,id,kind,lock);await access(tx,old.project,user,lock);if(old.project!==project&&user.role!=='Admin')throw new EntryError('Only administrators may change an existing entry’s visibility scope.',403);return old;}}
async function hydrate(entry:KnowledgeEntry){const ref=(await prisma.$queryRaw<ObjectRef[]>`SELECT object_key,bucket,endpoint,sha256,size FROM public.workspace_knowledge_content WHERE entry_id=${entry.id}::bigint AND revision=${entry.revision}`)[0];if(!ref)return entry;const bytes=await getKnowledge(ref,MAX_CONTENT_BYTES);let payload:Record<string,string>;try{payload=JSON.parse(Buffer.from(bytes).toString('utf8'));if(!payload||Array.isArray(payload)||typeof payload!=='object'||Object.values(payload).some(v=>typeof v!=='string'))throw Error();}catch{throw new EntryError('Invalid knowledge content object.',409);}return {...entry,payload};}
async function assetData(row:ImageRow){if(row.object_key)return getKnowledge(row,MAX_IMAGE_BYTES);if(row.data)return Uint8Array.from(row.data);throw new EntryError('Image object missing.',409);}
async function bounded(req:Request,limit:number){if(Number(req.headers.get('content-length')||0)>limit)throw new EntryError('Request too large.',413);const reader=req.body?.getReader();if(!reader)throw new EntryError('Missing body.');let total=0;const chunks:Uint8Array[]=[];try{for(;;){const {done,value}=await reader.read();if(done)break;total+=value.length;if(total>limit){await reader.cancel();throw new EntryError('Request too large.',413);}chunks.push(value);}}finally{reader.releaseLock();}return Buffer.concat(chunks);}
let categoriesReady:Promise<unknown>|undefined;
function categorySchema(){return categoriesReady??=prisma.$transaction(async tx=>{await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended('di-knowledge-categories',0))`;await tx.$executeRaw`CREATE TABLE IF NOT EXISTS public.workspace_knowledge_categories (kind text NOT NULL, name text NOT NULL, created_by text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(kind,name))`;}).catch(e=>{categoriesReady=undefined;throw e;});}
async function categories(kind:KnowledgeKind){await categorySchema();const rows=await prisma.$queryRaw<{name:string}[]>`SELECT name FROM public.workspace_knowledge_categories WHERE kind=${kind} ORDER BY name`;return [...new Set([...CATEGORIES,...rows.map(r=>r.name)])];}
function withNames(entry:KnowledgeEntry,names:ReadonlyMap<string,string>){return {...entry,created_by_display:displayName(entry.created_by,names),updated_by_display:displayName(entry.updated_by,names),resolver_display:displayName(entry.payload.resolver,names)};}
export async function GET(req:Request){const g=await guard();if(!g.ok)return g.res;try{
 const q=new URL(req.url).searchParams,kind=kindOf(q.get('kind')),rawId=q.get('id');
 if(q.get('action')==='resolver-users'){
  if(kind!=='incident'||!['Admin','Editor'].includes(g.user.role))return fail('Editor access required.',403);
  const term=(q.get('q')||'').trim();if(term.length>100)return fail('Search too long.');
  const users=await prisma.user.findMany({where:{status:'Active',...(term?{OR:[{name:{contains:term,mode:'insensitive' as const}},{username:{contains:term,mode:'insensitive' as const}}]}:{})},select:{username:true,name:true},orderBy:[{name:'asc'},{username:'asc'}],take:20});
  return NextResponse.json({users},{headers:noCache});
 }
 if(q.get('action')==='categories')return NextResponse.json({categories:await categories(kind)},{headers:noCache});
 if(rawId){const id=idOf(rawId),row=await getEntry(prisma,id,kind);await access(prisma,row.project,g.user);if(kind==='wiki'&&row.state==='Draft'&&g.user.role==='Viewer')throw new EntryError('Entry not found.',404);
  const format=q.get('export'),image=q.get('image'),revision=q.get('revision');let entry=row;
  if(revision&&revision!==String(row.revision)){if(g.user.role==='Viewer'||!/^\d{1,10}$/.test(revision))throw new EntryError('Revision not accessible.',404);const h=(await prisma.$queryRaw<{snapshot:KnowledgeEntry}[]>`SELECT snapshot FROM public.workspace_knowledge_history WHERE entry_id=${id}::bigint AND revision::text=${revision} AND (${g.user.role}='Admin' OR snapshot->>'project'=${row.project})`)[0];if(!h)throw new EntryError('Revision not accessible.',404);entry=h.snapshot;await access(prisma,entry.project,g.user);}
  // Image authorization uses revision-scoped references without re-fetching the article body for each screenshot.
  const storedImages=image?(await prisma.$queryRaw<{image_ids:string[]}[]>`SELECT image_ids FROM public.workspace_knowledge_content WHERE entry_id=${id}::bigint AND revision=${entry.revision}`)[0]:undefined;
  if(!storedImages)entry=await hydrate(entry);
  if(format||image){if(format&&(kind!=='wiki'||!['docx','pdf'].includes(format)))throw new EntryError('Unsupported export format.');const ids=storedImages?.image_ids??payloadImageRefs(entry.payload);
   if(image){if(!IMAGE_ID.test(image)||!ids.includes(image))throw new EntryError('Image not found.',404);const asset=(await prisma.$queryRaw<ImageRow[]>`SELECT image_id::text,data,width,height,object_key,bucket,endpoint,sha256,size FROM public.workspace_knowledge_images WHERE entry_id=${id}::bigint AND image_id=${image}::uuid`)[0];if(!asset)throw new EntryError('Image not found.',404);return new Response(Uint8Array.from(await assetData(asset)),{headers:{...noCache,'Content-Type':'image/png','Content-Security-Policy':"default-src 'none'"}});}
   const assets=ids.length?await prisma.$queryRaw<ImageRow[]>`SELECT image_id::text,data,width,height,object_key,bucket,endpoint,sha256,size FROM public.workspace_knowledge_images WHERE entry_id=${id}::bigint AND image_id::text=ANY(string_to_array(${ids.join(',')},','))`:[];if(assets.length!==ids.length)throw new EntryError('A referenced image is missing.',409);
   const images:Record<string,{data:Uint8Array;width:number;height:number}>={};for(let i=0;i<assets.length;i+=4)await Promise.all(assets.slice(i,i+4).map(async a=>{images[a.image_id]={data:await assetData(a),width:a.width,height:a.height};}));
   if(format!=='docx'&&format!=='pdf')throw new EntryError('Unsupported export format.');
   const bytes=format==='docx'?knowledgeDocx(entry,images):await renderOfficePreview('docx',async()=>knowledgeDocx(entry,images),req.signal);return new Response(bytes,{headers:{...noCache,'Content-Type':format==='docx'?'application/vnd.openxmlformats-officedocument.wordprocessingml.document':'application/pdf','Content-Disposition':attachment(exportFilename(entryNumber(entry)+' - '+entry.title,format))}});
  }
  // History list is metadata only; hydrate the selected revision on demand.
  const history=g.user.role==='Viewer'||revision?[]:await prisma.$queryRaw<{revision:number;actor:string;changed_at:string}[]>`SELECT revision,actor,changed_at FROM public.workspace_knowledge_history WHERE entry_id=${id}::bigint AND (${g.user.role}='Admin' OR snapshot->>'project'=${row.project}) ORDER BY revision DESC LIMIT 100`;
  const names=await resolveNames([entry.created_by,entry.updated_by,entry.payload.resolver,...history.map(h=>h.actor)]);return NextResponse.json({entry:withNames(entry,names),history:history.map(h=>({...h,actor_display:displayName(h.actor,names)}))},{headers:noCache});
 }
 const tag=(q.get('tag')||'').trim().slice(0,160),search=(q.get('q')||'').trim().slice(0,200),category=(q.get('category')||'').slice(0,80),state=(q.get('state')||'').slice(0,40),page=Math.min(10000,Math.max(1,Number(q.get('page'))||1));const size=validPageSize(q.get('size'));if(!Number.isInteger(page))throw new EntryError('Invalid page.');
 const result=(await prisma.$queryRaw<{total:number;page:number;rows:KnowledgeEntry[]}[]>`WITH matched AS (SELECT id::text,kind,title,category,state,project,revision,created_by,updated_by,created_at,updated_at,jsonb_build_object('priority',payload->>'priority','resolver',payload->>'resolver','externalRef',payload->>'externalRef','summary',payload->>'summary','tags',payload->>'tags') AS payload FROM public.workspace_knowledge k WHERE kind=${kind} AND deleted_at IS NULL AND (${g.user.role}<>'Viewer' OR kind<>'wiki' OR state<>'Draft') AND (project='' OR EXISTS(SELECT 1 FROM public.workspace_projects p WHERE p.name=k.project AND (${g.user.role}='Admin' OR EXISTS(SELECT 1 FROM unnest(p.members) m WHERE lower(m)=lower(${g.user.username}))))) AND (${category}='' OR category=${category}) AND (${tag}='' OR EXISTS (SELECT 1 FROM unnest(string_to_array(COALESCE(payload->>'tags',''),',')) AS t(value) WHERE lower(btrim(t.value))=lower(${tag}))) AND (${state}='' OR state=${state}) AND (${search}='' OR strpos(lower(concat_ws(' ',title,project,category,payload->>'tags',payload->>'externalRef',payload->>'resolver',payload->>'issue',payload->>'summary',payload->>'content',id::text,(CASE WHEN kind='incident' THEN 'INC-' ELSE 'KB-' END)||to_char(created_at,'YYYY')||'-'||lpad(id::text,6,'0'))),lower(${search}))>0 OR search_vector @@ plainto_tsquery('simple',${search}))), counts AS (SELECT count(*)::int AS total FROM matched), bounds AS (SELECT total,LEAST(${page}::int,GREATEST(1,CEIL(total::numeric/${size}::int)::int)) AS page FROM counts), selected AS (SELECT * FROM matched ORDER BY updated_at DESC,id::bigint DESC LIMIT ${size} OFFSET (SELECT (page-1)*${size} FROM bounds)) SELECT total,page,COALESCE((SELECT jsonb_agg(to_jsonb(selected) ORDER BY updated_at DESC,id::bigint DESC) FROM selected),'[]'::jsonb) AS rows FROM bounds`)[0];
 const names=await resolveNames(result.rows.flatMap(r=>[r.created_by,r.updated_by,r.payload.resolver]));return NextResponse.json({rows:result.rows.map(r=>withNames(r,names)),total:result.total,page:result.page,more:result.page*size<result.total},{headers:noCache});
 }catch(e){return err(e);}}
export async function POST(req:Request){const g=await guard('Editor');if(!g.ok)return g.res;
 const origin=req.headers.get('origin');if(req.headers.get('sec-fetch-site')==='cross-site')return fail('Invalid origin',403);if(origin){try{const u=new URL(origin);if(u.protocol!=='https:'||u.host!==req.headers.get('host'))return fail('Invalid origin',403);}catch{return fail('Invalid origin',403);}}
 try{
 const q=new URL(req.url).searchParams;
 const action=q.get('action');
 if(action){const kind=kindOf(q.get('kind'));if(!permitsEditor(g.user,kind==='incident'?'incidents':'wiki'))return fail('Forbidden by role policy',403);}
 if(action==='category-add'){const kind=kindOf(q.get('kind'));const body=JSON.parse((await bounded(req,4096)).toString('utf8'));const name=typeof body.name==='string'?body.name.trim():'';if(!name||name.length>80||/[\u0000-\u001f\u007f]/.test(name))throw new EntryError('Invalid category.');await categorySchema();await prisma.$transaction(async tx=>{await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${'di-knowledge-category:'+kind},0))`;const rows=await tx.$queryRaw<{name:string}[]>`SELECT name FROM public.workspace_knowledge_categories WHERE kind=${kind}`;if([...CATEGORIES,...rows.map(r=>r.name)].some(c=>c.toLowerCase()===name.toLowerCase()))throw new EntryError('Category already exists.',409);if(rows.length>=100)throw new EntryError('Category limit reached.',409);await tx.$executeRaw`INSERT INTO public.workspace_knowledge_categories(kind,name,created_by) VALUES(${kind},${name},${g.user.username})`;});return NextResponse.json({categories:await categories(kind)});}

 if(action==='delete'){const kind=kindOf(q.get('kind')),id=idOf(q.get('id')),revision=Number(q.get('revision'));if(!Number.isSafeInteger(revision)||revision<1)throw new EntryError('Revision required.');await prisma.$transaction(async tx=>{const entry=await getEntry(tx,id,kind,true);await access(tx,entry.project,g.user,true);if(entry.revision!==revision)throw new EntryError('Entry changed. Refresh before deleting.',409);await tx.$executeRaw`UPDATE public.workspace_knowledge SET deleted_at=now(),deleted_by=${g.user.username} WHERE id=${id}::bigint`;});return NextResponse.json({ok:true});}

 if(action==='image-status'||action==='image-part'||action==='image-complete'){
  const kind=kindOf(q.get('kind')),project=q.get('project')||'',id=q.get('id')?idOf(q.get('id')):'',image=q.get('image')||'',username=g.user.username;
  if(project.length>160||!IMAGE_ID.test(image))throw new EntryError('Invalid image upload.');
  await scope(prisma,g.user,kind,project,id);
  let body:Record<string,unknown>,m:ReturnType<typeof manifest>;
  try{body=JSON.parse((await bounded(req,IMAGE_CHUNK_JSON_MAX)).toString('utf8'));m=manifest(body);}catch(e){if(e instanceof EntryError)throw e;throw new EntryError('Invalid image upload manifest.');}
  let partData:Buffer|undefined,part=-1;
  if(action==='image-part'){
   try{if(typeof body.part!=='number'||typeof body.data!=='string')throw Error();part=body.part;const length=partLength(m,part);if(body.data.length!==4*Math.ceil(length/3))throw Error();partData=Buffer.from(body.data,'base64');if(partData.length!==length||partData.toString('base64')!==body.data)throw Error();}catch{throw new EntryError('Invalid image part.');}
  }
  // Expired temporary parts are reclaimed on a subsequent upload and on startup.
  if(action==='image-status')await prisma.$executeRaw`DELETE FROM public.workspace_knowledge_upload_parts WHERE expires_at<=now()`;
  const reply=await prisma.$transaction(async tx=>{
   await scope(tx,g.user,kind,project,id,true);
   await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${'knowledge-stage:'+username},0))`;
   const prior=(await tx.$queryRaw<{token:string}[]>`SELECT token::text FROM public.workspace_knowledge_uploads WHERE username=${username} AND kind=${kind} AND project=${project} AND target_id=${id} AND image_id=${image}::uuid AND sha256=${m.sha256} AND size=${m.size} AND expires_at>now() ORDER BY expires_at DESC LIMIT 1`)[0];
   if(prior)return {token:prior.token};
   if(action==='image-status'){
    const parts=await tx.$queryRaw<{part_no:number}[]>`SELECT part_no FROM public.workspace_knowledge_upload_parts WHERE username=${username} AND kind=${kind} AND project=${project} AND target_id=${id} AND image_id=${image}::uuid AND sha256=${m.sha256} AND total_size=${m.size} AND expires_at>now() ORDER BY part_no`;
    return {parts:parts.map(x=>x.part_no)};
   }
   if(action==='image-part'&&partData){
    await tx.$executeRaw`DELETE FROM public.workspace_knowledge_upload_parts WHERE username=${username} AND expires_at<=now()`;
    const existing=(await tx.$queryRaw<{data:Uint8Array;total_size:number}[]>`SELECT data,total_size FROM public.workspace_knowledge_upload_parts WHERE username=${username} AND kind=${kind} AND project=${project} AND target_id=${id} AND image_id=${image}::uuid AND sha256=${m.sha256} AND part_no=${part}`)[0];
    if(existing){if(existing.total_size!==m.size||!Buffer.from(existing.data).equals(partData))throw new EntryError('Conflicting image part.',409);return {part};}
    const quota=(await tx.$queryRaw<{size:number;n:number}[]>`SELECT COALESCE(sum(octet_length(data)),0)::int AS size,count(*)::int AS n FROM public.workspace_knowledge_upload_parts WHERE username=${username} AND expires_at>now()`)[0];
    if(quota.size+partData.length>16*1024*1024||quota.n>=256)throw new EntryError('Temporary upload limit reached. Complete pending images or retry after expiration.',429);
    await tx.$executeRaw`INSERT INTO public.workspace_knowledge_upload_parts(username,kind,project,target_id,image_id,sha256,total_size,part_no,data) VALUES(${username},${kind},${project},${id},${image}::uuid,${m.sha256},${m.size},${part},${partData})`;
    return {part};
   }
   const parts=await tx.$queryRaw<{part_no:number;data:Uint8Array}[]>`SELECT part_no,data FROM public.workspace_knowledge_upload_parts WHERE username=${username} AND kind=${kind} AND project=${project} AND target_id=${id} AND image_id=${image}::uuid AND sha256=${m.sha256} AND total_size=${m.size} AND expires_at>now() ORDER BY part_no`;
   let data:Buffer,dims:ReturnType<typeof pngSize>;
   try{data=Buffer.from(joinImageParts(m,parts));if(createHash('sha256').update(data).digest('hex')!==m.sha256)throw Error('Image checksum mismatch.');dims=pngSize(data);}catch(e){throw new EntryError((e as Error).message,409);}
   const pending=(await tx.$queryRaw<{n:number}[]>`SELECT count(*)::int AS n FROM public.workspace_knowledge_uploads WHERE username=${username} AND expires_at>now()`)[0].n;
   if(pending>=120)throw new EntryError('Too many pending uploads. Save existing drafts or retry after expiration.',429);
   const token=randomUUID(),ref=await putKnowledge('image',data);
   await tx.$executeRaw`INSERT INTO public.workspace_knowledge_uploads(token,image_id,username,kind,project,target_id,object_key,bucket,endpoint,sha256,size,width,height) VALUES(${token}::uuid,${image}::uuid,${username},${kind},${project},${id},${ref.object_key},${ref.bucket},${ref.endpoint},${ref.sha256},${ref.size},${dims.width},${dims.height})`;
   await tx.$executeRaw`DELETE FROM public.workspace_knowledge_upload_parts WHERE username=${username} AND kind=${kind} AND project=${project} AND target_id=${id} AND image_id=${image}::uuid AND sha256=${m.sha256}`;
   return {token};
  },{timeout:85000,maxWait:10000});
  return NextResponse.json(reply,{headers:noCache});
 }
 if(q.get('action')==='image-upload'){
  const kind=kindOf(q.get('kind')),project=q.get('project')||'',id=q.get('id')?idOf(q.get('id')):'',image=q.get('image')||'';
  if(project.length>160||!IMAGE_ID.test(image)||req.headers.get('content-type')!=='image/png')throw new EntryError('Invalid image upload.');await scope(prisma,g.user,kind,project,id);
  const data=await bounded(req,MAX_IMAGE_BYTES);let dims;try{dims=pngSize(data);}catch(e){throw new EntryError((e as Error).message);}
  // Upload and verify before recording a receipt; never accept client-supplied object keys.
  const pending=(await prisma.$queryRaw<{n:number}[]>`SELECT count(*)::int AS n FROM public.workspace_knowledge_uploads WHERE username=${g.user.username} AND expires_at>now()`)[0].n;if(pending>=120)throw new EntryError('Too many pending uploads. Save existing drafts or retry after expiration.',429);
  const token=randomUUID();const ref=await putKnowledge('image',data);
  await prisma.$transaction(async tx=>{await scope(tx,g.user,kind,project,id,true);await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${'knowledge-stage:'+g.user.username},0))`;const count=(await tx.$queryRaw<{n:number}[]>`SELECT count(*)::int AS n FROM public.workspace_knowledge_uploads WHERE username=${g.user.username} AND expires_at>now()`)[0].n;if(count>=120)throw new EntryError('Too many pending uploads. Save existing drafts or retry after expiration.',429);await tx.$executeRaw`INSERT INTO public.workspace_knowledge_uploads(token,image_id,username,kind,project,target_id,object_key,bucket,endpoint,sha256,size,width,height) VALUES(${token}::uuid,${image}::uuid,${g.user.username},${kind},${project},${id},${ref.object_key},${ref.bucket},${ref.endpoint},${ref.sha256},${ref.size},${dims.width},${dims.height})`;});
  return NextResponse.json({token},{status:201,headers:noCache});
 }
 let body:Record<string,unknown>;try{body=JSON.parse((await bounded(req,MAX_CONTENT_BYTES)).toString('utf8'));}catch(e){if(e instanceof EntryError)throw e;throw new EntryError('Invalid JSON.');}const kind=kindOf(body?.kind);if(!permitsEditor(g.user,kind==='incident'?'incidents':'wiki'))return fail('Forbidden by role policy',403);const allowedCategories=await categories(kind);let v:ReturnType<typeof validateEntry>;try{v=validateEntry(kind,body,allowedCategories);}catch(e){throw new EntryError((e as Error).message);}
 const id=body.id?idOf(body.id):'';const old=await scope(prisma,g.user,kind,v.project,id);if(old&&old.revision!==body.revision)throw new EntryError('Entry was updated by another user. Reopen before saving.',409);
 const refs=payloadImageRefs(v.payload);if(refs.length>MAX_ARTICLE_IMAGES)throw new EntryError('Too many images (maximum 60).',413);
 const raw=body.imageTokens??{};if(!raw||typeof raw!=='object'||Array.isArray(raw))throw new EntryError('Invalid image receipts.');const tokens=new Map<string,string>();for(const [key,val] of Object.entries(raw)){if(!refs.includes(key)||typeof val!=='string'||!IMAGE_ID.test(val))throw new EntryError('Invalid image receipt.');tokens.set(key,val);}
 const bytes=Buffer.from(JSON.stringify(v.payload));if(bytes.length>MAX_CONTENT_BYTES)throw new EntryError('Knowledge content too large.',413);
 const contentRef=await putKnowledge('content',bytes),meta=metadataPayload(v.payload),searchText=Object.values(v.payload).join(' ');
 const saved=await prisma.$transaction(async tx=>{
  const current=await scope(tx,g.user,kind,v.project,id,true);if(current&&current.revision!==body.revision)throw new EntryError('Entry was updated by another user. Reopen before saving.',409);
  let entry:KnowledgeEntry;
  if(id)entry=(await tx.$queryRaw<KnowledgeEntry[]>`UPDATE public.workspace_knowledge SET title=${v.title},category=${v.category},state=${v.state},project=${v.project},payload=${JSON.stringify(meta)}::jsonb,search_vector=to_tsvector('simple',${searchText}),revision=revision+1,updated_by=${g.user.username},updated_at=now() WHERE id=${id}::bigint RETURNING id::text,kind,title,category,state,project,revision,created_by,updated_by,created_at,updated_at,payload`)[0];
  else entry=(await tx.$queryRaw<KnowledgeEntry[]>`INSERT INTO public.workspace_knowledge(kind,title,category,state,project,payload,search_vector,created_by,updated_by) VALUES(${kind},${v.title},${v.category},${v.state},${v.project},${JSON.stringify(meta)}::jsonb,to_tsvector('simple',${searchText}),${g.user.username},${g.user.username}) RETURNING id::text,kind,title,category,state,project,revision,created_by,updated_by,created_at,updated_at,payload`)[0];
  const existing=refs.length?await tx.$queryRaw<{image_id:string;size:number}[]>`SELECT image_id::text,COALESCE(size,octet_length(data)) AS size FROM public.workspace_knowledge_images WHERE entry_id=${entry.id}::bigint AND image_id::text=ANY(string_to_array(${refs.join(',')},','))`:[];
  const known=new Set(existing.map(x=>x.image_id));let size=existing.reduce((n,x)=>n+x.size,0);
  for(const key of refs){if(known.has(key)){if(tokens.has(key))throw new EntryError('Existing images cannot be overwritten.',409);continue;}const token=tokens.get(key);if(!token)throw new EntryError('A referenced image is missing or belongs to another article.');
   const staged=(await tx.$queryRaw<Stage[]>`SELECT token::text,image_id::text,object_key,bucket,endpoint,sha256,size,width,height FROM public.workspace_knowledge_uploads WHERE token=${token}::uuid AND image_id=${key}::uuid AND username=${g.user.username} AND kind=${kind} AND project=${v.project} AND target_id=${id} AND expires_at>now() FOR UPDATE`)[0];if(!staged)throw new EntryError('Image upload expired or does not belong to this draft. Reinsert the image.',409);
   if(staged.bucket!==contentRef.bucket||staged.endpoint!==contentRef.endpoint)throw new EntryError('Storage configuration changed. Reinsert the image.',409);size+=staged.size;if(size>MAX_ARTICLE_IMAGE_BYTES)throw new EntryError('Article images exceed 8 MiB.',413);
   await tx.$executeRaw`INSERT INTO public.workspace_knowledge_images(entry_id,image_id,object_key,bucket,endpoint,sha256,size,width,height) VALUES(${entry.id}::bigint,${key}::uuid,${staged.object_key},${staged.bucket},${staged.endpoint},${staged.sha256},${staged.size},${staged.width},${staged.height})`;
   await tx.$executeRaw`DELETE FROM public.workspace_knowledge_uploads WHERE token=${token}::uuid`;
  }
  if(size>MAX_ARTICLE_IMAGE_BYTES)throw new EntryError('Article images exceed 8 MiB.',413);
  await tx.$executeRaw`INSERT INTO public.workspace_knowledge_content(entry_id,revision,object_key,bucket,endpoint,sha256,size,image_ids) VALUES(${entry.id}::bigint,${entry.revision},${contentRef.object_key},${contentRef.bucket},${contentRef.endpoint},${contentRef.sha256},${contentRef.size},ARRAY(SELECT jsonb_array_elements_text(${JSON.stringify(refs)}::jsonb)))`;
  await tx.$executeRaw`INSERT INTO public.workspace_knowledge_history(entry_id,revision,actor,snapshot) VALUES(${entry.id}::bigint,${entry.revision},${g.user.username},${JSON.stringify(entry)}::jsonb)`;
  return {...entry,payload:v.payload};
 },{timeout:30000});return NextResponse.json(saved,{status:id?200:201,headers:noCache});
 }catch(e){return err(e);}}
