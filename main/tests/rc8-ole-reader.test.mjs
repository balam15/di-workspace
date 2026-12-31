import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {splitEmailThread} from '../src/lib/ole-email-reader-view.ts';
import {oleEmailReader} from '../src/lib/ole-email-reader.ts';
import {digest} from '../src/lib/ole-pilot.ts';
import {createHash} from 'node:crypto';
const read=p=>readFileSync(p,'utf8');
test('quoted email folds only when multiple headers agree, preserving every character',()=>{
 for(const nl of ['\r\n','\n','\r']){const current=['Hello team','', 'Please review.',''].join(nl)+nl;const prior=['From: Alice','Date: yesterday','To: Bob','Subject: Test','','Original text'].join(nl);const raw=current+prior;assert.deepEqual(splitEmailThread(raw),{current,previous:prior});assert.equal(Object.values(splitEmailThread(raw)).join(''),raw);}
});
test('ordinary From lines and incomplete headers do not hide body content',()=>{
 for(const body of ['', 'A\nFrom: London\nTo: Paris\n', 'From: Alice\nSent: today\nTo: Bob\nSubject: Hello\n','Hello\nFrom: Alice\nSent: today\nTo: Bob\n'])assert.deepEqual(splitEmailThread(body),{current:body,previous:''});
});
test('email reader rejects other attachment formats and malformed MSG',()=>{
 const file={kind:'docx',bytes:Buffer.from('not a message')};assert.throws(()=>oleEmailReader(file),/Only MSG/);const malformed={...file,kind:'msg'};const before=digest(malformed.bytes);assert.throws(()=>oleEmailReader(malformed));assert.equal(digest(malformed.bytes),before);
});
test('read-only MSG JSON is gated by same user, source version and exact marker; Word still signed',()=>{
 const api=read('src/app/api/onlyoffice-ole-pilot/route.ts');const branch=api.slice(api.indexOf("if(b.action==='child')"));assert.ok(branch.indexOf('parent.uid!==g.user.id')<branch.indexOf('oleEmailReader(selected.attachment)'));assert.ok(branch.indexOf('await bound(parent)')<branch.indexOf('oleEmailReader(selected.attachment)'));assert.ok(branch.indexOf('v.marker===b.marker')<branch.indexOf('oleEmailReader(selected.attachment)'));assert.match(branch,/selected\.attachment\.kind==='msg'\)return reply\(\{kind:'email'/);assert.match(branch,/return reply\(\{kind:'word',\.\.\.config\(child,file.title,x.u\)\}\)/);assert.match(api,/!parent\?\{zoom:-2,compactToolbar:true,hideRulers:true\}/);assert.doesNotMatch(api,/s3Put|\$executeRaw|UPDATE public/);
});
test('UI uses plain React text, no raw markup or external content, and only Word starts a child editor',()=>{
 const ui=read('src/components/OleEmbeddedReader.tsx'),pilot=read('src/components/OlePilotTab.tsx');assert.match(ui,/\{current\|\|'Plain-text body unavailable\.'\}/);assert.match(ui,/<details/);assert.match(ui,/\{previous\}/);assert.match(ui,/showModal\(\)/);assert.match(ui,/onCancel/);assert.match(ui,/setMaximized/);assert.match(ui,/setDark/);assert.match(ui,/aria-label="Close embedded document"/);assert.doesNotMatch(ui,/dangerouslySetInnerHTML|innerHTML|<iframe|<img|<a\s/);assert.match(pilot,/child.kind!=='word'/);assert.match(pilot,/markerSet.current.has\(guid\)/);
});
test('normal editor API is byte-identical to isolated fix baseline',()=>{assert.equal(createHash('sha256').update(read('src/app/api/onlyoffice/route.ts')).digest('hex'),'4a39385b3eabd5d244817dfc865daa035c850ea8959ebcc8251e1ace761bf26a');});
