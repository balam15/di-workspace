import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHmac} from 'node:crypto';
import {officePreviewKind,previewPassword,renderOfficePreview,OfficePreviewError} from '../src/lib/office-preview.ts';
const doc=readFileSync('tests/fixtures/editor-sample.docx');
const ppt=readFileSync('tests/fixtures/editor-sample.pptx');
const xlsx=readFileSync('tests/fixtures/editor-sample.xlsx');
const pdf=new TextEncoder().encode('%PDF-1.7\nTest response\n%%EOF');
process.env.APP_SECRET='a'.repeat(64);
const signal=new AbortController().signal;
const good=()=>new Response(pdf,{headers:{'content-type':'application/pdf'}});
test('Office preview extension and shared key derivation',()=>{assert.equal(officePreviewKind('Doc.DOCX'),'docx');assert.equal(officePreviewKind('Slide.pptx'),'pptx');assert.equal(officePreviewKind('a.xlsx'),null);assert.equal(previewPassword(process.env.APP_SECRET),createHmac('sha256',process.env.APP_SECRET).update('di-office-renderer-v1').digest('hex'));});
test('Office preview forwards unmodified DOCX, PPTX and embedded XLSX bytes only to fixed internal renderer',async()=>{for(const [kind,input] of [['docx',doc],['pptx',ppt],['xlsx',xlsx]]){const before=Buffer.from(input);const out=await renderOfficePreview(kind,async()=>input,signal,async(url,opts)=>{assert.equal(url,'http://10.89.0.250:3000/forms/libreoffice/convert');assert.equal(opts.redirect,'error');assert.match(opts.headers.Authorization,/^Basic /);assert.equal(opts.body.get('files').name,`document.${kind}`);assert.deepEqual(Buffer.from(await opts.body.get('files').arrayBuffer()),before);return good();});assert.deepEqual(out,pdf);assert.deepEqual(input,before);}});
test('Office preview limits concurrent S3 reads and rejects busy requests',async()=>{let release;const wait=new Promise(r=>{release=r});const p=renderOfficePreview('docx',async()=>{await wait;return doc},signal,async()=>good());try{await assert.rejects(renderOfficePreview('docx',async()=>{throw Error('must not read')},signal),e=>e instanceof OfficePreviewError&&e.status===429);}finally{release();await p;}});
test('Office preview rejects invalid source, non-PDF, oversized output and renderer outage',async()=>{await assert.rejects(renderOfficePreview('docx',async()=>new Uint8Array(12),signal,async()=>{throw Error('must not fetch')}),e=>e.status===422);await assert.rejects(renderOfficePreview('docx',async()=>doc,signal,async()=>new Response('html',{headers:{'content-type':'text/html'}})),e=>e.status===502);await assert.rejects(renderOfficePreview('docx',async()=>doc,signal,async()=>new Response('not PDF',{headers:{'content-type':'application/pdf'}})),e=>e.status===502);await assert.rejects(renderOfficePreview('docx',async()=>doc,signal,async()=>new Response(new Uint8Array(10*1048576+1),{headers:{'content-type':'application/pdf'}})),e=>e.status===413);await assert.rejects(renderOfficePreview('docx',async()=>doc,signal,async()=>{throw Error('offline')}),e=>e.status===503);assert.deepEqual(await renderOfficePreview('docx',async()=>doc,signal,async()=>good()),pdf);});
test('Preview route reuses project ACL and exact stored version; frontend disables Office writes',()=>{const api=readFileSync('src/app/api/workspace/route.ts','utf8'),ui=readFileSync('src/components/DocumentEditor.tsx','utf8');assert.ok(api.indexOf('await allowed(project,g.user)')<api.indexOf('await cachedOfficePreview('));assert.ok(api.indexOf('WHERE id=${id} AND version=${version}')<api.indexOf('await cachedOfficePreview('));assert.match(api,/cacheKey=JSON.stringify\(\[project,id,version,v.endpoint,v.bucket,v.object_key,kind\]\)/);assert.match(api,/renderOfficePreview\(kind,\(\)=>s3Get\(cfg,v.object_key,MAX_FILE\),req.signal\)/);assert.match(ui,/canEdit&&!officePreview/);assert.match(ui,/u.searchParams.set\("action","preview"\)/);assert.match(ui,/name:officePreview\?`\$\{file.name\}.pdf`/);});

