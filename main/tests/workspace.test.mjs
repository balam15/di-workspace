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
test('report prints one unified assessment with complete evidence and exports the full scoped inventory',()=>{
 const code=readFileSync('src/components/AppShell.tsx','utf8'),css=readFileSync('src/app/globals.css','utf8'),evidence=readFileSync('src/components/ReportFindings.tsx','utf8'),report=code.slice(code.indexOf('  function Report() {'),code.indexOf('  function ToolsView()'));
 assert.deepEqual([...report.matchAll(/sheet\("(\d{2})","([^"]+)"/g)].map(m=>[m[1],m[2]]),[['01','Executive summary'],['02','License & SSL lifecycle'],['03','Findings & recommended actions'],['04','Inventory distribution']]);
 assert.match(report,/setReportPrint\("unified"\)/);assert.match(report,/reportSnapshot\(a,duplicates,reportFindings,life,scope/);assert.match(report,/Export report/);assert.match(code,/window\.addEventListener\("afterprint", done\)/);assert.match(code,/document.title=originalTitle/);assert.match(code,/window\.print\(\)/);assert.match(css,/print-unified/);assert.match(evidence,/report-print-only"><EvidenceTable rows=\{f.rows\}/);assert.match(evidence,/<PagedRows rows=\{f.rows\}/);assert.match(report,/<Assessment rows=\{a\}/);assert.match(report,/<LifecycleAssessment life=\{life\}/);assert.match(report,/<ManagementPortfolio rows=\{a\}/);assert.match(report,/exportCSV\("server",a\)/);assert.doesNotMatch(report,/Print summary|Print detail/);
});
