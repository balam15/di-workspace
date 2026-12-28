export class TransportError extends Error {status:number;constructor(message:string,status?:number);}
export function requestEigen(opts:{host?:string;port?:number;ca:string;bytes:Uint8Array;proof:string;native:string;format:string;version:number;timeout?:number}):Promise<{data:Buffer;workingCopy:'created'|'existing';sha:string;importWarning:string;exportWarning:string}>;
