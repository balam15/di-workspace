import type {Kind,Rec} from './model';
/** Create an editable new draft, not an implicit second resource or secret. */
export function duplicateRecord(kind:Kind,row:Rec,approvalKeys:readonly string[]=[]):Rec{
 const copy:Rec={...row};
 for(const k of ['id','createdAt','updatedAt','file_cert','file_key','file_csr','certificateInfo','docker0','docker_gwbridge','docker_swarm','docker_ingress','networkAuto','ip','ipAddress','ipaddr','host','source','instance','vault','sourceIP','sourceNAT','destIP','destNAT'])delete copy[k];
 if(kind==='server')Object.assign(copy,{status:'Unverified',monitoringTools:[],monitoringStatus:'Unknown'});
 if(kind==='ssl')Object.assign(copy,{cert:'Unverified',key:'Unverified',csr:'Unverified',enabled:'Unknown'});
 if(kind==='license'){for(const key of approvalKeys)copy[key]='No';copy.update='Not reviewed';delete copy.updated;}
 return copy;
}
/** Never request a key for non-Admin; server's existing download ACL is still authoritative. */
export function sslDownloadPlan(row:Rec,isAdmin:boolean){
 const result:{scope:'cert'|'csr'|'key';name:string}[]=[];
 for(const scope of ['cert','csr','key'] as const){if(scope==='key'&&!isAdmin)continue;const f=row['file_'+scope] as {status?:string;name?:string}|undefined;if(f?.status==='Uploaded to S3')result.push({scope,name:f.name||scope});}
 return result;
}
export function duplicateFilename(name:string){const at=name.lastIndexOf('.');return at>0?name.slice(0,at)+' - Copy'+name.slice(at):name+' - Copy';}
