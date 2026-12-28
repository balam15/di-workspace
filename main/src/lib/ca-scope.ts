export const trustScopes = ["ldap", "s3", "smtp", "all"] as const;
export type TrustScope = typeof trustScopes[number];
export type TlsService = Exclude<TrustScope, "all">;
export function isTrustScope(value: unknown): value is TrustScope {
  return typeof value === "string" && trustScopes.some(scope => scope === value);
}
export function scopedCA(rows: {pem:string;scope:string}[], service:TlsService):string[] {
  return rows.filter(row => row.scope === service || row.scope === "all").map(row => row.pem);
}
