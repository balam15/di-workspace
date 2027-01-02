import React from "react";
import { sslStorageState } from "@/lib/ssl-storage-state";
import {DashboardIcon} from "@/components/DashboardVisual";
import { TechnologyLabel } from "@/components/Technology";
import {
  type Rec, type Kind, type Config, pillClass, stateOf, reminder, val, fmt, group,
} from "@/lib/model";

export function Pill({ value }: { value: unknown }) {
  const x = String(value ?? "Unknown");
  return <span className={`pill ${pillClass(x)}`}>{x}</span>;
}

export function DemoTag() {
  return <span className="demo-tag">DEMO</span>;
}

export function Stat({
  k, label, n, sub, onClick,
}: {
  k: string; label: string; n: number; sub: string; onClick?: () => void;
}) {
  return (
    <div
      className={`stat stat-kind-${k} ${onClick ? "stat-clickable" : "stat-static"}`}
      role={onClick ? "button" : undefined}
      tabIndex={onClick ? 0 : undefined}
      onClick={onClick}
      onKeyDown={(e) => {
        if (onClick && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); onClick(); }
      }}
    >
      <div className="ico"><DashboardIcon name={k}/></div>
      <div className="label">{label}</div>
      <div className="number">{fmt(n)}</div>
      <small>{sub}</small>
    </div>
  );
}

export function Bars({ items, onSelect }: { items: [string, number][]; onSelect?: (label:string)=>void }) {
  const max = Math.max(1, ...items.map((x) => x[1]));
  if (!items.length) return <div className="empty">No data</div>;
  return (
    <>
      {items.map(([k, n], i) => {
        const envColor:Record<string,string>={DC:"#2563a8",DRC:"#087d62",DR:"#087d62",DEV:"#7447b5",UAT:"#b85a11","NON-PROD":"#007d99",Unknown:"#85919d"};
        const row=<><span title={k}>{k}</span><svg className="distribution-bar" viewBox="0 0 100 8" preserveAspectRatio="none" aria-hidden="true"><rect width="100" height="8" rx="2" fill="#e7ebef"/><rect width={n / max * 100} height="8" rx="2" fill={envColor[k]||"#64748b"}/></svg><b className="right">{fmt(n)}</b></>;
        return onSelect?<button type="button" className="barrow chart-row-button" key={i} aria-label={`View ${k}: ${n} records`} onClick={()=>onSelect(k)}>{row}</button>:<div className="barrow" key={i}>{row}</div>;
      })}
    </>
  );
}

const DONUT_COLORS: Record<string, string> = {
  Active: "#28a467", Expired: "#dc4b42", "Expiring soon": "#e6ae22", Unknown: "#a6afb8", "No SSL": "#d9dee3",
};

export function Donut({ counts, onSelect }: { counts: Record<string, number>; onSelect?: (label:string)=>void }) {
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  let pos = 0;
  const segments = Object.entries(counts).filter(([,n])=>n>0).map(([k, n]) => {
    const start = pos;
    const length = n / (total || 1) * 100;
    pos += length;
    return { k, start, length };
  });
  return (
    <div className="donutarea">
      <svg className="report-donut" viewBox="0 0 112 112" role={onSelect?"group":"img"} aria-label={`${total} records`}>
        <circle cx="56" cy="56" r="44" fill="none" stroke="#e7ebef" strokeWidth="13" />
        {segments.map(({k,start,length})=><circle key={k} role={onSelect?"button":undefined} tabIndex={onSelect?0:undefined} aria-label={onSelect?`View ${k} records`:undefined} className={onSelect?"donut-click":undefined} onClick={onSelect?()=>onSelect(k):undefined} onKeyDown={onSelect?e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();onSelect(k);}}:undefined} cx="56" cy="56" r="44" fill="none" stroke={DONUT_COLORS[k] || "#8292a3"} strokeWidth="13" pathLength="100" strokeDasharray={`${length} ${100-length}`} strokeDashoffset={-start} transform="rotate(-90 56 56)"/>)}
        <text x="56" y="54" textAnchor="middle" fontSize="20" fontWeight="bold" fill="#20262d">{total}</text><text x="56" y="69" textAnchor="middle" fontSize="10" fill="#687480">records</text>
      </svg>
      <div className="legend">
        {Object.entries(counts).map(([k, n]) => (
          <span key={k}>
            <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><circle cx="5" cy="5" r="4.5" fill={DONUT_COLORS[k] || "#8292a3"}/></svg> 
            {onSelect ? <button className="link chart-link" onClick={()=>onSelect(k)}>{k} · <b>{n}</b></button> : <>{k} · <b>{n}</b></>}
          </span>
        ))}
      </div>
    </div>
  );
}

