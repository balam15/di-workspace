import {prisma} from '@/lib/prisma';
import {validateEditorPermissions,type PolicyRecord} from '@/lib/role-policy';
export async function readEditorPolicy():Promise<PolicyRecord>{
 const rows=await prisma.$queryRaw<PolicyRecord[]>`SELECT permissions,revision,updated_by,updated_at FROM public.di_role_policy WHERE role='Editor'`;
 if(!rows[0])throw Error('Editor permission policy is unavailable.');
 return {...rows[0],permissions:validateEditorPermissions(rows[0].permissions)};
}
