export type NameRow={username:string;name:string};
export function nameIndex(rows:NameRow[]){return new Map(rows.map(r=>[r.username.trim().toLowerCase(),r.name.trim()]));}
export function displayName(value:unknown,names:ReadonlyMap<string,string>){const raw=String(value??'');return names.get(raw.trim().toLowerCase())||raw;}
export function referencedNames(values:unknown[]){return [...new Set(values.map(v=>String(v??'').trim().toLowerCase()).filter(v=>v&&v.length<=256))];}
