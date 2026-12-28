import {IMAGE_LINE,IMAGE_ID} from './knowledge-images.ts';
// Shared safe Markdown subset for screen and Office export. No raw HTML execution.
export type Block = {kind:'heading';level:number;text:string;id:string}|{kind:'paragraph';text:string}|{kind:'code';language:string;text:string}|{kind:'list';ordered:boolean;items:string[]}|{kind:'table';rows:string[][]}|{kind:'image';alt:string;imageId:string};
function cells(line:string){let s=line.trim();if(s.startsWith('|'))s=s.slice(1);if(s.endsWith('|')&&!s.endsWith('\\|'))s=s.slice(0,-1);return s.split(/(?<!\\)\|/).map(x=>x.trim().replace(/\\\|/g,'|'));}
function separator(line:string){return line.includes('|')&&cells(line).every(x=>/^:?-{3,}:?$/.test(x));}
export function parseMarkdown(value:string,prefix='section'):Block[]{
 const lines=value.replace(/\r\n?/g,'\n').split('\n'),out:Block[]=[];let i=0,h=0;
 while(i<lines.length){const l=lines[i];if(!l.trim()){i++;continue;}
  const fence=/^\s*(`{3,}|~{3,})\s*([\w+-]*)\s*$/.exec(l);if(fence){const code:string[]=[];i++;while(i<lines.length&&!new RegExp('^\\s*'+fence[1][0]+'{'+fence[1].length+',}\\s*$').test(lines[i]))code.push(lines[i++]);if(i<lines.length)i++;out.push({kind:'code',language:fence[2],text:code.join('\n')});continue;}
  const image=IMAGE_LINE.exec(l.trim());if(image&&IMAGE_ID.test(image[2])){out.push({kind:'image',alt:image[1],imageId:image[2]});i++;continue;}
  const heading=/^(#{1,6})\s+(.+)$/.exec(l);if(heading){out.push({kind:'heading',level:heading[1].length,text:heading[2].replace(/\s+#+\s*$/,''),id:`${prefix}-${++h}`});i++;continue;}
  if(l.includes('|')&&i+1<lines.length&&separator(lines[i+1])){const head=cells(l);if(head.length===cells(lines[i+1]).length&&head.length<=30){const rows=[head];i+=2;while(i<lines.length&&lines[i].trim()&&lines[i].includes('|')&&cells(lines[i]).length===head.length){rows.push(cells(lines[i++]));}out.push({kind:'table',rows});continue;}}
  const bullet=/^\s*([-*]|\d+\.)\s+(.+)$/.exec(l);if(bullet){const ordered=/\d/.test(bullet[1]),items:string[]=[];while(i<lines.length){const m=/^\s*([-*]|\d+\.)\s+(.+)$/.exec(lines[i]);if(!m||/\d/.test(m[1])!==ordered)break;items.push(m[2]);i++;}out.push({kind:'list',ordered,items});continue;}
  out.push({kind:'paragraph',text:l});i++;
 }return out;
}
export type Inline={text:string;style?:'bold'|'code'|'italic'};
export function inlineParts(s:string):Inline[]{return s.split(/(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*)/g).filter(Boolean).map(x=>x.startsWith('`')&&x.endsWith('`')?{text:x.slice(1,-1),style:'code'}:x.startsWith('**')&&x.endsWith('**')?{text:x.slice(2,-2),style:'bold'}:x.startsWith('*')&&x.endsWith('*')?{text:x.slice(1,-1),style:'italic'}:{text:x});}
export function tableMarkdown(rows:string[][]){if(rows.length<2||!rows[0]?.length||rows.some(r=>r.length!==rows[0].length))throw Error('Invalid table');const row=(r:string[])=>'| '+r.map(x=>x.replace(/\r?\n/g,' ').replace(/\|/g,'\\|')).join(' | ')+' |';return [row(rows[0]),row(rows[0].map(()=> '---')),...rows.slice(1).map(row)].join('\n');}
