import { createHmac, randomBytes, timingSafeEqual, createHash } from 'node:crypto';
// Private operator import; never a browser session or a permission to modify S3.
export const MAX_OFFICE = 10 * 1024 * 1024;
const AUD = 'di-eigen-office-import-v1', TTL = 600;
const uuid = s => typeof s === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(s);
const hex = (s,n) => typeof s === 'string' && s.length === n && /^[a-f0-9]+$/.test(s);
const text = (s,n) => typeof s === 'string' && s.length>0 && s.length<=n && !/[\u0000-\u001f\u007f]/.test(s);
export function importKey(nativeKey) {
 if(!hex(nativeKey,64)) throw Error('Invalid native key');
 return createHmac('sha256',Buffer.from(nativeKey,'hex')).update(AUD).digest('hex');
}
export function digest(bytes){return createHash('sha256').update(bytes).digest('hex');}
function valid(c,now){return c && c.aud===AUD && c.purpose==='office-import' && c.source==='ldap' && c.permission==='edit' && ['Editor','Admin'].includes(c.role) && uuid(c.uid) && uuid(c.fileId) && text(c.project,160) && Number.isSafeInteger(c.version) && c.version>0 && ['docx','xlsx','pptx'].includes(c.format) && Number.isSafeInteger(c.size) && c.size>0 && c.size<=MAX_OFFICE && hex(c.sha256,64) && hex(c.nonce,32) && Number.isSafeInteger(c.iat) && Number.isSafeInteger(c.exp) && c.exp===c.iat+TTL && c.iat<=now+5 && now<c.exp;}
function mac(s,key){if(!hex(key,64))throw Error('Invalid import key');return createHmac('sha256',Buffer.from(key,'hex')).update(s).digest();}
export function signImport(f,key,now=Math.floor(Date.now()/1000)){
 const c={aud:AUD,purpose:'office-import',source:'ldap',permission:'edit',uid:f.uid,role:f.role,project:f.project,fileId:f.fileId,version:f.version,format:f.format,size:f.size,sha256:f.sha256,iat:now,exp:now+TTL,nonce:randomBytes(16).toString('hex')};
 if(!valid(c,now))throw Error('Invalid import facts');const b=Buffer.from(JSON.stringify(c)).toString('base64url');return b+'.'+mac(b,key).toString('base64url');
}
export function verifyImport(ticket,key,now=Math.floor(Date.now()/1000)){
 if(typeof ticket!=='string'||ticket.length>4096||! /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/.test(ticket))throw Error('Invalid import ticket');
 const [b,s]=ticket.split('.'), a=Buffer.from(s,'base64url'), e=mac(b,key);if(a.length!==e.length||a.toString('base64url')!==s||!timingSafeEqual(a,e))throw Error('Invalid signature');
 const bytes=Buffer.from(b,'base64url');if(bytes.toString('base64url')!==b)throw Error('Invalid ticket encoding');const c=JSON.parse(bytes.toString('utf8'));if(!valid(c,now))throw Error('Invalid or expired import claims');return c;
}
export function verifyBytes(c,bytes){if(bytes.byteLength!==c.size||digest(bytes)!==c.sha256)throw Error('Original bytes do not match proof');}
