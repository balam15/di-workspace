"use client";
import React,{useId,useState} from "react";
import {TechnologyLabel} from "@/components/Technology";
export function ServerTypeField({value,options,canEdit}:{value:string;options:string[];canEdit:boolean}) {
 const [selected,setSelected]=useState(value);const id=useId();
 return <div className="field"><span id={id}>Server Type</span><input type="hidden" name="virtualization" value={selected}/><details className="platform-picker"><summary aria-labelledby={id}>{selected?<TechnologyLabel value={selected} kind="platform"/>:<span className="sub">Select server type</span>}</summary><div className="platform-picker-panel platform-picker-options">{[...new Set([...options,selected])].map(option=><button key={option} type="button" className="server-type-option" aria-pressed={selected===option} disabled={!canEdit} onClick={e=>{setSelected(option);e.currentTarget.closest("details")?.removeAttribute("open");}}>{option?<TechnologyLabel value={option} kind="platform"/>:"Not specified"}{selected===option&&<span aria-hidden="true">✓</span>}</button>)}</div></details></div>;
}
