import {guard} from '@/lib/auth';
import {NextResponse} from 'next/server';
import {inventoryDocx,spreadsheet} from '@/lib/office-export';
import {renderOfficePreview,OfficePreviewError} from '@/lib/office-preview';
export const dynamic='force-dynamic';
export const runtime='nodejs';
const fail=(error:string,status=400)=>NextResponse.json({error},{status});
export async function POST(req:Request){const g=await guard();if(!g.ok)return g.res;
 try{const origin=req.headers.get('origin');if(req.headers.get('sec-fetch-site')==='cross-site'||(origin&&new URL(origin).host!==req.headers.get('host')))return fail('Invalid origin',403);
 if(Number(req.headers.get('content-length')||0)>4000000)return fail('Export too large',413);const reader=req.body?.getReader();if(!reader)return fail('Missing export data');let total=0;const chunks:Uint8Array[]=[];try{for(;;){const {done,value}=await reader.read();if(done)break;total+=value.length;if(total>4000000){await reader.cancel();return fail('Export too large',413);}chunks.push(value);}}finally{reader.releaseLock();}
 const v=JSON.parse(Buffer.concat(chunks).toString('utf8'));const {kind,format,headers,rows,scope}=v; if(!['server','license','ssl','proxy'].includes(kind)||!['xlsx','pdf'].includes(format)||!Array.isArray(headers)||headers.length<1||headers.length>(format==='pdf'?16:120)||!headers.every(h=>typeof h==='string'&&h.length<=160)||!Array.isArray(rows)||rows.length>5000||!rows.every(r=>Array.isArray(r)&&r.length===headers.length&&r.every(c=>typeof c==='string'&&c.length<=32767))||typeof scope!=='string'||scope.length>2000)return fail('Invalid export data');
 const title=({server:'Server Inventory',license:'License Inventory',ssl:'SSL Inventory',proxy:'Proxy Inventory'} as Record<string,string>)[kind];const bytes=format==='xlsx'?spreadsheet(headers,rows):await renderOfficePreview('docx',async()=>inventoryDocx(title,scope,headers,rows),req.signal);return new Response(bytes,{headers:{'Content-Type':format==='xlsx'?'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':'application/pdf','Content-Disposition':`attachment; filename="DI-Inventory-${kind}.${format}"`,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
 }catch(e){if(e instanceof OfficePreviewError)return fail(e.message,e.status);if(e instanceof SyntaxError)return fail('Invalid export data');console.error('Inventory export failed',e instanceof Error?e.name:'Unknown');return fail('Export failed. Check the application log.',500);}}