export function Charts({
  serverRows, licenseCounts, sslCounts, onEnvironment, onLicense, onSsl,
}: {
  serverRows: Rec[]; licenseCounts: Record<string, number>; sslCounts: Record<string, number>; onEnvironment?: (label:string)=>void; onLicense?: (label:string)=>void; onSsl?: (label:string)=>void;
}) {
  return (
    <div className="chartgrid">
      <div className="chart">
        <h3>Resources by environment</h3>
        <Bars items={group(serverRows, "env").slice(0, 9)} onSelect={onEnvironment} />
      </div>
      <div className="chart">
        <h3>License lifecycle</h3>
        <Donut counts={licenseCounts} onSelect={onLicense} />
      </div>
      <div className="chart">
        <h3>SSL lifecycle</h3>
        <Donut counts={sslCounts} onSelect={onSsl} />
      </div>
    </div>
  );
}

// Faithful port of cell(k,r,key) including the v1.2 overrides.
export function CellValue({ k, r, colKey, config }: { k: Kind; r: Rec; colKey: string; config: Config }) {
  if (colKey === "platform" || colKey === "virtualization" || colKey === "os") return <TechnologyLabel value={r[colKey]} kind={colKey === "os" ? "os" : "platform"} />;
  if (k === "proxy" && colKey === "type") {
    const direction = String(r[colKey] || "").trim().toLowerCase();
    if (direction === "incoming" || direction === "outgoing") return <span className={`flat-direction ${direction}`}><svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{direction === "incoming" ? <path d="M12 4 4 12m0-6v6h6"/> : <path d="m4 12 8-8M6 4h6v6"/>}</svg>{direction === "incoming" ? "Incoming" : "Outgoing"}</span>;
  }
  if (colKey === "project") {
    const p = (r.project as string) || "Unassigned";
    return <span className={`pill ${p === "Unassigned" ? "" : "blue"}`}>{p}</span>;
  }
  if (colKey === "approval") {
    const n = (["apTech", "apBudget", "apFPPB", "apManagement", "apProcurement", "apPO"]).filter((f) => r[f] === "Yes").length;
    return <span className={`pill ${n === 6 ? "good" : n ? "warn" : ""}`}>{n}/6 approved</span>;
  }
  if (k === "ssl" && ["cert", "key", "csr"].includes(colKey)) return <Pill value={sslStorageState(r, colKey)} />;

  if (colKey === "state" || colKey === "status") return <Pill value={stateOf(k, r, config)} />;
  if (["env", "update", "cert", "key", "csr"].includes(colKey)) return <Pill value={r[colKey] || "Unknown"} />;
  if (colKey === "reminder") return <>{val(reminder(r, config))}</>;
  if (colKey === "host") return <><span className="strong">{val(r.host || r.app)}</span>{r.source === "DEMO" ? <> <DemoTag /></> : null}</>;
  if (colKey === "app") return <><span className="strong">{val(r.app)}</span>{r.source === "DEMO" ? <> <DemoTag /></> : null}</>;
  if (colKey === "expiry") return <>{r.expiry ? String(r.expiry) : "—"}</>;
  return <>{val(r[colKey])}</>;
}

export function Head({ description, actions }: { title: string; description: string; actions?: React.ReactNode }) {
  return (
    <>
      <div className="pagehead page-description">
        <div>
          <p>{description}</p>
        </div>
        <div className="actions">{actions}</div>
      </div>
    </>
  );
}
