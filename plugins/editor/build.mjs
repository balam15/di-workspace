import fs from 'node:fs';
import ts from 'typescript';
import {build} from 'esbuild-wasm';
const copy=(from,to)=>fs.copyFileSync(from,to);
fs.mkdirSync('dist',{recursive:true});
for(const n of ['index.html','app.js','style.css'])copy('src/'+n,'dist/'+n);
copy('node_modules/jszip/dist/jszip.min.js','dist/jszip.min.js');
for(const n of ['editor-archive','xlsx-layout','xlsx-lite']){
 let src=fs.readFileSync('src/'+n+'.ts','utf8');
 src=src.replace("import JSZip from 'jszip';","const JSZip=globalThis.JSZip;");
 const out=ts.transpileModule(src,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ES2022},reportDiagnostics:true});
 if(out.diagnostics?.some(d=>d.category===ts.DiagnosticCategory.Error))throw Error('TypeScript syntax error '+n);
 fs.writeFileSync('dist/'+n+'.js',out.outputText.replace(/from ['"](\.\/(?:editor-archive|xlsx-layout))['"]/g,"from '$1.js'"));
}
for(const n of ['pdf.mjs','pdf.worker.mjs'])copy('node_modules/pdfjs-dist/legacy/build/'+n,'dist/'+n);
for(const n of ['standard_fonts','cmaps','wasm'])if(fs.existsSync('node_modules/pdfjs-dist/'+n))fs.cpSync('node_modules/pdfjs-dist/'+n,'dist/'+n,{recursive:true});
for(const [pkg,file] of [['jszip','LICENSE.markdown'],['pdfjs-dist','LICENSE'],['typescript','LICENSE.txt']])if(fs.existsSync('node_modules/'+pkg+'/'+file))copy('node_modules/'+pkg+'/'+file,'dist/LICENSE-'+pkg+'.txt');

// Browser-only bundles. Resolve imports at build time, never via a CDN.
await build({entryPoints:['src/office-docx.js','src/office-slides.js'],outdir:'dist',bundle:true,platform:'browser',format:'esm',target:'es2022',minify:true,legalComments:'linked'});
// Preserve dependency license notices in the static image.
for(const name of ['docx-preview','@office-kit/pptx','@office-kit/pptx-preview','esbuild-wasm']){
 for(const file of ['LICENSE','LICENSE.md','LICENSE.txt']){const p='node_modules/'+name+'/'+file;if(fs.existsSync(p)){copy(p,'dist/LICENSE-'+name.replace(/[^a-z0-9-]/gi,'-')+'.txt');break;}}
}
