import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
const state = globalThis.__diagramTest = { enabled: false, fail: false, calls: [] };
const stubs = {
  '@/lib/config': 'export async function loadConfig() { return {s3:{enabled:globalThis.__diagramTest.enabled,prefix:"test-prefix",bucket:"test"}}; }',
  '@/lib/s3': 'export async function s3Put(cfg,key,body,type) { let s=globalThis.__diagramTest;s.calls.push({key,xml:body.toString(),type});return s.fail?{ok:false,message:"offline"}:{ok:true}; }'
};
const hook=registerHooks({resolve(specifier,context,nextResolve){if(Object.hasOwn(stubs,specifier))return {url:'data:text/javascript,'+encodeURIComponent(stubs[specifier]),shortCircuit:true};return nextResolve(specifier,context);}});
after(()=>{hook.deregister();delete globalThis.__diagramTest;});
const { validDiagram,snapshotDiagram }=await import('../src/lib/diagram-storage.ts');
const xml='<mxfile><diagram name="test"/></mxfile>';
test('XML format and byte-size validation',()=>{assert.equal(validDiagram(xml),true);assert.equal(validDiagram('<?xml version="1.0"?><mxGraphModel/>'),true);assert.equal(validDiagram('<mxGraphModel><root/></mxGraphModel>'),true);for(const bad of [null,{},'','<html>bad</html>','<!DOCTYPE x><mxfile/>','<mxfile><!ENTITY e SYSTEM "x"></mxfile>','<mxfile>'+ 'x'.repeat(5*1024*1024)+'</mxfile>']) assert.equal(validDiagram(bad),false);});
test('S3 disabled keeps DB only',async()=>{state.enabled=false;assert.equal(await snapshotDiagram('one',xml),null);assert.equal(state.calls.length,0);});
test('immutable S3 snapshot keys and correct payload',async()=>{state.enabled=true;const a=await snapshotDiagram('one',xml);const b=await snapshotDiagram('one',xml);assert.notEqual(a,b);assert.match(a,/^test-prefix\/diagrams\/one\/[a-f0-9-]+\.drawio$/);assert.equal(state.calls.at(-1).xml,xml);assert.equal(state.calls.at(-1).type,'application/xml');});
test('S3 failure is not a successful save',async()=>{state.fail=true;await assert.rejects(snapshotDiagram('one',xml),/S3 save failed/);state.fail=false;});
