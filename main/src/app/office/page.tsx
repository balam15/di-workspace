import {redirect} from 'next/navigation';
import {getSessionUser} from '@/lib/auth';
import OfficeTab from '@/components/OfficeTab';
import OlePilotTab from '@/components/OlePilotTab';
export const dynamic='force-dynamic';
export default async function Page({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}){
 if(!await getSessionUser())redirect('/login');
 const q=await searchParams;
 const project=typeof q.project==='string'?q.project:'';const id=typeof q.id==='string'?q.id:'';
 if(q.olePilot==='1')return <OlePilotTab project={project} id={id}/>;
 return <OfficeTab project={project} id={id}/>;
}
