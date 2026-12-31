export type NetworkRow = Record<string, unknown>;
export const PLATFORMS = ["Podman", "Docker", "Docker Swarm", "OpenShift", "Kubernetes", "Anthos", "VMware", "Hyper-V", "Nutanix", "Bare Metal", "AWS", "Amazon EKS", "Azure", "Azure AKS", "Google Cloud", "GKE", "Native / Standalone", "Native / Systemd", "Other"] as const;
export const PRODUCT_PLATFORMS = ["Apache Spark", "Elasticsearch", "Kibana", "Logstash", "Apache Kafka", "Confluent Kafka", "Apache Flink", "Hazelcast", "Strapi", "Nexus Repository", "Jenkins", "Grafana", "Prometheus", "Gravitee", "PostgreSQL", "Node.js", "Python", "NGINX", "OutSystems", "Dynatrace", "Apache Maven", "Jira", "GitLab", "Instana", "Elastic Stack", "Apache ZooKeeper", "Amazon EKS", "Amazon RDS", "Amazon Aurora", "Amazon OpenSearch", "Amazon ECR", "Amazon EC2", "Amazon S3", "AWS Lambda", "Amazon VPC", "Amazon VPC Flow Logs", "AWS Network Firewall", "Amazon CloudWatch", "AWS CloudTrail", "Amazon GuardDuty", "AWS Security Hub", "Amazon Route 53", "Amazon Route 53 DNS Firewall", "Amazon Inspector", "AWS Config", "AWS IAM Identity Center", "Azure Container Registry", "Azure Virtual Machines", "Azure Database", "Azure Storage", "Azure Key Vault", "Azure AKS", "Microsoft Azure", "Virtual Endpoint"] as const;
export const NETWORK_FIELDS = ["docker0", "docker_gwbridge", "docker_swarm", "docker_ingress"] as const;
export const NETWORK_LABELS: Record<typeof NETWORK_FIELDS[number], string> = {docker0:"Docker bridge",docker_gwbridge:"Docker gateway bridge",docker_swarm:"Docker swarm",docker_ingress:"Docker ingress"};
const str = (v: unknown) => String(v ?? "").trim();
const norm = (v: unknown) => str(v).toLowerCase();
export function sitePrefix(env: unknown): number | undefined {const e=norm(env);return e==="dc"?1:["dr","drc"].includes(e)?2:["dev","sit","uat","nonprod","non-prod","non prod"].includes(e)?3:undefined;}
export function containerRuntime(platform: unknown): string { return str(platform).split("|").map(norm).find(v=>["podman","docker","docker swarm"].includes(v)) || ""; }
export function runtimeFields(platform: unknown): (typeof NETWORK_FIELDS[number])[] {switch(containerRuntime(platform)){case "podman":return ["docker0"];case "docker":return ["docker0","docker_gwbridge"];case "docker swarm":return [...NETWORK_FIELDS];default:return [];}}
function cidr(value:unknown):{ip:number;start:number;end:number;bits:number;parts:number[]}|undefined {const m=/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\/(\d{1,2})$/.exec(str(value));if(!m)return;const parts=m.slice(1,5).map(Number),bits=Number(m[5]);if(parts.some(x=>x>255)||bits>32)return;const ip=parts.reduce((a,b)=>a*256+b,0),size=2**(32-bits),start=Math.floor(ip/size)*size;return {ip,start,end:start+size-1,bits,parts};}
const clusterEnv=(v:unknown)=>norm(v)==="dr"?"drc":norm(v);
const sameCluster=(a:NetworkRow,b:NetworkRow)=>containerRuntime(a.platform)==="docker swarm"&&containerRuntime(b.platform)==="docker swarm"&&norm(a.project)===norm(b.project)&&norm(a.app)===norm(b.app)&&clusterEnv(a.env)===clusterEnv(b.env)&&!!norm(a.app)&&!!norm(a.project)&&norm(a.project)!=="unassigned";
function overlap(a:NonNullable<ReturnType<typeof cidr>>,b:NonNullable<ReturnType<typeof cidr>>){return a.start<=b.end&&b.start<=a.end;}
export function allocateContainerNetworks(input:NetworkRow, rows:NetworkRow[], previous?:NetworkRow, fillMissing=true):NetworkRow {
 const result={...input};const fields=runtimeFields(input.platform);if(!fields.length)return result;
 const prefix=sitePrefix(input.env);const others=rows.filter(r=>!input.id||r.id!==input.id);
 const changedScope=!!previous&&(containerRuntime(previous.platform)!==containerRuntime(input.platform)||["env","project","app"].some(k=>norm(previous[k])!==norm(input[k])));
 const changedFields=fields.filter(k=>!previous||str(previous[k])!==str(input[k])||changedScope);
 if(!fillMissing&&!changedFields.length)return result;
 if(prefix===undefined)throw Error("Select DC, DR/DRC, DEV, SIT or UAT before allocating container networks.");
 const occupied=others.flatMap(row=>NETWORK_FIELDS.flatMap(key=>{const network=cidr(row[key]);return network?[{row,key,network}]:[];}));
 // Do not allocate from a lower number based on CSV order or on one environment alone.
 let max=0;for(const row of [...others,...(previous?[previous]:[])]){const n=cidr(row.docker0);if(n&&n.bits===24&&n.parts[0]===prefix&&n.parts[1]===0)max=Math.max(max,n.parts[2]);}
 const candidate=(field:typeof NETWORK_FIELDS[number],v:string):boolean=>{const n=cidr(v);if(!n)return false;return !occupied.some(o=>overlap(n,o.network)&&!(field===o.key&&(field==="docker_swarm"||field==="docker_ingress")&&sameCluster(input,o.row)&&n.start===o.network.start&&n.end===o.network.end));};
 const peers=others.filter(r=>sameCluster(input,r));
 if(fields.includes("docker_swarm")){
  if(!norm(input.project)||norm(input.project)==="unassigned"||!norm(input.app))throw Error("Select project and application for Docker Swarm cluster allocation.");
  const pairs=[...new Set(peers.filter(r=>str(r.docker_swarm)&&str(r.docker_ingress)).map(r=>`${str(r.docker_swarm)}|${str(r.docker_ingress)}`))];
  if(pairs.length>1)throw Error("Multiple swarm networks in this application/site. Resolve cluster ambiguity before saving.");
  if(peers.length&&!pairs.length)throw Error("Existing swarm cluster has no complete network pair. Confirm its swarm and ingress CIDRs first.");
  if(pairs.length===1){const [swarm,ingress]=pairs[0].split("|");for(const [key,value] of [["docker_swarm",swarm],["docker_ingress",ingress]] as const){if(str(result[key])&&str(result[key])!==value)throw Error("Swarm/ingress must match the existing cluster. Use a separate application for a different cluster.");if(fillMissing&&!str(result[key]))result[key]=value;}}
  else if(fillMissing&&(!str(result.docker_swarm)||!str(result.docker_ingress))){
   if(str(result.docker_swarm)||str(result.docker_ingress))throw Error("Enter both swarm and ingress CIDRs, or leave both blank for automatic allocation.");
   // New cluster gets an unused /16 pair. Existing clusters retain their exact pair.
   let n=Math.max(1,max+1);while(n<254&&(!candidate("docker_swarm",`${prefix}.${n}.0.0/16`)||!candidate("docker_ingress",`${prefix}.${n+1}.0.0/16`)))n++;
   if(n>=254)throw Error("No automatic swarm network pair available; confirm an approved network allocation.");
   result.docker_swarm=`${prefix}.${n}.0.0/16`;result.docker_ingress=`${prefix}.${n+1}.0.0/16`;max=n+1;
  }
 }
 if(fillMissing&&fields.includes("docker0")&&!str(result.docker0)){
  let n=max+1;for(;n<=254;n++){const bridge=`${prefix}.0.${n}.1/24`,gw=`${prefix}.${n}.0.0/16`;if(!candidate("docker0",bridge))continue;if(fields.includes("docker_gwbridge")&&!str(result.docker_gwbridge)&&(!candidate("docker_gwbridge",gw)||[result.docker_swarm,result.docker_ingress].some(x=>str(x)===gw)))continue;result.docker0=bridge;break;}
  if(n>254)throw Error("Bridge pool exhausted. Confirm approved CIDR; no address was allocated.");
 }
 if(fillMissing&&fields.includes("docker_gwbridge")&&!str(result.docker_gwbridge)){
  const b=cidr(result.docker0);if(!b||b.bits!==24||b.parts[0]!==prefix||b.parts[1]!==0)throw Error("Enter a valid site bridge before deriving Docker gateway bridge.");
  result.docker_gwbridge=`${prefix}.${b.parts[2]}.0.0/16`;
 }
 for(const key of fields){const v=str(result[key]);if(!v){if(fillMissing)throw Error(`${NETWORK_LABELS[key]} is required.`);continue;}
  if(previous&&!changedScope&&str(previous[key])===v)continue;
  const n=cidr(v);if(!n||n.parts[0]!==prefix||(key==="docker0"?(n.bits!==24||n.parts[1]!==0||n.parts[3]!==1||n.parts[2]===0||n.parts[2]===255):(n.bits!==16||n.parts[1]===0||n.ip!==n.start)))throw Error(`${NETWORK_LABELS[key]} does not match the site CIDR convention.`);
  if(!candidate(key,v))throw Error(`${NETWORK_LABELS[key]} overlaps an existing recorded network.`);
  for(const other of NETWORK_FIELDS){if(other===key)continue;const o=cidr(result[other]);if(o&&overlap(n,o))throw Error(`${NETWORK_LABELS[key]} overlaps ${NETWORK_LABELS[other]}.`);}
 }
 return result;
}

export function selectedPlatforms(value:unknown):string[]{return [...new Set(str(value).split("|").map(v=>v.trim()).filter(Boolean))];}
export function togglePlatform(value:unknown,option:string):string {
 const parts=selectedPlatforms(value);if(parts.includes(option))return parts.filter(p=>p!==option).join(" | ");
 const runtime=containerRuntime(option);return [...parts.filter(p=>!runtime||!containerRuntime(p)),option].join(" | ");
}
