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
  [/\bamazon linux\b/i, "amazon-linux", "Amazon Linux"],
  [/\b(?:aix|ibm aix)\b/i, "aix", "AIX"],
  [/\b(?:solaris|sunos)\b/i, "solaris", "Solaris"],
  [/\b(?:macos|mac os|os x)\b/i, "macos", "macOS"],
  [/\b(?:freebsd)\b/i, "freebsd", "FreeBSD"],
  [/\b(?:linux)\b/i, "linux", "Linux"],
];
const PLATFORM: readonly Rule[] = [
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
  [/\b(?:azure)\b/i, "azure", "Azure"],
  [/\b(?:gcp|google cloud(?: platform)?)\b/i, "gcp", "Google Cloud"],
  [/\b(?:bare[\s_-]*metal|physical)\b/i, "baremetal", "Bare Metal"],
];
export function technology(value: unknown, kind: TechnologyKind) {
  const text = String(value ?? "").trim();
  if (!text || /^(?:[-–—]+|n\/?a|unknown|unassigned)$/i.test(text)) return { text: text || "—", family: "Unknown", icon: null };
  // Multiple independent products are not misrepresented by a single logo.
  if (/[;,|+]/.test(text) || /(?:^|\/)\.\.?\//.test(text) || /[a-z]\s*\/\s*[a-z]/i.test(text)) return { text, family: text, icon: null };
  const rules = kind === "os" ? OS : PLATFORM;
  const match = rules.find(([pattern]) => pattern.test(text));
  return match ? { text, family: match[2], icon: match[1] } : { text, family: text, icon: null };
}
export function technologyGroups(rows: Record<string, unknown>[], kind: TechnologyKind, field: "os" | "platform" | "appPlatform" = kind): [string, number][] {
  const counts = new Map<string, number>();
  for (const row of rows) {
    const { family } = technology(row[field], kind);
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
