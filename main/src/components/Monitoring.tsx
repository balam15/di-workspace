import React from "react";
import { appPath } from "@/lib/paths";
import assets from "@/lib/technology-assets.json";
import { MONITORING_TOOLS, monitoringTools, monitoringState } from "@/lib/inventory-view";
import type { Rec, ToolRec } from "@/lib/model";

export function MonitoringLogo({ id, portal = [] }: { id: string; portal?: ToolRec[] }) {
  const tool = MONITORING_TOOLS.find(t => t.id === id);
  if (!tool) return null;
  const logo = portal.find(t => t.name.toLowerCase().includes(tool.name.toLowerCase()) && /^data:image\/(?:png|jpeg|gif|webp|svg\+xml);base64,/i.test(t.logo))?.logo;
  const src = id === "manageengine" && logo ? logo : Object.hasOwn(assets, id) ? appPath(`/icons/technology/${id}.svg`) : logo;
  return <span className="monitor-logo" title={tool.name} aria-label={tool.name}>{src ? <img src={src} alt={tool.name} width={id === "manageengine" ? 84 : 18} height={18} /> : <span className="monitor-initial">{id === "manageengine" ? tool.name : tool.short}</span>}</span>;
}
export function MonitoringCell({ row, portal }: { row: Rec; portal?: ToolRec[] }) {
  const ids = monitoringTools(row);
  return ids.length ? <span className="monitor-icons" aria-label={`Recorded monitoring: ${ids.join(", ")}`}>{ids.map(id => <MonitoringLogo key={id} id={id} portal={portal} />)}</span> : <span className={`pill ${monitoringState(row) === "Not monitored" ? "warn" : ""}`}>{monitoringState(row)}</span>;
}
export function MonitoringFields({ row, portal, canEdit }: { row: Rec; portal: ToolRec[]; canEdit: boolean }) {
  const ids = monitoringTools(row);
  return <fieldset className="sectionbox monitoring-fields" disabled={!canEdit}>
    <legend>Monitoring coverage</legend>
    <p className="sub">Select tools confirmed for this resource. This is an inventory record, not a live connectivity check. If no tools are selected, choose Unknown or explicitly confirm Not monitored.</p>
    <div className="checkgrid">{MONITORING_TOOLS.map(tool => <label key={tool.id}><input type="checkbox" name="monitoringTools" value={tool.id} defaultChecked={ids.includes(tool.id)} /><MonitoringLogo id={tool.id} portal={portal} />{tool.name}</label>)}</div>
    <label className="field">When no tools are selected<select name="monitoringStatus" defaultValue={monitoringState(row) === "Not monitored" ? "Not monitored" : "Unknown"}><option>Unknown</option><option>Not monitored</option></select></label>
  </fieldset>;
}
