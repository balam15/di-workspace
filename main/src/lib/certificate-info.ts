import { X509Certificate } from "node:crypto";

// Parse stored certificate bytes, not a remote TLS endpoint. No network calls.
export function readCertificates(bytes: Uint8Array): X509Certificate[] {
  const text = Buffer.from(bytes).toString("utf8").trim();
  if (!text.startsWith("-----BEGIN")) return [new X509Certificate(bytes)];
  const pattern = /-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g;
  const blocks = text.match(pattern) || [];
  if (!blocks.length || blocks.length > 32 || text.replace(pattern, "").trim()) throw new Error("Expected a PEM certificate or certificate chain (up to 32 certificates)");
  return [...new Map(blocks.map(b => { const c = new X509Certificate(b); return [c.fingerprint256, c] as const; })).values()];
}

function commonName(c: X509Certificate): string {
  const cn: unknown = c.toLegacyObject().subject?.CN;
  return typeof cn === "string" ? cn : Array.isArray(cn) ? cn.map(String).join(", ") : "";
}
// Node escapes potentially ambiguous SAN values as JSON strings. Do not split quoted commas.
function sanEntries(value: string): string[] {
  const result: string[] = []; let start = 0, quoted = false, escaped = false;
  for (let i = 0; i < value.length; i++) {
    const c = value[i];
    if (escaped) { escaped = false; continue; }
    if (quoted && c === "\\") { escaped = true; continue; }
    if (c === '"') quoted = !quoted;
    if (c === "," && !quoted) { result.push(value.slice(start, i).trim()); start = i + 1; }
  }
  if (value.slice(start).trim()) result.push(value.slice(start).trim());
  return result;
}
function signedBy(child: X509Certificate, issuer: X509Certificate) {
  return issuer.ca && child.checkIssued(issuer) && child.verify(issuer.publicKey);
}
export function inspectCertificate(bytes: Uint8Array, imported: {name:string;pem:string}[] = [], now = Date.now()) {
  const certs = readCertificates(bytes);
  const leaves = certs.filter(c => !c.ca);
  const candidates = leaves.length ? leaves : certs.filter(c => !certs.some(other => other !== c && signedBy(other,c)));
  if (candidates.length !== 1) throw new Error("Multiple unrelated certificates in this file. Upload one leaf certificate with its issuing chain.");
  const c = candidates[0];
  const san = sanEntries(c.subjectAltName || "");
  // Only conventional hostnames/IPs populate the editable endpoint. The full SAN is retained.
  const dnsNames = san.filter(v => /^DNS:(?:\*\.)?[a-z0-9_.-]+$/i.test(v)).map(v => v.slice(4));
  const ipNames = san.filter(v => /^IP Address:[0-9a-f:.]+$/i.test(v)).map(v => v.slice(11));
  const cn = commonName(c);
  const validFrom = new Date(c.validFrom).toISOString(), validTo = new Date(c.validTo).toISOString();
  const type = c.ca ? "CA certificate" : [...dnsNames,cn].some(n=>n.startsWith("*.")) ? "Wildcard" : dnsNames.length + ipNames.length > 1 ? "Multi-domain (SAN)" : dnsNames.length + ipNames.length === 1 ? "Single-domain / IP" : "End-entity certificate";
  const detectedEndpoint = c.ca ? "" : [...dnsNames,...ipNames].join(", ") || (/^(?:\*\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(cn)?cn:"");
  const anchors = imported.flatMap(a => { try { const ca = new X509Certificate(a.pem); return ca.ca ? [{name:a.name,cert:ca}] : []; } catch { return []; } });
  const valid = (x:X509Certificate) => Date.parse(x.validFrom) <= now && now < Date.parse(x.validTo);
  // Diagnostic signature link to a configured CA; NOT full PKIX validation or proof of trust.
  const visited = new Set<string>();
  function findLink(current:X509Certificate, depth:number): string | null {
    if (visited.has(current.fingerprint256) || depth >= 32 || !valid(current)) return null;
    visited.add(current.fingerprint256);
    for (const a of anchors) if (valid(a.cert) && (a.cert.fingerprint256 === current.fingerprint256 || signedBy(current,a.cert))) return a.name;
    for (const issuer of certs) if (!visited.has(issuer.fingerprint256) && signedBy(current,issuer)) { const link = findLink(issuer,depth+1); if (link) return link; }
    return null;
  }
  const matchedCA = findLink(c,0);
  return { cn, detectedEndpoint, subject:c.subject, issuer:c.issuer, san, dnsNames, ipNames, validFrom, validTo, expiry:validTo.slice(0,10), type, serialNumber:c.serialNumber, fingerprint256:c.fingerprint256, publicKeyAlgorithm:c.publicKey.asymmetricKeyType || "Unknown", chainLength:certs.length, matchedCA, checkedAt:new Date(now).toISOString() };
}
export type CertificateInfo = ReturnType<typeof inspectCertificate>;
