import {createHmac, timingSafeEqual} from 'node:crypto';
export const ORIGIN='https://repo.maybank.co.id';
export const BASE=ORIGIN+'/di-inventory/api/onlyoffice';
export const MAX_OFFICE=10*1024*1024;
export function derive(secret,purpose){if(typeof secret!=='string'||secret.length<32)throw Error('Office secret unavailable');return createHmac('sha256',secret).update('di-workspace-onlyoffice-v1:'+purpose).digest('hex');}
export function sign(payload,secret){const enc=x=>Buffer.from(JSON.stringify(x)).toString('base64url');const data=enc({alg:'HS256',typ:'JWT'})+'.'+enc(payload);return data+'.'+createHmac('sha256',secret).update(data).digest('base64url');}
export function verify(token,secret,now=Math.floor(Date.now()/1000)){
 if(typeof token!=='string'||token.length>65536||!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token))throw Error('Invalid token');
 const [h,p,s]=token.split('.');const header=JSON.parse(Buffer.from(h,'base64url').toString('utf8'));if(header.alg!=='HS256')throw Error('Invalid algorithm');
 const expected=createHmac('sha256',secret).update(h+'.'+p).digest();const actual=Buffer.from(s,'base64url');if(actual.length!==expected.length||!timingSafeEqual(actual,expected))throw Error('Invalid signature');
 const x=JSON.parse(Buffer.from(p,'base64url').toString('utf8'));if(!x||typeof x!=='object'||Array.isArray(x))throw Error('Invalid payload');
 if(x.exp!==undefined&&(!Number.isSafeInteger(x.exp)||x.exp<=now))throw Error('Expired token');if(x.nbf!==undefined&&(!Number.isSafeInteger(x.nbf)||x.nbf>now))throw Error('Early token');return x;
}
export function documentKey(secret,id,version,objectKey){return createHmac('sha256',derive(secret,'key')).update(JSON.stringify([id,version,objectKey])).digest('hex');}
export function scopeToken(scope,secret,now=Math.floor(Date.now()/1000)){return sign({...scope,aud:'di-office-document',iat:now,exp:now+12*3600},derive(secret,'scope'));}
export function readScope(token,secret,now=Math.floor(Date.now()/1000)){const p=verify(token,derive(secret,'scope'),now);if(p.aud!=='di-office-document'||!Number.isSafeInteger(p.exp)||!Number.isSafeInteger(p.version)||p.version<1||!['docx','xlsx','pptx','pdf'].includes(p.format)||(p.mode!==undefined&&!['edit','view'].includes(p.mode))||typeof p.project!=='string'||!p.project||p.project.length>160||typeof p.uid!=='string'||!p.uid||typeof p.id!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(p.id)||typeof p.key!=='string'||!/^[a-f0-9]{64}$/.test(p.key))throw Error('Invalid scope');return p;}
export function callbackPayload(body,header,secret){const token=typeof body.token==='string'?body.token:(header||'').replace(/^Bearer /i,'');const signed=verify(token,derive(secret,'jwt'));const payload=signed.payload??signed;if(signed.operation!==undefined&&signed.operation!=='callback')throw Error('Invalid operation');if(!payload||typeof payload!=='object'||payload.key!==body.key||payload.status!==body.status||payload.url!==body.url||typeof payload.key!=='string'||!Number.isInteger(payload.status))throw Error('Unsigned callback fields');return payload;}
export function checkDownload(header,url,secret){if(!/^Bearer /i.test(header||''))throw Error('Missing server token');const x=verify(header.slice(7),derive(secret,'jwt'));if(x.operation!==undefined&&x.operation!=='download')throw Error('Invalid operation');if((x.payload??x).url!==url)throw Error('Unsigned download URL');}
export function safeExportUrl(raw){if(typeof raw!=='string'||raw.length>8192)throw Error('Invalid output URL');const u=new URL(raw);if(u.origin!==ORIGIN||u.username||u.password||u.hash||!u.pathname.startsWith('/di-office/cache/files/')||/%(?:2f|5c|2e|00)/i.test(u.pathname))throw Error('Untrusted output URL');return u.href;}
