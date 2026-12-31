export const PROJECT_FOLDERS = ["00_Assessment","01_Materi ITSC","02_Approval Prinsip","03_RFP","04_BR","05_Evaluasi Teknis","06_Final Scoring","07_BA Nego","08_Business Case","09_Materi BOD Meeting","10_Approval BOD","11_FPPB PR PO","12_Kontrak","13_Dokumen Implementasi","14_BA Implementasi","15_Training","16_Materi EAF","17_Materi Kick Off","18_reFPPB","19_Reklas","20_Renewal"] as const;
export const PROJECT_STATES = ["Not assessed","Planning","In progress","Operational","On hold","Completed"] as const;
export const PROJECT_TYPES = ["Implementation","BAU","Migration","Enhancement"] as const;
export type ProjectProfile = { name:string; owner:string; description:string; status:string; progress:number|null; target:string; members:string[]; pic?:string[]; project_type?:string; start_date?:string; owner_display?:string; pic_display?:string[] };
export type WorkspaceFile = {id:string; project:string; parent:string; name:string; kind:"folder"|"file"; size:number; version:number; updatedAt:string; owner:string; owner_display?:string};
export type FileVersion = {version:number; size:number; createdAt:string; owner:string; owner_display?:string};
export const MAX_FILE = 10*1024*1024; // browser editor limit
export const MAX_UPLOAD_FILE = 25*1024*1024; // document storage limit, below Nginx 32m
export const MAX_BULK_FILES = 50;
export const MAX_BULK_DOWNLOAD = 100*1024*1024;
export function validName(x:unknown,max=180): x is string { return typeof x==="string" && x===x.trim() && x.length>0 && x.length<=max && !/[\u0000-\u001f\u007f/\\]/.test(x) && x!=="." && x!==".."; }
export function canAccess(role:string,username:string,members:string[]) {return role==="Admin" || members.some(m=>m.toLowerCase()===username.toLowerCase());}
export function isEditableText(name:string) { return /\.(txt|md|yaml|yml|json|xml|sh|py|sql|conf|ini|log|csv|didoc)$/i.test(name) || /^(Dockerfile|Jenkinsfile)$/i.test(name); }

export const SYSTEM_FOLDERS = ["Knowledge Base","Procurement"] as const;
export function validProject(x:unknown): x is string {return typeof x==="string" && x===x.trim() && x.length>0 && x.length<=160 && !/[\u0000-\u001f\u007f]/.test(x) && x.toLowerCase()!=="unassigned";}
