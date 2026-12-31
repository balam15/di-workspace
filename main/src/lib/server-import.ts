import { isIP } from 'node:net';
import { zipParts } from './embedded-attachments.ts';
import { spreadsheetParts,storedZip,escapeXml } from './inventory-xlsx.ts';
import { allocateContainerNetworks,runtimeFields,NETWORK_FIELDS } from './container-network.ts';
import { resourceClass,stagingSites } from './inventory-quality.ts';
import { MONITORING_TOOLS } from './inventory-view.ts';
export const MAX_IMPORT_ROWS=500,MAX_IMPORT_BYTES=5*1024*1024;
export const IMPORT_COLUMNS=[['project','Project'],['app','Application'],['host','Hostname / Resource'],['ip','IP address'],['env','Environment'],['virtualization','Server Type'],['resourceType','Resource type / scope'],['platform','Platform'],['os','Operating system'],['cpu','vCPU'],['memory','Memory GB'],['disk','Disk'],['location','Location'],['owner','Application owner'],['function','Function'],['role','DI role'],['severity','Severity'],['database','Database'],['dr','DR configuration'],['az','AWS availability zone'],['instance','AWS instance ID'],['monitoringTools','Monitoring tools'],['monitoringStatus','Monitoring status'],['status','Inventory status'],['docker0','Docker bridge'],['docker_gwbridge','Docker gateway bridge'],['docker_swarm','Docker swarm'],['docker_ingress','Docker ingress']] as const;
export type ImportRecord=Record<string,unknown>;
export type ImportRow={row:number;record:ImportRecord;errors:string[];warnings:string[]};
const str=(x:unknown)=>String(x??'').trim();
const norm=(x:unknown)=>str(x).normalize('NFKC').toLowerCase();
const keyHost=(x:unknown)=>norm(x).replace(/\.$/,'');
const names=['VMware','Hyper-V','Bare Metal','Nutanix AHV','AWS','AWS EC2','Microsoft Azure','Azure VM','Google Cloud','Managed Cloud Service','Virtual Endpoint'];
const types=['Virtual machine','Physical server','Virtual endpoint','Managed service','Managed database','Kubernetes cluster','Container registry','Cloud workload'];
const envs=['DC','DRC','DEV','SIT','UAT','NON-PROD','PROD'];
const statuses=['Unverified','Running','Inactive','Down'];
const exact=(v:unknown,choices:readonly string[])=>choices.find(x=>norm(x)===norm(v));
export function importTemplate(projects:string[]){
 const p:Record<string,string>=spreadsheetParts(IMPORT_COLUMNS.map(x=>x[1]),[]);
 const end=projects.length+1;
 const projectsSheet=spreadsheetParts(['Existing project names'],projects.map(x=>[x]))['xl/worksheets/sheet1.xml'];
 p['xl/worksheets/sheet2.xml']=projectsSheet;
 p['[Content_Types].xml']=p['[Content_Types].xml'].replace('</Types>','<Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>');
 p['xl/_rels/workbook.xml.rels']=p['xl/_rels/workbook.xml.rels'].replace('</Relationships>','<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/></Relationships>');
 p['xl/workbook.xml']=p['xl/workbook.xml'].replace('</sheets>','<sheet name="Projects" sheetId="2" r:id="rId3"/></sheets>').replace('</workbook>',`<definedNames><definedName name="ExistingProjects">Projects!$A$2:$A$${Math.max(2,end)}</definedName></definedNames></workbook>`);
 const validations=[['A2:A501','ExistingProjects'],['E2:E501','"'+envs.join(',')+'"'],['F2:F501','"'+names.join(',')+'"'],['G2:G501','"'+types.join(',')+'"'],['W2:W501','"Unknown,Recorded,Not monitored"'],['X2:X501','"'+statuses.join(',')+'"']];
 p['xl/worksheets/sheet1.xml']=p['xl/worksheets/sheet1.xml'].replace('</worksheet>',`<dataValidations count="${validations.length}">${validations.map(([range,formula])=>`<dataValidation type="list" allowBlank="1" showErrorMessage="1" errorTitle="Invalid value" error="Select a supported value." sqref="${range}"><formula1>${escapeXml(formula)}</formula1></dataValidation>`).join('')}</dataValidations></worksheet>`);
 return storedZip(p);
}
function decode(s:string){return s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi,(_,v:string)=>{if(v[0]==='#'){const n=v[1]?.toLowerCase()==='x'?parseInt(v.slice(2),16):Number(v.slice(1));if(!Number.isInteger(n)||n>0x10ffff||n<0||n>=0xd800&&n<=0xdfff)throw Error('Invalid XML character');return String.fromCodePoint(n);}return ({amp:'&',lt:'<',gt:'>',quot:'"',apos:"'"} as Record<string,string>)[v]||'';});}
function attr(s:string,k:string){return new RegExp(`(?:^|\\s)${k}="([^"]*)"`).exec(s)?.[1]??'';}
function texts(s:string){return [...s.matchAll(/<t(?:\s[^>]*)?>([^<]*)<\/t>/g)].map(m=>decode(m[1])).join('');}
export function parseImportXlsx(bytes:Uint8Array){
 if(!bytes.length||bytes.length>MAX_IMPORT_BYTES)throw Error('Excel file must be 5 MB or smaller.');
 const z=zipParts(bytes);if([...z.keys()].some(n=>/vbaProject|externalLinks|embeddings|activeX/i.test(n)))throw Error('Macros, external links and embedded objects are not accepted.');
 function xml(name:string,optional=false){const read=z.get(name);if(!read){if(optional)return '';throw Error('Use the provided Inventory XLSX template.');}const s=read().toString('utf8');if(/<!DOCTYPE|<!ENTITY/i.test(s)||s.length>10*1024*1024)throw Error('Unsupported Excel XML.');return s;}
 const workbook=xml('xl/workbook.xml'),rel=xml('xl/_rels/workbook.xml.rels');
 const sheet=[...workbook.matchAll(/<sheet\s([^>]+)\/?\s*>/g)].filter(m=>attr(m[1],'name')==='Inventory');if(sheet.length!==1)throw Error('Workbook must have exactly one sheet named Inventory.');
 const rid=attr(sheet[0][1],'r:id'),links=[...rel.matchAll(/<Relationship\s([^>]+)\/?\s*>/g)].filter(m=>attr(m[1],'Id')===rid);if(!rid||links.length!==1||attr(links[0][1],'TargetMode')||!attr(links[0][1],'Type').endsWith('/worksheet'))throw Error('Invalid Inventory sheet relationship.');
 const target=attr(links[0][1],'Target').replace(/^\/xl\//,'').replace(/^xl\//,'');if(!/^worksheets\/sheet\d+\.xml$/.test(target))throw Error('Invalid Inventory sheet path.');
 const ss=xml('xl/sharedStrings.xml',true),shared=[...ss.matchAll(/<si(?:\s[^>]*)?>([\s\S]*?)<\/si>/g)].map(m=>texts(m[1]));
 const content=xml('xl/'+target);if(/<f(?:\s|>|\/)|<mergeCell\b/.test(content))throw Error('Formula cells and merged cells are not accepted. Paste values only.');
 const rows:{row:number;values:string[]}[]=[];const seenRows=new Set<number>();
 for(const r of content.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)){
  const n=Number(attr(r[1],'r'));if(!Number.isInteger(n)||n<1||n>MAX_IMPORT_ROWS+1||seenRows.has(n))throw Error('Use rows 1–501 only.');seenRows.add(n);
  const values=Array<string>(IMPORT_COLUMNS.length).fill(''),seen=new Set<number>();
  for(const c of (r[2]||'').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)){
   const addr=/^([A-Z]{1,3})(\d+)$/.exec(attr(c[1],'r'));if(!addr||Number(addr[2])!==n)throw Error('Invalid cell address.');const i=[...addr[1]].reduce((a,v)=>a*26+v.charCodeAt(0)-64,0)-1;
   const body=c[2]||'',type=attr(c[1],'t'),v=/<v(?:\s[^>]*)?>([^<]*)<\/v>/.exec(body)?.[1]||'';let value='';
   if(type==='inlineStr')value=texts(body);else if(type==='s'){if(!/^\d+$/.test(v)||!Object.hasOwn(shared,Number(v)))throw Error('Invalid Excel shared string.');value=shared[Number(v)];}else if(type===''||type==='n'||type==='str')value=decode(v);else if(v)throw Error(`Row ${n}: unsupported cell type.`);
   if(value.length>2000||/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value))throw Error(`Row ${n}: invalid or oversized cell.`);
   if(i>=IMPORT_COLUMNS.length){if(value.trim())throw Error(`Row ${n}: unexpected column ${addr[1]}.`);continue;}if(seen.has(i))throw Error('Duplicate cell address.');seen.add(i);values[i]=value.trim();
  }if(n===1||values.some(Boolean))rows.push({row:n,values});
 }
 const head=rows.find(r=>r.row===1);if(!head||head.values.some((v,i)=>v!==IMPORT_COLUMNS[i][1]))throw Error('Template header has changed. Download a fresh template.');
 const data=rows.filter(r=>r.row>1);if(!data.length)throw Error('No inventory data found.');
 return data.map(r=>({row:r.row,record:Object.fromEntries(IMPORT_COLUMNS.map(([k],i)=>[k,r.values[i]]))}));
}
export function validateImport(input:ReturnType<typeof parseImportXlsx>,projects:string[],existing:ImportRecord[]):ImportRow[]{
 const namesCount=new Map<string,number>();for(const x of input){const k=keyHost(x.record.host);namesCount.set(k,(namesCount.get(k)||0)+1);}
 const existingHost=new Set(existing.map(r=>keyHost(r.host)).filter(Boolean));const occupied=[...existing];
 const splitIPs=(x:unknown)=>str(x).split(/[\s,;|/]+/).filter(Boolean);
 const existingIP=new Set(existing.flatMap(r=>splitIPs(r.ip).filter(x=>isIP(x))));const uploadedIP=new Set<string>();
 const instances=new Set(existing.map(r=>norm(r.instance)).filter(Boolean));
 const out:ImportRow[]=[];
 for(const item of input){const record:ImportRecord={...item.record},errors:string[]=[],warnings:string[]=[];
  const p=projects.filter(x=>norm(x)===norm(record.project));if(p.length!==1||norm(record.project)==='unassigned')errors.push('Project does not match one existing project.');else record.project=p[0];
  if(!str(record.app))errors.push('Application is required.');if(!str(record.host)||/^(?:unknown|tbc|n\/a|-+)$/i.test(str(record.host)))errors.push('Hostname / resource is required.');
  const h=keyHost(record.host);if(existingHost.has(h))errors.push('Hostname already exists; import is create-only.');if((namesCount.get(h)||0)>1)errors.push('Duplicate hostname within workbook.');
  const env=exact(record.env,envs);if(!env)errors.push('Invalid environment.');else record.env=env;
  const infra=exact(record.virtualization,names);if(!infra)errors.push('Select a supported Server Type.');else record.virtualization=infra;
  if(str(record.resourceType)){const type=exact(record.resourceType,types);if(!type)errors.push('Unsupported resource type.');else record.resourceType=type;}
  const cl=resourceClass(record);if(cl==='pending'||cl==='unclassified')errors.push('Classify an actual resource, not a pending scope.');
  if((infra==='Virtual Endpoint'&&cl!=='endpoint')||(infra==='Bare Metal'&&cl!=='physical')||(['VMware','Hyper-V','Nutanix AHV','AWS EC2','Azure VM'].includes(infra||'')&&cl!=='vm'))errors.push('Server Type conflicts with resource classification.');
  const ip=splitIPs(record.ip);if(ip.some(x=>!isIP(x)))errors.push('Invalid IP address; separate multiple IPs with space or comma.');else {record.ip=ip.join(' / ');if((cl==='vm'||cl==='physical')&&!ip.length)errors.push('Host IP address is required.');if(ip.some(x=>existingIP.has(x)||uploadedIP.has(x)))warnings.push('IP also appears in inventory or another upload row; verify shared/VIP use.');}
  const instance=norm(record.instance);if(instance&&instances.has(instance))errors.push('Instance ID already exists.');if(instance)instances.add(instance);
  if(stagingSites(record).length)warnings.push('Staging IP detected; verify migration status.');
  for(const key of ['cpu','memory']){const val=str(record[key]);if(val&&!/^(?:\d+)(?:\.\d+)?$/.test(val))errors.push(`${key}: use a positive numeric value or leave blank.`);else if(val&&(!Number.isFinite(Number(val))||Number(val)<=0))errors.push(`${key}: must be positive.`);else if(!val&&['vm','physical'].includes(cl))warnings.push(`${key}: missing host capacity.`);}
  if(['vm','physical'].includes(cl)&&!str(record.os))warnings.push('Host OS missing.');
  const toolValues=str(record.monitoringTools).split(/[,;|]+/).map(x=>x.trim()).filter(Boolean);const tools=toolValues.map(v=>MONITORING_TOOLS.find(t=>norm(t.id)===norm(v)||norm(t.name)===norm(v))?.id);
  if(tools.some(x=>!x))errors.push('Unknown monitoring tool.');const monitor=exact(record.monitoringStatus,['Recorded','Unknown','Not monitored']);if(str(record.monitoringStatus)&&!monitor)errors.push('Invalid monitoring status.');if(monitor==='Recorded'&&!tools.length||monitor==='Not monitored'&&tools.length||monitor==='Unknown'&&tools.length)errors.push('Monitoring tools and status disagree.');
  record.monitoringTools=[...new Set(tools.filter(Boolean))];record.monitoringStatus=tools.length?'Recorded':monitor==='Not monitored'?'Not monitored':'Unknown';
  const state=exact(record.status,statuses);if(str(record.status)&&!state)errors.push('Invalid inventory status.');record.status=state||'Unverified';
  if(NETWORK_FIELDS.some(k=>str(record[k])&&!runtimeFields(record.platform).includes(k)))errors.push('Container network fields do not match runtime.');
  if(!errors.length){try{Object.assign(record,allocateContainerNetworks(record,occupied));}catch(e){errors.push((e as Error).message);}}
  if(!errors.length){occupied.push(record);ip.forEach(x=>uploadedIP.add(x));}
  out.push({row:item.row,record,errors,warnings});
 }return out;
}
