import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const read = path => readFileSync(new URL('../'+path,import.meta.url),'utf8');

test('checked-in DDL contains the same eight mapped models, column types and indexes',()=>{
  const schema=read('prisma/schema.prisma'), sql=read('prisma/init.sql');
  assert.doesNotMatch(sql,/\b(?:DROP|TRUNCATE|DELETE|ALTER)\s/i);
  const models=[...schema.matchAll(/model (\w+) \{\n([\s\S]*?)\n\}/g)];
  assert.equal(models.length,8);assert.equal([...sql.matchAll(/CREATE TABLE /g)].length,8);
  const types={String:'TEXT',Json:'JSONB',DateTime:'TIMESTAMP(3)',Int:'INTEGER'};
  for(const [,name,body] of models){
    const table=body.match(/@@map\("([^"]+)"\)/)[1];
    const start=sql.indexOf('CREATE TABLE "'+table+'" (');assert.ok(start>=0,name);
    const tableSql=sql.slice(start,sql.indexOf('\n);',start));
    for(const line of body.split('\n')){
      const field=line.trim().match(/^(\w+)\s+(String|Json|DateTime|Int)(\?)?(?:\s|$)/);if(!field)continue;
      const [,col,type,optional]=field;
      const colLine=tableSql.split('\n').find(s=>s.trim().startsWith('"'+col+'" '));assert.ok(colLine,table+'.'+col);
      assert.ok(colLine.includes(types[type]),table+'.'+col+' type');assert.equal(colLine.includes('NOT NULL'),!optional);
      if(line.includes('@id'))assert.ok(tableSql.includes('PRIMARY KEY ("'+col+'")'));
      if(line.includes('@unique'))assert.ok(sql.includes('CREATE UNIQUE INDEX "'+table+'_'+col+'_key" ON "'+table+'"("'+col+'");'));
    }
    for(const [,col] of body.matchAll(/@@index\(\[(\w+)\]\)/g))assert.ok(sql.includes('CREATE INDEX "'+table+'_'+col+'_idx" ON "'+table+'"("'+col+'");'));
  }
});
test('registry guard rejects foreign sources and stale locks before npm ci',()=>{
  const dir=mkdtempSync(join(tmpdir(),'di-lock-'));
  try{
    const deps={'@prisma/client':'7.6.0','@prisma/adapter-pg':'7.6.0','@prisma/client-runtime-utils':'7.6.0'},dev={prisma:'7.6.0'};
    const pkg={version:'1.3.0-rc3',dependencies:deps,devDependencies:dev};
    const lock={lockfileVersion:3,packages:{'':{...pkg}}};
    for(const name of Object.keys({...deps,...dev}))lock.packages['node_modules/'+name]={version:'7.6.0',resolved:'https://registry.npmjs.org/'+name+'/-/pkg.tgz',integrity:'sha512-test'};
    writeFileSync(join(dir,'package.json'),JSON.stringify(pkg));
    const script=fileURLToPath(new URL('../scripts/check-lock.mjs',import.meta.url));
    const run=(...args)=>{writeFileSync(join(dir,'package-lock.json'),JSON.stringify(lock));return spawnSync(process.execPath,[script,...args],{cwd:dir}).status;};
    assert.equal(run(),0);
    lock.packages[''].version='old';assert.notEqual(run(),0);assert.equal(run('--registry-only'),0);
    lock.packages['node_modules/prisma'].resolved='https://example.invalid/pkg.tgz';assert.notEqual(run('--registry-only'),0);
  }finally{rmSync(dir,{recursive:true,force:true});}
});
