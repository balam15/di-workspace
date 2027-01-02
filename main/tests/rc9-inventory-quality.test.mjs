import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {resourceClass, isMonitoringEligible, stagingSites, duplicateIndex, qualitySummary, qualityMatches, qualityFindings, projectOrder, combineQuality, ipv4s} from '../src/lib/inventory-quality.ts';
import {technology,technologyGroups} from '../src/lib/technology.ts';
import {parseNavigation,navigationSearch,DEFAULT_NAVIGATION} from '../src/lib/workspace-navigation.ts';
const rows=[
 {id:'a',host:'Host1',ip:'10.220.128.19',virtualization:'VMware',project:'B',os:'',cpu:'',memory:'',monitoringStatus:'Not monitored'},
 {id:'b',host:'HOST1.',ip:'10.220.110.19',virtualization:'Hyper-V',project:'A',os:'RHEL',cpu:4,memory:8,monitoringTools:['grafana']},
 {id:'c',host:'host2',ip:'10.225.128.19',resourceType:'Physical Server',os:'Oracle Linux 8',cpu:0,memory:8},
 {id:'d',host:'endpoint',resourceType:'Virtual Endpoint',virtualization:'AWS'},
 {id:'e',host:'rds',resourceType:'Managed Database',virtualization:'AWS',monitoringStatus:'Unknown'},
 {id:'f',host:'NGA (scope only)',recordKind:'Pending cloud scope',resourceType:'Virtual Machine',virtualization:'Azure VM'},
 {id:'g',host:'unclassified'},
 {id:'h',host:'Host3',ip:'10.220.100.1',virtualization:'AWS',platform:'Amazon EC2',os:'Amazon Linux 2023',cpu:2,memory:4},
 {id:'i',host:'endpoint2',virtualization:'Virtual Endpoint',monitoringStatus:'Not monitored'},
];
const dups=duplicateIndex(rows);
test('resource classification uses actual type, not OS/CPU assumptions; pending overrides planned VM',()=>{
 assert.deepEqual(rows.map(resourceClass),['vm','vm','physical','endpoint','managed','pending','unclassified','vm','endpoint']);
 assert.equal(isMonitoringEligible(rows[3]),false);assert.equal(isMonitoringEligible(rows[4]),true);
});
test('staging network detection matches valid IPv4 only and both specified /24 ranges',()=>{
 assert.deepEqual(stagingSites(rows[0]),['DC']);assert.deepEqual(stagingSites(rows[2]),['DR']);assert.deepEqual(stagingSites(rows[1]),[]);
 assert.deepEqual(ipv4s('10.220.128.999, 10.220.128.2/24, 10.225.128.0, 10.220.128.2'),['10.220.128.2','10.225.128.0']);
});
test('duplicate hostname match case-insensitively across projects, identify IP conflict and staging crossover',()=>{
 assert.deepEqual(dups.get(rows[0]),{count:2,ips:['10.220.110.19','10.220.128.19'],differentIp:true,stagingMixed:true});
 assert.equal(dups.get(rows[1]),dups.get(rows[0]));assert.equal(qualitySummary([rows[0]],dups).conflict,1);
 const a={host:'same',ip:'192.0.2.1'},b={host:'SAME',ip:'192.0.2.1'};assert.equal(duplicateIndex([a,b]).get(a).differentIp,false);
 assert.equal(duplicateIndex([{host:'Unknown'},{host:'Unknown'},{host:'-'},{host:'-'}]).size,0);
});
test('monitoring recorded, explicit not monitored, unknown and excluded partition resources without false gap alerts',()=>{
 const s=qualitySummary(rows,dups);assert.equal(s.eligible,5);assert.equal(s.excluded,4);assert.equal(s.recorded,1);assert.equal(s.notMonitored,1);assert.equal(s.unknown,3);assert.equal(s.eligible,s.recorded+s.notMonitored+s.unknown);assert.equal(s.os,1);assert.equal(s.capacity,2);assert.equal(s.staging,2);assert.equal(s.conflict,2);assert.equal(s.affected,7);
 for(const key of ['unknown','unmonitored','capacity','os'])assert.equal(qualityMatches(rows[3],key,dups),false);
 assert.equal(qualityMatches(rows[8],'unmonitored',dups),false);
});
test('quality drilldown is the same count as the card and retains prior quality scope',()=>{
 const s=qualitySummary(rows,dups);for(const f of qualityFindings(s))assert.equal(rows.filter(r=>qualityMatches(r,f.key,dups)).length,f.count);
 const combined=combineQuality('class:vm','conflict');assert.equal(rows.filter(r=>qualityMatches(r,combined,dups)).length,2);
 assert.equal(combineQuality(combined,'conflict'),combined);
 assert.equal(qualityMatches(rows[0],'and:invalid',dups),false);
 const n={...DEFAULT_NAVIGATION,page:'server',qualityFilter:combined};assert.deepEqual(parseNavigation(navigationSearch(n),true),n);
});
test('default project sorting is case-insensitive and puts missing values last',()=>{
 assert.deepEqual([{project:'z',host:'a'},{project:'a',host:'z'},{project:'A',host:'b'},{host:'x'}].sort(projectOrder).map(x=>x.host),['b','z','a','x']);
});
test('Amazon Linux aliases and Oracle Linux retain original OS versions and aggregate separately',()=>{
 for(const label of ['Amazon Linux','Amazon Linux 2','Amazon Linux 2023 (64-bit)','amzn2','amzn2023','AL2023']){const x=technology(label,'os');assert.equal(x.icon,'amazon-linux');assert.equal(x.text,label);assert.equal(x.family,'Amazon Linux');}
 assert.deepEqual(technologyGroups([{os:'Amazon Linux 2'},{os:'AL2023'},{os:'Oracle Linux 8'}],'os'),[['Amazon Linux',2],['Oracle Linux',1]]);
 assert.equal(technology('Oracle Linux 8','os').icon,'oracle-linux');
});
test('new report and coverage expose drill-down and local icons; report top rows bounded',()=>{
 const app=readFileSync('src/components/AppShell.tsx','utf8'),tech=readFileSync('src/components/Technology.tsx','utf8'),common=readFileSync('src/components/common.tsx','utf8'),css=readFileSync('src/app/globals.css','utf8');
 assert.match(app,/openQuality\(t.key\)/);assert.match(app,/focusFinding\(f.key\)/);assert.match(app,/else openQuality\(key\)/);assert.match(app,/<ReportFindings findings=\{reportFindings\}/);assert.match(app,/t.n>1/);assert.match(app,/Export report/);assert.doesNotMatch(app,/label="Recorded vCPU"|label="Recorded memory"/);assert.match(app,/sheet\("04","Inventory distribution"/);assert.match(css,/print-unified/);
 assert.match(tech,/report \? groups.slice\(0, 6\)/);assert.match(tech,/oracle-linux-provided.png/);assert.match(tech,/amazon-linux-badge.svg/);assert.match(common,/onEnvironment/);assert.match(common,/onLicense/);assert.match(common,/onSsl/);assert.ok(readFileSync('public/icons/technology/oracle-linux-provided.png').length>0);
});
