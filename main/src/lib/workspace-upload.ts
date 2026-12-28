import {MAX_UPLOAD_FILE,validName,validProject} from "./workspace.ts";

export class UploadBodyError extends Error {
 readonly status:number;
 constructor(message:string,status:number=400){super(message);this.status=status;}
}
export type UploadMeta={project:string;parent:string;name:string;size:number};
export function uploadHeaders(project:string,parent:string,file:{name:string;size:number}):Record<string,string>{
 return {"Content-Type":"application/octet-stream","X-Workspace-Upload":"1","X-Workspace-Project":encodeURIComponent(project),"X-Workspace-Parent":encodeURIComponent(parent||"-"),"X-Workspace-Name":encodeURIComponent(file.name),"X-Workspace-Size":String(file.size)};
}
export function uploadMeta(headers:Headers):UploadMeta {
 function decode(name:string){const value=headers.get(name);if(value===null||value.length>2048)throw new UploadBodyError("Missing or invalid upload metadata.");try{return decodeURIComponent(value);}catch{throw new UploadBodyError("Invalid upload metadata encoding.");}}
 if(headers.get("x-workspace-upload")!=="1"||headers.get("content-type")?.split(";")[0].trim().toLowerCase()!=="application/octet-stream")throw new UploadBodyError("Unsupported upload transport.",415);
 const project=decode("x-workspace-project"),parentHeader=decode("x-workspace-parent"),parent=parentHeader==="-"?"":parentHeader,name=decode("x-workspace-name"),rawSize=headers.get("x-workspace-size")||"";
 if(!validProject(project)||!validName(name)||parent.length>180||/[\u0000-\u001f\u007f]/.test(parent)||!/^\d{1,10}$/.test(rawSize))throw new UploadBodyError("Invalid project, folder, file name or size.");
 const size=Number(rawSize);if(size>MAX_UPLOAD_FILE)throw new UploadBodyError("Maximum upload is 25 MiB per file.",413);
 const length=headers.get("content-length");if(length!==null&&(!/^\d+$/.test(length)||Number(length)!==size))throw new UploadBodyError("Content length differs from selected file size.");
 return {project,parent,name,size};
}
// Read exactly the declared size, with a hard upper bound even for chunked requests.
// No multipart parser or Office conversion is involved in an original file upload.
export async function readUploadBody(req:Request,meta:UploadMeta):Promise<ArrayBuffer>{
 if(!Number.isSafeInteger(meta.size)||meta.size<0||meta.size>MAX_UPLOAD_FILE)throw new UploadBodyError("Maximum upload is 25 MiB per file.",413);
 const out=new ArrayBuffer(meta.size),target=new Uint8Array(out);let offset=0;
 if(!req.body){if(meta.size===0)return out;throw new UploadBodyError("Upload body is missing.");}
 const reader=req.body.getReader();
 try{while(true){const {done,value}=await reader.read();if(done)break;if(value.byteLength>target.length-offset){void reader.cancel().catch(()=>{});throw new UploadBodyError("Upload exceeds declared file size.",413);}target.set(value,offset);offset+=value.byteLength;}}
 catch(e){if(e instanceof UploadBodyError)throw e;throw new UploadBodyError("Upload interrupted before all file bytes were received. Refresh before retrying.");}
 finally{reader.releaseLock();}
 if(offset!==meta.size)throw new UploadBodyError("Incomplete upload. Received bytes differ from selected file size.");
 return out;
}
