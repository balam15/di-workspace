// Shared transport limits. Permanent image bytes remain in S3.
export const IMAGE_CHUNK_BYTES=96*1024;
export const IMAGE_UPLOAD_MAX=2*1024*1024;
export const IMAGE_CHUNK_JSON_MAX=140*1024;
export type Manifest={size:number;sha256:string};
export function manifest(v:unknown):Manifest{
 if(!v||typeof v!=="object")throw Error("Invalid image manifest.");
 const {size,sha256}=v as Partial<Manifest>;
 if(typeof size!=="number"||!Number.isSafeInteger(size)||size<1||size>IMAGE_UPLOAD_MAX||typeof sha256!=="string"||!/^[a-f0-9]{64}$/.test(sha256))throw Error("Invalid image manifest.");
 return {size,sha256};
}
export function partCount(m:Manifest){return Math.ceil(m.size/IMAGE_CHUNK_BYTES);}
export function partLength(m:Manifest,i:number){if(!Number.isInteger(i)||i<0||i>=partCount(m))throw Error("Invalid image part number.");return Math.min(IMAGE_CHUNK_BYTES,m.size-i*IMAGE_CHUNK_BYTES);}
export function joinImageParts(m:Manifest,parts:{part_no:number;data:Uint8Array}[]){
 if(parts.length!==partCount(m))throw Error("Image upload incomplete. Retry Save.");
 const out=new Uint8Array(m.size);
 for(let i=0;i<parts.length;i++){const p=parts[i];if(p.part_no!==i||p.data.length!==partLength(m,i))throw Error("Image part mismatch. Retry Save.");out.set(p.data,i*IMAGE_CHUNK_BYTES);}
 return out;
}
