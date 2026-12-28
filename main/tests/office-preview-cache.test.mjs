import test from 'node:test';
import assert from 'node:assert/strict';
import {cachedOfficePreview} from '../src/lib/office-preview-cache.ts';
const signal=new AbortController().signal;
test('cache reuses exact version, returns independent bytes, and isolates different version keys',async()=>{
 let reads=0;const render=async()=>{reads++;return Uint8Array.of(1,2,3);};
 const a=await cachedOfficePreview('a:1',signal,render);assert.equal(a.hit,false);a.pdf[0]=9;
 const b=await cachedOfficePreview('a:1',signal,render);assert.equal(b.hit,true);assert.equal(b.pdf[0],1);b.pdf[0]=8;
 const c=await cachedOfficePreview('a:1',signal,render);assert.equal(c.pdf[0],1);
 assert.equal((await cachedOfficePreview('a:2',signal,render)).hit,false);assert.equal(reads,2);
});
test('cache never stores failed conversion or cancelled request',async()=>{
 await assert.rejects(cachedOfficePreview('failed',signal,async()=>{throw Error('fail');}));
 assert.equal((await cachedOfficePreview('failed',signal,async()=>Uint8Array.of(1))).hit,false);
 const ac=new AbortController();await cachedOfficePreview('cancelled',ac.signal,async()=>{ac.abort();return Uint8Array.of(1);});
 assert.equal((await cachedOfficePreview('cancelled',signal,async()=>Uint8Array.of(1))).hit,false);
});
test('cache bounds entries and bytes',async()=>{
 for(let i=0;i<17;i++)await cachedOfficePreview('entry-'+i,signal,async()=>Uint8Array.of(i));
 assert.equal((await cachedOfficePreview('entry-0',signal,async()=>Uint8Array.of(0))).hit,false);
 for(let i=0;i<4;i++)await cachedOfficePreview('large-'+i,signal,async()=>new Uint8Array(10*1024*1024));
 assert.equal((await cachedOfficePreview('large-0',signal,async()=>Uint8Array.of(0))).hit,false);
});
