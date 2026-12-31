export type EmailReaderData={subject:string;from:string;to:string;cc:string;sent:string;body:string;note:string};
// Keep the exact original text. Only fold a prior conversation if multiple recognizable mail headers agree.
export function splitEmailThread(body:string):{current:string;previous:string}{
 const lines=body.match(/[^\r\n]*(?:\r\n|\n|\r|$)/g)||[];
 let offset=0;
 for(let i=0;i<lines.length;i++){
  const line=lines[i];
  if(offset>0&&/^\s*From:\s*\S/i.test(line)){
   const headers=lines.slice(i+1,i+13).join('');
   if(/^\s*(?:Sent|Date):\s*\S/im.test(headers)&&/^\s*To:\s*\S/im.test(headers)&&/^\s*Subject:\s*\S/im.test(headers)&&body.slice(0,offset).trim())return {current:body.slice(0,offset),previous:body.slice(offset)};
  }
  offset+=line.length;
 }
 return {current:body,previous:''};
}
