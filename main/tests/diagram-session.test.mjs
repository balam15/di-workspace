import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DiagramSaveSession, isSnapshotResponse } from '../src/lib/diagram-session.ts';

test('editor saves are serialized with exact record ID and latest revision', async () => {
  const s = new DiagramSaveSession('A','initial','r1');
  const calls = [];
  const write = async (id, body) => { calls.push([id,body]); return {updatedAt: `r${calls.length+1}`}; };
  s.enqueue('first',write,()=>{});
  s.enqueue('second',write,()=>{});
  s.enqueue('second',write,()=>{});
  assert.equal(s.pending,2);
  await s.drain();
  assert.deepEqual(calls,[['A',{xml:'first',updatedAt:'r1'}],['A',{xml:'second',updatedAt:'r2'}]]);
  assert.equal(s.savedXml,'second'); assert.equal(s.pending,0);
});
test('failed save blocks later writes but keeps latest XML for recovery',async()=>{
  const s=new DiagramSaveSession('A','initial','r1'); let calls=0;
  const write=async()=>{calls++;throw new Error('revision conflict')};
  s.enqueue('first',write,()=>{});s.enqueue('second',write,()=>{});
  await assert.rejects(s.drain(),/revision conflict/);
  s.enqueue('third',write,()=>{});
  assert.equal(calls,1);assert.equal(s.savedXml,'initial');assert.equal(s.latestXml,'third');assert.equal(s.pending,0);
});
test('drain waits for saves queued during an in-flight save',async()=>{
  const s=new DiagramSaveSession('A','initial','r1');let release;let calls=0;
  const write=async()=>{calls++; if(calls===1) await new Promise(r=>release=r); return {updatedAt:`r${calls+1}`};};
  s.enqueue('first',write,()=>{});const drain=s.drain();await Promise.resolve();
  s.enqueue('second',write,()=>{});release();await drain;assert.equal(s.savedXml,'second');assert.equal(calls,2);
});
test('unchanged XML does not write, missing revision fails closed',async()=>{
  const s=new DiagramSaveSession('A','initial');let calls=0;
  const write=async()=>{calls++;return {updatedAt:'r2'};};
  s.enqueue('initial',write,()=>{});await s.drain();assert.equal(calls,0);
  s.enqueue('changed',write,()=>{});await assert.rejects(s.drain(),/revision is missing/);assert.equal(calls,0);
});
test('snapshot must be XML for the exact export request',()=>{
  const valid={event:'export',format:'xml',xml:'<mxfile></mxfile>',message:{requestId:'one'}};
  assert.equal(isSnapshotResponse(valid,'one'),true);
  assert.equal(isSnapshotResponse(valid,'two'),false);
  assert.equal(isSnapshotResponse({...valid,format:'svg'},'one'),false);
  assert.equal(isSnapshotResponse({...valid,xml:'bad'},'one'),false);
});
