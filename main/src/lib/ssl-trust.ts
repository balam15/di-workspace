// Trust category is independent from SAN / wildcard certificate scope.
export const SSL_TRUST_TYPES=['Unknown','Public CA','Private / Internal CA','Self-signed',"Let's Encrypt",'Cloudflare Origin CA','Other'] as const;
export function sslTrustLabel(value:unknown):string{return SSL_TRUST_TYPES.find(x=>x===value)||'Unknown';}
export function sslTrustColor(value:unknown):string{switch(sslTrustLabel(value)){case 'Public CA':return 'trust-public';case "Let's Encrypt":return 'trust-acme';case 'Cloudflare Origin CA':return 'trust-origin';case 'Private / Internal CA':return 'trust-private';case 'Self-signed':return 'trust-self';default:return 'trust-unknown';}}
