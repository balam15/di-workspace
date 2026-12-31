export const KNOWLEDGE_STATES={incident:["Open","In progress","Resolved","Closed"],wiki:["Draft","Published","Archived"]} as const;
export const PRIORITIES=["Critical","High","Medium","Low"] as const;
export const CATEGORIES=["General","Linux","OpenShift","Kubernetes","Podman / Docker","Network","Storage","Database","Monitoring","Cloud","Security","CI/CD","Middleware"] as const;
export type KnowledgeKind=keyof typeof KNOWLEDGE_STATES;
export type KnowledgeEntry={id:string;kind:KnowledgeKind;title:string;category:string;state:string;project:string;revision:number;created_by:string;updated_by:string;created_at:string;updated_at:string;payload:Record<string,string>; created_by_display?:string; updated_by_display?:string; resolver_display?:string};
export function entryNumber(e:Pick<KnowledgeEntry,"id"|"kind"|"created_at">){return `${e.kind==="incident"?"INC":"KB"}-${new Date(e.created_at).getUTCFullYear()}-${e.id.padStart(6,"0")}`;}
export function validateEntry(kind:KnowledgeKind,raw:unknown,allowedCategories:readonly string[]=CATEGORIES){
 if(!raw||typeof raw!=="object"||Array.isArray(raw))throw Error("Invalid entry.");const r=raw as Record<string,unknown>;
 const field=(key:string,max:number,required=false)=>{const v=r[key]??"";if(typeof v!=="string"||v.length>max||(required&&!v.trim())||v.includes("\0"))throw Error(`Invalid ${key}.`);return v.trim();};
 const title=field("title",240,true),category=field("category",80,true),state=field("state",40,true),project=field("project",160);
 if(!(KNOWLEDGE_STATES[kind] as readonly string[]).includes(state))throw Error("Invalid status.");
 if(/[\u0000-\u001f\u007f]/.test(category)||!allowedCategories.includes(category))throw Error("Invalid category.");
 const payload:Record<string,string>={tags:field("tags",500)};
 if(kind==="incident"){
  Object.assign(payload,{priority:field("priority",20,true),externalRef:field("externalRef",120),resolver:field("resolver",160),affected:field("affected",1000),issue:field("issue",30000,true),environment:field("environment",4000),rootCause:field("rootCause",30000),resolution:field("resolution",30000),verification:field("verification",30000),references:field("references",4000)});
  if(!(PRIORITIES as readonly string[]).includes(payload.priority))throw Error("Invalid priority.");
  if(["Resolved","Closed"].includes(state)&&(!payload.resolution||!payload.resolver))throw Error("Resolved/Closed requires a resolution and resolver.");
 }else{Object.assign(payload,{summary:field("summary",1000),content:field("content",100000,true),references:field("references",4000)});}
 return {title,category,state,project,payload};
}
