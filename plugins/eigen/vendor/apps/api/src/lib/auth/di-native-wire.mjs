import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

// Operator-mediated native session diagnostic; never a browser session or document write credential.
const AUD = 'di-eigen-native-session-check-v1';
const TTL = 120;
const LIMIT = 4096;
const text = (v, max) => typeof v === 'string' && v.length > 0 && v.length <= max && !/[\u0000-\u001f\u007f]/.test(v);
const b64 = v => typeof v === 'string' && /^[A-Za-z0-9_-]+$/.test(v);
const uuid = v => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
export function deriveAdmissionKey(secret) {
  if (typeof secret !== 'string' || secret.length < 32) throw new Error('Admission key unavailable');
  return createHmac('sha256', secret).update(AUD).digest('hex');
}
function keyBytes(key) {
  if (typeof key !== 'string' || !/^[a-f0-9]{64}$/.test(key)) throw new Error('Invalid admission key');
  return Buffer.from(key, 'hex');
}
function valid(c, now) {
  return c && c.aud === AUD && c.purpose === 'native-session-check' && c.source === 'ldap' &&
    c.permission === 'edit' && (c.role === 'Editor' || c.role === 'Admin') &&
    uuid(c.uid) && text(c.username,128) && text(c.project,160) && uuid(c.fileId) &&
    Number.isSafeInteger(c.version) && c.version > 0 && ['docx','xlsx','pptx'].includes(c.format) &&
    Number.isSafeInteger(c.iat) && Number.isSafeInteger(c.exp) && c.exp === c.iat + TTL &&
    c.iat <= now + 5 && now < c.exp && typeof c.nonce === 'string' && /^[a-f0-9]{32}$/.test(c.nonce);
}
export function signAdmission(facts, key, now = Math.floor(Date.now()/1000)) {
  const claims = { aud:AUD, purpose:'native-session-check', source:'ldap', permission:'edit',
    uid:facts.uid, username:facts.username, role:facts.role, project:facts.project, fileId:facts.fileId,
    version:facts.version, format:facts.format, iat:now, exp:now+TTL, nonce:randomBytes(16).toString('hex') };
  if (!valid(claims,now)) throw new Error('Invalid admission facts');
  const body = Buffer.from(JSON.stringify(claims)).toString('base64url');
  const sig = createHmac('sha256',keyBytes(key)).update(body).digest('base64url');
  return { ticket:`${body}.${sig}`, expiresAt:claims.exp };
}
export function verifyAdmission(ticket,key,now=Math.floor(Date.now()/1000)) {
  if (typeof ticket !== 'string' || ticket.length > LIMIT) throw new Error('Invalid admission ticket');
  const parts=ticket.split('.');
  if(parts.length!==2||!parts.every(b64)||parts[1].length!==43) throw new Error('Invalid admission ticket');
  const [body,sig]=parts;
  const expected=createHmac('sha256',keyBytes(key)).update(body).digest();
  const actual=Buffer.from(sig,'base64url');
  if(actual.length!==expected.length||actual.toString('base64url')!==sig||!timingSafeEqual(actual,expected)) throw new Error('Invalid admission signature');
  const decoded=Buffer.from(body,'base64url');
  if(decoded.toString('base64url')!==body) throw new Error('Invalid admission ticket');
  let claims;
  try { claims=JSON.parse(decoded.toString('utf8')); } catch { throw new Error('Invalid admission ticket'); }
  if(!valid(claims,now)) throw new Error('Invalid or expired admission claims');
  return claims;
}
