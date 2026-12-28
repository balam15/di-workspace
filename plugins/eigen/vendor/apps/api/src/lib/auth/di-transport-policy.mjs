// Both independent signed proofs must describe the identical LDAP document grant.
export function sameDocument(a,b){return !!a&&!!b&&['uid','role','project','fileId','version','format','source','permission'].every(k=>a[k]===b[k]);}
