// Editable Editor grants are a restriction of existing rights, never a role escalation.
export const EDITOR_PERMISSIONS = [
  ['inventory','Manage Server Inventory, License, SSL and Proxy MBB (including import and certificate upload)'],
  ['diagrams','Create, edit and delete inventory diagrams'],
  ['wiki','Create, edit and delete Wiki articles'],
  ['incidents','Create, edit and delete incident records'],
  ['meetings','Create and edit meetings and action items'],
  ['tools','Manage Tools Portal records'],
  ['projects','Create and update project profiles'],
] as const;
export type EditorPermission = typeof EDITOR_PERMISSIONS[number][0];
export type EditorPermissions = Record<EditorPermission,boolean>;
export type PolicyRecord={permissions:EditorPermissions;revision:number;updated_by:string;updated_at:string|Date};
export const defaultEditorPermissions=():EditorPermissions=>Object.fromEntries(EDITOR_PERMISSIONS.map(([k])=>[k,true])) as EditorPermissions;
export function validateEditorPermissions(value:unknown):EditorPermissions {
 if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Invalid permissions.');
 const obj=value as Record<string,unknown>;
 if(Object.keys(obj).length!==EDITOR_PERMISSIONS.length||EDITOR_PERMISSIONS.some(([k])=>!Object.hasOwn(obj,k)||typeof obj[k]!=='boolean'))throw Error('All known Editor permissions must be boolean.');
 return Object.fromEntries(EDITOR_PERMISSIONS.map(([k])=>[k,obj[k]])) as EditorPermissions;
}
export function permitsEditor(user:{role:string;editorPermissions?:EditorPermissions},permission:EditorPermission):boolean {
 return user.role==='Admin'||(user.role==='Editor'&&user.editorPermissions?.[permission]===true);
}
export function pagePermission(page:string,tab:string):EditorPermission|undefined {
 if(['server','license','ssl','proxy'].includes(page))return 'inventory';
 if(page==='diagram')return 'diagrams';
 if(page==='wiki')return 'wiki';
 if(page==='incidents')return 'incidents';
 if(page==='meetings')return 'meetings';
 if(page==='tools')return 'tools';
 if(page==='projects'){
  if(['Inventory','License','SSL','Proxy MBB'].includes(tab))return 'inventory';
  if(tab==='Diagrams')return 'diagrams';
  if(tab==='Tools')return 'tools';
  if(['Documents','Knowledge Base','Procurement'].includes(tab))return undefined;
  return 'projects';
 }
 return undefined;
}
