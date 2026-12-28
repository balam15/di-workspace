export type EditorFacts={action:'open'|'renew'|'save'|'close';uid:string;project:string;fileId:string;version:number;format:'docx'|'xlsx'|'pptx';grant:string};
export type EditorClaim=EditorFacts & {aud:string;nonce:string;iat:number;exp:number};
export function signEditor(f:EditorFacts,k:string,now?:number):string;
export function verifyEditor(t:string,k:string,now?:number):EditorClaim;
export function matchScope(a:Pick<EditorFacts,'uid'|'project'|'fileId'|'version'|'format'>,b:Pick<EditorFacts,'uid'|'project'|'fileId'|'version'|'format'>):boolean;
export function classify(path:string,method:string,scope:{owner:string;path:string}):{kind:string;id?:string}|null;
