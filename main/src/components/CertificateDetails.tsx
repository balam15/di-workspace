"use client";
import type { Rec } from "@/lib/model";
import type { CertificateInfo } from "@/lib/certificate-info";

export function CertificateDetails({row,canInspect,onInspect}:{row:Rec;canInspect:boolean;onInspect:()=>void}) {
  const info=row.certificateInfo as CertificateInfo|undefined;
  const stored=(row.file_cert as {status?:string}|undefined)?.status==="Uploaded to S3";
  if(!info&&!stored)return null;
  const entries: [string,string][] = info ? [
    ["Common name",info.cn], ["Certificate type",info.type], ["Valid from (UTC)",info.validFrom], ["Valid until (UTC)",info.validTo],
    ["Subject",info.subject], ["Issuer",info.issuer], ["Subject Alternative Names (SAN)",info.san.join("\n")],
    ["Serial number",info.serialNumber], ["SHA-256 fingerprint",info.fingerprint256], ["Public key algorithm",info.publicKeyAlgorithm],
    ["Certificates in file",String(info.chainLength)], ["Imported CA signature link",info.matchedCA||"No matching current CA path found"], ["Last inspected (UTC)",info.checkedAt],
  ] : [];
  return <section className="sectionbox" style={{marginBottom:16}}>
    <div className="detail-heading"><div><h3>Certificate information</h3><div className="sub">Extracted from the stored X.509 certificate</div></div>
      {stored&&<button type="button" disabled={!canInspect} onClick={onInspect}>↻ Inspect stored certificate</button>}
    </div>
    {!info?<p className="sub">Metadata not yet available. Inspect the stored certificate without re-uploading.</p>:<>
      <div className="fields">{entries.map(([label,value])=><div className={`field ${label.includes("SAN")||label.includes("fingerprint")?"wide":""}`} key={label}><b>{label}</b><div style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{value||"—"}</div></div>)}</div>
      <p className="sub">CA signature link is a snapshot against imported CA certificates. It is not full TLS validation: hostname, revocation, policies and live endpoint are not checked. CA scope for LDAP, S3 and SMTP is unchanged.</p>
    </>}
  </section>;
}
