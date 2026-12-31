import {emailPreview,type EmbeddedAttachment} from './embedded-attachments.ts';

import type {EmailReaderData} from './ole-email-reader-view.ts';
export function oleEmailReader(attachment:EmbeddedAttachment):EmailReaderData {
 if(attachment.kind!=='msg')throw Error('Only MSG can be opened in the email reader');
 const mail=emailPreview(attachment);
 // Only bounded text fields leave the parser. Never expose CFB bytes, HTML, RTF, or URLs as active resources.
 return {subject:mail.subject,from:mail.from,to:mail.to,cc:mail.cc,sent:mail.sent,body:mail.body,note:'Plain-text preview (up to 256 KiB per source field). Original MSG is unchanged. HTML, RTF and nested attachments are not displayed.'};
}
