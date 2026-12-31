'use client';
import React,{useEffect,useRef,useState} from 'react';
import {splitEmailThread,type EmailReaderData} from '../lib/ole-email-reader-view';
import styles from './OleEmbeddedReader.module.css';

export type OfficeSession={config:Record<string,unknown>;scope:string;name:string;version?:number;markers?:string[]};
export type EmbeddedChild=({kind:'word'}&OfficeSession)|{kind:'email';name:string;email:EmailReaderData};
type Props={child:EmbeddedChild;onClose:()=>void;wordHost:React.RefObject<HTMLDivElement|null>;error:string};
function MailBody({mail}:{mail:EmailReaderData}){
 const {current,previous}=splitEmailThread(mail.body);
 const [showRecipients,setShowRecipients]=useState(false);
 const date=mail.sent?new Date(mail.sent):null;
 const dateLabel=date&&!Number.isNaN(date.getTime())?new Intl.DateTimeFormat(undefined,{dateStyle:'medium',timeStyle:'short'}).format(date):'Not available';
 const initials=mail.from.trim().split(/\s+/).slice(0,2).map(x=>Array.from(x)[0]||'').join('').toUpperCase()||'@';
 return <div className={styles.mailScroll}><article className={styles.mail}>
  <h1>{mail.subject||'(No subject)'}</h1>
  <div className={styles.sender}><span className={styles.avatar} aria-hidden="true">{initials}</span><div className={styles.senderInfo}><span className={styles.label}>From</span><strong>{mail.from||'Not available'}</strong></div><time dateTime={mail.sent||undefined} title={mail.sent||undefined}>{dateLabel}{mail.sent&&<span className={styles.label}> · Local time</span>}</time></div>
  <div className={styles.recipients}><div><span className={styles.label}>To</span><span className={showRecipients?'':styles.clamp}>{mail.to||'Not available'}</span></div>{mail.cc&&<div><span className={styles.label}>Cc</span><span className={showRecipients?'':styles.clamp}>{mail.cc}</span></div>}<button type="button" className={styles.textButton} onClick={()=>setShowRecipients(v=>!v)} aria-expanded={showRecipients}>{showRecipients?'Hide full recipients':'Show full recipients'}</button></div>
  <div className={styles.body}>{current||'Plain-text body unavailable.'}</div>
  {previous&&<details className={styles.thread}><summary>Previous conversation</summary><div className={styles.body}>{previous}</div></details>}
  <p className={styles.note}>{mail.note}</p>
 </article></div>;
}
export default function OleEmbeddedReader({child,onClose,wordHost,error}:Props){
 const dialog=useRef<HTMLDialogElement>(null);
 const [maximized,setMaximized]=useState(false),[dark,setDark]=useState(true);
 const closeButton=useRef<HTMLButtonElement>(null);
 useEffect(()=>{const node=dialog.current;if(!node)return;const prior=document.activeElement;if(!node.open)node.showModal();closeButton.current?.focus();return()=>{if(node.open)node.close();if(prior instanceof HTMLElement&&prior.isConnected)prior.focus();};},[]);
 return <dialog ref={dialog} className={`${styles.dialog} ${maximized?styles.maximized:''}`} data-theme={dark?'dark':'light'} aria-labelledby="ole-reader-title" onCancel={e=>{e.preventDefault();onClose();}}>
  <header className={styles.header}><span className={`${styles.fileIcon} ${child.kind==='email'?styles.mailIcon:''}`} aria-hidden="true">{child.kind==='email'?'✉':'W'}</span><div className={styles.titleBlock}><strong id="ole-reader-title" title={child.name}>{child.name}</strong><span>{child.kind==='email'?'Email Viewer':'Document Editor'} · Read-only</span></div><div className={styles.controls}>{child.kind==='email'&&<button type="button" className={styles.iconButton} onClick={()=>setDark(v=>!v)} aria-label={dark?'Light theme':'Dark theme'} title={dark?'Light theme':'Dark theme'}>{dark?'☀':'☾'}</button>}<button type="button" className={styles.iconButton} onClick={()=>setMaximized(v=>!v)} aria-label={maximized?'Restore window':'Maximize window'} title={maximized?'Restore window':'Maximize window'}>{maximized?'❐':'□'}</button><button ref={closeButton} type="button" className={styles.iconButton} onClick={onClose} aria-label="Close embedded document" title="Close">×</button></div></header>
  {error&&<div role="alert" className={styles.error}>{error}</div>}
  {child.kind==='word'?<div ref={wordHost} className={styles.wordHost}/>:<MailBody mail={child.email}/>}
  <footer className={styles.footer}><span>Original embedded file is unchanged</span><button type="button" className={styles.close} onClick={onClose}>Close</button></footer>
 </dialog>;
}
