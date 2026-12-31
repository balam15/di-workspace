export const MEETING_KINDS=['Daily Stand-up','Weekly Meeting','Project Meeting','Technical Discussion','Incident Review','Management Meeting'] as const;
export const ACTION_STATES=['Open','In Progress','Blocked','Completed'] as const;
export const PRIORITIES=['High','Medium','Low'] as const;
export type Meeting={id:string;title:string;meeting_date:string;kind:string;attendees:string;raw_notes:string;mom:string;state:string;revision:number;created_by:string;updated_by:string;updated_at:string};
export type MeetingAction={id:string;meeting_id:string;project:string;task:string;pic:string;due_date:string|null;priority:string;status:string;blocker:string;revision:number;updated_by:string;updated_at:string;meeting_title?:string;meeting_date?:string;meeting_kind?:string};
export function validDate(v:string){if(!/^\d{4}-\d{2}-\d{2}$/.test(v)||v<'1900-01-01'||v>'9999-12-31')return false;const d=new Date(v+'T00:00:00Z');return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===v;}
export function jakartaDate(){return new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Jakarta',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());}
export class MeetingError extends Error {status:number;constructor(message:string,status=400){super(message);this.status=status;}}
function stringField(v:unknown,label:string,max:number,required=false){if(typeof v!=='string'||v.length>max||v.includes('\0')||(required&&!v.trim()))throw new MeetingError('Invalid '+label);return v;}
function choice(v:unknown,choices:readonly string[],label:string){if(typeof v!=='string'||!choices.includes(v))throw new MeetingError('Invalid '+label);return v;}
export function meetingInput(b:Record<string,unknown>){const date=stringField(b.meeting_date,'meeting date',10,true);if(!validDate(date))throw new MeetingError('Invalid meeting date');return {title:stringField(b.title,'title',180,true).trim(),meeting_date:date,kind:choice(b.kind,MEETING_KINDS,'meeting type'),attendees:stringField(b.attendees,'attendees',4000),raw_notes:stringField(b.raw_notes,'raw notes',40000),mom:stringField(b.mom,'MoM',50000),state:choice(b.state,['Draft','Final'],'meeting state')};}
export function actionInput(b:Record<string,unknown>){const date=stringField(b.due_date||'','target date',10);if(date&&!validDate(date))throw new MeetingError('Invalid target date');return {project:stringField(b.project,'project',180).trim(),task:stringField(b.task,'action item',4000,true).trim(),pic:stringField(b.pic,'PIC',160).trim(),due_date:date||null,priority:choice(b.priority,PRIORITIES,'priority'),status:choice(b.status,ACTION_STATES,'status'),blocker:stringField(b.blocker,'dependency',4000)};}
// No semantic guessing: explicit heading prefixes only, every nonblank line retained.
export function formatNotes(raw:string):string {
  const groups:Record<string,string[]>={'Progress / Discussion':[],'Completed':[],'Blockers / Dependencies':[],'Next Actions':[],'Decisions':[],'Other Notes':[]};
  const aliases:Record<string,string>={'progress':'Progress / Discussion','update':'Progress / Discussion','discussion':'Progress / Discussion','pembahasan':'Progress / Discussion','done':'Completed','completed':'Completed','selesai':'Completed','blocker':'Blockers / Dependencies','blocked':'Blockers / Dependencies','kendala':'Blockers / Dependencies','dependency':'Blockers / Dependencies','action':'Next Actions','next':'Next Actions','next action':'Next Actions','tindak lanjut':'Next Actions','decision':'Decisions','keputusan':'Decisions'};
  let group='Other Notes';
  for(const line of raw.split(/\r?\n/)){const clean=line.trim();if(!clean)continue;const text=clean.replace(/^[-*•]\s+/,'').replace(/^\d+[.)]\s+/,'');const m=text.match(/^([^:]{1,30}):\s*(.*)$/);const category=m&&aliases[m[1].trim().toLowerCase()];if(category){group=category;if(m[2])groups[group].push(m[2]);}else groups[group].push(text);}
  return Object.entries(groups).filter(([,lines])=>lines.length).map(([name,lines])=>name+'\n'+lines.map(x=>'• '+x).join('\n')).join('\n\n');
}
export function carryForward(actions:MeetingAction[],date:string,id=''){return actions.filter(a=>a.status!=='Completed'&&a.meeting_id!==id&&a.meeting_kind==='Daily Stand-up'&&!!a.meeting_date&&a.meeting_date<=date);}
export function overdue(a:MeetingAction,today:string){return a.status!=='Completed'&&!!a.due_date&&a.due_date<today;}
export function meetingText(m:Meeting,actions:MeetingAction[]){return [m.title,`${m.kind} | ${m.meeting_date} | ${m.state}`,'Participants:',...participantList(m.attendees).map(n=>'• '+n),'',m.mom||m.raw_notes||'Not recorded','', 'Action items (current status):',...actions.map(a=>`• ${a.project?`${a.project}: `:''}${a.task} | PIC: ${a.pic||'Unassigned'} | Target: ${a.due_date||'TBD'} | ${a.status}${a.blocker?` | Dependency: ${a.blocker}`:''}`)].join('\n');}
// Explicit action lines are suggestions only; a user must review and save each one.
export function suggestedActions(raw:string):string[]{const section=formatNotes(raw).split('\n\n').find(s=>s.startsWith('Next Actions\n'));return [...new Set((section||'').split('\n').slice(1).map(s=>s.replace(/^• /,'')).filter(s=>s.trim()&&s.length<=4000))];}

