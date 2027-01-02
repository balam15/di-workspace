import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { X509Certificate } from 'node:crypto';
import { inspectCertificate } from '../src/lib/certificate-info.ts';
const fixture=name=>readFileSync(new URL(`./fixtures/cert-info-${name}.pem`,import.meta.url));
const leaf=fixture('leaf'),root=fixture('root'),other=fixture('other');
const x509=new X509Certificate(leaf);
const now=Date.parse(x509.validFrom)+60000;
const anchors=[{name:'Synthetic Root',pem:root.toString()}];
const text=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('certificate inspection detects actual CN, SAN, expiry, issuer and fingerprint from PEM and DER',()=>{
  const info=inspectCertificate(leaf,anchors,now);
  assert.equal(info.cn,'*.example.test');assert.equal(info.type,'Wildcard');
  assert.deepEqual(info.dnsNames,['*.example.test','api.example.test']);assert.deepEqual(info.ipNames,['192.0.2.1']);
  assert.equal(info.issuer,x509.issuer);assert.equal(info.expiry,new Date(x509.validTo).toISOString().slice(0,10));
  assert.equal(info.fingerprint256,x509.fingerprint256);assert.equal(info.publicKeyAlgorithm,'rsa');
  assert.equal(info.detectedEndpoint,'*.example.test, api.example.test, 192.0.2.1');
  assert.deepEqual(inspectCertificate(x509.raw,anchors,now),info);
});
test('bundle order does not affect leaf selection; duplicates deduplicated',()=>{
  const result=inspectCertificate(Buffer.concat([root,leaf,leaf]),anchors,now);
  assert.equal(result.cn,'*.example.test');assert.equal(result.chainLength,2);
  assert.equal(result.matchedCA,'Synthetic Root');
});
test('CA link requires a real signature and valid dates, not just an issuer label',()=>{
  assert.equal(inspectCertificate(leaf,anchors,now).matchedCA,'Synthetic Root');
  assert.equal(inspectCertificate(leaf,[],now).matchedCA,null);
  assert.equal(inspectCertificate(other,anchors,now).matchedCA,null);
  assert.equal(inspectCertificate(leaf,anchors,Date.parse(x509.validTo)+1).matchedCA,null);
  const ca=inspectCertificate(root,anchors,now);assert.equal(ca.type,'CA certificate');assert.equal(ca.detectedEndpoint,'');
});
test('ambiguous bundles and invalid payload rejected',()=>{
  assert.throws(()=>inspectCertificate(Buffer.concat([leaf,other]),anchors,now),/Multiple unrelated/);
  assert.throws(()=>inspectCertificate(Buffer.from('not a cert')));
  assert.throws(()=>inspectCertificate(Buffer.concat([leaf,Buffer.from('not a cert')])));
});
test('metadata persists on upload and inspection without trusting client writes or overwriting manual endpoints',()=>{
  const upload=text('src/app/api/s3/upload/route.ts'),inspect=text('src/app/api/s3/inspect-certificate/route.ts'),repo=text('src/lib/repo.ts'),ui=text('src/components/AppShell.tsx');
  assert.match(upload,/certificateInfo\(buf\)/);assert.match(upload,/expiry=CASE/);assert.match(upload,/let payload: Buffer = buf/);
  assert.match(inspect,/guard\("Editor", "inventory"\)/);assert.match(inspect,/s3Get\(s3,file.objectKey\)/);assert.match(inspect,/data->'file_cert'->>'objectKey'=\$\{file.objectKey\}/);
  for(const s of [upload,inspect])assert.match(s,/COALESCE\(btrim\(data->>'dns'\),' '\)|COALESCE\(btrim\(data->>'dns'\),''\)=''/);
  assert.match(repo,/"file_csr", "certificateInfo"/);assert.match(repo,/expiry=COALESCE\(public.ssl_certs.data->'certificateInfo'->>'expiry'/);
  assert.match(ui,/row.id === r.id \? res.record : row/);assert.match(ui,/!r.certificateInfo/);
});
