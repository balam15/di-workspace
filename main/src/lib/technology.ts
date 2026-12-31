export type TechnologyKind = "os" | "platform";
type Rule = readonly [RegExp, string, string];
const OS: readonly Rule[] = [
  [/\b(?:rhcos|red hat coreos|red hat enterprise linux coreos)\b/i, "rhel", "RHCOS"],
  [/\b(?:rhel|red\s*hat(?: enterprise linux)?)\b/i, "rhel", "RHEL"],
  [/\b(?:windows|win(?:dows)?\s*server|win(?:10|11|2012|2016|2019|2022|2025))\b/i, "windows", "Windows"],
  [/\bubuntu\b/i, "ubuntu", "Ubuntu"],
  [/\b(?:centos|cent os)\b/i, "centos", "CentOS"],
  [/\brocky(?: linux)?\b/i, "rocky", "Rocky Linux"],
  [/\balma(?:linux| linux)\b/i, "alma", "AlmaLinux"],
  [/\b(?:oracle linux|oracle enterprise linux|oel)\b/i, "oracle-linux", "Oracle Linux"],
  [/\b(?:suse|sles|opensuse)\b/i, "suse", "SUSE"],
  [/\bdebian\b/i, "debian", "Debian"],
  [/\bfedora\b/i, "fedora", "Fedora"],
  [/\balpine\b/i, "alpine", "Alpine Linux"],
  [/\b(?:amazon\s*linux|amzn(?:2|2023|2027)|al2023|al2027|al2)\b/i, "amazon-linux", "Amazon Linux"],
  [/\b(?:aix|ibm aix)\b/i, "aix", "AIX"],
  [/\b(?:solaris|sunos)\b/i, "solaris", "Solaris"],
  [/\b(?:macos|mac os|os x)\b/i, "macos", "macOS"],
  [/\b(?:freebsd)\b/i, "freebsd", "FreeBSD"],
  [/\b(?:linux)\b/i, "linux", "Linux"],
];
const PLATFORM: readonly Rule[] = [
  [/\b(?:apache spark|spark)\b/i, "apache-spark", "Apache Spark"],
  [/\b(?:elasticsearch)\b/i, "elasticsearch", "Elasticsearch"],
  [/\b(?:kibana)\b/i, "kibana", "Kibana"],
  [/\b(?:logstash)\b/i, "logstash", "Logstash"],
  [/\b(?:confluent(?: kafka)?)\b/i, "confluent", "Confluent Kafka"],
  [/\b(?:apache kafka|kafka)\b/i, "kafka", "Apache Kafka"],
  [/\b(?:apache flink|flink)\b/i, "flink", "Apache Flink"],
  [/\b(?:hazelcast)\b/i, "hazelcast", "Hazelcast"],
  [/\b(?:strapi)\b/i, "strapi", "Strapi"],
  [/\b(?:nexus(?: repository)?)\b/i, "nexus", "Nexus Repository"],
  [/\b(?:jenkins(?:-agent)?)\b/i, "jenkins", "Jenkins"],
  [/\b(?:grafana)\b/i, "grafana", "Grafana"],
  [/\b(?:prometheus)\b/i, "prometheus", "Prometheus"],
  [/\b(?:gravitee)\b/i, "gravitee", "Gravitee"],
  [/\b(?:postgresql|postgres)\b/i, "postgresql", "PostgreSQL"],
  [/\b(?:node[. ]?js)\b/i, "nodejs", "Node.js"],
  [/\b(?:python)\b/i, "python", "Python"],
  [/\b(?:nginx)\b/i, "nginx", "NGINX"],
  [/\b(?:outsystems)\b/i, "outsystems", "OutSystems"],
  [/\b(?:dynatrace)\b/i, "dynatrace", "Dynatrace"],
  [/\b(?:apache maven|maven)\b/i, "maven", "Apache Maven"],
  [/\b(?:jira)\b/i, "jira", "Jira"],
  [/\b(?:gitlab)\b/i, "gitlab", "GitLab"],
  [/\b(?:instana)\b/i, "instana", "Instana"],
  [/\b(?:elk|elastic stack)\b/i, "elk", "Elastic Stack"],
  [/\b(?:apache zookeeper|zookeeper)\b/i, "zookeeper", "Apache ZooKeeper"],
  [/\b(?:amazon rds|rds)\b/i, "rds", "Amazon RDS"],
  [/\b(?:amazon aurora|aurora)\b/i, "aurora", "Amazon Aurora"],
  [/\b(?:amazon opensearch(?: service)?|opensearch)\b/i, "opensearch", "Amazon OpenSearch"],
  [/\b(?:amazon ecr|ecr)\b/i, "ecr", "Amazon ECR"],
  [/\b(?:amazon ec2|ec2)\b/i, "ec2", "Amazon EC2"],
  [/\b(?:amazon s3|s3)\b/i, "s3", "Amazon S3"],
  [/\b(?:aws lambda|lambda)\b/i, "lambda", "AWS Lambda"],
  [/\b(?:amazon )?vpc flow logs\b/i, "vpc-flow-logs", "Amazon VPC Flow Logs"],
  [/\b(?:amazon vpc|vpc)\b/i, "vpc", "Amazon VPC"],
  [/\b(?:aws network firewall|network firewall)\b/i, "network-firewall", "AWS Network Firewall"],
  [/\b(?:amazon cloudwatch|cloudwatch)\b/i, "cloudwatch", "Amazon CloudWatch"],
  [/\b(?:aws cloudtrail|cloudtrail)\b/i, "cloudtrail", "AWS CloudTrail"],
  [/\b(?:amazon guardduty|guardduty)\b/i, "guardduty", "Amazon GuardDuty"],
  [/\b(?:aws security hub|security hub)\b/i, "security-hub", "AWS Security Hub"],
  [/\b(?:amazon )?route ?53 dns firewall\b/i, "dns-firewall", "Amazon Route 53 DNS Firewall"],
  [/\b(?:amazon route ?53|route ?53)\b/i, "route53", "Amazon Route 53"],
  [/\b(?:amazon inspector|inspector)\b/i, "inspector", "Amazon Inspector"],
  [/\b(?:aws config)\b/i, "aws-config", "AWS Config"],
  [/\b(?:(?:aws )?iam identity center)\b/i, "identity-center", "AWS IAM Identity Center"],
  [/\b(?:azure container registry|acr)\b/i, "azure-acr", "Azure Container Registry"],
  [/\b(?:azure virtual machines?|azure vm)\b/i, "azure-vm", "Azure Virtual Machines"],
  [/\b(?:azure database)\b/i, "azure-db", "Azure Database"],
  [/\b(?:azure storage)\b/i, "azure-storage", "Azure Storage"],
  [/\b(?:azure key vault)\b/i, "azure-keyvault", "Azure Key Vault"],
  [/\b(?:openshift|open shift|ocp)\b/i, "openshift", "OpenShift"],
  [/\banthos\b/i, "anthos", "Anthos"],
  [/\b(?:docker[\s_-]*swarm|swarm)\b/i, "docker", "Docker Swarm"],
  [/\bpodman\b/i, "podman", "Podman"],
  [/\b(?:docker|moby)\b/i, "docker", "Docker"],
  [/\b(?:gke|google kubernetes engine)\b/i, "gke", "GKE"],
  [/\b(?:eks|elastic kubernetes service)\b/i, "eks", "Amazon EKS"],
  [/\b(?:aks|azure kubernetes service)\b/i, "aks", "Azure AKS"],
  [/\b(?:kubernetes|k8s)\b/i, "kubernetes", "Kubernetes"],
  [/\b(?:vmware|vsphere|esxi)\b/i, "vmware", "VMware"],
  [/\b(?:hyper[\s_-]*v)\b/i, "hyper-v", "Hyper-V"],
  [/\bnutanix\b/i, "nutanix", "Nutanix"],
  [/\b(?:aws|amazon web services|ec2)\b/i, "aws", "AWS"],
  [/\b(?:azure)\b/i, "azure", "Microsoft Azure"],
  [/\b(?:gcp|google cloud(?: platform)?)\b/i, "gcp", "Google Cloud"],
  [/\b(?:bare[\s_-]*metal|physical)\b/i, "baremetal", "Bare Metal"],
  [/\bvirtual endpoint\b/i, "virtual-endpoint", "Virtual Endpoint"],
];
export function technology(value: unknown, kind: TechnologyKind) {
  const text = String(value ?? "").trim();
  if (!text || /^(?:[-–—]+|n\/?a|unknown|unassigned)$/i.test(text)) return { text: text || "—", family: "Unknown", icon: null };
  if(kind === "platform" && /^native \/ (?:systemd|standalone)$/i.test(text)) return {text, family:"Native / Systemd", icon:"linux"};
  if(kind === "platform" && /^(AWS EC2|Azure VM|Nutanix AHV|Managed Cloud Service)$/i.test(text)) return {text,family:text,icon:/^aws/i.test(text)?"ec2":/^azure/i.test(text)?"azure-vm":/^nutanix/i.test(text)?"nutanix":"virtual-endpoint"};
  // Multiple independent products are not misrepresented by a single logo.
  if (/[;,|+]/.test(text) || /(?:^|\/)\.\.?\//.test(text) || /[a-z]\s*\/\s*[a-z]/i.test(text)) return { text, family: text, icon: null };
  const rules = kind === "os" ? OS : PLATFORM;
  const match = rules.find(([pattern]) => pattern.test(text));
  return match ? { text, family: match[2], icon: match[1] } : { text, family: text, icon: null };
}
// A single platform field may contain product and runtime, separated by a pipe.
export function platformParts(value: unknown): string[] {
  return String(value ?? "").split("|").map(v=>v.trim()).filter(Boolean);
}
export function primaryPlatform(value: unknown): string { return platformParts(value)[0] || ""; }
export function platformFamilies(value: unknown): string[] {
  const parts=platformParts(value); return [...new Set((parts.length?parts:[""]).map(v=>technology(v,"platform").family))];
}
export function technologyGroups(rows: Record<string, unknown>[], kind: TechnologyKind, field: "os" | "platform" | "virtualization" = kind): [string, number][] {
  const counts = new Map<string, number>();
  for (const row of rows) {
    const { family } = technology(field === "platform" ? primaryPlatform(row[field]) : row[field], kind);
    counts.set(family, (counts.get(family) || 0) + 1);
  }
  return [...counts].sort((a,b) => b[1]-a[1] || a[0].localeCompare(b[0]));
}

// Project names are inventory labels, not technology brands.
export function projectGroups(rows: Record<string, unknown>[]): [string, number][] {
  const counts = new Map<string, number>();
  for (const row of rows) {
    const name = String(row.project ?? "").trim() || "Unassigned";
    counts.set(name, (counts.get(name) || 0) + 1);
  }
  return [...counts].sort((a,b) => b[1]-a[1] || a[0].localeCompare(b[0]));
}

export function platformGroups(rows:Record<string,unknown>[]):[string,number][] {const counts=new Map<string,number>();for(const row of rows)for(const family of platformFamilies(row.platform))counts.set(family,(counts.get(family)||0)+1);return [...counts].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0]));}
