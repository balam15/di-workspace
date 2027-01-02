import { NextResponse } from 'next/server';
import { guard } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
export const dynamic='force-dynamic';
export async function GET(req:Request) {
  const g=await guard('Admin'); if(!g.ok)return g.res;
  const p=new URL(req.url).searchParams;
  const dataset=p.get('dataset')||'', record=(p.get('record')||'').slice(0,160), actor=(p.get('actor')||'').slice(0,160), before=p.get('before')||'';
  if(!['','servers','licenses','ssl_certs','proxies'].includes(dataset)|| (before && !/^\d{1,18}$/.test(before)))return NextResponse.json({error:'Invalid filter'},{status:400});
  const rows=await prisma.$queryRaw<unknown[]>`SELECT id::text,occurred_at,actor,actor_id,dataset,record_id,record_label,operation,before_values,after_values FROM public.di_inventory_audit
    WHERE (${dataset}='' OR dataset=${dataset}) AND (${record}='' OR record_id=${record} OR strpos(lower(record_label),lower(${record}))>0) AND (${actor}='' OR lower(actor)=lower(${actor}))
      AND (NULLIF(${before},'') IS NULL OR id < NULLIF(${before},'')::bigint) ORDER BY id DESC LIMIT 201`;
  return NextResponse.json({rows:rows.slice(0,200),more:rows.length>200},{headers:{'Cache-Control':'no-store'}});
}
