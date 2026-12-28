import https from 'node:https';
import { createHash } from 'node:crypto';
const MAX=40*1024*1024;
export class TransportError extends Error {constructor(message,status=503){super(message);this.status=status;}}
export function requestEigen({host='10.230.89.12',port=3203,ca,bytes,proof,native,format,version,timeout=100000}){
 return new Promise((resolve,reject)=>{
  if(typeof ca!=='string'||!ca.includes('-----BEGIN CERTIFICATE-----')||!bytes?.byteLength||bytes.byteLength>10*1024*1024){reject(new TransportError('Eigen transport not configured'));return;}
  const req=https.request({hostname:host,port,path:'/prepare',method:'POST',ca,rejectUnauthorized:true,minVersion:'TLSv1.2',agent:false,headers:{'Content-Type':'application/octet-stream','Content-Length':bytes.byteLength,'X-DI-Import-Proof':proof,'X-DI-Native-Proof':native}},res=>{
   const chunks=[];let total=0;const ok=res.statusCode===200,limit=ok?MAX:4096;
   res.on('data',chunk=>{total+=chunk.length;if(total>limit){req.destroy(new TransportError('Unexpected Eigen response size'));return;}chunks.push(chunk);});
   res.on('error',()=>reject(new TransportError('Eigen response interrupted')));
   res.on('aborted',()=>reject(new TransportError('Eigen response interrupted')));
   res.on('end',()=>{
    if(!ok){const status=[400,403,409,413,422,429].includes(res.statusCode)?res.statusCode:503;reject(new TransportError(status===409?'Eigen busy or working copy conflict; retry or contact operator':status===422?'Eigen conversion rejected the document':status===403?'Eigen authorization rejected':'Eigen transport unavailable',status));return;}
    const data=Buffer.concat(chunks),h=res.headers,sha=createHash('sha256').update(data).digest('hex');
    if(!data.length||h['x-di-export-sha256']!==sha||h['x-di-format']!==format||h['x-di-version']!==String(version)||!['created','existing'].includes(h['x-di-working-copy'])){reject(new TransportError('Invalid Eigen export identity'));return;}
    const warning=(v)=>typeof v==='string'&&v.length<=12000?v:'';
    resolve({data,workingCopy:h['x-di-working-copy'],sha,importWarning:warning(h['x-di-import-warning']),exportWarning:warning(h['x-di-export-warning'])});
   });
  });
  const timer=setTimeout(()=>req.destroy(new TransportError('Eigen preparation timed out')),timeout);
  req.on('close',()=>clearTimeout(timer));
  req.on('error',e=>reject(e instanceof TransportError?e:new TransportError('Eigen TLS connection failed')));
  req.end(bytes);
 });
}
