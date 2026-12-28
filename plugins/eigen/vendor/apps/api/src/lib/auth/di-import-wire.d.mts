export type ImportFacts={uid:string;role:'Editor'|'Admin';project:string;fileId:string;version:number;format:'docx'|'xlsx'|'pptx';size:number;sha256:string};
export type ImportClaims=ImportFacts & {aud:'di-eigen-office-import-v1';purpose:'office-import';source:'ldap';permission:'edit';iat:number;exp:number;nonce:string};
export const MAX_OFFICE:number;
export function importKey(nativeKey:string):string;
export function digest(bytes:Uint8Array):string;
export function signImport(f:ImportFacts,key:string,now?:number):string;
export function verifyImport(ticket:string,key:string,now?:number):ImportClaims;
export function verifyBytes(c:ImportClaims,bytes:Uint8Array):void;
