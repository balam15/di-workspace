import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import * as simple from 'simple-icons';
const root=fileURLToPath(new URL('../',import.meta.url));
const logos=JSON.parse(readFileSync(join(root,'node_modules/@iconify-json/logos/icons.json'),'utf8'));
const dir=join(root,'public/icons/license');mkdirSync(dir,{recursive:true});
const catalog={dynatrace:['dynatrace-icon','dynatrace'],microsoft:['microsoft-icon','microsoft','microsoft-365'],grafana:['grafana','grafana-icon'],sonatype:['sonatype','sonatype-icon'],confluent:['confluent','confluent-icon']};
const bySlug=new Map(Object.values(simple).filter(x=>x&&typeof x.slug==='string').map(x=>[x.slug,x]));
const manifest={};
for(const [key,names] of Object.entries(catalog)){
 let svg;
 for(const name of names){const icon=logos.icons[name];if(icon&&typeof icon.body==='string'){svg=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${icon.left??0} ${icon.top??0} ${icon.width??logos.width??16} ${icon.height??logos.height??16}">${icon.body}</svg>`;break;}}
 const si=bySlug.get(key);if(!svg&&si&&typeof si.path==='string'&&/^[a-f0-9]{6}$/i.test(si.hex))svg=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="#${si.hex}"><path d="${si.path}"/></svg>`;
 if(svg){writeFileSync(join(dir,key+'.svg'),svg);manifest[key]=true;}else console.log('[INFO] license icon unavailable: '+key);
}
writeFileSync(join(root,'src/lib/license-assets.json'),JSON.stringify(manifest)+'\n');