// Test the real Node HTTP transport, without requiring Gotenberg or the Next runtime.
import {createServer} from 'node:http';
import {postOfficeMultipart} from '../src/lib/office-preview.ts';
async function withServer(handler,run){
 const server=createServer(handler);
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
 try{await run(`http://127.0.0.1:${server.address().port}/forms/libreoffice/convert`);}finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
}
test('Native HTTP transport sends exact multipart Office bytes, authorization and content length',async()=>{
 for(const [kind,input] of [['docx',doc],['pptx',ppt],['xlsx',xlsx]]){
  let received;
  await withServer(async(req,res)=>{const chunks=[];for await(const c of req)chunks.push(c);received={method:req.method,headers:req.headers,body:Buffer.concat(chunks),url:req.url};res.writeHead(200,{'content-type':'application/pdf'});res.end(pdf);},async(url)=>{
   const out=await renderOfficePreview(kind,async()=>input,signal,(_url,options)=>postOfficeMultipart(url,options));
   assert.deepEqual(out,pdf);
   assert.equal(received.method,'POST');assert.equal(received.url,'/forms/libreoffice/convert');
   assert.equal(received.headers.authorization,'Basic '+Buffer.from('workspace:'+previewPassword(process.env.APP_SECRET)).toString('base64'));
   assert.equal(Number(received.headers['content-length']),received.body.length);
   const boundary=received.headers['content-type'].split('boundary=')[1];
   const start=received.body.indexOf('\r\n\r\n')+4;
   const end=received.body.length-Buffer.byteLength(`\r\n--${boundary}--\r\n`);
   assert.match(received.body.subarray(0,start).toString(),new RegExp(`filename="document\\.${kind}"`));
   assert.deepEqual(received.body.subarray(start,end),input);
  });
 }
});
test('Native transport does not follow redirects; preserves HTTP error and rejects oversized responses',async()=>{
 const cases=[{status:302,headers:{location:'http://127.0.0.1:1/'},body:'redirect',expected:503},{status:401,headers:{},body:'unauthorized',expected:503},{status:200,headers:{'content-type':'application/pdf','content-length':String(10*1048576+1)},body:'',expected:413},{status:200,headers:{'content-type':'application/pdf'},body:Buffer.alloc(10*1048576+1),expected:413}];
 for(const c of cases)await withServer((req,res)=>{req.resume();res.writeHead(c.status,c.headers);res.end(c.body);},async url=>{await assert.rejects(renderOfficePreview('docx',async()=>doc,signal,(_url,opts)=>postOfficeMultipart(url,opts)),e=>e.status===c.expected);});
});
test('Native transport handles request cancellation and releases preview slot',async()=>{
 const controller=new AbortController();
 await withServer((req,res)=>{req.resume();req.on('end',()=>controller.abort());},async url=>{await assert.rejects(renderOfficePreview('docx',async()=>doc,controller.signal,(_url,opts)=>postOfficeMultipart(url,opts)),e=>e.status===499);});
 assert.deepEqual(await renderOfficePreview('docx',async()=>doc,signal,async()=>good()),pdf);
});
test('Storage failure and renderer transport failure return distinct safe errors',async()=>{
 await assert.rejects(renderOfficePreview('docx',async()=>{throw Error('sensitive storage URL')},signal),e=>e.status===503&&e.message==='Unable to read original document from storage.');
 await assert.rejects(renderOfficePreview('docx',async()=>doc,signal,async()=>{throw Error('sensitive network URL')}),e=>e.status===503&&e.message.includes('renderer-request')&&!e.message.includes('sensitive'));
});
