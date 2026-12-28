import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { scopedCA,isTrustScope } from '../src/lib/ca-scope.ts';
const text=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('All TLS is available only to the three supported services; individual scopes stay isolated',()=>{
 const rows=[{scope:'all',pem:'shared'},{scope:'ldap',pem:'l'},{scope:'s3',pem:'s'},{scope:'smtp',pem:'m'},{scope:'invalid',pem:'x'}];
 assert.deepEqual(scopedCA(rows,'ldap'),['shared','l']);
 assert.deepEqual(scopedCA(rows,'s3'),['shared','s']);
 assert.deepEqual(scopedCA(rows,'smtp'),['shared','m']);
 assert.equal(isTrustScope('all'),true);assert.equal(isTrustScope('All TLS'),false);assert.equal(isTrustScope(null),false);
});
test('Migration promotes requested existing CAs once and preserves explicitly changed scopes',()=>{
 const b=text('scripts/bootstrap.mjs');assert.match(b,/cersubca\.crt','dnroot-ca\.crt/);assert.match(b,/THEN 'all' ELSE 'ldap' END WHERE scope IS NULL/);
});
test('All integration clients consume scoped trust without disabling certificate verification',()=>{
 assert.match(text('src/lib/ldap.ts'),/loadTrustedCA\("ldap"\)/);
 const s=text('src/lib/s3.ts');assert.match(s,/loadTrustedCA\("s3"\)/);assert.match(s,/rejectUnauthorized: true/);assert.equal((s.match(/await client\(cfg\)/g)||[]).length,3);
 const m=text('src/lib/mailer.ts');assert.match(m,/loadTrustedCA\("smtp"\)/);assert.match(m,/rejectUnauthorized: true/);
 assert.match(text('src/lib/trusted-ca.ts'),/getCA\("default"\)/);
});
test('Only Admin can change trust scope and scope input is validated',()=>{
 const s=text('src/app/api/settings/certificates/route.ts');assert.match(s,/function PATCH[\s\S]+?guard\("Admin"\)[\s\S]+?!isTrustScope\(scope\)/);
});
