import {NextResponse} from 'next/server';
import {guard} from '@/lib/auth';
import {prisma} from '@/lib/prisma';
import {ORIGIN} from '@/lib/onlyoffice-wire.mjs';
export const dynamic='force-dynamic';
export const runtime='nodejs';
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'private, no-store'}});
let schema:Promise<unknown>|undefined;
function ensure(){return schema??=prisma.$transaction(async tx=>{await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended('di-diagram-presence-schema',0))`;await tx.$executeRaw`CREATE TABLE IF NOT EXISTS public.workspace_diagram_presence (diagram_id text NOT NULL,tab_id text NOT NULL,user_id text NOT NULL,seen_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(diagram_id,tab_id))`;await tx.$executeRaw`CREATE INDEX IF NOT EXISTS workspace_diagram_presence_seen ON public.workspace_diagram_presence(seen_at)`;}).catch(e=>{schema=undefined;throw e;});}
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export async function POST(req:Request){try{
 if(req.headers.get('origin')!==ORIGIN||req.headers.get('sec-fetch-site')==='cross-site')return reply({error:'Invalid origin'},403);
 if(!/^application\/json(?:\s*;|$)/i.test(req.headers.get('content-type')||''))return reply({error:'JSON required'},415);
 const g=await guard();if(!g.ok)return g.res;
 const reader=req.body?.getReader();if(!reader)return reply({error:'Missing request'},400);let size=0;const chunks:Uint8Array[]=[];try{while(true){const r=await reader.read();if(r.done)break;size+=r.value.length;if(size>2048){await reader.cancel();return reply({error:'Request too large'},413);}chunks.push(r.value);}}finally{reader.releaseLock();}
 let b;try{b=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{return reply({error:'Invalid JSON'},400);}
 if(!b||typeof b.id!=='string'||typeof b.tab!=='string'||!uuid.test(b.id)||!uuid.test(b.tab)||!['presence','leave'].includes(b.action))return reply({error:'Invalid request'},400);
 const id:string=b.id,tab:string=b.tab,uid=g.user.id;
 // Existing diagram library GET uses guard() for all authenticated users.
 if(!await prisma.diagram.findUnique({where:{id},select:{id:true}}))return reply({error:'Diagram unavailable'},404);
 await ensure();
 if(b.action==='leave'){await prisma.$executeRaw`DELETE FROM public.workspace_diagram_presence WHERE diagram_id=${id} AND tab_id=${tab} AND user_id=${uid}`;return reply({ok:true});}
 await prisma.$transaction(async tx=>{await tx.$executeRaw`DELETE FROM public.workspace_diagram_presence WHERE seen_at<now()-interval '75 seconds'`;await tx.$executeRaw`INSERT INTO public.workspace_diagram_presence(diagram_id,tab_id,user_id) VALUES(${id},${tab},${uid}) ON CONFLICT(diagram_id,tab_id) DO UPDATE SET seen_at=now() WHERE public.workspace_diagram_presence.user_id=EXCLUDED.user_id`;});
 const ids=(await prisma.$queryRaw<{user_id:string}[]>`SELECT DISTINCT user_id FROM public.workspace_diagram_presence WHERE diagram_id=${id} AND seen_at>now()-interval '60 seconds' LIMIT 100`).map(x=>x.user_id);
 const users=await prisma.user.findMany({where:{id:{in:ids},status:'Active'},select:{id:true,username:true,name:true,role:true}});
 return reply({users:users.map(u=>({id:u.id,name:u.name||u.username,editing:['Admin','Editor'].includes(u.role)}))});
 }catch(e){console.error('[diagram-presence]',e instanceof Error?e.name:'Unknown');return reply({error:'Presence unavailable'},503);}}
