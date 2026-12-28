import {renderAsync} from 'docx-preview';
// Shadow DOM separates Office page styles from the DI editor shell. The parent
// iframe remains opaque (allow-scripts only) and outbound CSP is restricted.
export async function renderWord(bytes,host){
 const shadow=host.attachShadow({mode:'open'}), styles=document.createElement('div'), body=document.createElement('div');
 shadow.append(styles,body);
 // Never navigate the sandbox to a document hyperlink or execute a form.
 shadow.addEventListener('click',e=>{if(e.composedPath().some(n=>n?.localName==='a')){e.preventDefault();e.stopPropagation();}},true);
 shadow.addEventListener('auxclick',e=>e.preventDefault(),true);
 shadow.addEventListener('submit',e=>e.preventDefault(),true);
 await renderAsync(bytes.slice(),body,styles,{className:'docx',inWrapper:true,ignoreWidth:false,ignoreHeight:false,ignoreFonts:false,breakPages:true,ignoreLastRenderedPageBreak:false,renderHeaders:true,renderFooters:true,renderFootnotes:true,renderEndnotes:true,renderComments:false,renderChanges:false,renderAltChunks:false,useBase64URL:true});
}
