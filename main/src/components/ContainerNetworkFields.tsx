"use client";
import React,{useEffect,useId,useRef,useState} from "react";
import {PLATFORMS,NETWORK_FIELDS,NETWORK_LABELS,runtimeFields,allocateContainerNetworks} from "@/lib/container-network";
import type {Rec} from "@/lib/model";
import {TechnologyLogo} from "@/components/Technology";
export default function ContainerNetworkFields({row,rows,canEdit}:{row:Rec;rows:Rec[];canEdit:boolean}){
 const [platform,setPlatform]=useState(String(row.platform??""));const [auto,setAuto]=useState(!row.id);const [preview,setPreview]=useState<Rec>({});const [error,setError]=useState("");
 const fieldId=useId();const ref=useRef<HTMLDivElement>(null),select=useRef<HTMLSelectElement>(null);
 useEffect(()=>{const form=ref.current?.closest("form");if(!form)return;
  const calculate=()=>{if(select.current)setPlatform(select.current.value);const draft:Rec&{platform:string}={...row,...Object.fromEntries(new FormData(form)),platform:select.current?.value??platform};const missingScope=draft.platform==="Docker Swarm"&&(!String(draft.project||"").trim()||String(draft.project).trim().toLowerCase()==="unassigned"||!String(draft.app||"").trim());try{const input=missingScope?{...draft,platform:"Docker",docker_swarm:"",docker_ingress:""}:draft;setPreview(allocateContainerNetworks(input,rows,row.id?row:undefined,auto||row.platform!==draft.platform) as Rec);setError(missingScope?"Select Project and Application to preview Swarm and Ingress. Bridge and gateway below are provisional.":"");}catch(e){setPreview({});setError((e as Error).message);}};
  calculate();form.addEventListener("input",calculate);form.addEventListener("change",calculate);return()=>{form.removeEventListener("input",calculate);form.removeEventListener("change",calculate);};
 },[row,rows,platform,auto]);
 const active=runtimeFields(platform);const fields=NETWORK_FIELDS.filter(k=>active.includes(k)||!!row[k]);
 const options=[...new Set(["",...PLATFORMS,...(row.platform?[String(row.platform)]:[])])];
 return <div className="field wide container-networks" ref={ref}>
  <label htmlFor={fieldId} className="technology-field-heading">Runtime platform <TechnologyLogo value={platform} kind="platform" size={18}/></label><select id={fieldId} ref={select} name="platform" disabled={!canEdit} defaultValue={String(row.platform??"")} onChange={e=>setPlatform(e.currentTarget.value)}>{options.map(p=><option value={p} key={p}>{p||"Select platform"}</option>)}</select>
  {!!fields.length&&<div className="sectionbox"><b>Container network allocation</b><p className="sub">Inventory reservation only. Confirm routing and approved CIDRs before configuring a host. Blank fields use the latest available site allocation for new records.</p>
   {!!row.id&&!!active.length&&<label className="network-auto"><input type="checkbox" name="networkAuto" disabled={!canEdit} value="yes" checked={auto} onChange={e=>setAuto(e.target.checked)}/> Allocate missing network fields</label>}
   <div className="fields">{fields.map(k=><label className="field" key={k}>{NETWORK_LABELS[k]}<input name={k} readOnly={!canEdit} defaultValue={String(row[k]??"")} placeholder={active.includes(k)?String(preview[k]||(platform==="Docker Swarm"&&(k==="docker_swarm"||k==="docker_ingress")?"Select project / application":"Auto on save")):"Legacy value"}/>{active.includes(k)&&!row[k]&&preview[k]!=null&&<span className="sub">Auto: {String(preview[k])} · confirmed on Save</span>}{!active.includes(k)&&<span className="sub">Existing value retained; clear only if retired.</span>}</label>)}</div>
   {!!error&&!!active.length&&<p className="sub" role="status">{error}</p>}
  </div>}
 </div>;
}
