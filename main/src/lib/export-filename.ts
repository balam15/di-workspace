export function exportFilename(stem:string,extension:string){
 const clean=stem.normalize('NFC').replace(/[\u0000-\u001f\u007f<>:"/\\|?*]/g,'-').replace(/\s+/g,' ').trim().replace(/[. ]+$/g,'').slice(0,180).replace(/[. ]+$/g,'')||'Document';
 return clean+'.'+extension.toLowerCase().replace(/[^a-z0-9]/g,'');
}
export function attachment(filename:string){const ascii=filename.replace(/[^\x20-\x7e]|["\\]/g,'_');return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename).replace(/['()*]/g,c=>'%'+c.charCodeAt(0).toString(16).toUpperCase())}`;}
