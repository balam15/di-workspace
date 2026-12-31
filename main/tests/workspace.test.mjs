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
test('report prints dedicated sections and full dataset', async () => {
  // RC9 intentionally consolidates six legacy sheets into four.
  const { readFileSync: readReportFile } = await import('node:fs');
  const { default: verify } = await import('node:assert/strict');
  const read = (path) => readReportFile(new URL('../' + path, import.meta.url), 'utf8');
  const code = read('src/components/AppShell.tsx');
  const css = read('src/app/globals.css');
  const start = code.indexOf('  function Report() {');
  const end = code.indexOf('\n  function ToolsView()', start);
  verify.ok(start >= 0 && end > start, 'Report component must exist');
  const report = code.slice(start, end);
  verify.deepEqual([...report.matchAll(/\bsheet\("(\d{2})","([^"]+)"/g)].map(m => [m[1], m[2]]), [
    ['01', 'Executive summary & actions'],
    ['02', 'Monitoring & data quality'],
    ['03', 'Inventory distribution'],
    ['04', 'Inventory detail'],
  ], 'All four RC9 sections must exist exactly once and in order');
  verify.match(report, /Print summary \(01–03\)/);
  verify.match(report, /Print detail \(04\)/);
  verify.match(report, /setReportPrint\("summary"\)/);
  verify.match(report, /setReportPrint\("detail"\)/);
  verify.match(report, /reportPrint \? " print-" \+ reportPrint/);
  verify.match(code, /window\.addEventListener\("afterprint", done\)/);
  verify.match(code, /const done = \(\) => \{document.title=originalTitle;setReportPrint\(null\);\}/);
  verify.match(code, /requestAnimationFrame\(\(\) => window\.print\(\)\)/);
  verify.match(css, /\.report-book\.print-summary\s+\.report-sheet\.sheet-04\s*\{\s*display:none!important/);
  verify.match(css, /\.report-book\.print-detail\s+\.report-sheet:not\(\.sheet-04\)\s*\{\s*display:none!important/);
  verify.match(css, /\.report-book\.print-detail\s+\.report-sheet\.sheet-04\s*\{\s*break-before:auto!important/);
  verify.match(css, /\.report-book\s+\.report-screen-only\s*\{\s*display:none!important/);
  verify.match(css, /\.report-book\s+\.report-print-only\s*\{\s*display:block!important/);
  verify.match(report, /const dataset = sortedRows\(reportType,filtered\(reportType\)\)/);
  verify.match(report, /className="report-screen-only"><PagedRows rows=\{dataset\}/);
  verify.match(report, /className="report-print-only">\{DataTable\(\{k:reportType,rows:dataset,preview:true,columns:detailCols\}\)\}/);
  verify.match(report, /exportCSV\(reportType,dataset\)/);
  verify.match(code, /const rows = scopeRows\?\?sortedRows\(k, filtered\(k\)\)/);
  verify.match(code, /\.\.\.rows\.map\(\(r\) => keys\.map/);
  verify.match(report, /Key findings &amp; recommended actions/);
  verify.match(report, /<ManagementCoverage rows=\{a\}/);
  verify.match(report, /<ManagementPortfolio rows=\{a\}/);
  verify.doesNotMatch(report, /label="Recorded (?:vCPU|memory)"/);
});
