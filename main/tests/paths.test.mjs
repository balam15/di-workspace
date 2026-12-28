import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BASE_PATH, appPath } from '../src/lib/paths.ts';
test('deployment paths',()=>{assert.equal(BASE_PATH,'/di-inventory');assert.equal(appPath('/'),BASE_PATH);assert.equal(appPath('/api/auth/login'),BASE_PATH+'/api/auth/login');assert.equal(appPath('/api/s3/download?id=1'),BASE_PATH+'/api/s3/download?id=1');assert.throws(()=>appPath('//other'));});
