import {createHash,createHmac} from 'node:crypto';
import {embeddedAttachments,emailPreview,zipParts as readZip,type EmbeddedAttachment} from './embedded-attachments.ts';
import {zipParts as writeZip,escapeXml} from './office-export.ts';
import {checkOfficeZip} from './editor-archive.ts';
const MARKER=/^DIWorkspace\.Ole\.X[a-f0-9]{20}$/;
export const isOleMarker=(v:unknown):v is string=>typeof v==='string'&&MARKER.test(v);
const W='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const R='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const O='urn:schemas-microsoft-com:office:office';
const P='http://schemas.openxmlformats.org/package/2006/relationships';
const MAX=10*1024*1024;
export const digest=(b:Uint8Array)=>createHash('sha256').update(b).digest('hex');
function xmlText(b:Buffer){const s=new TextDecoder('utf-8',{fatal:true}).decode(b);if(/<!DOCTYPE|<!ENTITY|<!--|<!\[CDATA\[/i.test(s))throw Error('Unsupported XML constructs in pilot');return s;}
// Narrow parser for Word-generated OOXML. Unsupported namespaces/attributes are rejected, not guessed.
function attrs(tag:string){const out=new Map<string,string>();const source=tag.replace(/^<[^\s/>]+/,'').replace(/\/?\s*>$/,'');let rest=source;const re=/^\s+([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/;while(rest.trim()){const m=re.exec(rest);if(!m||out.has(m[1]))throw Error('Unsupported XML attributes');out.set(m[1],m[2]??m[3]);rest=rest.slice(m[0].length);}return out;}
function targetPath(v:string){if(!/^embeddings\/[A-Za-z0-9_.-]+$/.test(v)||v.split('/').some(p=>p==='.'||p==='..'))throw Error('Unsupported embedding target');return 'word/'+v;}
export type OleBinding={marker:string;relationship:string;attachment:EmbeddedAttachment};
function inspectOle(source:Uint8Array,namespace:string){
 checkOfficeZip(source,'docx');const entries=readZip(source);const docPart=entries.get('word/document.xml'),relPart=entries.get('word/_rels/document.xml.rels');if(!docPart||!relPart)throw Error('Document has no relationships');
 const xml=xmlText(docPart()),rels=xmlText(relPart());const root=/<w:document\b[^>]*>/.exec(xml)?.[0],relRoot=/<Relationships\b[^>]*>/.exec(rels)?.[0];if(!root||!relRoot)throw Error('Unsupported OOXML namespaces');
 const ra=attrs(root);if(ra.get('xmlns:w')!==W||ra.get('xmlns:r')!==R||ra.get('xmlns:o')!==O||attrs(relRoot).get('xmlns')!==P)throw Error('Unsupported OOXML namespaces');
 // No nested prefix redefinitions, alternate namespace aliases or external relationships in the mapping.
 if(/\bxmlns:(?:o|r|w)\s*=/.test(xml.slice(xml.indexOf(root)+root.length)))throw Error('Unsupported nested namespace');
 const relMap=new Map<string,string>();const seen=new Set<string>();
 for(const m of rels.matchAll(/<Relationship\b[^>]*\/>/g)){const a=attrs(m[0]),id=a.get('Id')||'';if([...a.keys()].some(k=>k==='xmlns'||k.startsWith('xmlns:')))throw Error('Unsupported nested relationship namespace');if(!id||seen.has(id))throw Error('Invalid relationship ID');seen.add(id);if(a.get('TargetMode')==='External')continue;if([R+'/oleObject',R+'/package'].includes(a.get('Type')||'')){relMap.set(id,targetPath(a.get('Target')||''));}}
 const attachments=new Map(embeddedAttachments(source).map(a=>[a.path,a]));const bindings:OleBinding[]=[];const used=new Set<string>();const markerSet=new Set<string>();
 const originalDigest=digest(source);
 const tagged=xml.replace(/<o:OLEObject\b[^>]*>/g,(tag:string)=>{
  const a=attrs(tag),prog=a.get('ProgID'),rel=a.get('r:id')||'';if(a.get('Type')!=='Embed'||a.get('DrawAspect')!=='Icon'||!['Word.Document.12','Package'].includes(prog||''))return tag;
  const path=relMap.get(rel),attachment=path?attachments.get(path):undefined;if(!attachment||!['docx','msg'].includes(attachment.kind))return tag;
  if(used.has(rel))throw Error('Repeated OLE relationship: pilot not safe for this document');used.add(rel);
  const marker='DIWorkspace.Ole.X'+createHmac('sha256',namespace).update(JSON.stringify([originalDigest,rel,path,digest(attachment.bytes)])).digest('hex').slice(0,20);
  if(markerSet.has(marker))throw Error('Duplicate OLE marker');markerSet.add(marker);bindings.push({marker,relationship:rel,attachment});
  return tag.replace(/(?<=\s)ProgID\s*=\s*(?:"[^"]*"|'[^']*')/,`ProgID="${marker}"`);
 });
 if(!bindings.length)throw Error('No supported embedded Word or MSG icons found');
 // Pre-existing marker text is never trusted. A source marker anywhere in document XML rejects the pilot.
 if(/DIWorkspace\.Ole\.X/i.test(xml))throw Error('Source already contains pilot markers');
 return {entries,tagged,bindings,originalDigest};
}
export function inspectOleBindings(source:Uint8Array,namespace:string){return inspectOle(source,namespace).bindings;}
export function prepareOlePilot(source:Uint8Array,namespace:string){
 const {entries,tagged,bindings,originalDigest}=inspectOle(source,namespace);
 const parts:Record<string,Uint8Array>=Object.create(null);for(const [name,read] of entries)parts[name]=name==='word/document.xml'?Buffer.from(tagged):read();
 const bytes=writeZip(parts);if(bytes.byteLength>MAX)throw Error('Pilot copy exceeds Office size limit');checkOfficeZip(bytes,'docx');return {bytes,bindings,originalDigest};
}
// A plain-text message is represented as an ordinary DOCX, not a PDF or downloaded MSG.
// No active HTML, external images or nested attachments are executed/rendered.
export function oleChildDocument(binding:OleBinding){const a=binding.attachment;if(a.kind==='docx'){checkOfficeZip(a.bytes,'docx');return {bytes:Uint8Array.from(a.bytes),title:a.name};}
 if(a.kind!=='msg')throw Error('Unsupported OLE type');const mail=emailPreview(a);
 const p=(s:string,bold=false)=>`<w:p><w:r>${bold?'<w:rPr><w:b/><w:sz w:val="28"/></w:rPr>':''}<w:t xml:space="preserve">${escapeXml(s)}</w:t></w:r></w:p>`;
 const fields=[['From',mail.from],['To',mail.to],['Cc',mail.cc||''],['Sent (UTC)',mail.sent||''],['Subject',mail.subject]];
 const body=mail.body?mail.body.split(/\r\n|\r|\n/).map(line=>p(line)).join(''):p('Plain-text body unavailable. Original MSG has been preserved.');
 const bytes=writeZip({'[Content_Types].xml':`<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`,'_rels/.rels':`<Relationships xmlns="${P}"><Relationship Id="rId1" Type="${R}/officeDocument" Target="word/document.xml"/></Relationships>`,'word/document.xml':`<w:document xmlns:w="${W}"><w:body>${p('Embedded email — read-only representation',true)}${fields.map(([k,v])=>p(k+': '+v)).join('')}${p('')}${body}${p('')}${p('Converted from original MSG; HTML, RTF and nested attachments are not rendered. This is not a replacement for the original approval record.')}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1000" w:right="1000" w:bottom="1000" w:left="1000"/></w:sectPr></w:body></w:document>`});
 checkOfficeZip(bytes,'docx');return {bytes,title:a.name.replace(/\.msg$/i,'')+'.docx'};
}
