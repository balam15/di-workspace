import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {enhanceMeetingSentence} from '../src/lib/meeting-language.ts';
import {formatDailyNotes,meetingTableRows,parseNamedUpdates,classifyUpdate,polishMeetingUpdate,namedActionSuggestions} from '../src/lib/meeting.ts';
const cases=[
 ['Renewal license OCP OK.','Update','Proses renewal lisensi OpenShift Container Platform (OCP) dilaporkan berjalan dengan baik.'],
 ['renewal license OCP done','Completed','Proses renewal lisensi OpenShift Container Platform (OCP) telah selesai dilaksanakan.'],
 ['renewal license Dynatrace belum selesai','Blocked','Proses renewal lisensi Dynatrace belum selesai.'],
 ['blocker pada renewal license dynatrace','Blocked','Proses renewal lisensi Dynatrace masih mengalami kendala yang memerlukan tindak lanjut.'],
 ['spark intall done','Completed','Proses instalasi Apache Spark telah selesai dilaksanakan.'],
 ['istio pada caas sudah di install','Completed','Instalasi Istio pada CaaS telah selesai dilaksanakan.'],
 ['strapi blocker di sisi MBB','Blocked','Strapi masih mengalami kendala di sisi MBB yang memerlukan tindak lanjut.'],
 ['ibaas ada issue, dan masih issue','Blocked','Masih terdapat kendala pada iBaaS yang belum terselesaikan.'],
 ['masih mengerjakan di workspace','In Progress','Pekerjaan terkait DI Workspace masih dalam proses pengerjaan.'],
 ['nexus sudah normal','Completed','Nexus Repository dilaporkan telah kembali beroperasi secara normal.'],
 ['kafka dc dr done','Completed','Pekerjaan terkait Kafka pada environment DC dan DR telah selesai dilaksanakan.'],
 ['firewall belum open','Blocked','Pembukaan akses firewall masih tertunda dan memerlukan tindak lanjut.'],
 ['tunggu approval security','Blocked','Proses masih menunggu persetujuan dari Security.'],
 ['ssl expired bulan depan','Update','Masa berlaku sertifikat SSL dilaporkan akan berakhir pada bulan depan.'],
 ['nexus monitoring ongoing','In Progress','Kegiatan monitoring terhadap Nexus Repository masih berlangsung.']
];
for(const [raw,status,text] of cases)test(`offline rewrite: ${raw}`,()=>{assert.deepEqual(enhanceMeetingSentence(raw),{text,status});assert.equal(classifyUpdate(raw),status);assert.equal(polishMeetingUpdate(raw,status),text);assert.notEqual(raw,text);});
test('unknown, compound, version, hostname, IP, date and quantity survive intact',()=>{for(const raw of ['Deploy APP01 at 10.230.83.62:11434','renewal license OCP OK, masih menunggu approval','spark 4.0 install done','renewal license OCP done 31/12/2026','Kafka install done, 2 nodes pending','ocp install done?','cek log error E123 pada Host01','kafka tidak ada issue','if OCP renewal done','renewal license unknown-product ok']){assert.equal(enhanceMeetingSentence(raw),null);assert.equal(polishMeetingUpdate(raw,classifyUpdate(raw)),raw);}});
test('ambiguous approval and negative status cannot become completion',()=>{assert.equal(classifyUpdate('renewal license OCP OK'),'Update');assert.equal(classifyUpdate('renewal license OCP belum selesai'),'Blocked');assert.equal(classifyUpdate('renewal license OCP OK, masih menunggu approval'),'Blocked');for(const raw of ['kafka tidak ada issue','no blocker for OCP','if OCP renewal done'])assert.equal(classifyUpdate(raw),'Update');});
test('English option rewrites known statements and leaves unknown Indonesian unchanged',()=>{assert.equal(enhanceMeetingSentence('Renewal license OCP OK.','en').text,'The license renewal process for OpenShift Container Platform (OCP) is reported to be proceeding well.');assert.equal(enhanceMeetingSentence('kafka DC/DR done','en').text,'Work related to Kafka in the DC and DR environment has been completed.');assert.equal(enhanceMeetingSentence('istio pada caas sudah di install','en').text,'The installation of Istio on CaaS has been completed.');assert.equal(enhanceMeetingSentence('catatan khusus','en'),null);});
test('directory reporter, output table, original notes, and action review stay separate',()=>{const users=[{username:'u1',name:'Kamal Example'},{username:'u2',name:'Deden Example'}];const raw='kamal - Renewal license OCP OK.\ndeden - blocker pada renewal license dynatrace\nOther detail';const copy=raw;const rows=meetingTableRows(formatDailyNotes(raw,users));assert.deepEqual(rows.map(r=>r.status),['Update','Blocked','Update']);assert.equal(rows[0].member,'Kamal Example');assert.equal(rows[0].task,cases[0][2]);assert.equal(rows[1].task,cases[3][2]);assert.match(rows[2].task,/Other detail/);assert.equal(raw,copy);assert.equal(parseNamedUpdates(raw,users).updates[0].text,'Renewal license OCP OK.');const a=namedActionSuggestions(raw,users);assert.equal(a.length,1);assert.equal(a[0].task,'blocker pada renewal license dynatrace');assert.ok(!('pic' in a[0])&&!('due_date' in a[0]));});
test('unattributed and explicitly labelled notes can also be enhanced without inventing member',()=>{const rows=meetingTableRows(formatDailyNotes('Progress: spark intall done\nBlocker: firewall belum open',[]));assert.equal(rows.length,2);assert.ok(rows.every(x=>x.member==='—'));assert.match(rows[0].task,/Proses instalasi Apache Spark telah selesai/);assert.match(rows[1].task,/Pembukaan akses firewall masih tertunda/);});
test('UI uses selectable offline language, editable output, guarded replacement and raw notes',()=>{const ui=readFileSync('src/components/MeetingCenter.tsx','utf8');assert.match(ui,/MoM output language/);assert.match(ui,/formatDailyNotes\(draft.raw_notes,users,language\)/);assert.match(ui,/Replace the current formatted draft/);assert.match(ui,/enhanced.length>50000/);assert.match(ui,/Formatted MoM — editable/);assert.match(ui,/Original meeting notes/);});
