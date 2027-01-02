import {NextResponse} from 'next/server';
import {guard} from '@/lib/auth';
import {prisma} from '@/lib/prisma';
import {readEditorPolicy} from '@/lib/role-policy-server';
import {validateEditorPermissions,type PolicyRecord} from '@/lib/role-policy';
export const dynamic='force-dynamic';
const reply=(data:unknown,status=200)=>NextResponse.json(data,{status,headers:{'Cache-Control':'private, no-store'}});
export async function GET(){const g=await guard('Admin');if(!g.ok)return g.res;
 const policy=await readEditorPolicy();
 const history=await prisma.$queryRaw<unknown[]>`SELECT revision,actor,changed_at,before_permissions,after_permissions FROM public.di_role_policy_history ORDER BY revision DESC LIMIT 20`;
 return reply({policy,history});
}
export async function PUT(req:Request){const g=await guard('Admin');if(!g.ok)return g.res;
 const origin=req.headers.get('origin');try{if(req.headers.get('sec-fetch-site')==='cross-site'||(origin&&(new URL(origin).protocol!=='https:'||new URL(origin).host!==req.headers.get('host'))))return reply({error:'Invalid origin.'},403);}catch{return reply({error:'Invalid origin.'},403);}
 if(!/^application\/json(?:;|$)/i.test(req.headers.get('content-type')||''))return reply({error:'JSON required.'},415);
 let b:{permissions?:unknown;revision?:unknown};try{const reader=req.body?.getReader();if(!reader)return reply({error:'Missing body.'},400);const chunks:Uint8Array[]=[];let size=0;for(;;){const item=await reader.read();if(item.done)break;size+=item.value.length;if(size>4096){await reader.cancel();return reply({error:'Body too large.'},413);}chunks.push(item.value);}b=JSON.parse(Buffer.concat(chunks).toString('utf8'));if(!b||typeof b!=='object'||Array.isArray(b))throw Error();}catch{return reply({error:'Invalid JSON.'},400);}
 let permissions;try{permissions=validateEditorPermissions(b.permissions);}catch(e){return reply({error:(e as Error).message},400);}
 if(typeof b.revision!=='number'||!Number.isSafeInteger(b.revision)||b.revision<1)return reply({error:'Valid revision required.'},400);
 const result=await prisma.$transaction(async tx=>{
  const rows=await tx.$queryRaw<PolicyRecord[]>`SELECT permissions,revision,updated_by,updated_at FROM public.di_role_policy WHERE role='Editor' FOR UPDATE`;
  const before=rows[0];if(!before||before.revision!==b.revision)return null;
  const previous=validateEditorPermissions(before.permissions);
  if(JSON.stringify(previous)===JSON.stringify(permissions))return before;
  const after=(await tx.$queryRaw<PolicyRecord[]>`UPDATE public.di_role_policy SET permissions=${JSON.stringify(permissions)}::jsonb,revision=revision+1,updated_by=${g.user.username},updated_at=now() WHERE role='Editor' RETURNING permissions,revision,updated_by,updated_at`)[0];
  await tx.$executeRaw`INSERT INTO public.di_role_policy_history(revision,actor,before_permissions,after_permissions) VALUES(${after.revision},${g.user.username},${JSON.stringify(previous)}::jsonb,${JSON.stringify(permissions)}::jsonb)`;
  return after;
 });
 return result?reply({policy:result}):reply({error:'Role policy changed. Reload before saving.'},409);
}
