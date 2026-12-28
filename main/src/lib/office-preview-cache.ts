// Ephemeral, bounded cache for already-authorized, immutable workspace versions.
// Call only after authentication, project ACL, file/version and storage checks.
const TTL=5*60*1000,MAX_BYTES=32*1024*1024,MAX_ENTRIES=16;
type Entry={bytes:Uint8Array<ArrayBuffer>;expires:number;timer:ReturnType<typeof setTimeout>};
const entries=new Map<string,Entry>();let total=0;
function remove(key:string){const entry=entries.get(key);if(!entry)return;clearTimeout(entry.timer);total-=entry.bytes.byteLength;entries.delete(key);}
export async function cachedOfficePreview(key:string,signal:AbortSignal,render:()=>Promise<Uint8Array<ArrayBuffer>>):Promise<{pdf:Uint8Array<ArrayBuffer>;hit:boolean}>{
 if(signal.aborted)throw new Error('Preview cancelled');
 if(process.env.DI_OFFICE_PREVIEW_CACHE==='off')return {pdf:await render(),hit:false};
 const previous=entries.get(key);
 if(previous){if(previous.expires>Date.now()){entries.delete(key);entries.set(key,previous);return {pdf:previous.bytes.slice(),hit:true};}remove(key);}
 const pdf=await render();
 if(signal.aborted)return {pdf,hit:false};
 if(pdf.byteLength<=MAX_BYTES){remove(key);while(entries.size>=MAX_ENTRIES||total+pdf.byteLength>MAX_BYTES){const oldest=entries.keys().next().value;if(oldest===undefined)break;remove(oldest);}const timer=setTimeout(()=>remove(key),TTL);timer.unref();entries.set(key,{bytes:pdf.slice(),expires:Date.now()+TTL,timer});total+=pdf.byteLength;}
 return {pdf,hit:false};
}
