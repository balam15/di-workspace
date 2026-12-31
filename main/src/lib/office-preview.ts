import { createHmac, randomBytes } from "node:crypto";
import { request } from "node:http";
import { checkOfficeZip, MAX_EDITOR_FILE } from "./editor-archive.ts";

const RENDERER="http://10.89.0.250:3000/forms/libreoffice/convert";
export class OfficePreviewError extends Error {
 readonly status:number;
 constructor(message:string,status:number){super(message);this.status=status;}
}
export function officePreviewKind(name:string):"docx"|"pptx"|null {
 return /\.docx$/i.test(name)?"docx":/\.pptx$/i.test(name)?"pptx":null;
}
export function previewPassword(secret:string){return createHmac("sha256",secret).update("di-office-renderer-v1").digest("hex");}

type RendererOptions={body:FormData;headers:{Authorization:string};cache:"no-store";redirect:"error";signal:AbortSignal};
type RendererTransport=(url:string,options:RendererOptions)=>Promise<Response>;
// Deliberately use Node HTTP, not Next.js's patched fetch, for the private service.
// Only the fixed endpoint above is passed by the production caller. No redirects.
export async function postOfficeMultipart(url:string,opts:RendererOptions):Promise<Response>{
 const file=opts.body.get("files");
 if(!file||typeof file==="string"||!/^document\.(docx|pptx|xlsx)$/.test(file.name)||file.size>MAX_EDITOR_FILE)throw new OfficePreviewError("Invalid Office input.",422);
 const boundary="di-office-"+randomBytes(24).toString("hex");
 const data=Buffer.from(await file.arrayBuffer());
 const head=Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="files"; filename="${file.name}"\r\nContent-Type: application/octet-stream\r\n\r\n`);
 const tail=Buffer.from(`\r\n--${boundary}--\r\n`);
 return new Promise<Response>((resolve,reject)=>{
  let settled=false;
  let timer:ReturnType<typeof setTimeout>|undefined;
  let req:ReturnType<typeof request>|undefined;
  const cleanup=()=>{if(timer)clearTimeout(timer);opts.signal.removeEventListener("abort",abort);};
  const fail=(e:unknown)=>{if(settled)return;settled=true;cleanup();req?.destroy();reject(e);};
  const abort=()=>fail(new OfficePreviewError("Preview cancelled.",499));
  if(opts.signal.aborted){abort();return;}
  opts.signal.addEventListener("abort",abort,{once:true});
  timer=setTimeout(()=>fail(new OfficePreviewError("Office renderer timed out.",503)),45000);
  try{
   req=request(url,{method:"POST",agent:false,headers:{Authorization:opts.headers.Authorization,"Content-Type":`multipart/form-data; boundary=${boundary}`,"Content-Length":head.length+data.length+tail.length}},res=>{
    const status=res.statusCode||502;
    res.on("error",fail);
    res.on("aborted",()=>fail(new Error("Renderer response aborted")));
    if(status<200||status>=300){
     settled=true;cleanup();resolve(new Response(null,{status:status>=200&&status<=599?status:502}));res.destroy();return;
    }
    const type=res.headers["content-type"]||"";
    if(!/^application\/pdf(?:\s*;|$)/i.test(type)){fail(new OfficePreviewError("Renderer returned an invalid PDF.",502));res.destroy();return;}
    if(Number(res.headers["content-length"]||0)>MAX_EDITOR_FILE){fail(new OfficePreviewError("Rendered preview exceeds 10 MiB. Download original.",413));res.destroy();return;}
    const chunks:Buffer[]=[];let total=0;
    res.on("data",(chunk:Buffer)=>{if(settled)return;total+=chunk.length;if(total>MAX_EDITOR_FILE){fail(new OfficePreviewError("Rendered preview exceeds 10 MiB. Download original.",413));res.destroy();return;}chunks.push(chunk);});
    res.on("end",()=>{if(settled)return;try{const result=new Response(Uint8Array.from(Buffer.concat(chunks,total)),{status:200,headers:{"content-type":type,"content-length":String(total)}});settled=true;cleanup();resolve(result);}catch(e){fail(e);}});
   });
   req.on("error",fail);req.write(head);req.write(data);req.end(tail);
  }catch(e){fail(e);}
 });
}
function logFailure(stage:string,e:unknown){
 // Log only bounded diagnostic metadata; never document contents, URL, or credentials.
 const error=e instanceof Error?e.name:"Unknown";
 const code=(e as {code?:unknown;cause?:{code?:unknown}}|null)?.code??(e as {cause?:{code?:unknown}}|null)?.cause?.code;
 console.error("[office-preview]",JSON.stringify({stage,error,code:typeof code==="string"&&/^[A-Z0-9_]{1,80}$/.test(code)?code:undefined,status:e instanceof OfficePreviewError?e.status:undefined}));
}
let active=false;
// Only one in-flight conversion per Main App process, including S3 input read.
export async function renderOfficePreview(kind:"docx"|"pptx"|"xlsx",load:()=>Promise<Uint8Array>,signal:AbortSignal,fetcher:RendererTransport=postOfficeMultipart):Promise<Uint8Array<ArrayBuffer>>{
 if(active)throw new OfficePreviewError("Office preview is busy. Try again shortly.",429);
 const secret=process.env.APP_SECRET;
 if(!secret)throw new OfficePreviewError("Office preview is not configured.",503);
 active=true;let stage="s3-read";
 try{
  const bytes=await load();
  if(signal.aborted)throw new OfficePreviewError("Preview cancelled.",499);
  stage="zip-validation";
  try{checkOfficeZip(bytes,kind);}catch{throw new OfficePreviewError("Unsupported, damaged or oversized Office file. Download original to open locally.",422);}
  stage="multipart";
  const form=new FormData();
  form.set("files",new Blob([Uint8Array.from(bytes)],{type:"application/octet-stream"}),`document.${kind}`);
  stage="renderer-request";
  const r=await fetcher(RENDERER,{body:form,headers:{Authorization:`Basic ${Buffer.from("workspace:"+previewPassword(secret)).toString("base64")}`},cache:"no-store",redirect:"error",signal});
  if(!r.ok){await r.body?.cancel();console.warn("[office-preview]",JSON.stringify({stage:"renderer-http",status:r.status}));throw new OfficePreviewError(r.status===503||r.status===429?"Office renderer is busy or unavailable. Try again shortly.":"Office rendering failed. Download original or contact the administrator.",r.status===400?422:503);}
  stage="pdf-response";
  if(!r.body||!/^application\/pdf(?:\s*;|$)/i.test(r.headers.get("content-type")||"")){await r.body?.cancel();throw new OfficePreviewError("Renderer returned an invalid PDF.",502);}
  if(Number(r.headers.get("content-length")||0)>MAX_EDITOR_FILE){await r.body.cancel();throw new OfficePreviewError("Rendered preview exceeds 10 MiB. Download original.",413);}
  const reader=r.body.getReader(),chunks:Uint8Array[]=[];let total=0;
  try{while(true){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>MAX_EDITOR_FILE)throw new OfficePreviewError("Rendered preview exceeds 10 MiB. Download original.",413);chunks.push(value);}}
  finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
  const pdf=new Uint8Array(total);let offset=0;for(const c of chunks){pdf.set(c,offset);offset+=c.byteLength;}
  if(new TextDecoder().decode(pdf.subarray(0,5))!=="%PDF-")throw new OfficePreviewError("Renderer returned an invalid PDF.",502);
  return pdf;
 }catch(e){logFailure(stage,e);if(e instanceof OfficePreviewError)throw e;throw new OfficePreviewError(stage==="s3-read"?"Unable to read original document from storage.":`Office preview failed at ${stage}. Contact the administrator.`,503);}
 finally{active=false;}
}
