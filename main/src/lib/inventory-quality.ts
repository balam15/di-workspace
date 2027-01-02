import type { Rec } from './model.ts';
import { compareValues, family, monitoringState, capacity } from './inventory-view.ts';
import { platformFamilies } from './technology.ts';
export type ResourceClass = 'vm'|'physical'|'endpoint'|'managed'|'pending'|'unclassified';
export const RESOURCE_CLASSES: Record<ResourceClass,string> = {vm:'Virtual machine',physical:'Physical server',endpoint:'Virtual endpoint',managed:'Managed / cloud resource',pending:'Pending inventory scope',unclassified:'Unclassified resource'};
const text = (v: unknown) => String(v ?? '').trim().toLowerCase();
export function resourceClass(r: Rec): ResourceClass {
  const type=text(r.resourceType), infra=text(r.virtualization), source=text(r.source);
  if (type==='service scope'||text(r.recordKind)==='pending cloud scope'||source.includes('inventory pending')||/\(scope only\)$/i.test(String(r.host??'').trim())) return 'pending';
  if (type==='virtual endpoint'||infra==='virtual endpoint') return 'endpoint';
  if (type==='physical server'||infra==='bare metal') return 'physical';
  if (type==='virtual machine'||['aws ec2','azure vm'].includes(infra)) return 'vm';
  if (/^(managed |kubernetes cluster$|container registry$|cloud workload$)/.test(type)||infra==='managed cloud service') return 'managed';
  if (['vmware','hyper-v','nutanix ahv','nutanix'].includes(infra)) return 'vm';
  const platforms=platformFamilies(r.platform);
  if (['aws','microsoft azure','google cloud'].includes(infra)) {
    if (platforms.some(p=>['Amazon EC2','Azure Virtual Machines'].includes(p))) return 'vm';
    if (platforms.some(p=>/^(Amazon |AWS |Azure |GKE$)/.test(p))) return 'managed';
  }
  return 'unclassified';
}
export const isHost = (r:Rec) => ['vm','physical'].includes(resourceClass(r));
export const isMonitoringEligible = (r:Rec) => isHost(r)||resourceClass(r)==='managed';
export function ipv4s(value:unknown):string[] {
  const matches=String(value??'').match(/(?<![\w.])\d{1,3}(?:\.\d{1,3}){3}(?![\w.])/g)||[];
  return [...new Set(matches.filter(ip=>ip.split('.').every(n=>Number(n)<=255&&String(Number(n))===n)))].sort();
}
export function stagingSites(r:Rec):string[] {return [...new Set(ipv4s(r.ip).flatMap(ip=>ip.startsWith('10.220.128.')?['DC']:ip.startsWith('10.225.128.')?['DR']:[]))];}
const hostname=(r:Rec)=>{const h=text(r.host).replace(/\.$/,'');return /^(?:unknown|tbc|n\/?a|unassigned|none|-+)$/.test(h)||!/^[a-z0-9][a-z0-9_.-]*$/.test(h)||resourceClass(r)==='pending'?'':h;};
export type DuplicateInfo={count:number; ips:string[]; differentIp:boolean; stagingMixed:boolean};
export function duplicateIndex(rows:Rec[]):Map<Rec,DuplicateInfo> {
  const groups=new Map<string,Rec[]>(), result=new Map<Rec,DuplicateInfo>();
  for(const row of rows){const h=hostname(row);if(h){const group=groups.get(h)||[];group.push(row);groups.set(h,group);}}
  for(const group of groups.values()){
    if(group.length<2)continue;
    const sets=group.map(r=>ipv4s(r.ip)).filter(x=>x.length);
    const ips=[...new Set(sets.flat())].sort();
    const differentIp=new Set(sets.map(x=>x.join(','))).size>1;
    const stagingMixed=ips.some(ip=>/^10\.(220|225)\.128\./.test(ip))&&ips.some(ip=>!/^10\.(220|225)\.128\./.test(ip));
    const info={count:group.length,ips,differentIp,stagingMixed};for(const row of group)result.set(row,info);
  }
  return result;
}
const ACTION_KEYS=["unmonitored","conflict","staging","unknown","duplicate","os","capacity","class:unclassified","class:pending"] as const;
export const QUALITY_FILTERS:Record<string,string>={...Object.fromEntries(Object.entries(RESOURCE_CLASSES).map(([k,v])=>['class:'+k,v])),clear:'No flagged exceptions','os-complete':'Host OS complete','capacity-complete':'Host capacity complete','hostname-unique':'No recorded duplicate hostname','no-staging':'No recorded staging IP',classified:'Resource classified','actual-inventory':'Actual inventory','monitor-gap':'Monitoring unknown / not monitored','other-duplicate':'Other duplicate hostname',actionable:'Resources requiring review',eligible:'Monitoring applicable',excluded:'Monitoring not applicable / pending',recorded:'Monitoring recorded',unmonitored:'Confirmed not monitored',unknown:'Monitoring unknown',duplicate:'Duplicate hostname',conflict:'Duplicate hostname · different IP',staging:'Staging IP',os:'Host OS incomplete',capacity:'Host capacity incomplete'};
export function qualityMatches(r:Rec, filter:string, duplicates:Map<Rec,DuplicateInfo>):boolean {
  if(!filter)return true;
  if(filter.startsWith('and:')) {try {const parts=JSON.parse(filter.slice(4));return Array.isArray(parts)&&parts.length>0&&parts.length<=12&&parts.every(k=>typeof k==='string'&&!k.startsWith('and:')&&qualityMatches(r,k,duplicates));} catch {return false;}}
  if(filter.startsWith('class:'))return resourceClass(r)===filter.slice(6);
  if(filter.startsWith('env:'))return (String(r.env||'Unknown'))===filter.slice(4);
  if(filter.startsWith('app:'))return (String(r.app||'Unknown'))===filter.slice(4);
  switch(filter){
    case 'clear':return !qualityMatches(r,'actionable',duplicates);
    case 'os-complete':return isHost(r)&&!qualityMatches(r,'os',duplicates);
    case 'capacity-complete':return isHost(r)&&!qualityMatches(r,'capacity',duplicates);
    case 'hostname-unique':return !qualityMatches(r,'duplicate',duplicates);
    case 'no-staging':return !qualityMatches(r,'staging',duplicates);
    case 'classified':return !qualityMatches(r,'class:unclassified',duplicates);
    case 'actual-inventory':return !qualityMatches(r,'class:pending',duplicates);
    case 'monitor-gap':return qualityMatches(r,'unmonitored',duplicates)||qualityMatches(r,'unknown',duplicates);
    case 'other-duplicate':return duplicates.has(r)&&!duplicates.get(r)?.differentIp;
    case 'actionable':return ACTION_KEYS.some(k=>qualityMatches(r,k,duplicates));
    case 'eligible':return isMonitoringEligible(r);
    case 'excluded':return !isMonitoringEligible(r);
    case 'recorded':return isMonitoringEligible(r)&&monitoringState(r)==='Recorded';
    case 'unmonitored':return isMonitoringEligible(r)&&monitoringState(r)==='Not monitored';
    case 'unknown':return isMonitoringEligible(r)&&monitoringState(r)==='Unknown';
    case 'duplicate':return duplicates.has(r);
    case 'conflict':return !!duplicates.get(r)?.differentIp;
    case 'staging':return resourceClass(r)!=='pending'&&stagingSites(r).length>0;
    case 'os':return isHost(r)&&/^(?:unknown|tbc|n\/?a|unassigned|none|[-–—]+)$/i.test(text(family(r,'os')));
    case 'capacity':return isHost(r)&&(['cpu','memory'] as const).some(k=>capacity([r],k).missing>0||Number(r[k])<=0);
    default:return false;
  }
}
export function qualitySummary(rows:Rec[],duplicates:Map<Rec,DuplicateInfo>){
  const count=(key:string)=>rows.filter(r=>qualityMatches(r,key,duplicates)).length;
  const classes=Object.fromEntries(Object.keys(RESOURCE_CLASSES).map(k=>[k,count('class:'+k)])) as Record<ResourceClass,number>;
  return {classes,affected:count('actionable'),eligible:count('eligible'),excluded:count('excluded'),recorded:count('recorded'),notMonitored:count('unmonitored'),unknown:count('unknown'),duplicate:count('duplicate'),conflict:count('conflict'),staging:count('staging'),os:count('os'),capacity:count('capacity')};
}
export function projectOrder(a:Rec,b:Rec){return compareValues(a.project,b.project)||compareValues(a.host||a.app,b.host||b.app)||compareValues(a.ip,b.ip);}
export type QualityFinding={key:string;label:string;count:number;priority:'High'|'Review'|'Info';action:string;owner:string};
export function qualityFindings(s:ReturnType<typeof qualitySummary>):QualityFinding[]{return [
  {key:'unmonitored',label:'Confirmed not monitored',count:s.notMonitored,priority:'High',action:'Onboard to the applicable monitoring tool; confirm telemetry and alert delivery.',owner:'Monitoring / resource owner'},
  {key:'conflict',label:'Duplicate hostname · different IP',count:s.conflict,priority:'High',action:'Compare staging and production records with IPAM/CMDB and the owner; reconcile only after verification.',owner:'Infrastructure / Network'},
  {key:'staging',label:'Staging IP retained',count:s.staging,priority:'Review',action:'Confirm migration status and replace staging IP only when production IP is verified.',owner:'Infrastructure / Network'},
  {key:'unknown',label:'Monitoring not confirmed',count:s.unknown,priority:'Review',action:'Check tool inventory and record actual coverage or explicitly mark Not monitored.',owner:'Monitoring / resource owner'},
  {key:'duplicate',label:'Duplicate hostname (all)',count:s.duplicate,priority:'Review',action:'Review duplicate records, including same-IP entries; do not delete automatically.',owner:'Inventory owner'},
  {key:'os',label:'Host OS incomplete',count:s.os,priority:'Review',action:'Confirm OS/version for VM and physical hosts only.',owner:'Server owner'},
  {key:'capacity',label:'Host capacity incomplete',count:s.capacity,priority:'Review',action:'Confirm missing or invalid vCPU/memory for hosts only.',owner:'Server owner'},
  {key:'class:unclassified',label:'Resource type unclassified',count:s.classes.unclassified,priority:'Review',action:'Classify as VM, physical, endpoint or managed service before assessing coverage.',owner:'Inventory owner'},
  {key:'class:pending',label:'Pending cloud inventory scope',count:s.classes.pending,priority:'Review',action:'Populate actual resource IDs, type and monitoring ownership; do not count scope placeholders as hosts.',owner:'Cloud owner'},
];}

// Preserve the scope of a clicked count, including a previous quality filter.
export function qualityParts(filter:string):string[]{
 if(!filter)return [];
 if(!filter.startsWith('and:'))return [filter];
 try{const parts=JSON.parse(filter.slice(4));return Array.isArray(parts)?parts.filter((k):k is string=>typeof k==='string'&&!k.startsWith('and:')).slice(0,12):[];}catch{return [];}
}
export function combineQuality(current:string,next:string):string {const parts=[...new Set([...qualityParts(current),...qualityParts(next)])];return parts.length>1?'and:'+JSON.stringify(parts):parts[0]||'';}
