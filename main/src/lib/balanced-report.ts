import type {Kind,Rec} from './model.ts';
import {qualitySummary,type DuplicateInfo} from './inventory-quality.ts';
import {reportEvidence,type EvidenceFinding,type ReportAlert} from './report-evidence.ts';
import {projectGroups,technologyGroups,platformGroups} from './technology.ts';
import {monitoringState,monitoringTools,projectName} from './inventory-view.ts';
export type Priority='High'|'Review'|'Upcoming';
export type Finding=Omit<EvidenceFinding,'priority'>&{id:string;priority:Priority;cases:number};
export const lifecycleLabels=['Beyond renewal window','Upcoming','Expiring soon','Expired','Missing expiry','No SSL'] as const;
export const pct=(n:number,d:number)=>d?`${(n/d*100).toFixed(1)}%`:'N/A';
export function balancedFindings(rows:Rec[],d:Map<Rec,DuplicateInfo>,alerts:ReportAlert[]):Finding[]{
 const out=reportEvidence(rows,d,alerts).flatMap(f=>{
  const matches=f.key==='duplicate'?f.rows.filter(x=>!d.get(x.record)?.differentIp):f.rows;
  if(!matches.length)return [];
  const grouped=f.key==='conflict'||f.key==='duplicate';
  const cases=grouped?new Set(matches.map(x=>String(x.record.host??'').trim().toLowerCase().replace(/\.$/,''))).size:matches.length;
  const priority:Priority=f.key==='lifecycle:Upcoming'?'Upcoming':f.priority;
  return [{...f,label:f.key==='duplicate'?'Other duplicate hostname':f.label,rows:matches,count:matches.length,cases,priority}];
 });
 const rank={High:0,Review:1,Upcoming:2};
 return out.sort((a,b)=>rank[a.priority]-rank[b.priority]||a.key.localeCompare(b.key)).map((f,i)=>({...f,id:`F-${String(i+1).padStart(2,'0')}`}));
}
export function balancedAssessment(rows:Rec[],d:Map<Rec,DuplicateInfo>){
 const m=qualitySummary(rows,d),all=rows.length,hosts=m.classes.vm+m.classes.physical;
 return [
 {label:'Inventory without flagged exceptions',key:'clear',negative:'actionable',good:all-m.affected,total:all,icon:'server'},
 {label:'Monitoring recorded',key:'recorded',negative:'monitor-gap',good:m.recorded,total:m.eligible,icon:'recorded'},
 {label:'OS information complete',key:'os-complete',negative:'os',good:hosts-m.os,total:hosts,icon:'os'},
 {label:'CPU & memory information complete',key:'capacity-complete',negative:'capacity',good:hosts-m.capacity,total:hosts,icon:'capacity'},
 {label:'No recorded duplicate hostname',key:'hostname-unique',negative:'duplicate',good:all-m.duplicate,total:all,icon:'duplicate'},
 {label:'No recorded staging IP',key:'no-staging',negative:'staging',good:all-m.staging,total:all,icon:'staging'},
 {label:'Resource type classified',key:'classified',negative:'class:unclassified',good:all-m.classes.unclassified,total:all,icon:'class:unclassified'},
 {label:'Actual inventory records',key:'actual-inventory',negative:'class:pending',good:all-m.classes.pending,total:all,icon:'class:pending'},
 ];
}
export function lifecycleRows(licenses:Rec[],ssl:Rec[],alerts:ReportAlert[],noSSL:(r:Rec)=>boolean){
 const levels=new Map(alerts.map(a=>[a.r,a.level]));
 return ([['license',licenses],['ssl',ssl]] as [Kind,Rec[]][]).flatMap(([kind,rs])=>rs.map(record=>({kind,record,level:kind==='ssl'&&noSSL(record)?'No SSL':levels.get(record)||'Beyond renewal window'})));
}
export type LifeRow=ReturnType<typeof lifecycleRows>[number];
export function priorityCounts(fs:Finding[]){return {High:fs.filter(f=>f.priority==='High').reduce((n,f)=>n+f.cases,0),Review:fs.filter(f=>f.priority==='Review').reduce((n,f)=>n+f.cases,0),Upcoming:fs.filter(f=>f.priority==='Upcoming').reduce((n,f)=>n+f.cases,0)};}
const str=(v:unknown)=>Array.isArray(v)?v.map(String).join('; '):typeof v==='object'?'':String(v??'');
export const evidenceHeaders=['Finding ID','Priority','Finding','Project','Application','Resource','IP / expiry','Environment','Evidence','Recommended action','Suggested owner'];
export function evidenceCells(f:Finding){return f.rows.map(({kind,record:r,detail})=>[f.id,f.priority,f.label,projectName(r),str(r.app),str(kind==='server'?r.host||r.app:r.cn||r.app),str(kind==='server'?r.ip:r.expiry),str(r.env),detail,f.action,f.owner]);}
export type ReportTable={name:string;headers:string[];rows:string[][]};
export type ReportSnapshot={scope:string;date:string;summary:ReportTable;assessment:ReportTable;lifecycle:ReportTable;findings:ReportTable;evidence:ReportTable;distribution:ReportTable;inventory:ReportTable;register:ReportTable};
export function reportSnapshot(rows:Rec[],d:Map<Rec,DuplicateInfo>,fs:Finding[],life:LifeRow[],scope:string,date:string):ReportSnapshot{
 const m=qualitySummary(rows,d),p=priorityCounts(fs),unique=new Set(fs.filter(f=>f.priority!=='Upcoming').flatMap(f=>f.rows.map(x=>`${x.kind}:${x.record.id??rows.indexOf(x.record)}`))).size;
 const countLife=(kind:Kind,level:string)=>life.filter(l=>l.kind===kind&&l.level===level).length;
 const env=Object.entries(rows.reduce<Record<string,number>>((a,r)=>{const k=str(r.env)||'Unknown';a[k]=(a[k]||0)+1;return a;},Object.create(null)));
 const dist=[['Environment',env],['Server type',technologyGroups(rows,'platform','virtualization')],['Operating system',technologyGroups(rows,'os','os')],['Platform',platformGroups(rows)],['Project',projectGroups(rows)]] as [string,[string,number][]][];
 return {scope,date,summary:{name:'Executive Summary',headers:['Metric','Value'],rows:[['Inventory records',String(rows.length)],['No flagged exceptions',`${rows.length-m.affected} / ${rows.length} (${pct(rows.length-m.affected,rows.length)})`],['Monitoring recorded',`${m.recorded} / ${m.eligible} (${pct(m.recorded,m.eligible)})`],['Excluded / pending monitoring',String(m.excluded)],['High cases',String(p.High)],['Review cases',String(p.Review)],['Upcoming cases',String(p.Upcoming)],['Unique records requiring action',String(unique)],['Interpretation','Recorded inventory only; not live availability or compliance certification. Monitoring unknown is not confirmed unmonitored. Categories may overlap.']]},assessment:{name:'Inventory Assessment',headers:['Assessment','Positive','Applicable','Result','Exceptions'],rows:balancedAssessment(rows,d).map(a=>[a.label,String(a.good),String(a.total),pct(a.good,a.total),String(a.total-a.good)])},lifecycle:{name:'Lifecycle Assessment',headers:['Recorded lifecycle','License','SSL'],rows:lifecycleLabels.map(l=>[l,String(countLife('license',l)),String(countLife('ssl',l))])},findings:{name:'Findings',headers:['Finding ID','Priority','Finding','Cases','Records','Recommended action','Suggested owner'],rows:fs.map(f=>[f.id,f.priority,f.label,String(f.cases),String(f.count),f.action,f.owner])},evidence:{name:'Supporting Evidence',headers:evidenceHeaders,rows:fs.flatMap(evidenceCells)},distribution:{name:'Inventory Distribution',headers:['Category','Technology / value','Records'],rows:dist.flatMap(([k,g])=>g.map(([label,n])=>[k,label,String(n)]))},inventory:{name:'Server Inventory',headers:['Project','Application','Hostname','Environment','Platform','Server Type','OS','IP','vCPU','Memory','Monitoring status','Monitoring tools','Status'],rows:rows.map(r=>[projectName(r),str(r.app),str(r.host),str(r.env),str(r.platform),str(r.virtualization),str(r.os),str(r.ip),str(r.cpu),str(r.memory),monitoringState(r),monitoringTools(r).join('; '),str(r.status)])},register:{name:'License and SSL',headers:['Type','Project','Application','Name / CN','Environment','Expiry','Lifecycle','PIC'],rows:life.map(l=>[l.kind,projectName(l.record),str(l.record.app),str(l.record.cn||l.record.type),str(l.record.env),str(l.record.expiry),l.level,str(l.record.pic)])}};
}
