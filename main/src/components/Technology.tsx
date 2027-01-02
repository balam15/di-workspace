import React from "react";
import {DashboardIcon,dashboardColor} from "@/components/DashboardVisual";
import { appPath } from "@/lib/paths";
import { technology, technologyGroups, projectGroups, platformGroups, platformParts, type TechnologyKind } from "@/lib/technology";
import assets from "@/lib/technology-assets.json";
import { type Rec, fmt } from "@/lib/model";

export function TechnologyLogo({ value, kind, size = 16 }: { value: unknown; kind: TechnologyKind; size?: number }) {
  const { icon } = technology(kind === "platform" ? platformParts(value)[0] : value, kind);
  if (icon === "baremetal" || icon === "virtual-endpoint") return <img className="technology-logo" src={appPath(`/icons/technology/${icon}-flat.svg`)} alt="" width={size} height={size} draggable={false} />;
  if (icon === "hyper-v") return <img className="technology-logo" src={appPath("/icons/technology/hyper-v-blue.svg")} alt="" width={size} height={size} draggable={false} />;
  if (icon === "oracle-linux") return <img className="technology-logo" src={appPath("/icons/technology/oracle-linux-provided.png")} alt="" width={size} height={size} draggable={false} />;
  if (icon === "amazon-linux" && !Object.hasOwn(assets, icon)) return <img className="technology-logo" src={appPath("/icons/technology/amazon-linux-badge.svg")} alt="" title="Amazon Linux · local identifier" width={size} height={size} draggable={false} />;
  if (!icon || !Object.hasOwn(assets, icon)) return null;
  // Local, allowlisted SVG paths only; <img> keeps SVG out of the document DOM.
  return <img className="technology-logo" src={appPath(`/icons/technology/${icon}.svg`)} alt="" width={size} height={size} draggable={false} />;
}
export function TechnologyLabel({ value, kind, size = 16 }: { value: unknown; kind: TechnologyKind; size?: number }) {
  const parts = kind === "platform" ? platformParts(value) : [];
  if(parts.length > 1) return <span className="platform-stack" title={String(value)}>{parts.map((part,i)=><TechnologyLabel key={`${i}-${part}`} value={part} kind={kind} size={size}/>)}</span>;
  const { text } = technology(value, kind);
  return <span className="technology-label" title={text}><TechnologyLogo value={value} kind={kind} size={size} /><span className="technology-text">{text}</span></span>;
}
export type SummaryField = "os" | "platform" | "virtualization" | "project";
function proxyAppGroups(rows: Rec[]): [string, number][] {
  const m = new Map<string, number>();
  for (const r of rows) { const a = String(r.app || "").trim() || "Unknown"; m.set(a, (m.get(a) || 0) + 1); }
  return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}
