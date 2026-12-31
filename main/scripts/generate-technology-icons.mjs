import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import assert from "node:assert/strict";
import * as simple from "simple-icons";
const require = createRequire(import.meta.url);
const root = fileURLToPath(new URL("../", import.meta.url));
const out = join(root, "public/icons/technology");
mkdirSync(out, { recursive: true });
const logos = JSON.parse(readFileSync(join(root, "node_modules/@iconify-json/logos/icons.json"), "utf8"));
const devicon = JSON.parse(readFileSync(join(root, "node_modules/@iconify-json/devicon/icons.json"), "utf8"));
const devNames = {windows:["windows11","windows8","windows11-original","windows8-original"],podman:["podman","podman-original"],ubuntu:["ubuntu"],rhel:["redhat"],centos:["centos"],debian:["debian"],suse:["opensuse"],linux:["linux"],docker:["docker"],kubernetes:["kubernetes"],azure:["azure"],gcp:["googlecloud"],aws:["amazonwebservices"],fedora:["fedora"]};
const bySlug = new Map(Object.values(simple).filter(x => x && typeof x.slug === "string").map(x => [x.slug,x]));
// Keys are fixed, not derived from inventory text. No network or generated shapes.
const catalog = {
  "vpc-flow-logs": [["aws-vpc-flow-logs"], []],
  "dns-firewall": [["aws-route53-dns-firewall", "aws-route-53-dns-firewall"], []],
  "apache-spark": [["apache-spark", "spark"], ["apachespark"]],
  "elasticsearch": [["elasticsearch", "elastic-elasticsearch"], ["elasticsearch"]],
  "kibana": [["kibana", "elastic-kibana"], ["kibana"]],
  "logstash": [["logstash", "elastic-logstash"], ["logstash"]],
  "kafka": [["kafka", "apache-kafka"], ["apachekafka"]],
  "confluent": [["confluent"], ["confluent"]],
  "flink": [["flink", "apache-flink"], ["apacheflink"]],
  "hazelcast": [["hazelcast"], ["hazelcast"]],
  "strapi": [["strapi", "strapi-icon"], ["strapi"]],
  "nexus": [["sonatype", "nexus"], ["sonatype"]],
  "jenkins": [["jenkins"], ["jenkins"]],
  "gravitee": [["gravitee"], ["gravitee"]],
  "postgresql": [["postgresql"], ["postgresql"]],
  "nodejs": [["nodejs-icon", "nodejs"], ["nodedotjs"]],
  "python": [["python"], ["python"]],
  "nginx": [["nginx"], ["nginx"]],
  "outsystems": [["outsystems"], ["outsystems"]],
  "maven": [["maven", "apache-maven"], ["apachemaven"]],
  "jira": [["jira", "jira-icon"], ["jira"]],
  "gitlab": [["gitlab", "gitlab-icon"], ["gitlab"]],
  "instana": [["instana"], ["instana"]],
  "elk": [["elastic", "elastic-icon"], ["elastic"]],
  "zookeeper": [["zookeeper"], ["apachezookeeper"]],
  "rds": [["aws-rds"], ["amazonrds"]],
  "aurora": [["aws-aurora"], ["amazonaurora"]],
  "opensearch": [["aws-opensearch", "aws-elasticsearch", "opensearch"], ["opensearch"]],
  "ecr": [["aws-ecr"], ["amazonecr"]],
  "ec2": [["aws-ec2"], ["amazonec2"]],
  "s3": [["aws-s3"], ["amazons3"]],
  "lambda": [["aws-lambda"], ["awslambda"]],
  "vpc": [["aws-vpc"], []],
  "network-firewall": [["aws-network-firewall"], []],
  "cloudwatch": [["aws-cloudwatch"], []],
  "cloudtrail": [["aws-cloudtrail"], []],
  "guardduty": [["aws-guardduty"], []],
  "security-hub": [["aws-security-hub"], []],
  "route53": [["aws-route53", "aws-route-53"], []],
  "inspector": [["aws-inspector"], []],
  "aws-config": [["aws-config"], []],
  "identity-center": [["aws-iam-identity-center", "aws-sso"], []],
  "azure-acr": [["azure-container-registry", "azure-acr"], []],
  "azure-vm": [["azure-virtual-machine", "azure-vm"], []],
  "azure-db": [["azure-sql-database"], []],
  "azure-storage": [["azure-storage"], []],
  "azure-keyvault": [["azure-key-vault"], []],
  "baremetal": [[], []],
  "virtual-endpoint": [[], []],
  manageengine: [["manageengine", "manage-engine"], ["manageengine"]],
  grafana: [["grafana"], ["grafana"]],
  elastic: [["elastic", "elastic-icon"], ["elastic"]],
  dynatrace: [["dynatrace"], ["dynatrace"]],
  prometheus: [["prometheus"], ["prometheus"]],
  zabbix: [["zabbix"], ["zabbix"]],
  windows: [["microsoft-windows", "microsoft-windows-icon", "windows", "windows-icon"], []],
  ubuntu: [["ubuntu"], ["ubuntu"]],
  rhel: [["redhat-icon", "redhat"], ["redhat"]],
  centos: [["centos-icon", "centos"], ["centos"]],
  rocky: [["rocky-linux", "rockylinux"], ["rockylinux"]],
  alma: [["almalinux", "alma-linux"], ["almalinux"]],
  "oracle-linux": [["oracle-linux"], ["oraclelinux"]],
  suse: [["suse", "opensuse"], ["suse", "opensuse"]],
  debian: [["debian"], ["debian"]],
  fedora: [["fedora"], ["fedora"]],
  alpine: [["alpine-linux", "alpinelinux"], ["alpinelinux"]],
  "amazon-linux": [["amazon-linux"], []],
  aix: [["ibm-aix", "aix"], []],
  solaris: [["solaris"], []],
  macos: [["apple"], ["apple"]],
  freebsd: [["freebsd"], ["freebsd"]],
  linux: [["linux-tux", "linux"], ["linux"]],
  openshift: [["openshift", "openshift-icon"], ["redhatopenshift"]],
  docker: [["docker-icon", "docker"], ["docker"]],
  podman: [["podman-icon", "podman"], ["podman"]],
  kubernetes: [["kubernetes"], ["kubernetes"]],
  gke: [["google-kubernetes-engine", "google-cloud-gke"], ["googlekubernetesengine"]],
  eks: [["aws-eks"], ["amazoneks"]],
  aks: [["azure-aks", "azure-kubernetes-service"], []],
  vmware: [["vmware"], ["vmware"]],
  "hyper-v": [["microsoft-hyper-v", "hyper-v"], []],
  nutanix: [["nutanix"], ["nutanix"]],
  aws: [["aws", "aws-icon"], ["amazonwebservices"]],
  azure: [["microsoft-azure", "azure"], []],
  gcp: [["google-cloud", "google-cloud-icon"], ["googlecloud"]],
};
function wrap(icon, defaults = {}) {
  const w = icon.width ?? defaults.width ?? 16, h = icon.height ?? defaults.height ?? 16;
  const l = icon.left ?? defaults.left ?? 0, t = icon.top ?? defaults.top ?? 0;
  assert.ok([w,h,l,t].every(Number.isFinite) && w>0 && h>0 && typeof icon.body === "string" && icon.body.length>0);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${l} ${t} ${w} ${h}">${icon.body}</svg>`;
}
function resolve(set, name, seen = new Set()) {
  if (seen.has(name)) return null;
  if (Object.hasOwn(set.icons, name)) return set.icons[name];
  const alias = set.aliases?.[name];
  if (!alias || alias.hFlip || alias.vFlip || alias.rotate) return null;
  seen.add(name);
  const parent = resolve(set, alias.parent, seen);
  return parent ? { ...parent, ...alias } : null;
}
const manifest = {};
function save(key, svg, source) {
  assert.ok(/^<svg\b/.test(svg) && /<\/svg>\s*$/.test(svg));
  assert.ok(!/<(?:script|foreignObject|image|iframe|object)\b|\son[a-z]+\s*=|(?:href|src)\s*=\s*["'](?:https?:|\/\/|data:)|url\(\s*["']?(?:https?:|\/\/|data:)/i.test(svg), `Unsafe SVG: ${key}`);
  writeFileSync(join(out, `${key}.svg`), svg, { mode: 0o644 });
  manifest[key] = source;
}
const fallbackLabels = {"vpc-flow-logs":"VPC Flow Logs","dns-firewall":"DNS Firewall","apache-spark": "Apache Spark", "elasticsearch": "Elasticsearch", "kibana": "Kibana", "logstash": "Logstash", "kafka": "Apache Kafka", "confluent": "Confluent Kafka", "flink": "Apache Flink", "hazelcast": "Hazelcast", "strapi": "Strapi", "nexus": "Nexus Repository", "jenkins": "Jenkins", "gravitee": "Gravitee", "postgresql": "PostgreSQL", "nodejs": "Node.js", "python": "Python", "nginx": "NGINX", "outsystems": "OutSystems", "maven": "Apache Maven", "jira": "Jira", "gitlab": "GitLab", "instana": "Instana", "elk": "Elastic Stack", "zookeeper": "Apache ZooKeeper", "rds": "Amazon RDS", "aurora": "Amazon Aurora", "opensearch": "Amazon OpenSearch", "ecr": "Amazon ECR", "ec2": "Amazon EC2", "s3": "Amazon S3", "lambda": "AWS Lambda", "vpc": "Amazon VPC", "network-firewall": "AWS Network Firewall", "cloudwatch": "Amazon CloudWatch", "cloudtrail": "AWS CloudTrail", "guardduty": "Amazon GuardDuty", "security-hub": "AWS Security Hub", "route53": "Amazon Route 53", "inspector": "Amazon Inspector", "aws-config": "AWS Config", "identity-center": "AWS IAM Identity Center", "azure-acr": "Azure Container Registry", "azure-vm": "Azure Virtual Machines", "azure-db": "Azure Database", "azure-storage": "Azure Storage", "azure-keyvault": "Azure Key Vault", "baremetal": "Bare Metal", "virtual-endpoint": "Virtual Endpoint", "hyper-v": "Hyper-V", "eks": "Amazon EKS", "aks": "Azure AKS", "aws": "AWS", "azure": "Microsoft Azure", "vmware": "VMware", "gcp": "Google Cloud"};
function fallbackAsset(key,label){
  const initials=label.split(/[^A-Za-z0-9]+/).filter(Boolean).map(x=>x[0]).join("").slice(0,3).toUpperCase();
  const color=label.startsWith("Amazon")||label.startsWith("AWS")?"#A65300":label.startsWith("Azure")||label==="Microsoft Azure"?"#0067B8":"#455A70";
  save(key,`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect x="1" y="1" width="30" height="30" rx="6" fill="${color}"/><path d="M7 7h18M7 25h18" stroke="#fff" stroke-opacity=".45"/><text x="16" y="20" text-anchor="middle" font-family="sans-serif" font-size="10" font-weight="bold" fill="#fff">${initials}</text></svg>`,"DI Workspace / local text badge (not vendor logo)");
}
for (const [key, [names, slugs]] of Object.entries(catalog)) {
  // Devicon has the Windows product mark and full-color Podman artwork.
  const devName = (devNames[key] || []).find(n => resolve(devicon,n) !== null);
  if (devName && ["windows","podman"].includes(key)) { save(key, wrap(resolve(devicon,devName),devicon), `Devicon / ${devName}`); continue; }
  const name = names.find(n => resolve(logos,n) !== null);
  if (name) { save(key, wrap(resolve(logos,name), logos), `SVG Logos / ${name}`); continue; }
  if (devName) { save(key, wrap(resolve(devicon,devName),devicon), `Devicon / ${devName}`); continue; }
  const slug = slugs.find(n => bySlug.has(n));
  if (slug) {
    const icon = bySlug.get(slug);
    assert.match(icon.hex, /^[A-Fa-f0-9]{6}$/);
    save(key, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="#${icon.hex}" d="${icon.path}"/></svg>`, `Simple Icons / ${slug}`);
  } else if (Object.hasOwn(fallbackLabels,key)) fallbackAsset(key,fallbackLabels[key]);
  else console.log(`[INFO] ${key}: no matching logo; text only`);
}
// Anthos has its own Google Cloud architecture icon; never substitute GCP or GKE.
try {
  let module;
  try { module = require("@iconify-icons/gcp/anthos"); }
  catch { module = require(join(root,"node_modules/@iconify-icons/gcp/anthos.js")); }
  const icon = module.default?.default ?? module.default ?? module;
  assert.equal(typeof icon.body,"string");
  save("anthos", wrap(icon), "Google Cloud Icons / anthos (legacy product icon)");
} catch (error) {
  // Missing module is a real error for a requested logo. Keep build fail-closed.
  throw new Error("Anthos SVG could not be extracted from the pinned Google Cloud icon package", { cause: error });
}
for (const key of ["windows","ubuntu","rhel","openshift","docker","podman","kubernetes","anthos"]) {
  assert.ok(manifest[key], `Required brand logo missing: ${key}`);
}
writeFileSync(join(root, "src/lib/technology-assets.json"), JSON.stringify(manifest,null,2)+"\n");
writeFileSync(join(out, "NOTICE.txt"), "Brand marks are property of their respective owners. Used for technology identification, not endorsement.\nSources: SVG Logos (gilbarbara, CC0 collection); Devicon (MIT collection); Simple Icons (CC0 collection, brand rights remain); Google Cloud Icons (Apache-2.0 collection; Google brand terms apply).\n"+Object.entries(manifest).map(([key,source])=>`${key}: ${source}`).join("\n")+"\n");
console.log(`[PASS] ${Object.keys(manifest).length} local SVG brand assets`);

// DI Workspace RC3 license brands (local installed assets only)
await import("./generate-license-icons.mjs");
