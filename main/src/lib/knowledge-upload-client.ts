import {IMAGE_CHUNK_BYTES,IMAGE_UPLOAD_MAX,partCount,type Manifest} from "./knowledge-upload";
type Reply={token?:string;parts?:number[];error?:string};
type Send=(action:string,body:Record<string,unknown>,signal:AbortSignal)=>Promise<Response>;
const delay=(ms:number)=>new Promise<void>(resolve=>setTimeout(resolve,ms));
class UploadError extends Error{constructor(message:string,public retryable:boolean){super(message);}}
export async function uploadImage(data:Uint8Array,send:Send,progress:(s:string)=>void,wait=delay):Promise<string>{
 if(data.length<1||data.length>IMAGE_UPLOAD_MAX)throw Error("Image exceeds 2 MiB or is empty.");
 const digest=await crypto.subtle.digest("SHA-256",Uint8Array.from(data));
 const m:Manifest={size:data.length,sha256:Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,"0")).join("")};
 async function call(action:string,body:Record<string,unknown>,label:string):Promise<Reply>{
  for(let attempt=1;attempt<=3;attempt++){
   progress(label+(attempt>1?` · retry ${attempt-1}/2`:""));
   const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),action==="image-complete"?90000:30000);
   try{const r=await send(action,body,ctl.signal);const out=await r.json().catch(()=>null) as Reply|null;
    if(!r.ok)throw new UploadError(out?.error||`HTTP ${r.status}`,[408,425,429,500,502,503,504].includes(r.status));
    if(!out||typeof out!=="object")throw new UploadError("Invalid upload response",true);
    return out;
   }catch(e){const error=e instanceof UploadError?e:new UploadError(ctl.signal.aborted?"Request timed out":(e as Error).message||"Connection failed",true);if(!error.retryable||attempt===3)throw Error(`${label}: ${error.message}`);}
   finally{clearTimeout(timer);}
   await wait(500*2**(attempt-1));
  }
  throw Error("Upload failed.");
 }
 const token=(r:Reply)=>typeof r.token==="string"&&/^[a-f0-9-]{36}$/i.test(r.token)?r.token:undefined;
 const status=await call("image-status",m,"Checking uploaded parts");const prior=token(status);if(prior)return prior;
 if(!Array.isArray(status.parts)||status.parts.some(i=>!Number.isInteger(i)||i<0||i>=partCount(m)))throw Error("Invalid upload status.");
 const done=new Set(status.parts);
 for(let i=0;i<partCount(m);i++){
  if(done.has(i))continue;
  const bytes=data.subarray(i*IMAGE_CHUNK_BYTES,(i+1)*IMAGE_CHUNK_BYTES);let binary="";for(const b of bytes)binary+=String.fromCharCode(b);
  const r=await call("image-part",{...m,part:i,data:btoa(binary)},`Part ${i+1}/${partCount(m)}`);const completed=token(r);if(completed)return completed;
 }
 const result=await call("image-complete",m,"Verifying and saving to S3");const completed=token(result);if(!completed)throw Error("Missing upload receipt.");return completed;
}
