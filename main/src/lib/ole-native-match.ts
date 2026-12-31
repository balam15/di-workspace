import {digest,type OleBinding} from './ole-pilot.ts';
import {zipParts} from './embedded-attachments.ts';
export function exactOleMatch(source:Uint8Array,bindings:OleBinding[],guid:string,hashes:string[]):OleBinding|undefined {
 if(!['Word.Document.12','Package'].includes(guid)||!hashes.length||hashes.length>4||hashes.some(h=>!(/^[a-f0-9]{64}$/).test(h)))return;
 const parts=zipParts(source),wanted=new Set(hashes);
 // Match original payload OR its complete original OLE wrapper. Never use size, order, filename or image.
 const matches=bindings.filter(b=>{const raw=parts.get(b.attachment.path);return wanted.has(digest(b.attachment.bytes))||(raw&&wanted.has(digest(raw())));});
 if(matches.length!==1)return;
 const b=matches[0];if((guid==='Word.Document.12'&&b.attachment.kind!=='docx')||(guid==='Package'&&b.attachment.kind!=='msg'))return;
 return b;
}
