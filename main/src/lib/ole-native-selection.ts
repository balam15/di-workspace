// SDK bridge intentionally uses a bounded, read-only selection snapshot.
export type NativeSelection={guid:'Word.Document.12'|'Package';hashes:string[]};
export function supportedGuid(value:unknown):value is NativeSelection['guid']{return value==='Word.Document.12'||value==='Package';}
function bytes(value:unknown):Uint8Array|undefined{
 let b:Uint8Array;
 if(ArrayBuffer.isView(value)){if(value.byteLength>10*1024*1024)return;b=new Uint8Array(value.buffer,value.byteOffset,value.byteLength);}
 else if(Object.prototype.toString.call(value)==='[object ArrayBuffer]'){const a=value as ArrayBuffer;if(a.byteLength>10*1024*1024)return;b=new Uint8Array(a);}
 else return;
 // Only original-format candidate bytes; internal DOCY payloads and empty arrays are not identity evidence.
 if(b.length<8)return;
 if((b[0]===0x50&&b[1]===0x4b&&b[2]===3&&b[3]===4)||[0xd0,0xcf,0x11,0xe0,0xa1,0xb1,0x1a,0xe1].every((v,i)=>b[i]===v))return b.slice();
}
export async function originalPayloadHashes(values:unknown[],hash:(bytes:Uint8Array)=>Promise<string>){const hashes=new Set<string>();const candidates=values.slice(0,4).map(bytes);for(const b of candidates){if(b)hashes.add(await hash(b));}return [...hashes];}

export type SavedChoice={scope:string;candidates:{marker:string;name:string;subject:string;from:string;sent:string}[]};
export function savedChoice(v:unknown):SavedChoice|null{
 if(!v||typeof v!=='object')return null;
 const x=v as Record<string,unknown>;if(x.kind!=='choose')return null;
 if(typeof x.scope!=='string'||!Array.isArray(x.candidates)||!x.candidates.length||x.candidates.length>512)throw Error('Invalid embedded file list');
 const seen=new Set<string>();const candidates=x.candidates.map((v:unknown)=>{if(!v||typeof v!=='object')throw Error('Invalid embedded file');const x=v as Record<string,unknown>;if(typeof x.marker!=='string'||!/^DIWorkspace\.Ole\.X[a-f0-9]{20}$/.test(x.marker)||seen.has(x.marker)||typeof x.name!=='string')throw Error('Invalid embedded file');seen.add(x.marker);return {marker:x.marker,name:x.name,subject:typeof x.subject==='string'?x.subject:'',from:typeof x.from==='string'?x.from:'',sent:typeof x.sent==='string'?x.sent:''};});
 return {scope:x.scope,candidates};
}
