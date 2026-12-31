import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
const read=p=>readFileSync(p,'utf8');
test('native-only editor entrypoints have no attachment panel or alternative preview route',()=>{
 const route=read('src/app/api/workspace/route.ts');assert.doesNotMatch(route,/embedded-(?:list|preview|download)/);
 for(const f of ['OnlyOfficePanel','DocumentEditor'])assert.doesNotMatch(read(`src/components/${f}.tsx`),/EmbeddedAttachments|attachmentsOpen|attachmentButton/);
 assert.match(read('src/components/OnlyOfficePanel.tsx'),/new api.DocEditor/);
});
test('one click exits clean editor, queues dirty close and never claims S3 saved',()=>{
 const ui=read('src/components/OnlyOfficePanel.tsx'),tab=read('src/components/OfficeTab.tsx');
 // Exercise the actual close and cancel functions extracted from the component (no browser needed).
 const start=ui.indexOf(' function closeEditor(){'),end=ui.indexOf('\n return <div',start);
 const run=new Function('dirty','closing','closePending','editor','host','refresh','exit','setCloseRequested','setError',ui.slice(start,end)+'\nreturn {closeEditor,cancelClose};');
 let destroyed=0,exits=0,requested=false,error='';const dirty={current:true},closing={current:false},closePending={current:false};const editor={current:{destroyEditor(){destroyed++;}}};
 const actions=run(dirty,closing,closePending,editor,{current:{replaceChildren(){}}},{current:()=>{}},{current:()=>exits++},v=>requested=v,v=>error=v);
 actions.closeEditor();assert.equal(requested,true);assert.equal(destroyed,0);assert.equal(exits,0);
 actions.cancelClose();assert.equal(closePending.current,false);actions.closeEditor();dirty.current=false;assert.match(ui,/if\(!dirty.current&&closePending.current\)closeEditor\(\)/);if(closePending.current)actions.closeEditor();
 assert.equal(destroyed,1);assert.equal(exits,1);assert.equal(error,'');actions.closeEditor();assert.equal(exits,1);
 assert.doesNotMatch(ui,/setClosed|You can exit now|New version saved to S3/);assert.match(tab,/window.close\(\)/);assert.match(tab,/location.replace\('/);
});
