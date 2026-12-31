'use client';
import React,{useEffect,useState} from 'react';
import NativeOleBridge from './NativeOleBridge';
import OnlyOfficePanel,{officeAction,loadApi,type OfficeSession} from './OnlyOfficePanel';
export default function OfficeTab({project,id}:{project:string;id:string}){
 const [session,setSession]=useState<(OfficeSession&{name:string;mode?:string})|null>(null),[error,setError]=useState('');
 const [oleHost,setOleHost]=useState<HTMLDivElement|null>(null);
 useEffect(()=>{let active=true;const start=performance.now();void loadApi().then(()=>console.info('[DI Workspace] editor API loaded ms',Math.round(performance.now()-start))).catch(()=>{});officeAction('open',project,id).then(x=>{if(active){console.info('[DI Workspace] editor session ms',Math.round(performance.now()-start));if(typeof x.name!=='string'||!x.config)throw Error('Invalid editor session');setSession(x);}}).catch(e=>{if(active)setError(e.message);});return()=>{active=false;};},[project,id]);
 return session?<><OnlyOfficePanel session={session} project={project} id={id} name={session.name} standalone onOleReady={setOleHost} downloadUrl={'/di-inventory/api/workspace?'+new URLSearchParams({action:'download',project,id,version:String(session.version)})} onExit={()=>{window.close();if(!window.closed)window.setTimeout(()=>{if(!window.closed)location.replace('/di-inventory?'+new URLSearchParams({page:'document-center',workspace:project,tab:'documents'}));},150);}}/>{oleHost&&/\.docx$/i.test(session.name)&&session.mode!=='view'&&<NativeOleBridge key={project+':'+id+':'+session.version} host={oleHost} project={project} id={id} version={session.version} config={session.config}/>}</>:<main style={{padding:24}}>{error||'Opening document…'}<p><a href="/di-inventory">DI Workspace</a></p></main>;
}
