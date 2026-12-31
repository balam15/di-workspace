import {prisma} from '@/lib/prisma';
import {nameIndex,referencedNames} from '@/lib/display-name';
// Only resolve identities referenced by records already authorized for the caller.
export async function resolveNames(values:unknown[]){const ids=referencedNames(values);const rows:{username:string;name:string}[]=[];for(let i=0;i<ids.length;i+=500){const batch=ids.slice(i,i+500);rows.push(...await prisma.user.findMany({where:{OR:batch.map(username=>({username:{equals:username,mode:'insensitive' as const}}))},select:{username:true,name:true}}));}return nameIndex(rows);}
