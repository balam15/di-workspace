import {uploadHeaders} from "./workspace-upload.ts";
export function sendWorkspaceFile(endpoint:string,project:string,parent:string,file:File,signal:AbortSignal,onProgress:(percent:number)=>void):Promise<void>{
 return new Promise((resolve,reject)=>{
  if(signal.aborted){reject(Error("Upload cancelled."));return;}
  const xhr=new XMLHttpRequest();let settled=false;
  const finish=(message?:string)=>{if(settled)return;settled=true;signal.removeEventListener("abort",cancel);if(message)reject(Error(message));else resolve();};
  const cancel=()=>{xhr.abort();finish("Upload cancelled. Refresh before retrying.");};
  xhr.open("POST",endpoint);xhr.timeout=120000;
  for(const [key,value] of Object.entries(uploadHeaders(project,parent,file)))xhr.setRequestHeader(key,value);
  xhr.upload.onprogress=e=>{if(e.lengthComputable&&e.total>0)onProgress(Math.min(100,Math.floor(e.loaded/e.total*100)));};
  xhr.onload=()=>{let data:{ok?:boolean;error?:string}|null=null;try{data=JSON.parse(xhr.responseText);}catch{}const requestId=xhr.getResponseHeader("X-Request-ID");const suffix=requestId?` (request ${requestId})`:"";
   if(xhr.status>=200&&xhr.status<300&&data?.ok===true){finish();return;}
   if(xhr.status===413){finish((data?.error||"HTTP 413: request exceeds proxy/server upload limit.")+suffix);return;}
   finish((data?.error||`HTTP ${xhr.status}: upload not confirmed. Refresh before retrying.`)+suffix);
  };
  xhr.onerror=()=>finish("Network connection interrupted; no HTTP response received. Refresh the folder before retrying; check Nginx/F5 logs if repeated.");
  xhr.ontimeout=()=>finish("Upload response timed out (120 seconds). Refresh the folder before retrying.");
  xhr.onabort=()=>finish("Upload cancelled. Refresh before retrying.");
  signal.addEventListener("abort",cancel,{once:true});
  try{xhr.send(file);}catch{finish("Unable to send the file. Refresh the folder before retrying.");}
 });
}
