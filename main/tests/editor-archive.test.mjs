import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {checkOfficeZip,MAX_EDITOR_FILE} from '../src/lib/editor-archive.ts';
const fixture=kind=>readFileSync(new URL(`./fixtures/editor-sample.${kind}`,import.meta.url));
for(const kind of ['xlsx','docx','pptx'])test('valid '+kind+' archive, reject wrong format and truncation',()=>{
 const bytes=fixture(kind);assert.ok(checkOfficeZip(bytes,kind).has('[Content_Types].xml'));
 assert.throws(()=>checkOfficeZip(bytes,kind==='xlsx'?'docx':'xlsx'));
 assert.throws(()=>checkOfficeZip(bytes.subarray(0,bytes.length-7),kind));
});
test('archive size and inconsistent ZIP entry rejected',()=>{
 assert.throws(()=>checkOfficeZip(new Uint8Array(MAX_EDITOR_FILE+1),'xlsx'));
 const b=Buffer.from(fixture('xlsx'));b[8]=99;assert.throws(()=>checkOfficeZip(b,'xlsx'));
});
test('editor saves through existing authorized version API; iframe has opaque sandbox',()=>{
 const api=readFileSync('src/app/api/workspace/route.ts','utf8');
 assert.ok(api.includes('guard("Editor")'));assert.ok(api.includes('await allowed(project,g.user)'));assert.ok(api.includes('existing.version!==Number(form.get("version"))'));assert.ok(api.includes('checkOfficeZip(bytes'));
 const ui=readFileSync('src/components/DocumentEditor.tsx','utf8');
 assert.ok(ui.includes('sandbox="allow-scripts"'));assert.ok(!ui.includes('allow-same-origin'));assert.ok(ui.includes('e.origin!=="null"'));assert.ok(ui.includes('e.source!==frame.current?.contentWindow'));assert.ok(ui.includes('m.version!==version.current'));
});
