import { NextResponse } from 'next/server';
import { guard } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { canonicalProject, ProjectError } from '@/lib/project-directory';
import { meetingInput, actionInput, MeetingError, type Meeting, type MeetingAction } from '@/lib/meeting';
export const dynamic='force-dynamic';
const reply=(v:unknown,status=200)=>NextResponse.json(v,{status,headers:{'Cache-Control':'no-store'}});
const idPattern=/^[a-f0-9-]{36}$/;
export async function GET(req:Request){
 const g=await guard('Viewer');if(!g.ok)return g.res;
 const p=new URL(req.url).searchParams, id=p.get('id')||'', mode=p.get('mode')||'meetings';
 if(id&&!idPattern.test(id))return reply({error:'Invalid ID'},400);
 if(mode==='directory'){
  if(g.user.role==='Viewer')return reply({error:'Forbidden'},403);
  const users=await prisma.user.findMany({where:{status:'Active'},select:{username:true,name:true},orderBy:{username:'asc'},take:2000});return reply(users);
 }
 if(mode==='deleted'){
  if(g.user.role!=='Admin')return reply({error:'Forbidden'},403);
  const rows=await prisma.$queryRaw<unknown[]>`SELECT entity,entity_id,revision,actor,occurred_at,snapshot FROM public.di_meeting_history WHERE snapshot->>'operation'='DELETE' ORDER BY occurred_at DESC,id DESC LIMIT 100`;return reply(rows);
 }
 if(mode==='history'){
  const entity=p.get('entity');if(!id||!['meeting','action'].includes(entity||''))return reply({error:'Invalid history scope'},400);
  const rows=await prisma.$queryRaw<unknown[]>`SELECT revision,actor,occurred_at,snapshot FROM public.di_meeting_history WHERE entity=${entity} AND entity_id=${id} ORDER BY revision DESC LIMIT 100`;return reply(rows);
 }
 if(mode==='actions'){
  const offset=Number(p.get('offset')||'0'),status=p.get('status')||'';
  if(!Number.isSafeInteger(offset)||offset<0||offset>1000000||!['','Open','In Progress','Blocked','Completed'].includes(status))return reply({error:'Invalid filter'},400);
  const rows=await prisma.$queryRaw<MeetingAction[]>`SELECT a.id,a.meeting_id,a.project,a.task,a.pic,a.due_date::text AS due_date,a.priority,a.status,a.blocker,a.revision,a.created_by,a.updated_by,a.created_at,a.updated_at,m.title AS meeting_title,m.meeting_date::text AS meeting_date,m.kind AS meeting_kind FROM public.di_meeting_actions a JOIN public.di_meetings m ON m.id=a.meeting_id WHERE (${id}='' OR a.meeting_id=${id}) AND (${status}='' OR a.status=${status}) ORDER BY (a.status='Completed'),a.due_date NULLS LAST,a.updated_at DESC,a.id LIMIT 201 OFFSET ${offset}`;
  return reply({rows:rows.slice(0,200),more:rows.length>200});
 }
 if(mode==='carry'){
  if(!id)return reply({error:'Meeting ID required'},400);
  const rows=await prisma.$queryRaw<MeetingAction[]>`SELECT a.id,a.meeting_id,a.project,a.task,a.pic,a.due_date::text AS due_date,a.priority,a.status,a.blocker,a.revision,a.created_by,a.updated_by,a.created_at,a.updated_at,m.title AS meeting_title,m.meeting_date::text AS meeting_date,m.kind AS meeting_kind FROM public.di_meeting_actions a JOIN public.di_meetings m ON m.id=a.meeting_id JOIN public.di_meetings cur ON cur.id=${id} WHERE cur.kind='Daily Stand-up' AND m.kind='Daily Stand-up' AND m.id<>cur.id AND (m.meeting_date,m.created_at)<(cur.meeting_date,cur.created_at) AND a.status<>'Completed' ORDER BY a.due_date NULLS LAST,a.id LIMIT 201`;
  return reply({rows:rows.slice(0,200),more:rows.length>200});
 }
 if(mode!=='meetings')return reply({error:'Unknown mode'},400);
 if(id){const rows=await prisma.$queryRaw<Meeting[]>`SELECT id,title,meeting_date::text AS meeting_date,kind,attendees,raw_notes,mom,state,revision,created_by,updated_by,created_at,updated_at FROM public.di_meetings WHERE id=${id}`;return rows[0]?reply(rows[0]):reply({error:'Meeting not found'},404);}
 const offset=Number(p.get('offset')||'0');if(!Number.isSafeInteger(offset)||offset<0||offset>1000000)return reply({error:'Invalid page'},400);
 const rows=await prisma.$queryRaw<Meeting[]>`SELECT id,title,meeting_date::text,kind,state,revision,created_by,updated_by,updated_at FROM public.di_meetings ORDER BY meeting_date DESC,created_at DESC,id LIMIT 201 OFFSET ${offset}`;return reply({rows:rows.slice(0,200),more:rows.length>200});
}
export async function POST(req:Request){
 const g=await guard('Editor', 'meetings');if(!g.ok)return g.res;
 try{
  // JSON only; bounded before parsing. No external service or arbitrary URL.
  if(!req.headers.get('content-type')?.toLowerCase().startsWith('application/json'))throw new MeetingError('JSON required',415);
  const reader=req.body?.getReader();if(!reader)throw new MeetingError('Missing body');const chunks:Uint8Array[]=[];let size=0;while(true){const item=await reader.read();if(item.done)break;size+=item.value.length;if(size>500000){await reader.cancel();throw new MeetingError('Payload too large',413);}chunks.push(item.value);}
  let b:Record<string,unknown>;try{b=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{throw new MeetingError('Invalid JSON');}if(!b||typeof b!=='object'||Array.isArray(b))throw new MeetingError('Invalid body');
  const actor=g.user.username, id=typeof b.id==='string'?b.id:'', revision=b.revision;
  if(id&&(!idPattern.test(id)||!Number.isInteger(revision)||Number(revision)<1))throw new MeetingError('Invalid revision');
  const newId=id||crypto.randomUUID();
  if(b.entity==='meeting-reopen'||b.entity==='meeting-delete'||b.entity==='action-delete'){
   if(g.user.role!=='Admin')throw new MeetingError('Admin permission required',403);
   if(!id)throw new MeetingError('ID required');
   const result=await prisma.$transaction(async tx=>{
    if(b.entity==='meeting-reopen'){
     const rows=await tx.$queryRaw<Meeting[]>`UPDATE public.di_meetings SET state='Draft',revision=revision+1,updated_by=${actor},updated_at=now() WHERE id=${id} AND revision=${Number(revision)} AND state='Final' RETURNING id,title,meeting_date::text AS meeting_date,kind,attendees,raw_notes,mom,state,revision,created_by,updated_by,updated_at`;
     if(!rows[0])throw new MeetingError('Meeting changed. Reload before reopening.',409);
     await tx.$executeRaw`INSERT INTO public.di_meeting_history(entity,entity_id,revision,actor,snapshot) VALUES('meeting',${id},${rows[0].revision},${actor},${JSON.stringify({...rows[0],operation:'REOPEN'})}::jsonb)`;return rows[0];
    }
    if(b.entity==='meeting-delete'){
     const rows=await tx.$queryRaw<Meeting[]>`SELECT * FROM public.di_meetings WHERE id=${id} AND revision=${Number(revision)} FOR UPDATE`;
     if(!rows[0])throw new MeetingError('Meeting changed. Reload before deleting.',409);
     const linked=await tx.$queryRaw<{id:string}[]>`SELECT id FROM public.di_meeting_actions WHERE meeting_id=${id} LIMIT 1`;
     if(linked.length)throw new MeetingError('Meeting has linked actions. Remove or retain those actions before deleting the meeting.',409);
     await tx.$executeRaw`INSERT INTO public.di_meeting_history(entity,entity_id,revision,actor,snapshot) VALUES('meeting',${id},${Number(revision)+1},${actor},${JSON.stringify({...rows[0],operation:'DELETE'})}::jsonb)`;
     await tx.$executeRaw`DELETE FROM public.di_meetings WHERE id=${id} AND revision=${Number(revision)}`;return {deleted:true};
    }
    const rows=await tx.$queryRaw<MeetingAction[]>`DELETE FROM public.di_meeting_actions WHERE id=${id} AND revision=${Number(revision)} RETURNING *`;
    if(!rows[0])throw new MeetingError('Action changed. Reload before deleting.',409);
    await tx.$executeRaw`INSERT INTO public.di_meeting_history(entity,entity_id,revision,actor,snapshot) VALUES('action',${id},${Number(revision)+1},${actor},${JSON.stringify({...rows[0],operation:'DELETE'})}::jsonb)`;return {deleted:true};
   });return reply(result);
  }
  if(b.entity==='meeting'){
   const v=meetingInput(b);if(v.state==='Final'&&!v.mom.trim())throw new MeetingError('Review and complete the MoM before finalizing');
   const row=await prisma.$transaction(async tx=>{
    if(id){const rows=await tx.$queryRaw<Meeting[]>`UPDATE public.di_meetings SET title=${v.title},meeting_date=${v.meeting_date}::date,kind=${v.kind},attendees=${v.attendees},raw_notes=${v.raw_notes},mom=${v.mom},state=${v.state},revision=revision+1,updated_by=${actor},updated_at=now() WHERE id=${id} AND revision=${Number(revision)} AND state='Draft' RETURNING id,title,meeting_date::text AS meeting_date,kind,attendees,raw_notes,mom,state,revision,created_by,updated_by,created_at,updated_at`;if(!rows[0])throw new MeetingError('Meeting changed or is final. Reload before editing.',409);await tx.$executeRaw`INSERT INTO public.di_meeting_history(entity,entity_id,revision,actor,snapshot) VALUES('meeting',${id},${rows[0].revision},${actor},${JSON.stringify(rows[0])}::jsonb)`;return rows[0];}
    const rows=await tx.$queryRaw<Meeting[]>`INSERT INTO public.di_meetings(id,title,meeting_date,kind,attendees,raw_notes,mom,state,created_by,updated_by) VALUES(${newId},${v.title},${v.meeting_date}::date,${v.kind},${v.attendees},${v.raw_notes},${v.mom},${v.state},${actor},${actor}) RETURNING id,title,meeting_date::text AS meeting_date,kind,attendees,raw_notes,mom,state,revision,created_by,updated_by,created_at,updated_at`;await tx.$executeRaw`INSERT INTO public.di_meeting_history(entity,entity_id,revision,actor,snapshot) VALUES('meeting',${newId},1,${actor},${JSON.stringify(rows[0])}::jsonb)`;return rows[0];
   });return reply(row,id?200:201);
  }
  if(b.entity==='action'){
   const v=actionInput(b), project=v.project?await canonicalProject(v.project):'';
   if(v.pic&&!await prisma.user.findFirst({where:{username:v.pic,status:'Active'},select:{id:true}}))throw new MeetingError('Select an active PIC or leave unassigned');
   const row=await prisma.$transaction(async tx=>{
    let rows:MeetingAction[];
    if(id){rows=await tx.$queryRaw<MeetingAction[]>`UPDATE public.di_meeting_actions SET project=${project},task=${v.task},pic=${v.pic},due_date=${v.due_date}::date,priority=${v.priority},status=${v.status},blocker=${v.blocker},revision=revision+1,updated_by=${actor},updated_at=now() WHERE id=${id} AND revision=${Number(revision)} RETURNING id,meeting_id,project,task,pic,due_date::text AS due_date,priority,status,blocker,revision,created_by,updated_by,created_at,updated_at`;if(!rows[0])throw new MeetingError('Action changed. Reload before editing.',409);}
    else{const meetingId=b.meeting_id;if(typeof meetingId!=='string'||!idPattern.test(meetingId))throw new MeetingError('Save the meeting first');const m=await tx.$queryRaw<{id:string}[]>`SELECT id FROM public.di_meetings WHERE id=${meetingId} FOR SHARE`;if(!m[0])throw new MeetingError('Meeting not found',404);rows=await tx.$queryRaw<MeetingAction[]>`INSERT INTO public.di_meeting_actions(id,meeting_id,project,task,pic,due_date,priority,status,blocker,created_by,updated_by) VALUES(${newId},${meetingId},${project},${v.task},${v.pic},${v.due_date}::date,${v.priority},${v.status},${v.blocker},${actor},${actor}) RETURNING id,meeting_id,project,task,pic,due_date::text AS due_date,priority,status,blocker,revision,created_by,updated_by,created_at,updated_at`;}
    await tx.$executeRaw`INSERT INTO public.di_meeting_history(entity,entity_id,revision,actor,snapshot) VALUES('action',${newId},${rows[0].revision},${actor},${JSON.stringify(rows[0])}::jsonb)`;return rows[0];
   });return reply(row,id?200:201);
  }
  throw new MeetingError('Invalid entity');
 }catch(e){if(e instanceof MeetingError)return reply({error:e.message},e.status);if(e instanceof ProjectError)return reply({error:e.message},400);console.error('[meeting] database operation failed',e instanceof Error?e.name:'Error');return reply({error:'Meeting operation failed'},500);}
}
