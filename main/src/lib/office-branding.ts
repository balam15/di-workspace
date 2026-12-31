// Enable only when the installed Docs Developer license permits custom branding.
export const LICENSED_BRANDING = false;
export function officeBranding(origin:string, licensed:boolean=LICENSED_BRANDING){
  if(!licensed)return {mode:'community' as const,customization:{}};
  const base=origin+'/di-inventory/icons/office-brand-';
  return {mode:'licensed' as const,customization:{logo:{image:base+'light.png',imageDark:base+'dark.png',imageLight:base+'light.png',url:'',visible:true}}};
}
