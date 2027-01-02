import {NextResponse} from 'next/server';
import {guard} from '@/lib/auth';
import {prisma} from '@/lib/prisma';
import {setInventoryAuditActor} from '@/lib/inventory-audit';
import {importTemplate,parseImportXlsx,validateImport,MAX_IMPORT_BYTES,type ImportRecord} from '@/lib/server-import';
import type {Prisma} from '@prisma/client';
export const dynamic='force-dynamic';
export const runtime='nodejs';
const options={headers:{'Cache-Control':'no-store'}};
export async function GET(){const g=await guard('Editor', 'inventory');if(!g.ok)return g.res;const p=await prisma.$queryRaw<{name:string}[]>`SELECT name FROM public.workspace_projects ORDER BY lower(name),name`;return new Response(importTemplate(p.map(x=>x.name)),{headers:{...options.headers,'Content-Type':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','Content-Disposition':'attachment; filename="DI-Workspace-Server-Inventory-Import.xlsx"'}});}
export async function POST(req:Request){
 const g=await guard('Editor', 'inventory');if(!g.ok)return g.res;
 try{
  const origin=req.headers.get('origin');if(req.headers.get('sec-fetch-site')==='cross-site'||(origin&&new URL(origin).host!==req.headers.get('host')))return NextResponse.json({error:'Invalid origin.'},{status:403});
  const mode=new URL(req.url).searchParams.get('mode');if(mode!=='preview'&&mode!=='commit')return NextResponse.json({error:'Invalid import mode.'},{status:400});
  if(req.headers.get('content-type')!=='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')return NextResponse.json({error:'XLSX required.'},{status:415});
  const len=Number(req.headers.get('content-length'));if(!Number.isFinite(len)||len>MAX_IMPORT_BYTES)return NextResponse.json({error:'File exceeds 5 MB.'},{status:413});
  const reader=req.body?.getReader();if(!reader)throw Error('Missing workbook.');const chunks:Uint8Array[]=[];let size=0;
  try{for(;;){const r=await reader.read();if(r.done)break;size+=r.value.length;if(size>MAX_IMPORT_BYTES){await reader.cancel();throw Error('File exceeds 5 MB.');}chunks.push(r.value);}}finally{reader.releaseLock();}
  const parsed=parseImportXlsx(Buffer.concat(chunks,size));
  const result=await prisma.$transaction(async tx=>{
   // Same lock as individual create/update; fresh project master and duplicate checks at commit.
   if(mode==='commit'){await setInventoryAuditActor(tx,g.user);await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended('di-inventory-network-allocation',0))`;await tx.$executeRaw`LOCK TABLE public.workspace_projects IN SHARE MODE`;}
   const projects=await tx.$queryRaw<{name:string}[]>`SELECT name FROM public.workspace_projects ORDER BY lower(name),name`;
   const existing=await tx.server.findMany({select:{data:true}});
   const rows=validateImport(parsed,projects.map(p=>p.name),existing.map(x=>x.data as ImportRecord));
   const invalid=rows.filter(r=>r.errors.length).length,warnings=rows.filter(r=>r.warnings.length).length;
   if(mode==='preview'||invalid||warnings&&req.headers.get('x-confirm-warnings')!=='yes')return {rows,invalid,warnings,created:0};
   const data=rows.map(r=>{const id='server-'+crypto.randomUUID(),record={...r.record,id,source:'Excel import'};const s=(k:string)=>String(r.record[k]??'')||null;return {id,app:s('app'),host:s('host'),env:s('env'),platform:s('platform'),status:s('status'),project:s('project'),source:'Excel import',data:record as Prisma.InputJsonValue};});
   await tx.server.createMany({data});return {rows,invalid,warnings,created:data.length};
  },{timeout:30000});
  return NextResponse.json(result,{...options,status:mode==='commit'&&!result.created?409:200});
 }catch(e){const message=e instanceof Error?e.message:'Import failed';return NextResponse.json({error:/^(?:Invalid|Use |No inventory|Excel |Workbook |Template |Formula |Macros|Row |Unsupported|Duplicate|Missing|File |XLSX)/.test(message)?message:'Import failed; no records committed.'},{status:400,...options});}
}
