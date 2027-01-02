import type {Kind,Rec} from './model.ts';
import {qualityFindings,qualitySummary,qualityMatches,projectOrder,stagingSites,type DuplicateInfo} from './inventory-quality.ts';
import {monitoringState,projectName} from './inventory-view.ts';
export type ReportPriority='High'|'Review';
export type ReportAlert={k:Kind;r:Rec;level:string};
export type EvidenceRow={kind:Kind;record:Rec;detail:string};
export type EvidenceFinding={key:string;label:string;priority:ReportPriority;action:string;owner:string;count:number;rows:EvidenceRow[]};
const text=(v:unknown)=>String(v??'').trim()||'—';
export function serverEvidence(r:Rec,key:string,duplicates:Map<Rec,DuplicateInfo>):string{
 const duplicate=duplicates.get(r);
 switch(key){
  case 'conflict':case 'duplicate':return `${duplicate?.count??0} records share hostname; recorded IPs: ${duplicate?.ips.join(', ')||'not recorded'}. ${duplicate?.stagingMixed?'Staging and non-staging addresses present.':''}`.trim();
  case 'staging':return `Staging ${stagingSites(r).join(' / ')} subnet; verify migration status.`;
  case 'unknown':case 'unmonitored':return `Monitoring: ${monitoringState(r)}; recorded inventory, not live validation.`;
  case 'os':return `Recorded OS: ${text(r.os)}`;
  case 'capacity':return `Recorded vCPU: ${text(r.cpu)}; memory: ${text(r.memory)}`;
  case 'class:pending':case 'class:unclassified':return `Server type: ${text(r.virtualization)}; resource type: ${text(r.resourceType)}; platform: ${text(r.platform)}`;
  default:return '';
 }
}
// The exact same scoped rows and duplicate index drive both counts and evidence.
export function reportEvidence(rows:Rec[],duplicates:Map<Rec,DuplicateInfo>,lifecycle:ReportAlert[]):EvidenceFinding[]{
 const findings:EvidenceFinding[]=qualityFindings(qualitySummary(rows,duplicates)).flatMap(f=>{
  if(f.priority==='Info'||!f.count)return [];
  const matches=rows.filter(r=>qualityMatches(r,f.key,duplicates)).sort(projectOrder).map(record=>({kind:'server' as const,record,detail:serverEvidence(record,f.key,duplicates)}));
  return [{...f,priority:f.priority,count:matches.length,rows:matches}];
 });
 for(const level of ['Expired','Expiring soon','Missing expiry','Upcoming']){
  const matches=lifecycle.filter(x=>x.level===level).map(({k, r})=>({kind:k,record:r,detail:`${level}; expiry: ${text(r.expiry)}; renewal PIC: ${text(r.pic)}`}));
  if(matches.length)findings.push({key:'lifecycle:'+level,label:level+' · License / SSL',priority:level==='Expired'?'High':'Review',count:matches.length,action:level==='Expired'?'Escalate renewal and assess service impact.':level==='Missing expiry'?'Confirm expiry and assign renewal PIC.':'Confirm renewal plan and owner before due date.',owner:'Renewal PIC / owner',rows:matches});
 }
 return findings.sort((a,b)=>Number(b.priority==='High')-Number(a.priority==='High')||b.count-a.count||a.key.localeCompare(b.key));
}
export function evidenceTarget(key:string){return 'report-finding-'+encodeURIComponent(key).replace(/%/g,'_');}
export function evidenceProject(r:Rec){return projectName(r);}
