import React from "react";
import { appPath } from "@/lib/paths";
import { technology, technologyGroups, projectGroups, type TechnologyKind } from "@/lib/technology";
import assets from "@/lib/technology-assets.json";
import { type Rec, fmt } from "@/lib/model";

export function TechnologyLogo({ value, kind, size = 16 }: { value: unknown; kind: TechnologyKind; size?: number }) {
  const { icon } = technology(value, kind);
  if (!icon || !Object.hasOwn(assets, icon)) return null;
  // Local, allowlisted SVG paths only; <img> keeps SVG out of the document DOM.
  return <img className="technology-logo" src={appPath(`/icons/technology/${icon}.svg`)} alt="" width={size} height={size} draggable={false} />;
}
export function TechnologyLabel({ value, kind, size = 16 }: { value: unknown; kind: TechnologyKind; size?: number }) {
  const { text } = technology(value, kind);
  return <span className="technology-label" title={text}><TechnologyLogo value={value} kind={kind} size={size} /><span className="technology-text">{text}</span></span>;
}
export type SummaryField = "os" | "platform" | "project";
export function TechnologySummary({ rows, onSelect, selected, report = false }: { rows: Rec[]; onSelect?: (field: SummaryField, label: string) => void; selected?: Partial<Record<SummaryField, string>>; report?: boolean }) {
  const fields = ["os", "platform", "project"] as const;
  return <div className={`technology-summary technology-summary-three ${report ? "report-distributions" : ""}`}>{fields.map(field => {
    const kind = field === "os" ? "os" : "platform";
    const isProject = field === "project";
    const groups = isProject ? projectGroups(rows) : technologyGroups(rows, kind, field);
    const visible = report && isProject ? groups.slice(0, 10) : groups;
    return <section className="panel technology-panel" key={field}>
      <div className="panelhead"><h2>{field === "os" ? "Operating systems" : isProject ? "Projects" : "Runtime platforms"}</h2><span className="sub">{isProject ? `${fmt(groups.filter(([name]) => name !== "Unassigned").length)} projects · ` : ""}{fmt(rows.length)} resources</span></div>
      <div className="technology-breakdown" >
        {!groups.length ? <div className="empty">No data</div> : <>
          {visible.map(([label,n]) => {
            const active = selected?.[field] === label;
            const content = <>{isProject ? <span className="technology-label" title={label}><span className="technology-text">{label}</span></span> : <TechnologyLabel value={label} kind={kind} size={20} />}
              <svg className="distribution-bar" viewBox="0 0 100 6" preserveAspectRatio="none" aria-hidden="true"><rect width="100" height="6" rx="2" fill="#e7ebef"/><rect width={n / Math.max(1,rows.length)*100} height="6" rx="2" fill={active ? "#947000" : "#b8a04d"}/></svg><b className="num">{fmt(n)}</b></>;
            return onSelect ? <button type="button" key={label} className={`technology-row summary-filter ${active ? "active-filter" : ""}`} aria-pressed={active} title={`View ${label} resources (${n})`} onClick={()=>onSelect(field,label)}>{content}</button> : <div className="technology-row" key={label}>{content}</div>;
          })}
          {visible.length < groups.length && <div className="sub">Top {visible.length} of {groups.length} projects · {fmt(groups.slice(visible.length).reduce((sum,[,n])=>sum+n,0))} other resources</div>}
        </>}
      </div>
    </section>;
  })}</div>;
}
