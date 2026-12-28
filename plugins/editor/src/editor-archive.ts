export const MAX_EDITOR_FILE=10*1024*1024;
const MAX_UNPACKED=40*1024*1024;

// Bound classic ZIP central directory before decompression. ZIP64 and encrypted archives are unsupported.
export function checkOfficeZip(bytes:Uint8Array,kind:"xlsx"|"docx"|"pptx"){
 if(bytes.length<22||bytes.length>MAX_EDITOR_FILE)throw Error('Invalid Office size');
 const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);let end=bytes.length-22;
 for(;end>=Math.max(0,bytes.length-65557);end--)if(v.getUint32(end,true)===0x06054b50&&end+22+v.getUint16(end+20,true)===bytes.length)break;
 if(end<Math.max(0,bytes.length-65557))throw Error('Invalid Office archive');
 const count=v.getUint16(end+10,true), size=v.getUint32(end+12,true);let pos=v.getUint32(end+16,true),total=0;
 if(v.getUint16(end+4,true)||v.getUint16(end+6,true)||v.getUint16(end+8,true)!==count||count>2000||pos+size!==end)throw Error('Unsupported ZIP archive');
 const names=new Set<string>();const decoder=new TextDecoder('utf-8',{fatal:true});
 for(let i=0;i<count;i++){
  if(pos+46>end||v.getUint32(pos,true)!==0x02014b50)throw Error('Invalid ZIP directory');
  const flags=v.getUint16(pos+8,true),method=v.getUint16(pos+10,true),packed=v.getUint32(pos+20,true),unpacked=v.getUint32(pos+24,true),n=v.getUint16(pos+28,true),extra=v.getUint16(pos+30,true),comment=v.getUint16(pos+32,true),offset=v.getUint32(pos+42,true);
  if(flags&1||![0,8].includes(method)||pos+46+n+extra+comment>end||offset+30>end||v.getUint32(offset,true)!==0x04034b50||packed>end-offset||unpacked>MAX_UNPACKED)throw Error('Unsupported ZIP entry');
  const name=decoder.decode(bytes.subarray(pos+46,pos+46+n));
  const ln=v.getUint16(offset+26,true),le=v.getUint16(offset+28,true),localFlags=v.getUint16(offset+6,true);
  if(localFlags!==flags||v.getUint16(offset+8,true)!==method||offset+30+ln+le+packed>end||decoder.decode(bytes.subarray(offset+30,offset+30+ln))!==name)throw Error('Inconsistent ZIP entry');
  if(!(flags&8)&&(v.getUint32(offset+18,true)!==packed||v.getUint32(offset+22,true)!==unpacked))throw Error('Inconsistent ZIP size');
  if(!name||name.startsWith('/')||name.includes('\\')||name.includes('\0')||name.split('/').some(x=>x==='..'||x==='.')||names.has(name)||name==='__proto__'||name==='constructor')throw Error('Unsafe ZIP entry');
  names.add(name);total+=unpacked;if(total>MAX_UNPACKED)throw Error('Document is too large to preview safely');pos+=46+n+extra+comment;
 }
 const required=kind==='xlsx'?['xl/workbook.xml','xl/_rels/workbook.xml.rels']:kind==='docx'?['word/document.xml']:['ppt/presentation.xml'];
 if(pos!==end||!names.has('[Content_Types].xml')||required.some(n=>!names.has(n)))throw Error('Not a supported Office document');
 return names;
}
