import React from 'react';
import {Icon} from '@/lib/icons';
import {appPath} from '@/lib/paths';
import {type Rec,type ToolRec} from '@/lib/model';
import assets from '@/lib/technology-assets.json';
import licenseAssets from '@/lib/license-assets.json';
export function LicenseBrand({row,field,portal}:{row:Rec;field:string;portal:ToolRec[]}){
 const text=String(row[field]??'—'),source=[row.app,row.type,row.vendor].map(v=>String(v??'')).join(' ');
 const candidates:[RegExp,string][]=[[/openshift|\bocp\b/i,'openshift'],[/dynatrace/i,'dynatrace'],[/microsoft|\bm365\b|office 365/i,'microsoft'],[/\brhel\b|red hat enterprise linux/i,'rhel'],[/vmware/i,'vmware'],[/nutanix/i,'nutanix'],[/grafana/i,'grafana'],[/sonatype|nexus/i,'sonatype'],[/confluent/i,'confluent']];
 const brand=candidates.find(([re])=>re.test(source))?.[1];
 const logo=brand&&portal.find(t=>t.name.toLowerCase().includes(brand)&&/^data:image\/(?:png|jpeg|gif|webp|svg\+xml);base64,/i.test(t.logo))?.logo;
 const src=brand&&Object.hasOwn(assets,brand)?appPath('/icons/technology/'+brand+'.svg'):brand&&Object.hasOwn(licenseAssets,brand)?appPath('/icons/license/'+brand+'.svg'):logo;
 return <span className="technology-label">{src?<img className="technology-logo" src={src} alt="" width={18} height={18}/>:<Icon k="license"/>}<span>{text}</span></span>;
}
