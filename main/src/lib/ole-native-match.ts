import {digest,type OleBinding} from './ole-pilot.ts';
import {zipParts,emailPreview} from './embedded-attachments.ts';
export function exactOleMatch(source:Uint8Array,bindings:OleBinding[],guid:string,hashes:string[]):OleBinding|undefined {
 if(!['Word.Document.12','Package'].includes(guid)||!hashes.length||hashes.length>4||hashes.some(h=>!(/^[a-f0-9]{64}$/).test(h)))return;
 const parts=zipParts(source),wanted=new Set(hashes);
 // Match original payload OR its complete original OLE wrapper. Never use size, order, filename or image.
 const matches=bindings.filter(b=>{const raw=parts.get(b.attachment.path);return wanted.has(digest(b.attachment.bytes))||(raw&&wanted.has(digest(raw())));});
 if(matches.length!==1)return;
 const b=matches[0];if((guid==='Word.Document.12'&&b.attachment.kind!=='docx')||(guid==='Package'&&b.attachment.kind!=='msg'))return;
 return b;
}

// Explicit user selection only: never infer identity by index, size or filename.
export function nativeOleCandidates(bindings:OleBinding[],guid:string){
 const kind=guid==='Word.Document.12'?'docx':guid==='Package'?'msg':null;
 if(!kind)return [];
 return bindings.filter(b=>b.attachment.kind===kind).map(b=>{let subject='',from='',sent='';if(kind==='msg'){try{const mail=emailPreview(b.attachment);subject=mail.subject.slice(0,512);from=mail.from.slice(0,256);sent=mail.sent;}catch{/* Filename remains available even if metadata cannot be parsed. */}}return {marker:b.marker,name:b.attachment.name,subject,from,sent};});
}
