import test from 'node:test';
import assert from 'node:assert/strict';
import { family, projectName, serverMatches, monitoringRecord, monitoringState, monitoringTools, monitoringMatches, monitoringSummary, capacity, compareValues } from '../src/lib/inventory-view.ts';
import { technologyGroups, projectGroups } from '../src/lib/technology.ts';
import { cols, matchesEnv } from '../src/lib/model.ts';
const rows = [
 {id:'1',env:'DC',project:'NGA',os:'Red Hat Enterprise Linux 9.6',platform:'Docker Swarm',cpu:4,memory:16},
 {id:'2',env:'DC',project:'NGA',os:'',platform:'Podman',cpu:'TBC',memory:8},
 {id:'3',env:'DRC',project:'CaaS',os:'Red Hat Enterprise Linux CoreOS',platform:'OpenShift',cpu:8,memory:32},
 {id:'4',env:'DC',project:'NGA',os:'Unknown',platform:'Docker',cpu:'',memory:'TBC'},
 {id:'5',env:'DC',project:'Test',os:'TBC',platform:'Docker',cpu:0,memory:0},
];
test('dashboard family drill-down exactly matches displayed count, including Unknown and TBC',()=>{
 const scoped=rows.filter(r=>matchesEnv(r,'DC'));
 for (const [label,count] of technologyGroups(scoped,'os')) assert.equal(scoped.filter(r=>serverMatches(r,label,'')).length,count);
 assert.deepEqual(scoped.filter(r=>serverMatches(r,'Unknown','')).map(r=>r.id),['2','4']);
 assert.equal(scoped.filter(r=>serverMatches(r,'TBC','')).length,1);
});
test('platform/project drill-down uses the same family as summary and preserves other filters',()=>{
 const scoped=rows.filter(r=>matchesEnv(r,'DC'));
 for(const [label,n] of technologyGroups(scoped,'platform')) assert.equal(scoped.filter(r=>family(r,'platform')===label).length,n);
 for(const [label,n] of projectGroups(scoped)) assert.equal(scoped.filter(r=>projectName(r)===label).length,n);
 assert.equal(scoped.filter(r=>projectName(r)==='NGA' && family(r,'platform')==='Docker Swarm').length,1);
});
test('no monitoring records are Unknown, never assumed unmonitored',()=>{
 assert.equal(monitoringState({}), 'Unknown');assert.equal(monitoringState({monitoringTools:[]}), 'Unknown');
 assert.equal(monitoringState({monitoringStatus:'Not monitored'}),'Not monitored');
 assert.deepEqual(monitoringSummary(rows),{recorded:0,notMonitored:0,unknown:5});
});
test('multiple monitoring tools roundtrip, deduplicate and filter independently',()=>{
 const rec=monitoringRecord(['manageengine','grafana','elastic','grafana','../../other.svg'],'Not monitored');
 assert.deepEqual(rec,{monitoringTools:['manageengine','grafana','elastic'],monitoringStatus:'Recorded'});
 assert.deepEqual(monitoringTools(rec),['manageengine','grafana','elastic']);
 assert.equal(monitoringState(rec),'Recorded');
 for(const t of ['manageengine','grafana','elastic','Recorded'])assert.ok(monitoringMatches(rec,t));
 assert.ok(!monitoringMatches(rec,'Unknown'));assert.ok(!monitoringMatches(rec,'Not monitored'));
 assert.deepEqual(monitoringRecord([], 'Not monitored'),{monitoringTools:[],monitoringStatus:'Not monitored'});
 assert.deepEqual(monitoringRecord([], 'Unknown'),{monitoringTools:[],monitoringStatus:'Unknown'});
 assert.ok(cols('server').some(([key])=>key==='monitoringTools'));
});
test('monitor coverage counts resources once even with multiple tools',()=>{
 assert.deepEqual(monitoringSummary([monitoringRecord(['manageengine','grafana'],'Unknown'),monitoringRecord([],'Not monitored'),{}]),{recorded:1,notMonitored:1,unknown:1});
});
test('natural sorting and numeric sorting in both directions, missing values last',()=>{
 const hosts=['host10','host2','host1',null,'TBC'];
 assert.deepEqual(hosts.slice().sort((a,b)=>compareValues(a,b,true)),['host1','host2','host10',null,'TBC']);
 assert.deepEqual(hosts.slice().sort((a,b)=>compareValues(a,b,false)),['host10','host2','host1',null,'TBC']);
 assert.deepEqual([1.2,1.01,4,0,'TBC'].sort((a,b)=>compareValues(a,b)),[0,1.01,1.2,4,'TBC']);
});
test('capacity distinguishes zero from missing data and excludes invalid values',()=>{
 assert.deepEqual(capacity(rows,'cpu'),{total:12,known:3,missing:2});
 assert.deepEqual(capacity(rows,'memory'),{total:56,known:4,missing:1});
 assert.deepEqual(capacity([{cpu:null},{cpu:Infinity},{cpu:true},{cpu:-1},{cpu:'  '}],'cpu'),{total:0,known:0,missing:5});
});
