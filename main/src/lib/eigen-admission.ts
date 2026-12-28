import { canAccess, validProject, MAX_UPLOAD_FILE } from './workspace.ts';
import { deriveAdmissionKey, signAdmission } from './eigen-admission-wire.mjs';
export type AdmissionUser={id:string;username:string;role:string;status:string;source:string};
export type AdmissionFile={id:string;project:string;name:string;kind:string;version:number;size:number;members:string[]};
export class AdmissionError extends Error { readonly status:number; constructor(message:string,status:number){super(message);this.status=status;} }
export function parseAdmissionRequest(value:unknown):{project:string;id:string}{
 if(!value||typeof value!=='object'||Array.isArray(value))throw new AdmissionError('Invalid document request',400);
 const v=value as Record<string,unknown>;
 if(Object.keys(v).some(k=>k!=='project'&&k!=='id')||!validProject(v.project)||typeof v.id!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v.id))throw new AdmissionError('Invalid document request',400);
 return {project:v.project,id:v.id};
}
export function issueEigenAdmission(user:AdmissionUser,request:{project:string;id:string},file:AdmissionFile|undefined,secret:string){
 if(user.status!=='Active'||user.source!=='ldap')throw new AdmissionError('Active LDAP account required',403);
 if(user.role!=='Editor'&&user.role!=='Admin')throw new AdmissionError('Editor permission required',403);
 // No distinction between a nonexistent document and an unauthorized project.
 if(!file||file.id!==request.id||file.project!==request.project||file.kind!=='file'||!Array.isArray(file.members)||!canAccess(user.role,user.username,file.members))throw new AdmissionError('Document access not granted',403);
 const format=/\.(docx|xlsx|pptx)$/i.exec(file.name)?.[1]?.toLowerCase();
 if(format!=='docx'&&format!=='xlsx'&&format!=='pptx')throw new AdmissionError('Office documents only',415);
 if(!Number.isSafeInteger(file.version)||file.version<1||!Number.isSafeInteger(file.size)||file.size<1||file.size>MAX_UPLOAD_FILE)throw new AdmissionError('Invalid or oversized document version',422);
 if(!secret||secret.length<32)throw new AdmissionError('Admission service not configured',503);
 return signAdmission({uid:user.id,role:user.role,project:file.project,fileId:file.id,version:file.version,format},deriveAdmissionKey(secret));
}
