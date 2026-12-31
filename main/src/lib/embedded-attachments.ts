import {inflateRawSync} from 'node:zlib';
import {crc32} from './bulk-download.ts';
import {exportFilename} from './export-filename.ts';

const MAX=25*1024*1024, MAX_TOTAL=40*1024*1024, MAX_PARTS=100;
const CFB=Buffer.from('d0cf11e0a1b11ae1','hex');
const END=0xfffffffe, FREE=0xffffffff;
export class EmbeddedError extends Error{readonly status:number;constructor(message:string,status=422){super(message);this.status=status;}}
const invalid=()=>new EmbeddedError('Unsupported or damaged embedded attachment container.');
export function zipParts(input:Uint8Array){
 const b=Buffer.from(input.buffer,input.byteOffset,input.byteLength);if(b.length<22||b.length>MAX)throw invalid();
 let end=b.length-22;for(;end>=Math.max(0,b.length-65557);end--)if(b.readUInt32LE(end)===0x06054b50&&end+22+b.readUInt16LE(end+20)===b.length)break;
 if(end<Math.max(0,b.length-65557))throw invalid();
 const count=b.readUInt16LE(end+10),size=b.readUInt32LE(end+12),start=b.readUInt32LE(end+16);let pos=start,total=0;
 if(b.readUInt16LE(end+4)||b.readUInt16LE(end+6)||count!==b.readUInt16LE(end+8)||count>4000||start+size!==end)throw invalid();
 const parts=new Map<string,()=>Buffer>();
 for(let i=0;i<count;i++){
  if(pos+46>end||b.readUInt32LE(pos)!==0x02014b50)throw invalid();
  const flags=b.readUInt16LE(pos+8),method=b.readUInt16LE(pos+10),crc=b.readUInt32LE(pos+16),packed=b.readUInt32LE(pos+20),len=b.readUInt32LE(pos+24),nl=b.readUInt16LE(pos+28),el=b.readUInt16LE(pos+30),cl=b.readUInt16LE(pos+32),offset=b.readUInt32LE(pos+42);
  if(flags&1||![0,8].includes(method)||pos+46+nl+el+cl>end||offset+30>start||b.readUInt32LE(offset)!==0x04034b50||b.readUInt16LE(offset+6)!==flags||b.readUInt16LE(offset+8)!==method)throw invalid();
  const name=b.toString('utf8',pos+46,pos+46+nl),ln=b.readUInt16LE(offset+26),le=b.readUInt16LE(offset+28),data=offset+30+ln+le;
  if(!name||name.startsWith('/')||name.includes('\\')||name.includes('\0')||name.split('/').some(x=>x==='..'||x==='.')||parts.has(name)||data+packed>start||b.toString('utf8',offset+30,offset+30+ln)!==name||len>MAX_TOTAL)throw invalid();
  total+=len;if(total>MAX_TOTAL)throw new EmbeddedError('Document expands beyond the attachment safety limit.',413);
  parts.set(name,()=>{const raw=b.subarray(data,data+packed);const out=method===0?raw:inflateRawSync(raw,{maxOutputLength:Math.max(1,len)});if(out.length!==len||crc32(out)!==crc)throw invalid();return out;});pos+=46+nl+el+cl;
 }
 if(pos!==end)throw invalid();return parts;
}
// Compound File Binary (OLE): bounded FAT/DIFAT, mini streams, root-level directory only.
function compound(b:Buffer){
 if(b.length<512||!b.subarray(0,8).equals(CFB)||b.readUInt16LE(28)!==0xfffe)throw invalid();
 const major=b.readUInt16LE(26),shift=b.readUInt16LE(30),miniShift=b.readUInt16LE(32);
 if(!((major===3&&shift===9)||(major===4&&shift===12))||miniShift!==6)throw invalid();
 const sector=2**shift,limit=Math.floor(b.length/sector)-1,cut=b.readUInt32LE(56);if(limit<1||cut!==4096||b.length%sector)throw invalid();
 const sec=(id:number)=>{if(id>=limit)throw invalid();return b.subarray((id+1)*sector,(id+2)*sector);};
 const fatCount=b.readUInt32LE(44),difCount=b.readUInt32LE(72),fatIds:number[]=[];if(fatCount>limit||difCount>limit)throw invalid();
 for(let i=0;i<109;i++){const x=b.readUInt32LE(76+i*4);if(x!==FREE)fatIds.push(x);}
 let dif=b.readUInt32LE(68);const seenDif=new Set<number>();for(let i=0;i<difCount;i++){if(seenDif.has(dif))throw invalid();seenDif.add(dif);const d=sec(dif);for(let j=0;j<sector-4;j+=4){const x=d.readUInt32LE(j);if(x!==FREE)fatIds.push(x);}dif=d.readUInt32LE(sector-4);}
 if(fatIds.length!==fatCount||new Set(fatIds).size!==fatCount)throw invalid();const fat=Buffer.concat(fatIds.map(sec));
 function chain(start:number,table:Buffer,read:(id:number)=>Buffer,max:number){const seen=new Set<number>(),out:Buffer[]=[];let id=start,total=0;while(id!==END){if(id>=table.length/4||seen.has(id))throw invalid();seen.add(id);const chunk=read(id);total+=chunk.length;if(total>max)throw invalid();out.push(chunk);id=table.readUInt32LE(id*4);}return Buffer.concat(out,total);}
 const regular=(id:number,max=MAX)=>chain(id,fat,sec,max);
 const dir=regular(b.readUInt32LE(48));if(dir.length<128||dir[66]!==5)throw invalid();
 const entries=Array.from({length:dir.length/128},(_,i)=>{const o=i*128,n=dir.readUInt16LE(o+64),type=dir[o+66];if(type===0)return {name:'',type,left:FREE,right:FREE,child:FREE,start:END,size:0};if(n<2||n>64||n%2)throw invalid();const sz=dir.readBigUInt64LE(o+120);if(sz>BigInt(MAX))throw invalid();return {name:dir.toString('utf16le',o,o+n-2),type,left:dir.readUInt32LE(o+68),right:dir.readUInt32LE(o+72),child:dir.readUInt32LE(o+76),start:dir.readUInt32LE(o+116),size:Number(sz)};});
 const root=entries[0];const children=new Map<string,typeof root>(),visited=new Set<number>(),pending=[root.child];while(pending.length){const i=pending.pop()!;if(i===FREE)continue;if(i>=entries.length||visited.has(i))throw invalid();visited.add(i);const e=entries[i];if(!e.name||children.has(e.name.toLowerCase()))throw invalid();children.set(e.name.toLowerCase(),e);pending.push(e.left,e.right);}
 let miniFat:Buffer|undefined,miniRoot:Buffer|undefined;
 function stream(name:string){const e=children.get(name.toLowerCase());if(!e||e.type!==2)return undefined;if(!e.size)return Buffer.alloc(0);let data:Buffer;if(e.size>=cut)data=regular(e.start,Math.ceil(e.size/sector)*sector);else{miniFat??=regular(b.readUInt32LE(60),b.readUInt32LE(64)*sector);miniRoot??=regular(root.start,Math.ceil(root.size/sector)*sector).subarray(0,root.size);const read=(id:number)=>{if((id+1)*64>miniRoot!.length)throw invalid();return miniRoot!.subarray(id*64,(id+1)*64);};data=chain(e.start,miniFat,read,Math.ceil(e.size/64)*64);}if(data.length<e.size)throw invalid();return data.subarray(0,e.size);}
 return {has:(name:string)=>children.has(name.toLowerCase()),stream};
}
function oleNative(b:Buffer){
 // Packager Ole10Native: length, flags, two NUL-terminated strings,
 // two WORD fields, DWORD temp-path length, path, DWORD payload length, payload.
 if(b.length<18||b.readUInt32LE(0)>b.length-4||b.readUInt16LE(4)!==2)throw invalid();
 const end=4+b.readUInt32LE(0);let p=6;
 const str=()=>{const stop=b.indexOf(0,p);if(stop<0||stop>=end||stop-p>4096)throw invalid();const value=b.toString('latin1',p,stop);p=stop+1;return value;};
 const label=str(),source=str();if(p+8>end)throw invalid();p+=4;
 const pathLength=b.readUInt32LE(p);p+=4;
 if(pathLength<1||pathLength>4096||p+pathLength+4>end||b[p+pathLength-1]!==0)throw invalid();
 p+=pathLength;const size=b.readUInt32LE(p);p+=4;
 if(!size||size>MAX||p+size>end)throw invalid();
 return {name:label||source.split(/[\\/]/).pop()||'',bytes:b.subarray(p,p+size)};
}
function fileKind(b:Buffer,name:string){
 if(b.subarray(0,4).equals(Buffer.from([0x50,0x4b,3,4]))){try{const z=zipParts(b);if(z.has('[Content_Types].xml')){const macro=[...z.keys()].some(n=>/\/vbaProject\.bin$/i.test(n));if(z.has('word/document.xml'))return macro?'docm':'docx';if(z.has('xl/workbook.xml'))return macro?'xlsm':'xlsx';if(z.has('ppt/presentation.xml'))return macro?'pptm':'pptx';}}catch{} }
 if(b.subarray(0,8).equals(CFB)){try{const c=compound(b);if(c.has('__properties_version1.0'))return 'msg';if(c.has('WordDocument'))return 'doc';if(c.has('Workbook')||c.has('Book'))return 'xls';if(c.has('PowerPoint Document'))return 'ppt';}catch{} }
 if(b.subarray(0,5).toString()==='%PDF-')return 'pdf';if(/\.eml$/i.test(name)&&/^(?:[\w-]+:)/.test(b.subarray(0,256).toString()))return 'eml';return 'bin';
}
function safeName(name:string,kind:string){const leaf=name.split(/[\\/]/).pop()||'Attachment';const stem=leaf.replace(/\.[^.]+$/,'');return exportFilename(stem,kind==='bin'?'bin':kind);}
export type EmbeddedAttachment={path:string;id:number;name:string;kind:string;size:number;preview:'pdf'|'email'|null;wrapped:boolean;bytes:Buffer};
export function embeddedAttachments(doc:Uint8Array):EmbeddedAttachment[]{
 const z=zipParts(doc);if(!z.has('[Content_Types].xml')||!z.has('word/document.xml'))throw invalid();const entries=[...z.entries()].filter(([n])=>/^word\/embeddings\/[^/]+$/i.test(n));if(entries.length>MAX_PARTS)throw new EmbeddedError('Too many embedded attachments.',413);
 return entries.map(([path,read],id)=>{let bytes=read(),name=path.split('/').pop()!,wrapped=false;if(bytes.subarray(0,8).equals(CFB)){try{const c=compound(bytes);const native=c.stream('\u0001Ole10Native'),pack=c.stream('Package');if(native){const n=oleNative(native);bytes=n.bytes;name=n.name||name;wrapped=true;}else if(pack?.length){bytes=pack;wrapped=true;}}catch{/* retain unknown container for metadata only */}}
 const kind=fileKind(bytes,name);return {path,id,name:safeName(name,kind),kind,size:bytes.length,preview:['docx','xlsx','pptx','pdf'].includes(kind)&&bytes.length<=10*1024*1024?'pdf':kind==='msg'||kind==='eml'?'email':null,wrapped,bytes};});
}
export function emailPreview(a:EmbeddedAttachment){
 if(a.kind==='eml'){const raw=a.bytes.subarray(0,256*1024).toString('utf8');return {subject:'',from:'',to:'',cc:'',sent:'',body:raw,note:'Raw EML text; MIME/HTML content is not rendered.'};}
 if(a.kind!=='msg')throw invalid();const c=compound(a.bytes);const field=(id:string)=>{const u=c.stream('__substg1.0_'+id+'001f');if(u)return u.subarray(0,256*1024).toString('utf16le').replace(/\0+$/,'');const t=c.stream('__substg1.0_'+id+'001e');return t?.subarray(0,256*1024).toString('latin1').replace(/\0+$/,'')||'';};let sent='';const props=c.stream('__properties_version1.0');if(props){for(let i=32;i+16<=props.length;i+=16){if(props.readUInt32LE(i)!==0x00390040)continue;const ticks=props.readBigUInt64LE(i+8);const ms=Number(ticks/10000n-11644473600000n);if(Number.isFinite(ms)&&ms>=0&&ms<253402300800000)sent=new Date(ms).toISOString();break;}}return {subject:field('0037'),from:field('0c1a')||field('0c1f'),to:field('0e04'),cc:field('0e03'),sent,body:field('1000'),note:'Plain-text email preview. HTML, RTF and nested email attachments are not rendered.'};
}
