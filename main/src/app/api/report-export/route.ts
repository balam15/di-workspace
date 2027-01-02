import {guard} from '@/lib/auth';
import {NextResponse} from 'next/server';
import {validateSnapshot,reportDocx,reportXlsx,reportPptx} from '@/lib/report-office';
export const dynamic='force-dynamic';export const runtime='nodejs';
const MAX=8*1024*1024;
const fail=(error:string,status=400)=>NextResponse.json({error},{status});
const formats={docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',pptx:'application/vnd.openxmlformats-officedocument.presentationml.presentation'} as const;
export async function POST(req:Request){const g=await guard();if(!g.ok)return g.res;try{
 const origin=req.headers.get('origin');if(req.headers.get('sec-fetch-site')==='cross-site'||(origin&&new URL(origin).host!==req.headers.get('host')))return fail('Invalid origin',403);
 if(Number(req.headers.get('content-length')||0)>MAX)return fail('Report is too large; narrow the selected scope.',413);const reader=req.body?.getReader();if(!reader)return fail('Missing report snapshot');const chunks:Uint8Array[]=[];let total=0;try{for(;;){const {done,value}=await reader.read();if(done)break;total+=value.length;if(total>MAX){await reader.cancel();return fail('Report is too large; narrow the selected scope.',413);}chunks.push(value);}}finally{reader.releaseLock();}
 const v=JSON.parse(Buffer.concat(chunks).toString('utf8'));const format=v.format as keyof typeof formats;if(!Object.hasOwn(formats,format))return fail('Invalid report format');let snapshot;try{snapshot=validateSnapshot(v.snapshot);}catch(e){return fail((e as Error).message);}
 const result=format==='docx'?reportDocx(snapshot):format==='xlsx'?reportXlsx(snapshot):await reportPptx(snapshot);
 return new Response(result,{headers:{'Content-Type':formats[format],'Content-Disposition':`attachment; filename="DI-Workspace-Infrastructure-Inventory-Report-${snapshot.date}.${format}"`,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
 }catch(e){if(e instanceof SyntaxError)return fail('Invalid report data');console.error('Report export failed',e instanceof Error?e.name:'Unknown');return fail('Report export failed. Narrow the report scope or check the application log.',500);}}
