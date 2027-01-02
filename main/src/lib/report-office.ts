import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {knowledgeDocx,zipParts as makeZip,escapeXml as x} from './office-export.ts';
import {zipParts as readZip} from './embedded-attachments.ts';
import {spreadsheetParts} from './inventory-xlsx.ts';
import {tableMarkdown} from './knowledge-markdown.ts';
import type {ReportSnapshot,ReportTable} from './balanced-report.ts';
const XML='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const NS='http://schemas.openxmlformats.org',R=NS+'/officeDocument/2006/relationships',A=NS+'/drawingml/2006/main',P=NS+'/presentationml/2006/main';
const rel=(rs:[string,string,string][])=>XML+`<Relationships xmlns="${NS}/package/2006/relationships">${rs.map(([id,type,target])=>`<Relationship Id="${id}" Type="${R}/${type}" Target="${target}"/>`).join('')}</Relationships>`;
const tables=['summary','assessment','lifecycle','findings','evidence','distribution','inventory','register'] as const;
// Export data comes from the authenticated UI's filtered snapshot, never from a supplied path or URL.
// Bounded all-or-error, not a silently truncated report.
export function validateSnapshot(v:unknown):ReportSnapshot{
 if(!v||typeof v!=='object'||Array.isArray(v))throw Error('Invalid report snapshot.');const s=v as ReportSnapshot;
 if(typeof s.scope!=='string'||s.scope.length>2000||typeof s.date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(s.date)||!Number.isFinite(Date.parse(s.date)))throw Error('Invalid report scope/date.');
 let count=0;for(const key of tables){const t=s[key];if(!t||typeof t.name!=='string'||!t.name.length||t.name.length>31||/[\\/:?*\[\]]/.test(t.name)||!Array.isArray(t.headers)||!t.headers.length||t.headers.length>30||!t.headers.every(c=>typeof c==='string'&&c.length<=160)||!Array.isArray(t.rows)||!t.rows.every(r=>Array.isArray(r)&&r.length===t.headers.length&&r.every(c=>typeof c==='string'&&c.length<=32767)))throw Error('Invalid report table: '+key);count+=t.rows.length;}
 if(count>40000)throw Error('Report exceeds 40,000 table rows. Narrow the report filter.');
 const expected={summary:2,assessment:5,lifecycle:3,findings:7,evidence:11,distribution:3,inventory:13,register:8};for(const k of tables)if(s[k].headers.length!==expected[k])throw Error('Invalid report column count: '+k);
 return s;
}
function workbookTables(s:ReportSnapshot):ReportTable[]{
 const summary:ReportTable={name:'Executive Summary',headers:['Metric','Value'],rows:[['Report date',s.date],['Scope',s.scope],...s.summary.rows]};
 // Six sheets: concise summary, both assessment tables, findings/evidence, distribution and registers.
 const assessment:ReportTable={name:'Assessment and Lifecycle',headers:['Assessment / lifecycle','Positive / License','Applicable / SSL','Result','Exceptions'],rows:[...s.assessment.rows,...s.lifecycle.rows.map(r=>[r[0],r[1],r[2],'',''])]};
 return [summary,assessment,{...s.findings,name:'Findings'},{...s.evidence,name:'Supporting Evidence'},s.distribution,s.inventory,s.register];
}
export function reportXlsx(s:ReportSnapshot){
 const sheets=workbookTables(s),parts:Record<string,string|Uint8Array>={...spreadsheetParts(sheets[0].headers,sheets[0].rows)};
 for(const [i,t] of sheets.entries())parts[`xl/worksheets/sheet${i+1}.xml`]=spreadsheetParts(t.headers,t.rows)['xl/worksheets/sheet1.xml'];
 parts['xl/workbook.xml']=XML+`<workbook xmlns="${NS}/spreadsheetml/2006/main" xmlns:r="${R}"><sheets>${sheets.map((t,i)=>`<sheet name="${x(t.name)}" sheetId="${i+1}" r:id="rId${i+1}"/>`).join('')}</sheets></workbook>`;
 parts['xl/_rels/workbook.xml.rels']=rel([...sheets.map((_,i):[string,string,string]=>[`rId${i+1}`,'worksheet',`worksheets/sheet${i+1}.xml`]),[`rId${sheets.length+1}`,'styles','styles.xml']]);
 parts['[Content_Types].xml']=(parts['[Content_Types].xml'] as string).replace('</Types>',sheets.slice(1).map((_,i)=>`<Override PartName="/xl/worksheets/sheet${i+2}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')+'</Types>');
 return makeZip(parts);
}
const table=(headers:string[],rows:string[][])=>rows.length?tableMarkdown([headers,...rows]):'No records in this scope.';
const paragraphs=(s:string)=>s.replace(/[\r\n]+/g,' ').replace(/[\u0000-\u001f]/g,'');
export function reportDocx(s:ReportSnapshot){
 const chapters=[`# Chapter 1. Executive Summary\n\nReport date: ${s.date} (WIB)\n\nScope: ${paragraphs(s.scope)}\n\n${table(s.summary.headers,s.summary.rows)}`,`# Chapter 2. Inventory Assessment\n\n${table(s.assessment.headers,s.assessment.rows)}`,`# Chapter 3. License and SSL Lifecycle\n\n${table(s.lifecycle.headers,s.lifecycle.rows)}\n\nRecorded unexpired dates are not a verification of entitlements or certificate validity.`,`# Chapter 4. Findings and Recommended Actions\n\n${s.findings.rows.length?s.findings.rows.map((r,i)=>`## 4.${i+1}. ${paragraphs(r[0]+' - '+r[2])}\n\nPriority: ${paragraphs(r[1])} | ${r[3]} cases | ${r[4]} records\n\nRecommended action: ${paragraphs(r[5])}\n\nSuggested owner: ${paragraphs(r[6])}\n\n${table(['Resource / scope','IP / expiry','Recorded evidence'],s.evidence.rows.filter(e=>e[0]===r[0]).map(e=>[`${e[5]} · ${e[3]} · ${e[4]} · ${e[7]}`,e[6],e[8]]))}`).join('\n\n'):'No recorded findings.'}`,`# Chapter 5. Inventory Distribution\n\n${table(s.distribution.headers,s.distribution.rows)}`];
 const now=s.date+'T00:00:00+07:00';
 return knowledgeDocx({id:'inventory-report',kind:'wiki',title:'Infrastructure Inventory Report',category:'General',state:'Generated',project:'',revision:1,created_by:'DI Workspace',updated_by:'DI Workspace',created_at:now,updated_at:now,payload:{content:chapters.join('\n\n'),summary:'Recorded infrastructure inventory, positive assessment results, exceptions and recommended actions. Internal Use.'}});
}
const emu=(n:number)=>Math.round(n*914400);
const color=(c:string)=>`<a:solidFill><a:srgbClr val="${c}"/></a:solidFill>`;
function box(id:number,l:number,t:number,w:number,h:number,fill:string,text:string='',size=16,ink='333333',bold=false){
 const lines=text.split('\n');return `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="Report element ${id}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="${emu(l)}" y="${emu(t)}"/><a:ext cx="${emu(w)}" cy="${emu(h)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom>${fill?color(fill):'<a:noFill/>'}<a:ln><a:noFill/></a:ln></p:spPr><p:txBody><a:bodyPr wrap="square" lIns="${emu(.07)}" rIns="${emu(.07)}" tIns="${emu(.04)}" bIns="${emu(.04)}"><a:normAutofit/></a:bodyPr><a:lstStyle/>${lines.map(v=>`<a:p><a:r><a:rPr lang="en-US" sz="${size*100}"${bold?' b="1"':''}>${color(ink)}<a:latin typeface="Open Sans"/></a:rPr><a:t>${x(v)}</a:t></a:r></a:p>`).join('')}</p:txBody></p:sp>`;
}
function pptTable(id:number,headers:string[],rows:string[][],widths:number[],y=1.3,height=5.45,size=14){
 const w=widths.reduce((a,b)=>a+b,0),rh=height/(rows.length+1);
 const cell=(v:string,head:boolean,row:number)=>`<a:tc><a:txBody><a:bodyPr wrap="square" lIns="${emu(.06)}" rIns="${emu(.06)}" tIns="${emu(.03)}" bIns="${emu(.03)}"><a:normAutofit/></a:bodyPr><a:lstStyle/>${v.split('\n').map(line=>`<a:p><a:r><a:rPr lang="en-US" sz="${size*100}"${head?' b="1"':''}>${color(head?'FFFFFF':'333333')}<a:latin typeface="Open Sans"/></a:rPr><a:t>${x(line)}</a:t></a:r></a:p>`).join('')}</a:txBody><a:tcPr marL="${emu(.06)}" marR="${emu(.06)}" marT="${emu(.03)}" marB="${emu(.03)}" anchor="ctr">${color(head?'333333':row%2?'F3F4F6':'FFFFFF')}</a:tcPr></a:tc>`;
 return `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="${id}" name="Editable report table"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="${emu(.52)}" y="${emu(y)}"/><a:ext cx="${emu(w)}" cy="${emu(height)}"/></p:xfrm><a:graphic><a:graphicData uri="${NS}/drawingml/2006/table"><a:tbl><a:tblPr firstRow="1"/><a:tblGrid>${widths.map(w=>`<a:gridCol w="${emu(w)}"/>`).join('')}</a:tblGrid>${[headers,...rows].map((r,i)=>`<a:tr h="${emu(rh)}">${r.map(v=>cell(v,i===0,i)).join('')}</a:tr>`).join('')}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>`;
}
const slide=(body:string)=>XML+`<p:sld xmlns:a="${A}" xmlns:r="${R}" xmlns:p="${P}"><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>${body}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`;
function base(title:string,n:number,date:string){return box(2,0,.27,.2,.66,'FFCB05')+box(3,.2,.27,.15,.66,'333333')+box(4,.49,.32,12.3,.65,'',title,25,'333333',true)+box(5,.50,7.13,11.5,.27,'',`Digital Infrastructure | Internal Use | ${date}`,10,'555555')+box(6,12,7.13,.8,.27,'',String(n),10,'555555');}
function chunks<T>(arr:T[],n:number){const out:T[][]=[];for(let i=0;i<arr.length;i+=n)out.push(arr.slice(i,i+n));return out;}
// Split long cells into continuation rows rather than silently truncate evidence.
function splitRows(rows:string[][],limits:number[]){return rows.flatMap(r=>{const parts=r.map((v,i)=>{const chars=Array.from(v);return chunks(chars,limits[i]||180).map(c=>c.join(''));});const n=Math.max(1,...parts.map(a=>a.length));return Array.from({length:n},(_,i)=>parts.map(a=>a[i]||''));});}
export async function reportPptx(s:ReportSnapshot,template?:Uint8Array){
 const bytes=template??await readFile(join(process.cwd(),'public','report-templates','mbi-inventory-base.pptx'));
 const old=readZip(bytes),parts:Record<string,string|Uint8Array>=Object.fromEntries([...old].map(([k,fn])=>[k,fn()]));
 const get=(name:string)=>String(Buffer.from(parts[name] as Uint8Array).toString('utf8'));
 parts['ppt/slides/slide1.xml']=get('ppt/slides/slide1.xml').replace('</p:spTree>',box(100,7.05,2.37,5.9,1.6,'','Infrastructure\nInventory Report',31,'FFCB05',true)+box(101,7.05,4.62,5.9,.6,'',s.date,21,'FFFFFF')+box(102,7.05,5.23,5.9,.8,'','Digital Infrastructure\nInternal Use',15,'FFFFFF')+'</p:spTree>');
 let n=1;const add=(title:string,body:string)=>{n++;parts[`ppt/slides/slide${n}.xml`]=slide(base(title,n,s.date)+body);parts[`ppt/slides/_rels/slide${n}.xml.rels`]=rel([['rId1','slideLayout','../slideLayouts/slideLayout7.xml']]);};
 const meta=s.summary.rows;const v=(k:string)=>meta.find(r=>r[0]===k)?.[1]||'—';
 const kpis=[['Inventory records',v('Inventory records'),'333333'],['No flagged exceptions',v('No flagged exceptions'),'178064'],['Monitoring recorded',v('Monitoring recorded'),'178064'],['High priority cases',v('High cases'),'B83238']];
 let overview=box(7,.52,1.12,12.28,.83,'FFF0AC','Recorded strengths and exceptions — inventory data, not live health',18,'333333',true);kpis.forEach(([label,value,c],i)=>{const left=.52+i*3.08;overview+=box(10+i*3,left,2.13,2.95,1.47,'F3F4F6')+box(11+i*3,left+.10,2.23,2.75,.62,'',value,value.length>13?19:27,c,true)+box(12+i*3,left+.10,2.96,2.75,.45,'',label,13,'333333',true);});overview+=pptTable(30,['Priority / scope','Recorded result'],[['Review cases',v('Review cases')],['Upcoming cases',v('Upcoming cases')],['Unique records requiring action',v('Unique records requiring action')],['Excluded / pending monitoring',v('Excluded / pending monitoring')]], [6.2,6.08],4.05,2.68,15);add('Executive Summary',overview);
 add('Inventory Assessment',pptTable(7,s.assessment.headers,s.assessment.rows,[4.9,1.55,1.6,1.45,2.78],1.18,5.48,14));
 add('License & SSL Lifecycle',pptTable(7,s.lifecycle.headers,s.lifecycle.rows,[6.2,3.04,3.04],1.18,4.98,16)+box(8,.52,6.30,12.28,.55,'FFF0AC','Recorded unexpired dates do not establish entitlement or certificate validity.',13));
 for(const [i,g] of chunks(splitRows(s.findings.rows.map(r=>[r[0],r[1],r[2],r[3]+' / '+r[4],r[5],r[6]]),[15,15,55,18,115,50]),5).entries())add('Findings & Recommended Actions'+(i?' (continued)':''),pptTable(7,['ID','Priority','Finding','Cases / records','Recommended action','Owner'],g,[.85,1.15,2.3,1.35,4.5,2.13],1.2,5.5,12));
 if(!s.findings.rows.length)add('Findings & Recommended Actions',box(7,.52,1.3,12.28,1,'F3F4F6','No recorded findings in this scope.',19));
 // Editable vector bars; all categories are retained in Excel and DOCX.
 for(const group of ['Server type','Environment','Operating system','Platform','Project']){const g=s.distribution.rows.filter(r=>r[0]===group).sort((a,b)=>Number(b[2])-Number(a[2]));if(!g.length)continue;let b='';const max=Math.max(1,...g.map(r=>Number(r[2])||0));g.slice(0,8).forEach((r,i)=>{const y=1.3+i*.65;b+=box(10+i*4,.52,y,3.6,.47,'',r[1],14)+box(11+i*4,4.3,y+.06,7.1,.32,'E5E9EE')+box(12+i*4,4.3,y+.06,7.1*Math.max(0,Math.min(1,Number(r[2])/max)),.32,'FFCB05')+box(13+i*4,11.45,y,1.35,.47,'',r[2],15,'333333',true);});b+=box(50,.52,6.65,12.28,.36,'',g.length>8?'Top 8 categories; full distribution in DOCX and Excel.':'Recorded inventory counts; platform memberships may overlap.',10);add('Inventory Distribution — '+group,b);}
 for(const f of s.findings.rows){const e=s.evidence.rows.filter(r=>r[0]===f[0]).map(r=>[r[5],`${r[3]} · ${r[4]} · ${r[7]}`,r[6],r[8]]);const groups=chunks(splitRows(e,[55,75,45,180]),5);for(const [i,g] of groups.entries())add(`${f[0]} | ${f[2]}${i?' (continued)':''}`,box(7,.52,1.04,12.28,.5,'',`${f[1]} · ${f[3]} cases / ${f[4]} records`,15,f[1]==='High'?'B83238':'A76C16',true)+pptTable(8,['Resource','Project / scope','IP / expiry','Recorded evidence'],g,[2.55,2.65,1.9,5.18],1.72,4.98,13));}
 if(n>1200)throw Error('PowerPoint export exceeds 1,200 slides. Narrow the report filter.');
 const pres=get('ppt/presentation.xml').replace('type="screen4x3"','type="screen16x9"'),pr=get('ppt/_rels/presentation.xml.rels'),ct=get('[Content_Types].xml');
 const ids=Array.from({length:n-1},(_,i)=>i+2);parts['ppt/presentation.xml']=pres.replace('</p:sldIdLst>',ids.map(i=>`<p:sldId id="${255+i}" r:id="rIdReport${i}"/>`).join('')+'</p:sldIdLst>');parts['ppt/_rels/presentation.xml.rels']=pr.replace('</Relationships>',ids.map(i=>`<Relationship Id="rIdReport${i}" Type="${R}/slide" Target="slides/slide${i}.xml"/>`).join('')+'</Relationships>');parts['[Content_Types].xml']=ct.replace('</Types>',ids.map(i=>`<Override PartName="/ppt/slides/slide${i}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`).join('')+'</Types>');return makeZip(parts);
}
