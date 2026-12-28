import { X509Certificate } from "node:crypto";
export function parseTrustedCA(name:string,pem:string) {
  name=name.trim(); pem=pem.trim();
  if(!name||name.length>120||pem.length>65536||!/^-----BEGIN CERTIFICATE-----[\s\S]+-----END CERTIFICATE-----$/.test(pem)|| (pem.match(/-----BEGIN /g)||[]).length!==1) throw new Error("Supply one PEM CA certificate and a name.");
  const cert=new X509Certificate(pem);
  if(!cert.ca)throw new Error("Only CA certificates are accepted; use the issuing root or intermediate CA.");
  if(Date.parse(cert.validFrom)>Date.now()||Date.parse(cert.validTo)<=Date.now())throw new Error("CA certificate is not currently valid.");
  return {name,pem:cert.toString(),fingerprint:cert.fingerprint256,subject:cert.subject,issuer:cert.issuer,expires:cert.validTo};
}
