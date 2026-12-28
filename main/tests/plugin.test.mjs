import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pluginUrl, trustedMessage } from '../src/lib/plugin.ts';
test('runtime URL normalization and reject unsafe URL', () => {
  assert.equal(pluginUrl('https://drawio.example/'), 'https://drawio.example');
  assert.equal(pluginUrl('http://10.230.89.12:3201'), 'http://10.230.89.12:3201');
  for (const x of [undefined, '', '*', 'javascript:alert(1)', 'https://user:pw@host', 'https://host/?x=1', 'https://host/#x', '/drawio']) assert.equal(pluginUrl(x), '');
});
test('only the configured origin and iframe can send messages', () => {
  const frame = {}, other = {}, origin = 'https://drawio.example';
  assert.equal(trustedMessage({origin,source:frame},origin,frame),true);
  assert.equal(trustedMessage({origin,source:other},origin,frame),false);
  assert.equal(trustedMessage({origin:'https://other.example',source:frame},origin,frame),false);
  assert.equal(trustedMessage({origin:'',source:undefined},'',undefined),false);
});
