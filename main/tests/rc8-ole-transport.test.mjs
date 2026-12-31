import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {BASE,ORIGIN,derive,sign,checkDownload,scopeToken,readScope,callbackPayload} from '../src/lib/onlyoffice-wire.mjs';
const pilot=readFileSync('src/app/api/onlyoffice-ole-pilot/route.ts','utf8');
const office=readFileSync('src/app/api/onlyoffice/route.ts','utf8');
const pilotBase=ORIGIN+'/di-inventory/api/onlyoffice-ole-pilot';
const secret='test-only-secret-'.repeat(3);
test('normal Office route identical to pre-pilot implementation',()=>{
 assert.equal(createHash('sha256').update(office).digest('hex'),'4a39385b3eabd5d244817dfc865daa035c850ea8959ebcc8251e1ace761bf26a');
 assert.doesNotMatch(office,/ole-pilot|pilotContent|pilotDiscard/);
});
test('pilot has separate transport and does not trust proxy pathname normalization',()=>{
 assert.ok(pilot.includes("const PILOT_BASE=ORIGIN+'/di-inventory/api/onlyoffice-ole-pilot'"));
 assert.ok(pilot.includes("url:PILOT_BASE+'?action=ole-pilot-content'"));
 assert.ok(pilot.includes("callbackUrl:PILOT_BASE+'?action=ole-pilot-discard'"));
 assert.doesNotMatch(pilot,/\.pathname/);
 assert.match(pilot,/await bound\(s\)/);
 assert.match(pilot,/callbackPayload\(/);
 assert.doesNotMatch(pilot,/s3Put|\$executeRaw|INSERT INTO|UPDATE public/);
});
test('pilot transport requires URL-bound server token and refuses normal-route, tampered or missing JWT',()=>{
 const url=pilotBase+'?action=ole-pilot-content&scope=sample';
 const jwt='Bearer '+sign({payload:{url}},derive(secret,'jwt'));
 assert.doesNotThrow(()=>checkDownload(jwt,url,secret));
 for(const other of [url.replace('sample','different'),url.replace('ole-pilot-content','download'),BASE+'?action=ole-pilot-content&scope=sample'])assert.throws(()=>checkDownload(jwt,other,secret));
 assert.throws(()=>checkDownload(null,url,secret));
 assert.ok(pilot.includes("checkDownload(req.headers.get('authorization'),PILOT_BASE+'?action=ole-pilot-content&scope='"));
});
test('normal and pilot scopes and callback keys cannot be interchanged',()=>{
 const scope={uid:'user',project:'NGA',id:'7e68d79d-ed27-4713-be49-06742e5b4810',version:1,format:'docx',key:'a'.repeat(64)};
 const normal=scopeToken(scope,secret),experimental=sign({...scope,aud:'di-ole-pilot'},derive(secret,'ole-pilot-scope-v1'));
 assert.throws(()=>readScope(experimental,secret));assert.throws(()=>checkDownload('Bearer '+normal,pilotBase,secret));
 const body={key:'b'.repeat(64),status:2,url:ORIGIN+'/di-office/cache/files/b/output.docx'};
 const signed=sign({payload:body},derive(secret,'jwt'));
 assert.equal(callbackPayload({...body,token:signed},null,secret).key,body.key);
 assert.throws(()=>callbackPayload({...body,key:scope.key,token:signed},null,secret));
 assert.match(pilot,/event.key!==s.key/);
});
