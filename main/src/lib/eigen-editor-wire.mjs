import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
const AUD='di-eigen-editor-v1';
const hex=(x,n)=>typeof x==='string'&&x.length===n&&/^[a-f0-9]+$/.test(x);
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(x);
const valid=(c,now)=>c&&c.aud===AUD&&['open','renew','save','close'].includes(c.action)&&uuid(c.uid)&&uuid(c.fileId)&&typeof c.project==='string'&&c.project.length>0&&c.project.length<=160&&['docx','xlsx','pptx'].includes(c.format)&&Number.isSafeInteger(c.version)&&c.version>0&&(c.action==='open'?c.grant==='':hex(c.grant,32))&&hex(c.nonce,32)&&Number.isSafeInteger(c.iat)&&c.exp===c.iat+120&&c.iat<=now+5&&now<c.exp;
function mac(s,k){if(!hex(k,64))throw Error('Invalid key');return createHmac('sha256',Buffer.from(k,'hex')).update(AUD+'\0'+s).digest();}
export function signEditor(f,k,now=Math.floor(Date.now()/1000)){const c={...f,aud:AUD,iat:now,exp:now+120,nonce:randomBytes(16).toString('hex')};if(!valid(c,now))throw Error('Invalid editor scope');const b=Buffer.from(JSON.stringify(c)).toString('base64url');return b+'.'+mac(b,k).toString('base64url');}
export function verifyEditor(t,k,now=Math.floor(Date.now()/1000)){if(typeof t!=='string'||t.length>4096||! /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/.test(t))throw Error('Invalid proof');const [b,s]=t.split('.'),a=Buffer.from(s,'base64url');if(a.toString('base64url')!==s||!timingSafeEqual(a,mac(b,k)))throw Error('Invalid signature');const c=JSON.parse(Buffer.from(b,'base64url').toString('utf8'));if(!valid(c,now))throw Error('Invalid claims');return c;}
export function matchScope(a,b){return a.uid===b.uid&&a.project===b.project&&a.fileId===b.fileId&&a.version===b.version&&a.format===b.format;}
// Exact route families; no owner listings, sharing, sign-in, search, user admin or general chat.
export function classify(path,method,scope){
 if(path.includes('%')||path.includes('\\')||path.includes('//')||path.split('/').some(s=>s==='.'||s==='..'))return null;
 const p=path.split('/').slice(1),get=method==='GET';
 if(get&&['/auth/get-session','/p/config'].includes(path))return {kind:'global'};
 if(get&&p[0]==='p'&&p[1]==='avatar'&&p.length===3)return {kind:'person',id:p[2]};
 if(method==='POST'&&['/p/users','/users/lookup'].includes(path))return {kind:'people'};
 if(get&&p[0]==='ws'&&p[1]==='collab'&&p.length===5&&p[2]===scope.owner&&p[3]==='default'&&p[4]===scope.path)return {kind:'ws'};
 if(p[0]==='collab'&&p[1]===scope.owner&&p[2]==='default'&&p[3]===scope.path){
  if(get&&((p.length===5&&['info','state','comments'].includes(p[4]))||(p.length===6&&p[4]==='comments'&&p[5]==='search')))return {kind:'doc'};
  if(method==='PATCH'&&p.length===7&&p[4]==='comments'&&p[6]==='status')return {kind:'doc'};
 }
 if(p[1]!==scope.owner||p[2]!=='default')return null;
 if(p[0]==='drive'&&['folder','file'].includes(p[3])&&p[4]){
  const id=p[4];
  if(get&&p.length===5)return {kind:'child',id};
  if(get&&p[3]==='file'&&((p.length===6&&['download','preview'].includes(p[5]))||(p.length===7&&p[5]==='embed')))return {kind:'child',id};
  if(method==='POST'&&p[3]==='file'&&p.length===5&&id!==scope.path)return {kind:'media',id};
  if(method==='POST'&&p[3]==='folder'&&p.length===7&&p[5]==='create'&&p[6]==='chat'&&id!==scope.path)return {kind:'chatfolder',id};
 }
 if(p[0]==='chat'&&p[3]&&p[4]==='messages'&&((p.length===5&&['GET','POST'].includes(method))||(p.length===6&&['PATCH','DELETE'].includes(method))))return {kind:'comment',id:p[3]};
 return null;
}
