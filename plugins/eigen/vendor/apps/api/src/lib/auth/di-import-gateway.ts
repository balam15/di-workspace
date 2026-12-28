// Dedicated server-to-server transport. No native HTTP routes, static files or WebSocket are mounted here.
import { ApiError } from '../core/errors';
import { readBoundedBodyBytes } from '../core/http';
import { checkDiNative } from './di-native-check';
import { importDiOffice } from './di-office-import';
import { importKey, MAX_OFFICE, verifyBytes, verifyImport } from './di-import-wire.mjs';
import { verifyAdmission } from './di-native-wire.mjs';
import { sameDocument } from './di-transport-policy.mjs';
import {editorFetch,editorWebsocket} from './di-editor-gateway';
let active=false;
export function startDiImportGateway(){
 if(process.env.DI_IMPORT_GATEWAY!=='1')return null;
 const key=process.env.DI_NATIVE_CHECK_KEY||'';
 if(!/^[a-f0-9]{64}$/.test(key))throw Error('Import gateway signing key unavailable');
 const service=Bun.serve<any>({websocket:editorWebsocket,hostname:'0.0.0.0',port:8443,maxRequestBodySize:MAX_OFFICE,idleTimeout:120,
  tls:{cert:Bun.file('/run/di-import-tls/server.crt'),key:Bun.file('/run/di-import-tls/server.key')},
  async fetch(request,server){
   const url=new URL(request.url);
   if(url.pathname!=="/prepare"&&url.pathname!=="/health"&&url.pathname!=="/auth/get-session")return editorFetch(request,server,key);
   const reply=(message:string,status:number)=>new Response(message,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
   if(url.pathname!=='/prepare'||url.search||request.method!=='POST'||request.headers.has('upgrade'))return reply('Not found',404);
   if(request.headers.has('origin')||request.headers.has('cookie')||request.headers.get('content-type')!=='application/octet-stream')return reply('Server transport only',403);
   const proof=request.headers.get('x-di-import-proof')||'',native=request.headers.get('x-di-native-proof')||'';
   let claim,identity;
   try{claim=verifyImport(proof,importKey(key));identity=verifyAdmission(native,key);if(!sameDocument(claim,identity))throw Error('Scope mismatch');}catch{return reply('Invalid or expired proof',403);}
   if(request.headers.get('content-length')!==String(claim.size))return reply('Invalid body length',400);
   if(active)return reply('Office preparation busy; retry',409);active=true;
   try{
    const bytes=await readBoundedBodyBytes(request,MAX_OFFICE);
    try{verifyBytes(claim,bytes);verifyAdmission(native,key);verifyImport(proof,importKey(key));}catch{return reply('Invalid body or expired proof',422);}
    // Use the already runtime-validated provisioning path; no native session leaves the engine.
    await checkDiNative({ticket:native});
    return await importDiOffice(new Request('http://eigen/di-office/import',{method:'POST',headers:{'content-type':'application/octet-stream','x-di-import-proof':proof,'content-length':String(bytes.byteLength)},body:Uint8Array.from(bytes)}));
   }catch(e){if(e instanceof ApiError)return reply(e.status<500?e.message:'Office preparation unavailable',e.status);console.error('[di-import-gateway] failed',e instanceof Error?e.name:'Unknown');return reply('Office preparation unavailable',503);}finally{active=false;}
  }
 });
 console.log('[di-import-gateway] TLS transport ready; document-scoped editor gateway active');return service;
}
