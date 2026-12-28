import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {validName,canAccess,isEditableText,PROJECT_FOLDERS,MAX_FILE} from '../src/lib/workspace.ts';
test('workspace document names cannot be paths or control strings',()=>{
 for(const s of ['','..','.','../test','a/b','a\\b','a\n',' leading','trailing '])assert.equal(validName(s),false,s);
 for(const s of ['01_Materi ITSC','SOP - CaaS.pdf','NGA','Dokumen 1.xlsx'])assert.equal(validName(s),true,s);
 assert.equal(validName('x'.repeat(181)),false);
});
test('workspace access requires explicit project membership except administrators',()=>{
 assert.equal(canAccess('Admin','a',[]),true);assert.equal(canAccess('Editor','A',['a']),true);assert.equal(canAccess('Viewer','a',[]),false);assert.equal(canAccess('Editor','a',['b']),false);
});
test('only text formats are editable and template names are unique',()=>{
 for(const s of ['Dockerfile','Jenkinsfile','a.yaml','README.md','test.sh'])assert.equal(isEditableText(s),true);
 for(const s of ['office.docx','report.pdf','a.xlsx','file.html','diagram.drawio'])assert.equal(isEditableText(s),false);
 assert.equal(PROJECT_FOLDERS.length,21);assert.equal(new Set(PROJECT_FOLDERS).size,21);assert.equal(MAX_FILE,10485760);
});
test('workspace migration adds tables inside existing startup lock',()=>{
 const code=readFileSync('scripts/bootstrap.mjs','utf8'); const lock=code.indexOf('pg_advisory_xact_lock'); const ddl=code.indexOf('CREATE TABLE IF NOT EXISTS public.workspace_projects');assert.ok(lock>=0&&ddl>lock);
 for(const table of ['workspace_projects','workspace_files','workspace_versions'])assert.ok(code.includes('CREATE TABLE IF NOT EXISTS public.'+table));
});
test('report prints dedicated sections and full dataset',()=>{
 const code=readFileSync('src/components/AppShell.tsx','utf8');for(const [n,title] of [['01','Executive summary'],['02','Action Center'],['03','Monitoring & data quality'],['04','Infrastructure distribution'],['05','Project & application distribution'],['06','Inventory detail']])assert.ok(code.includes(`sheet("${n}","${title}"`));assert.ok(code.includes('rows:dataset,preview:true'));
 const css=readFileSync('src/app/globals.css','utf8');assert.ok(css.includes('break-before:page'));assert.ok(css.includes('height:348px'));
});
