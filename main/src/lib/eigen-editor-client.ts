import https from 'node:https';
import {createHash} from 'node:crypto';
import {EIGEN_TRANSPORT_CA} from './eigen-transport-ca';
export class EditorTransportError extends Error{constructor(message:string,public status=503){super(message);}}
export type EditorReply={status:number;headers:import('node:http').IncomingHttpHeaders;data:Buffer};
export async function editorRequest(action:'open'|'renew'|'save'|'close',proof:string,body?:Uint8Array,extra:Record<string,string>={}):Promise<EditorReply>{
 if(!EIGEN_TRANSPORT_CA.includes('-----BEGIN CERTIFICATE-----'))throw new EditorTransportError('Eigen TLS not configured');
 return new Promise((resolve,reject)=>{
  const bytes=body||new Uint8Array();
  const req=https.request({hostname:'10.230.89.12',port:3203,path:'/editor/'+action,method:'POST',ca:EIGEN_TRANSPORT_CA,rejectUnauthorized:true,minVersion:'TLSv1.2',agent:false,headers:{...extra,'Content-Type':'application/octet-stream','Content-Length':bytes.byteLength,'X-DI-Editor-Proof':proof}},res=>{
   const chunks:Buffer[]=[];let total=0;const status=res.statusCode||503;
   res.on('data',(chunk:Buffer)=>{total+=chunk.length;if(total>10*1024*1024){req.destroy(new EditorTransportError('Eigen response too large'));return;}chunks.push(chunk);});
   res.on('aborted',()=>reject(new EditorTransportError('Eigen response interrupted')));res.on('error',()=>reject(new EditorTransportError('Eigen response interrupted')));
   res.on('end',()=>{const data=Buffer.concat(chunks);if(status!==200&&status!==204){const code=[400,403,409,413,422,429].includes(status)?status:503;return reject(new EditorTransportError(code===503?'Eigen unavailable':data.toString('utf8').slice(0,250),code));}
    if(action==='save'&&status===200&&res.headers['x-di-export-sha256']!==createHash('sha256').update(data).digest('hex'))return reject(new EditorTransportError('Eigen export hash mismatch'));
    resolve({status,headers:res.headers,data});});
  });
  const timer=setTimeout(()=>req.destroy(new EditorTransportError('Eigen request timed out')),110000);req.on('close',()=>clearTimeout(timer));req.on('error',e=>reject(e instanceof EditorTransportError?e:new EditorTransportError('Eigen TLS connection failed')));req.end(bytes);
 });
}