export function TechnologySummary({ rows, onSelect, selected, report = false, onViewAll, proxyRows, onProxyApp, selectedProxyApp }: { rows: Rec[]; onSelect?: (field: SummaryField, label: string) => void; selected?: Partial<Record<SummaryField, string>>; report?: boolean; onViewAll?: () => void; proxyRows?: Rec[]; onProxyApp?: (app: string) => void; selectedProxyApp?: string }) {
  const fields = ["os", "platform", "virtualization", "project"] as const;
  const proxy = !!proxyRows;
  const proxyGroups = proxy ? proxyAppGroups(proxyRows!) : [];
  return <div className={`technology-summary technology-summary-three ${proxy ? "technology-summary-five" : "technology-summary-four"} ${report ? "report-distributions" : "dashboard-distributions"}`}>{[...fields.map(field => {
    const kind = field === "os" ? "os" : "platform";
    const isProject = field === "project";
    const groups = isProject ? projectGroups(rows) : field === "platform" ? platformGroups(rows) : technologyGroups(rows, kind, field);
    const visible = report ? groups.slice(0, 6) : groups;
    return <section className="panel technology-panel" key={field}>
      <div className="panelhead"><h2><DashboardIcon name={field}/> {field === "os" ? "Operating systems" : isProject ? "Projects" : field === "virtualization" ? "Server Type" : "Platforms"}</h2><span className="sub">{isProject ? `${fmt(groups.filter(([name]) => name !== "Unassigned").length)} projects · ` : ""}{fmt(rows.length)} resources{field==="platform"?" · multiple per resource":""}</span></div>
      <div className="technology-breakdown" >
        {!groups.length ? <div className="empty">No data</div> : <>
          {visible.map(([label,n]) => {
            const active = selected?.[field] === label;
            const content = <>{isProject ? <span className="technology-label" title={label}><span className="technology-text">{label}</span></span> : <TechnologyLabel value={label} kind={kind} size={20} />}
              <svg className="distribution-bar" viewBox="0 0 100 6" preserveAspectRatio="none" aria-hidden="true"><rect width="100" height="6" rx="2" fill="#e7ebef"/><rect width={n / Math.max(1,rows.length)*100} height="6" rx="2" fill={active ? "#2563eb" : dashboardColor(field)}/></svg><b className="num">{fmt(n)}</b></>;
            return onSelect ? <button type="button" key={label} className={`technology-row summary-filter ${active ? "active-filter" : ""}`} aria-pressed={active} title={`View ${label} resources (${n})`} onClick={()=>onSelect(field,label)}>{content}</button> : <div className="technology-row" key={label}>{content}</div>;
          })}
          {visible.length < groups.length && <div className="sub">Top {visible.length} of {groups.length} categories · {fmt(groups.slice(visible.length).reduce((sum,[,n])=>sum+n,0))} other {field === "platform" ? "memberships" : "records"}{onViewAll && <> · <button type="button" className="link" onClick={onViewAll}>View all records →</button></>}</div>}
        </>}
      </div>
    </section>;
  }), proxy && <section className="panel technology-panel" key="proxy">
      <div className="panelhead"><h2>Proxy MBB</h2><span className="sub">{fmt(proxyGroups.length)} applications · {fmt(proxyRows!.length)} connections</span></div>
      <div className="technology-breakdown">
        {!proxyGroups.length ? <div className="empty">No data</div> : proxyGroups.map(([label, n]) => {
          const active = selectedProxyApp === label;
          const content = <><span className="technology-label" title={label}><span className="technology-text">{label}</span></span>
            <svg className="distribution-bar" viewBox="0 0 100 6" preserveAspectRatio="none" aria-hidden="true"><rect width="100" height="6" rx="2" fill="#e7ebef"/><rect width={n / Math.max(1, proxyRows!.length) * 100} height="6" rx="2" fill={active ? "#947000" : "#b8a04d"}/></svg><b className="num">{fmt(n)}</b></>;
          return onProxyApp ? <button type="button" key={label} className={`technology-row summary-filter ${active ? "active-filter" : ""}`} aria-pressed={active} title={`View ${label} proxy connections (${n})`} onClick={()=>onProxyApp(label)}>{content}</button> : <div className="technology-row" key={label}>{content}</div>;
        })}
      </div>
    </section>]}</div>;
}

// Inventory dashboard only: six compact distributions, with existing vendor assets.
export function DashboardDistribution({rows,proxyRows,onSelect,onEnvironment,onProxy}:{rows:Rec[];proxyRows:Rec[];onSelect:(field:SummaryField,label:string)=>void;onEnvironment:(label:string)=>void;onProxy:(label:string)=>void}){
 const grouped=(rs:Rec[],key:string)=>Object.entries(rs.reduce<Record<string,number>>((a,r)=>{const name=String(r[key]||'Unknown');a[name]=(a[name]||0)+1;return a;},Object.create(null))).sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0]));
 const items=[{title:'Server Type',key:'virtualization',values:technologyGroups(rows,'platform','virtualization'),total:rows.length,kind:'platform' as const,click:(v:string)=>onSelect('virtualization',v)},{title:'Environment',key:'project',values:grouped(rows,'env'),total:rows.length,click:onEnvironment},{title:'Operating systems',key:'os',values:technologyGroups(rows,'os','os'),total:rows.length,kind:'os' as const,click:(v:string)=>onSelect('os',v)},{title:'Platforms',key:'platform',values:platformGroups(rows),total:rows.length,kind:'platform' as const,click:(v:string)=>onSelect('platform',v)},{title:'Projects',key:'project',values:projectGroups(rows),total:rows.length,click:(v:string)=>onSelect('project',v)},{title:'Proxy MBB',key:'proxy',values:grouped(proxyRows,'app'),total:proxyRows.length,click:onProxy}];
 return <div className="rc13-distribution">{items.map(item=><section className="panel technology-panel" key={item.title}><div className="panelhead"><h2><DashboardIcon name={item.key}/>{item.title}</h2><span className="sub">{item.total} {item.title==='Proxy MBB'?'mappings':'records'}{item.title==='Platforms'?' · multiple per record':''}</span></div><div className="technology-breakdown">{item.values.map(([label,n],i)=><button key={label} type="button" className="technology-row summary-filter" onClick={()=>item.click(label)} title={`${label} · ${n} records`}>{item.kind?<TechnologyLabel value={label} kind={item.kind} size={20}/>:<span className="technology-label">{label}</span>}<svg className="distribution-bar" viewBox="0 0 100 6" preserveAspectRatio="none" aria-hidden="true"><rect width="100" height="6" rx="2" fill="#e7ebef"/><rect width={n/Math.max(1,item.total)*100} height="6" rx="2" fill={['#3266bd','#087d88','#7951ae','#c09228','#8595a8'][i%5]}/></svg><b className="num">{fmt(n)}</b></button>)}{!item.values.length&&<div className="empty">No records</div>}</div></section>)}</div>;
}
