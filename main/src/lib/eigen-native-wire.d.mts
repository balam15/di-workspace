export type AdmissionFacts = {uid:string;username:string;role:'Editor'|'Admin';project:string;fileId:string;version:number;format:'docx'|'xlsx'|'pptx'};
export type AdmissionClaims = AdmissionFacts & {aud:'di-eigen-native-session-check-v1';purpose:'native-session-check';source:'ldap';permission:'edit';iat:number;exp:number;nonce:string};
export function deriveAdmissionKey(secret:string):string;
export function signAdmission(facts:AdmissionFacts,key:string,now?:number):{ticket:string;expiresAt:number};
export function verifyAdmission(ticket:string,key:string,now?:number):AdmissionClaims;
