import JSZip from 'jszip';
const NS='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
export const XLSX_TYPE='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
import {checkOfficeZip} from './editor-archive';
import {readStyles,readGeometry} from './xlsx-layout';
export const MAX_XLSX=10*1024*1024;
function checkXlsxZip(bytes:Uint8Array){return checkOfficeZip(bytes,'xlsx');}
function xml(text:string){if(/<!DOCTYPE|<!ENTITY/i.test(text))throw Error('Unsupported XML declaration');const d=new DOMParser().parseFromString(text,'application/xml');if(d.getElementsByTagName('parsererror').length)throw Error('Invalid workbook XML');return d;}
const tags=(e:Document|Element,name:string)=>Array.from(e.getElementsByTagNameNS(NS,name));
const child=(e:Element,name:string)=>Array.from(e.children).find(x=>x.namespaceURI===NS&&x.localName===name);
function text(e:Element|undefined){return e?.textContent||'';}
function strings(e:Element){return tags(e,'t').filter(t=>t.parentElement?.localName!=='rPh').map(t=>t.textContent||'').join('');}
export function colName(n:number){let s='';for(;n>0;n=Math.floor((n-1)/26))s=String.fromCharCode(65+(n-1)%26)+s;return s;}
export function cellPosition(ref:string){const m=/^([A-Z]{1,3})([1-9]\d{0,6})$/.exec(ref);if(!m)return null;let col=0;for(const c of m[1])col=col*26+c.charCodeAt(0)-64;const row=Number(m[2]);return row<=1048576&&col<=16384?{row,col}:null;}
export type SheetInfo={name:string;path:string;hidden:boolean};
export type CellInfo={ref:string;value:string;formula:string;editable:boolean;kind:string;style?:number};
export type SheetView={cells:Map<string,CellInfo>;rows:number;cols:number;protected:boolean;merges:{a:{row:number;col:number};b:{row:number;col:number}}[];geometry:ReturnType<typeof readGeometry>;styles:ReturnType<typeof readStyles>};
function targetPath(target:string){if(target.startsWith('/'))target=target.slice(1);else target='xl/'+target;if(!/^xl\/worksheets\/[A-Za-z0-9_.-]+\.xml$/.test(target))throw Error('Unsupported worksheet path');return target;}
export class LiteWorkbook {
 private constructor(private zip:JSZip,private wb:Document,public sheets:SheetInfo[],private shared:string[],private rich:Set<number>,public readOnly:boolean,private styles:ReturnType<typeof readStyles>){}
 static async open(bytes:Uint8Array){const names=checkXlsxZip(bytes);const zip=await JSZip.loadAsync(bytes);const read=async(p:string)=>{const f=zip.file(p);if(!f)throw Error('Missing workbook part');return xml(await f.async('string'));};const wb=await read('xl/workbook.xml'),rels=await read('xl/_rels/workbook.xml.rels');
 const map=new Map(Array.from(rels.documentElement.children).filter(e=>e.localName==='Relationship'&&e.getAttribute('Type')?.endsWith('/worksheet')&&e.getAttribute('TargetMode')!=='External').map(e=>[e.getAttribute('Id'),e.getAttribute('Target')||'']));
 const sheets=tags(wb,'sheet').flatMap(e=>{const t=map.get(e.getAttributeNS(REL,'id'));return t?[{name:e.getAttribute('name')||'Sheet',path:targetPath(t),hidden:(e.getAttribute('state')||'visible')!=='visible'}]:[];});if(!sheets.length)throw Error('No supported worksheets');
 const shared:string[]=[],rich=new Set<number>();if(names.has('xl/sharedStrings.xml')){const d=await read('xl/sharedStrings.xml');for(const e of tags(d,'si')){if(tags(e,'r').length||tags(e,'rPh').length)rich.add(shared.length);shared.push(strings(e));}}
 const readOnly=[...names].some(n=>/^(?:_xmlsignatures\/|xl\/(?:vbaProject|externalLinks\/|connections\.xml|pivot|slicer|queryTables\/|tables\/|calcChain\.xml))/i.test(n))||tags(wb,'workbookProtection').length>0;
 const styles=readStyles(names.has('xl/styles.xml')?await read('xl/styles.xml'):undefined,names.has('xl/theme/theme1.xml')?await read('xl/theme/theme1.xml'):undefined);
 return new LiteWorkbook(zip,wb,sheets,shared,rich,readOnly,styles);}
 private async sheet(path:string){if(!this.sheets.some(s=>s.path===path))throw Error('Unknown worksheet');const f=this.zip.file(path);if(!f)throw Error('Worksheet not found');return xml(await f.async('string'));}
 private describe(c:Element,locked:boolean):CellInfo{const ref=c.getAttribute('r')||'',kind=c.getAttribute('t')||'n',f=child(c,'f'),v=text(child(c,'v'));const sharedIndex=Number(v);const value=kind==='s'?(this.shared[sharedIndex]??''):kind==='inlineStr'?strings(c):kind==='b'?(v==='1'?'TRUE':'FALSE'):v;
 const editable=!locked&&!f&&!c.hasAttribute('cm')&&!c.hasAttribute('vm')&&['n','s','inlineStr','str','b'].includes(kind)&&!(kind==='s'&&this.rich.has(sharedIndex))&&!tags(c,'r').length&&!tags(c,'rPh').length;
 return {ref,value,formula:f?'='+text(f):'',editable,kind,style:c.hasAttribute('s')?Number(c.getAttribute('s')):undefined};}
 private locked(d:Document){return this.readOnly||tags(d,'sheetProtection').length>0||tags(d,'dataValidation').length>0||tags(d,'f').some(f=>['array','dataTable'].includes(f.getAttribute('t')||''))||tags(d,'mergeCell').length>500;}
 private merged(d:Document){return tags(d,'mergeCell').slice(0,500).flatMap(e=>{const [a,b]=(e.getAttribute('ref')||'').split(':').map(cellPosition);return a&&b?[{a,b}]:[];});}
 private covered(ref:string,merges:ReturnType<LiteWorkbook['merged']>){const p=cellPosition(ref);return !!p&&merges.some(({a,b})=>p.row>=a.row&&p.row<=b.row&&p.col>=a.col&&p.col<=b.col&&(p.row!==a.row||p.col!==a.col));}
 async view(path:string):Promise<SheetView>{const d=await this.sheet(path),locked=this.locked(d),merges=this.merged(d),cells=new Map<string,CellInfo>();let rows=1,cols=1;for(const c of tags(d,'c')){const info=this.describe(c,locked||this.covered(c.getAttribute('r')||'',merges)),p=cellPosition(info.ref);if(!p)continue;rows=Math.max(rows,p.row);cols=Math.max(cols,p.col);cells.set(info.ref,info);if(cells.size>150000)throw Error('Worksheet too large to preview');}for(const {b} of merges){rows=Math.max(rows,b.row);cols=Math.max(cols,b.col);}return {cells,rows,cols,protected:locked,merges,geometry:readGeometry(d),styles:this.styles};}
 async save(edits:Record<string,Record<string,string>>):Promise<Uint8Array>{if(this.readOnly)throw Error('Workbook is read-only in the lightweight editor');for(const [path,values] of Object.entries(edits)){const d=await this.sheet(path);if(this.locked(d))throw Error('Protected worksheet');const merges=this.merged(d);const cells=new Map(tags(d,'c').map(c=>[c.getAttribute('r'),c]));for(const [ref,value] of Object.entries(values)){const c=cells.get(ref);if(!c||!this.describe(c,this.covered(ref,merges)).editable)throw Error('Cell is read-only: '+ref);if(value.length>32767||/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value))throw Error('Invalid cell text');const kind=c.getAttribute('t')||'n';for(const node of [...Array.from(c.children)])if(['v','is'].includes(node.localName))node.remove();
 if(kind==='n'&&value.trim()!==''&&/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[Ee][+-]?\d+)?$/.test(value)&&Number.isFinite(Number(value))){c.setAttribute('t','n');const v=d.createElementNS(NS,'v');v.textContent=value;c.append(v);}else if(kind==='b'&&/^(true|false)$/i.test(value)){c.setAttribute('t','b');const v=d.createElementNS(NS,'v');v.textContent=value.toLowerCase()==='true'?'1':'0';c.append(v);}else{c.setAttribute('t','inlineStr');const s=d.createElementNS(NS,'is'),t=d.createElementNS(NS,'t');t.setAttributeNS('http://www.w3.org/XML/1998/namespace','xml:space','preserve');t.textContent=value;s.append(t);c.append(s);}}
 this.zip.file(path,new XMLSerializer().serializeToString(d));}
 let calc=tags(this.wb,'calcPr')[0];if(calc){calc.setAttribute('fullCalcOnLoad','1');calc.setAttribute('forceFullCalc','1');this.zip.file('xl/workbook.xml',new XMLSerializer().serializeToString(this.wb));}else{const root=this.wb.documentElement;calc=this.wb.createElementNS(NS,'calcPr');calc.setAttribute('fullCalcOnLoad','1');calc.setAttribute('forceFullCalc','1');const after=Array.from(root.children).find(e=>['oleSize','customWorkbookViews','pivotCaches','smartTagPr','smartTagTypes','webPublishing','fileRecoveryPr','webPublishObjects','extLst'].includes(e.localName));root.insertBefore(calc,after||null);this.zip.file('xl/workbook.xml',new XMLSerializer().serializeToString(this.wb));}
 const output=await this.zip.generateAsync({type:'uint8array',compression:'DEFLATE'});checkXlsxZip(output);return output;}
}
