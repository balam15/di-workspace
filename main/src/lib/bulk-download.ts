// Browser-only classic ZIP writer, STORE method (no compression or external dependencies).
// Input is bounded before any network request by the document selection UI.
import {MAX_BULK_FILES, MAX_BULK_DOWNLOAD} from "./workspace.ts";
const crcTable = Uint32Array.from({length:256},(_,i)=>{let c=i;for(let k=0;k<8;k++)c=(c&1)?0xedb88320^(c>>>1):c>>>1;return c>>>0;});
export function crc32(bytes:Uint8Array){let c=0xffffffff;for(const b of bytes)c=crcTable[(c^b)&255]^(c>>>8);return (c^0xffffffff)>>>0;}
export function zipFilename(name:string,used:Set<string>){
 let safe=name.normalize("NFC").replace(/[\u0000-\u001f\u007f/\\:*?"<>|]/g,"_").replace(/[. ]+$/g,"").trim();
 if(!safe||safe==="."||safe==="..")safe="file";
 if(/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(safe))safe="_"+safe;
 const dot=safe.lastIndexOf("."),stem=dot>0?safe.slice(0,dot):safe,ext=dot>0?safe.slice(dot):"";
 let result=safe,i=2;while(used.has(result.toLowerCase()))result=`${stem} (${i++})${ext}`;
 used.add(result.toLowerCase());return result;
}
function header(n:number){const buf=new ArrayBuffer(n);return {buf,v:new DataView(buf),bytes:new Uint8Array(buf)};}
export function makeZip(entries:readonly {name:string;data:ArrayBuffer}[]):Blob{
 if(!entries.length||entries.length>MAX_BULK_FILES)throw Error(`Select 1–${MAX_BULK_FILES} files.`);
 if(entries.reduce((n,e)=>n+e.data.byteLength,0)>MAX_BULK_DOWNLOAD)throw Error("Selected files exceed 100 MiB.");
 const used=new Set<string>(),locals:ArrayBuffer[]=[],directory:ArrayBuffer[]=[];let offset=0,centralSize=0;
 for(const entry of entries){
  const name=new TextEncoder().encode(zipFilename(entry.name,used)),size=entry.data.byteLength,crc=crc32(new Uint8Array(entry.data));
  if(name.length>65535)throw Error("File name is too long.");
  const l=header(30+name.length);l.v.setUint32(0,0x04034b50,true);l.v.setUint16(4,20,true);l.v.setUint16(6,0x800,true);l.v.setUint16(12,0x21,true);l.v.setUint32(14,crc,true);l.v.setUint32(18,size,true);l.v.setUint32(22,size,true);l.v.setUint16(26,name.length,true);l.bytes.set(name,30);
  const c=header(46+name.length);c.v.setUint32(0,0x02014b50,true);c.v.setUint16(4,20,true);c.v.setUint16(6,20,true);c.v.setUint16(8,0x800,true);c.v.setUint16(14,0x21,true);c.v.setUint32(16,crc,true);c.v.setUint32(20,size,true);c.v.setUint32(24,size,true);c.v.setUint16(28,name.length,true);c.v.setUint32(42,offset,true);c.bytes.set(name,46);
  locals.push(l.buf,entry.data);directory.push(c.buf);offset+=l.buf.byteLength+size;centralSize+=c.buf.byteLength;
 }
 const end=header(22);end.v.setUint32(0,0x06054b50,true);end.v.setUint16(8,entries.length,true);end.v.setUint16(10,entries.length,true);end.v.setUint32(12,centralSize,true);end.v.setUint32(16,offset,true);
 return new Blob([...locals,...directory,end.buf],{type:"application/zip"});
}
