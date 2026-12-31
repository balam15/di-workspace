'use client';
import React,{useEffect,useRef} from 'react';
import styles from './OleSavedChoice.module.css';
import type {SavedChoice} from '../lib/ole-native-selection';
export default function OleSavedChoice({choice,onSelect,onClose,loading,error}:{choice:SavedChoice;onSelect:(marker:string)=>void;onClose:()=>void;loading:boolean;error:string}){
 const ref=useRef<HTMLDialogElement>(null);
 useEffect(()=>{const node=ref.current;if(!node)return;const previous=document.activeElement;node.showModal();return()=>{if(node.open)node.close();if(previous instanceof HTMLElement&&previous.isConnected)previous.focus();};},[]);
 return <dialog ref={ref} className={styles.dialog} aria-labelledby="ole-choice-title" onCancel={e=>{e.preventDefault();onClose();}}>
 <header><strong id="ole-choice-title">Open embedded file</strong><button type="button" aria-label="Close" onClick={onClose}>×</button></header>
 <p>Choose the file from the saved document. The editor could not identify the selected attachment uniquely.</p>
 <div className={styles.list} aria-busy={loading}>{choice.candidates.map((c,i)=><button key={c.marker} type="button" disabled={loading} onClick={()=>onSelect(c.marker)}><span aria-hidden="true" className={styles.icon}>{/\.msg$/i.test(c.name)?'✉':'W'}</span><span>{c.name}<small>{[c.subject,c.from,c.sent?new Date(c.sent).toLocaleString():''].filter(Boolean).join(' · ')||`Saved embedded file ${i+1}`}</small></span><span aria-hidden="true">›</span></button>)}</div>
 {error&&<p role="alert" className={styles.error}>{error}</p>}
 <footer><span>{loading?'Opening…':'Main document remains open.'}</span><button type="button" onClick={onClose}>Cancel</button></footer>
 </dialog>;
}