export type DirectoryUser={username:string;name:string};
export type NamedUpdate={label:string;user:DirectoryUser|null;text:string;category:'Completed'|'Blocked'|'In Progress'|'Action'|'Decision'|'Update'};
const normalized=(s:string)=>s.normalize('NFKC').toLowerCase().trim().replace(/\s+/g,' ');
export function resolveMeetingName(value:string,users:DirectoryUser[]):DirectoryUser|null{
 const name=normalized(value);if(!name)return null;
 const unique=(matches:DirectoryUser[])=>matches.length===1?matches[0]:null;
 const exact=users.filter(u=>normalized(u.username)===name||normalized(u.name)===name);if(exact.length)return unique(exact);
 if(!/^[\p{L}][\p{L}\p{M} .'-]{2,79}$/u.test(name))return null;
 const tokens=users.filter(u=>normalized(u.name).split(/[^\p{L}\p{M}]+/u).includes(name));if(tokens.length)return unique(tokens);
 return unique(users.filter(u=>normalized(u.name).split(/[^\p{L}\p{M}]+/u).some(t=>t.startsWith(name))));
}
export function classifyUpdate(text:string):NamedUpdate['category']{
 const t=normalized(text);
 if(/^(decision|keputusan)\s*:/i.test(t))return 'Decision';
 if(/\b(blocker|blocked|kendala|failed|gagal|pending|menunggu|waiting|belum|not yet|not done|tidak selesai|bukan selesai|not completed|not installed|not complete|not finished|not resolved)\b/.test(t))return 'Blocked';
 if(/\b(issue|error)\b/.test(t)&&!(/\b(resolved|fixed|solved|sudah selesai|sudah normal)\b/.test(t)&&!/\b(masih|not|tidak|belum|unresolved|akan|rencana)\b/.test(t)))return 'Blocked';
 if(/^(action|next action|tindak lanjut|follow up|follow-up)\b/i.test(t))return 'Action';
 if(/\b(done|completed|selesai|resolved|fixed|solved|sudah\s+(?:di\s*)?(?:install(?:ed)?|instal(?:asi)?|deploy(?:ed)?|pasang|selesai|normal)|berhasil)\b/.test(t)&&!/\b(akan|rencana|planned|target|should|must|harus|belum|not|tidak|bukan)\b/.test(t))return 'Completed';
 if(/\b(in progress|ongoing|sedang|proses|progress|monitoring|masih mengerjakan|masih dikerjakan|masih dalam pengerjaan)\b/.test(t))return 'In Progress';
 return 'Update';
}
export function parseNamedUpdates(raw:string,users:DirectoryUser[]){
 const updates:NamedUpdate[]=[],other:string[]=[];
 for(const line of raw.split(/\r?\n/)){
  const clean=line.trim().replace(/^[-*•]\s+/,'').replace(/^\d+[.)]\s+/,'');if(!clean)continue;
  const m=clean.match(/^([^:–—]{1,100}?)\s+(?:-|–|—)\s+(.+)$/)||clean.match(/^([^:]{1,100}):\s*(.+)$/);
  if(!m){other.push(clean);continue;}
  const user=resolveMeetingName(m[1],users);
  const reserved=/^(progress|update|discussion|pembahasan|done|completed|selesai|blocker|blocked|kendala|dependency|action|next|next action|tindak lanjut|decision|keputusan)$/i.test(m[1].trim());
  if(!user&&(reserved||!/^\p{L}[\p{L}\p{M} .'-]{1,79}$/u.test(m[1].trim()))){other.push(clean);continue;}
  updates.push({label:m[1].trim(),user,text:m[2],category:classifyUpdate(m[2])});
 }
 return {updates,other};
}
export function formatDailyNotes(raw:string,users:DirectoryUser[]):string{
 const {updates,other}=parseNamedUpdates(raw,users);if(!updates.length)return formatNotes(raw);
 const groups=new Map<string,{heading:string;lines:string[]}>();
 for(const u of updates){const key=u.user?.username||'unknown:'+normalized(u.label);let g=groups.get(key);if(!g){g={heading:u.user?.name||`${u.label} (name not verified)`,lines:[]};groups.set(key,g);}g.lines.push(`• [${u.category}] ${polishMeetingUpdate(u.text,u.category)}`);}
 return [...Array.from(groups.values(),g=>g.heading+'\n'+g.lines.join('\n')),formatNotes(other.join('\n'))].filter(Boolean).join('\n\n');
}
export function detectedMeetingUsers(raw:string,users:DirectoryUser[]):DirectoryUser[]{return [...new Map(parseNamedUpdates(raw,users).updates.filter(u=>u.user).map(u=>[u.user!.username,u.user!])).values()];}
export function namedActionSuggestions(raw:string,users:DirectoryUser[]){return parseNamedUpdates(raw,users).updates.filter(u=>u.category==='Blocked'||u.category==='Action').map(u=>({task:u.text,reporter:u.user?.name||u.label,blocker:u.category==='Blocked'?u.text:'',status:u.category==='Blocked'?'Blocked':'Open'}));}
export function normalizeParticipants(raw:string,users:DirectoryUser[]):string{
 const entries=raw.split(/[,;\n]+/).map(x=>x.trim()).filter(Boolean);const result:string[]=[];
 for(const entry of entries){const full=resolveMeetingName(entry,users);if(full){result.push(full.name);continue;}const parts=entry.split(/\s+/);const matches=parts.map(p=>resolveMeetingName(p,users));if(parts.length>1&&matches.every(Boolean)){result.push(...matches.map(u=>u!.name));}else result.push(entry);}
 return [...new Set(result)].join(', ');
}

// Small, deterministic editorial rules; original raw_notes are never changed.
export function polishMeetingUpdate(text:string,category:NamedUpdate['category']):string{
 let t=text.trim().replace(/\bintall\b/gi,'install').replace(/\bdi install\b/gi,'diinstal');
 const brands:Record<string,string>={ocp:'OCP',dynatrace:'Dynatrace',workspace:'Workspace',spark:'Spark',strapi:'Strapi',istio:'Istio',caas:'CaaS',ibaas:'iBaaS',mbb:'MBB',kafka:'Kafka',nexus:'Nexus',gfs2:'GFS2',servicenow:'ServiceNow',ssl:'SSL',dns:'DNS',f5:'F5',dc:'DC',dr:'DR'};
 t=t.replace(/\b(ocp|dynatrace|workspace|spark|strapi|istio|caas|ibaas|mbb|kafka|nexus|gfs2|servicenow|ssl|dns|f5|dc|dr)\b/gi,m=>brands[m.toLowerCase()]);
 const install=t.match(/^(.+?)\s+(?:install|instalasi)\s+(?:done|completed|selesai)[.!]?$/i);
 const installed=t.match(/^(.+?)\s+sudah\s+diinstal[.!]?$/i);
 if(category==='Completed'&&(install||installed))t=`Instalasi ${(install||installed)![1]} selesai`;
 else if(category==='Blocked'){t=t.replace(/^(.+?)\s+blocker di sisi\s+(.+)$/i,'$1 — terdapat blocker di sisi $2');t=t.replace(/\bada issue, dan masih issue\b/i,'masih mengalami issue');}
 if(t&&!/[.!?]$/.test(t))t+='.';return t?(t.startsWith('iBaaS')?t:t.charAt(0).toUpperCase()+t.slice(1)):t;
}

export function participantList(value:string):string[]{return [...new Set(value.split(/[,;\n]+/).map(x=>x.trim()).filter(Boolean))];}
export function meetingTableRows(text:string):{member:string;task:string;status:string}[]{
 return text.split(/\n\n+/).filter(x=>x.trim()).flatMap(block=>{const lines=block.split('\n');if(lines.length>1&&lines.slice(1).every(l=>l.startsWith('• ')))return lines.slice(1).map(l=>{const m=l.match(/^• \[(Completed|Blocked|In Progress|Action|Decision|Update)\] (.*)$/);return {member:m?lines[0]:'—',task:m?m[2]:lines[0]+': '+l.slice(2),status:m?m[1]:'Update'};});return [{member:'—',task:block,status:'Update'}];});
}
