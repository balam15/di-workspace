import { NextResponse } from 'next/server';
import { guard } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { AdmissionError, issueEigenAdmission, parseAdmissionRequest, type AdmissionFile } from '@/lib/eigen-admission';
import {deriveAdmissionKey as deriveCheckKey, verifyAdmission} from '@/lib/eigen-admission-wire.mjs';
import {deriveAdmissionKey, signAdmission} from '@/lib/eigen-native-wire.mjs';
export const dynamic='force-dynamic';
export const runtime='nodejs';
const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'};
const fail=(error:string,status:number)=>NextResponse.json({error},{status,headers});
export async function POST(req:Request){
 // Only the existing DI Workspace origin may request a diagnostic admission ticket.
 if(req.headers.get('origin')!=='https://repo.maybank.co.id'||req.headers.get('sec-fetch-site')==='cross-site')return fail('Invalid origin',403);
 if(!/^application\/json(?:\s*;|$)/i.test(req.headers.get('content-type')||''))return fail('JSON required',415);
 const g=await guard('Editor');if(!g.ok)return g.res;
 if(g.user.source!=='ldap')return fail('Active LDAP account required',403);
 try{
  // Bound input even for chunked bodies, rather than trusting Content-Length.
  const reader=req.body?.getReader();if(!reader)return fail('Invalid document request',400);
  let total=0;const chunks:Uint8Array[]=[];
  try{while(true){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>4096){await reader.cancel();return fail('Request too large',413);}chunks.push(value);}}finally{reader.releaseLock();}
  let body:unknown;try{body=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{return fail('Invalid JSON',400);}
  const input=parseAdmissionRequest(body);
  // The current stored version and project ACL must come from the database, never the browser.
  const rows=await prisma.$queryRaw<AdmissionFile[]>`SELECT f.id,f.project,f.name,f.kind,f.version,v.size,p.members FROM public.workspace_files f JOIN public.workspace_projects p ON p.name=f.project JOIN public.workspace_versions v ON v.id=f.id AND v.version=f.version WHERE f.id=${input.id} AND f.project=${input.project} AND f.kind='file'`;
  const proof=issueEigenAdmission(g.user,input,rows[0],process.env.APP_SECRET||'');
  const secret=process.env.APP_SECRET||'';
  const facts=verifyAdmission(proof.ticket,deriveCheckKey(secret));
  const native=signAdmission({...facts,username:g.user.username},deriveAdmissionKey(secret));
  return NextResponse.json({status:'native-check-approved',purpose:'native-session-check',...native},{headers});
 }catch(e){if(e instanceof AdmissionError)return fail(e.message,e.status);console.error('[eigen-native-check] request failed',e instanceof Error?e.name:'Unknown');return fail('Admission check unavailable',503);}
}
