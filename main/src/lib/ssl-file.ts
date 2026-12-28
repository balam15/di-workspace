import { X509Certificate, createPrivateKey } from "node:crypto";

function pemBody(pem:string, label:string) {
  const prefix=`-----BEGIN ${label}-----`,suffix=`-----END ${label}-----`;
  if(!pem.startsWith(prefix)||!pem.endsWith(suffix))return null;
  const body=pem.slice(prefix.length,-suffix.length).replace(/\s/g,"");
  if(!body||body.length%4!==0||!/^[A-Za-z0-9+/]+={0,2}$/.test(body))return null;
  const der=Buffer.from(body,"base64");
  return der.length>4&&der[0]===0x30?der:null;
}
export function validateSSLFile(scope:string,buf:Buffer):void {
  const pem=buf.toString("utf8").trim();
  if(scope==="ssl/cert") {
    if(pem.startsWith("-----BEGIN ")) {
      const certs=pem.match(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g)||[];
      if(!certs.length||pem.replace(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g,"").trim())throw new Error("Certificate files may contain certificates only");
      for(const cert of certs)new X509Certificate(cert);
    } else new X509Certificate(buf);
    return;
  }
  if(scope==="ssl/key") {
    if(pemBody(pem,"ENCRYPTED PRIVATE KEY"))return; // opaque encrypted PKCS#8; no password collected
    const labels=["PRIVATE KEY","RSA PRIVATE KEY","EC PRIVATE KEY","DSA PRIVATE KEY"];
    if(!labels.some(label=>pemBody(pem,label)))throw new Error("Expected PEM private key");
    createPrivateKey(buf);return;
  }
  if(scope==="ssl/csr"&&(pemBody(pem,"CERTIFICATE REQUEST")||pemBody(pem,"NEW CERTIFICATE REQUEST")))return;
  throw new Error("Expected PEM CSR");
}
