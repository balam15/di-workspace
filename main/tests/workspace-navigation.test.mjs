import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_NAVIGATION, PAGE_SLUGS, WORKSPACE_TABS, parseNavigation, navigationSearch, historyAction } from '../src/lib/workspace-navigation.ts';
const route = patch => ({ ...DEFAULT_NAVIGATION, ...patch });
test('every menu has a distinct URL and survives reload', () => {
  assert.equal(new Set(Object.values(PAGE_SLUGS)).size, Object.keys(PAGE_SLUGS).length);
  for (const page of Object.keys(PAGE_SLUGS)) assert.equal(parseNavigation(navigationSearch(route({page})), true).page, page);
});
test('server inventory restores project, environment, OS, monitoring, status, sorting and page', () => {
  const n = route({page:'server', projectFilter:'CaaS', env:'DC', appFilter:'OCP CaaS', platformFilter:'OpenShift', osFilter:'RHCOS', monitorFilter:'prometheus', statusFilter:'Running', sortKey:'ip', ascending:false, pg:3});
  assert.deepEqual(parseNavigation(navigationSearch(n), true), n);
  assert.match(navigationSearch(n), /page=server-inventory&env=DC&project=CaaS/);
});
test('workspace project and all tabs restore including special characters', () => {
  for (const workspaceTab of WORKSPACE_TABS) {
    const n = route({page:'projects', workspaceProject:'R&D + Network / DC', workspaceTab});
    assert.deepEqual(parseNavigation(navigationSearch(n), true), n);
  }
  assert.equal(parseNavigation('?page=document-center&workspace=NGA', true).workspaceTab,'Documents');
});
test('settings and report subsections are restored', () => {
  assert.equal(parseNavigation('?page=settings&tab=s3',true).settingsTab,'s3');
  assert.equal(parseNavigation('?page=report&dataset=ssl',true).reportType,'ssl');
});
test('invalid pages, invalid tabs, oversized filters and admin-only destinations fail safely', () => {
  assert.equal(parseNavigation('?page=__proto__',true).page,'dashboard');
  assert.equal(parseNavigation('?page=settings&tab=bogus',true).settingsTab,'reminder');
  assert.deepEqual(parseNavigation('?page=settings&tab=s3',false),DEFAULT_NAVIGATION);
  assert.deepEqual(parseNavigation('?page=user-management',false),DEFAULT_NAVIGATION);
  assert.equal(parseNavigation('?page=server-inventory&p=-2&project='+ 'x'.repeat(257),true).pg,1);
  assert.equal(parseNavigation('?project='+ 'x'.repeat(257),true).projectFilter,'');
});
test('menu and workspace tabs push history, filters replace existing entry', () => {
  const d=route({page:'dashboard'}), s=route({page:'server',projectFilter:'CaaS'});
  assert.equal(historyAction(d,s),'push');
  assert.equal(historyAction(s,{...s,env:'DC'}),'replace');
  const p=route({page:'projects',workspaceProject:'NGA'});
  assert.equal(historyAction(s,p),'push');
  assert.equal(historyAction(p,{...p,workspaceTab:'Documents'}),'push');
  assert.equal(historyAction(p,{...p,workspaceProject:'CaaS'}),'push');
});
test('irrelevant filters and unrecognized URL data do not leak to another page', () => {
  const n=parseNavigation('?page=license&os=RHEL&monitoring=prometheus&workspace=NGA&tab=documents&q=private+text&password=secret',true);
  assert.equal(n.osFilter,'');assert.equal(n.monitorFilter,'');assert.equal(n.workspaceProject,'');
  assert.equal(navigationSearch(n),'?page=license');
});
