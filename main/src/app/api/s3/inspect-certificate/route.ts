import { setInventoryAuditActor } from "@/lib/inventory-audit";
import { NextResponse } from "next/server";
import { guard } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { loadConfig } from "@/lib/config";
import { s3Get } from "@/lib/s3";
import { certificateInfo } from "@/lib/certificate-inventory";
export const dynamic = "force-dynamic";
// Re-read existing stored SSL only; never fetch a user-supplied URL or private key.
export async function POST(req:Request) {
  const g=await guard("Editor", "inventory"); if(!g.ok)return g.res;
  const body=await req.json().catch(()=>null);
  const id=body?.id;
  if(typeof id!=="string"||!/^[a-zA-Z0-9_-]{1,160}$/.test(id))return NextResponse.json({error:"Invalid record ID"},{status:400});
  const row=await prisma.ssl.findUnique({where:{id},select:{data:true}});
  const file=(row?.data as Record<string,unknown>|null)?.file_cert as {objectKey?:string;bucket?:string;status?:string}|undefined;
  const {s3}=await loadConfig();
  if(!s3.enabled||!s3.bucket||!file?.objectKey||file.status!=="Uploaded to S3"||file.bucket!==s3.bucket)return NextResponse.json({error:"Stored certificate is unavailable"},{status:404});
  const prefix=[s3.prefix||"di-inventory","ssl/cert",id].join("/")+"/";
  if(!file.objectKey.startsWith(prefix)||file.objectKey.slice(prefix.length).includes("/"))return NextResponse.json({error:"Invalid stored file reference"},{status:403});
  try {
    const info=await certificateInfo(await s3Get(s3,file.objectKey));
    const derived={certificateInfo:info,cn:info.cn,expiry:info.expiry,type:info.type};
    const endpoint=info.detectedEndpoint;
    const rows=await prisma.$transaction(async tx => { await setInventoryAuditActor(tx,g.user); return tx.$queryRaw<{data:unknown}[]>`
      UPDATE public.ssl_certs SET data=data || ${JSON.stringify(derived)}::jsonb ||
        CASE WHEN (COALESCE(btrim(data->>'dns'),'')='' OR data->>'dns'=data->'certificateInfo'->>'detectedEndpoint') THEN jsonb_build_object('dns',${endpoint}::text) ELSE '{}'::jsonb END,
        expiry=${info.expiry}, "updatedAt"=CURRENT_TIMESTAMP
      WHERE id=${id} AND data->'file_cert'->>'objectKey'=${file.objectKey} AND data->'file_cert'->>'bucket'=${s3.bucket} RETURNING data`; });
    if(rows.length!==1)return NextResponse.json({error:"Certificate changed during inspection. Retry."},{status:409});
    console.info(JSON.stringify({event:"ssl-inspect",actor:g.user.id,recordId:id,fingerprint:info.fingerprint256}));
    return NextResponse.json(rows[0].data);
  } catch(e) { return NextResponse.json({error:e instanceof Error ? e.message : "Certificate inspection failed"},{status:502}); }
}
