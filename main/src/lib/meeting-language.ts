// Deterministic offline editorial templates. No network, model, or inference of missing facts.
export type MeetingLanguage='id'|'en';
export type EditorialStatus='Completed'|'Blocked'|'In Progress'|'Action'|'Decision'|'Update';
type Rewrite={text:string;status:EditorialStatus};
const dictionary:Record<string,string>={ocp:'OpenShift Container Platform (OCP)',openshift:'OpenShift',spark:'Apache Spark','apache spark':'Apache Spark',caas:'CaaS',istio:'Istio','istio pada caas':'Istio pada CaaS',strapi:'Strapi',ibaas:'iBaaS',dynatrace:'Dynatrace',nexus:'Nexus Repository','nexus repository':'Nexus Repository',kafka:'Kafka','apache kafka':'Apache Kafka',gfs2:'GFS2',servicenow:'ServiceNow',workspace:'DI Workspace','di workspace':'DI Workspace',ssl:'SSL',dns:'DNS',f5:'F5',firewall:'firewall',fw:'firewall',mbb:'MBB',security:'Security','it security':'IT Security',network:'Network',grafana:'Grafana',prometheus:'Prometheus',hazelcast:'Hazelcast',postgresql:'PostgreSQL',rhel:'RHEL',jenkins:'Jenkins',podman:'Podman',docker:'Docker',hyperv:'Hyper-V','hyper-v':'Hyper-V',vmware:'VMware',m365:'Microsoft 365','microsoft 365':'Microsoft 365',copilot:'Copilot',aws:'AWS',azure:'Azure',nginx:'NGINX',netapp:'NetApp',confluent:'Confluent',ldap:'LDAP',ad:'Active Directory (AD)'};
function subject(s:string,lang:MeetingLanguage):string|null{
 const key=s.toLowerCase().trim().replace(/\s+/g,' ');
 if(Object.hasOwn(dictionary,key))return lang==='en'&&key==='istio pada caas'?'Istio on CaaS':dictionary[key];
 return null;
}
const finished='(?:done|completed|selesai|sudah selesai|telah selesai)';
const progress='(?:ongoing|in progress|wip|masih proses|sedang dikerjakan|masih dikerjakan|masih berjalan|on progress)';
const blocked='(?:blocked|blocker|pending|terkendala|ada kendala|masih ada kendala|masih terkendala|belum selesai|not completed|not done)';
export function enhanceMeetingSentence(raw:string,language:MeetingLanguage='id'):Rewrite|null{
 // Full-line matching only: mixed statements, dates, IPs, quantities, versions, names and unknown clauses stay intact.
 const t=raw.trim().replace(/[.!]$/,'').trim().replace(/\bintall\b/gi,'install').replace(/\binstal\b/gi,'install');
 const en=language==='en';
 const out=(status:EditorialStatus,id:string,english:string):Rewrite=>({status,text:en?english:id});
 let m:RegExpMatchArray|null;let s:string|null;
 if((m=t.match(/^(?:renewal\s+(?:license|lisensi)|(?:license|lisensi)\s+renewal|perpanjangan\s+lisensi)\s+(.+?)\s+(ok|okay|done|completed|selesai|sudah selesai|telah selesai|ongoing|in progress|wip|masih proses|sedang dikerjakan|masih dikerjakan|masih berjalan|on progress|blocked|blocker|pending|terkendala|ada kendala|masih ada kendala|masih terkendala|belum selesai|not completed|not done)$/i))&&(s=subject(m[1],language))){
  if(/^(ok|okay)$/i.test(m[2]))return out('Update',`Proses renewal lisensi ${s} dilaporkan berjalan dengan baik.`,`The license renewal process for ${s} is reported to be proceeding well.`);
  if(new RegExp('^'+finished+'$','i').test(m[2]))return out('Completed',`Proses renewal lisensi ${s} telah selesai dilaksanakan.`,`The license renewal process for ${s} has been completed.`);
  if(new RegExp('^'+progress+'$','i').test(m[2]))return out('In Progress',`Proses renewal lisensi ${s} masih berlangsung.`,`The license renewal process for ${s} is in progress.`);
  if(/^(pending|belum selesai|not completed|not done)$/i.test(m[2]))return out('Blocked',`Proses renewal lisensi ${s} belum selesai.`,`The license renewal process for ${s} has not been completed.`);
  return out('Blocked',`Proses renewal lisensi ${s} mengalami kendala.`,`The license renewal process for ${s} is facing an issue.`);
 }
 if((m=t.match(/^(?:blocker|kendala|issue)\s+(?:pada|di)\s+(?:renewal\s+(?:license|lisensi)|perpanjangan\s+lisensi)\s+(.+)$/i))&&(s=subject(m[1],language)))return out('Blocked',`Proses renewal lisensi ${s} masih mengalami kendala yang memerlukan tindak lanjut.`,`The license renewal process for ${s} is facing an issue that requires follow-up.`);
 if((m=t.match(new RegExp('^(.+?)\\s+(?:install(?:ation)?|instalasi)\\s+('+finished+'|'+progress+'|'+blocked+')$','i')))&&(s=subject(m[1],language))){
  if(new RegExp('^'+finished+'$','i').test(m[2]))return out('Completed',`Proses instalasi ${s} telah selesai dilaksanakan.`,`The installation of ${s} has been completed.`);
  if(new RegExp('^'+progress+'$','i').test(m[2]))return out('In Progress',`Proses instalasi ${s} masih berlangsung.`,`The installation of ${s} is in progress.`);
  if(/^(pending|belum selesai|not completed|not done)$/i.test(m[2]))return out('Blocked',`Proses instalasi ${s} belum selesai.`,`The installation of ${s} has not been completed.`);
  return out('Blocked',`Proses instalasi ${s} mengalami kendala.`,`The installation of ${s} is facing an issue.`);
 }
 if((m=t.match(/^(.+?)\s+sudah\s+(?:di\s*)?(?:install(?:ed)?|instalasi|pasang)$/i))&&(s=subject(m[1],language)))return out('Completed',`Instalasi ${s} telah selesai dilaksanakan.`,`The installation of ${s} has been completed.`);
 if((m=t.match(/^(.+?)\s+(?:blocker|kendala|issue)\s+di sisi\s+(.+)$/i))&&(s=subject(m[1],language))){const dep=subject(m[2],language);if(dep)return out('Blocked',`${s} masih mengalami kendala di sisi ${dep} yang memerlukan tindak lanjut.`,`${s} is facing an issue on the ${dep} side that requires follow-up.`);}
 if((m=t.match(/^(.+?)\s+(?:ada issue\s*,?\s*dan masih issue|masih issue|masih ada issue|masih mengalami issue|masih ada kendala|masih mengalami kendala)$/i))&&(s=subject(m[1],language)))return out('Blocked',`Masih terdapat kendala pada ${s} yang belum terselesaikan.`,`An issue affecting ${s} remains unresolved.`);
 if((m=t.match(/^(.+?)\s+(?:sudah normal|kembali normal|back to normal)$/i))&&(s=subject(m[1],language)))return out('Completed',`${s} dilaporkan telah kembali beroperasi secara normal.`,`${s} is reported to be operating normally again.`);
 if((m=t.match(/^(?:masih mengerjakan(?: di)?|sedang mengerjakan(?: di)?|masih mengembangkan|sedang mengembangkan)\s+(.+)$/i))&&(s=subject(m[1],language)))return out('In Progress',`Pekerjaan terkait ${s} masih dalam proses pengerjaan.`,`Work related to ${s} is in progress.`);
 if((m=t.match(/^(.+?)\s+(DC\s*(?:\/|dan|and|&)\s*DR|DC\s+DR|DC|DR|DEV|UAT)\s+(?:done|completed|selesai)$/i))&&(s=subject(m[1],language))){const env=m[2].toUpperCase().replace(/\s*(?:\/|DAN|AND|&)\s*|\s+/g,en?' and ':' dan ');return out('Completed',`Pekerjaan terkait ${s} pada environment ${env} telah selesai dilaksanakan.`,`Work related to ${s} in the ${env} environment has been completed.`);}
 if(/^(?:firewall|fw)\s+(?:belum open|belum dibuka|not open|pending)$/i.test(t))return out('Blocked','Pembukaan akses firewall masih tertunda dan memerlukan tindak lanjut.','Firewall access is still pending and requires follow-up.');
 if((m=t.match(/^(?:tunggu|menunggu|waiting for)\s+(?:approval|persetujuan)\s+(.+)$/i))&&(s=subject(m[1],language)))return out('Blocked',`Proses masih menunggu persetujuan dari ${s}.`,`The process is awaiting approval from ${s}.`);
 if((m=t.match(/^(.+?)\s+(?:issue|error|kendala)\s+(?:resolved|fixed|solved|sudah selesai)$/i))&&(s=subject(m[1],language)))return out('Completed',`Kendala pada ${s} telah diselesaikan.`,`The issue affecting ${s} has been resolved.`);
 if((m=t.match(/^(.+?)\s+(?:monitoring ongoing|monitoring berjalan|masih monitoring)$/i))&&(s=subject(m[1],language)))return out('In Progress',`Kegiatan monitoring terhadap ${s} masih berlangsung.`,`Monitoring of ${s} is ongoing.`);
 if(/^(?:ssl|ssl certificate)\s+(?:expired|expire|expires|habis masa berlaku)\s+bulan depan$/i.test(t))return out('Update','Masa berlaku sertifikat SSL dilaporkan akan berakhir pada bulan depan.','The SSL certificate is reported to expire next month.');
 // No safe template: the caller retains the original content, including capitalization and technical identifiers.
 return null;
}
