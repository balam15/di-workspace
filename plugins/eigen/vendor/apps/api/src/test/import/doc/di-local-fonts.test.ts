import { expect, test } from 'bun:test';
import { importDocxBody, nodesOfType } from '../../fixtures/golden-docx';
import { readTocSourcePages } from '@workspace/lib/docs/eigendoc';
import { getFontFamily, getFontName, documentFontOfStack, localDocumentFont } from '@workspace/lib/constants/fonts';

test('DI approved font references survive import and CSS round trip', async () => {
    const { json, style } = await importDocxBody(
        '<w:p><w:r><w:rPr><w:rFonts w:ascii="HP Simplified Hans" w:hAnsi="HP Simplified Hans"/><w:sz w:val="40"/></w:rPr><w:t>Heading</w:t></w:r></w:p>' +
        '<w:p><w:r><w:rPr><w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/><w:sz w:val="18"/></w:rPr><w:t>command</w:t></w:r></w:p>',
        { styles: '<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri"/></w:rPr></w:rPrDefault></w:docDefaults>' },
    );
    expect(style.font).toBe('Calibri');
    expect(nodesOfType(json, 'text').map(n => n.marks?.find(m => m.type === 'textStyle')?.attrs?.fontFamily)).toEqual(['HP Simplified Hans', 'Consolas']);
    for (const name of ['Calibri', 'HP Simplified Hans', 'Consolas']) {
        expect(getFontName(getFontFamily(name))).toBe(name);
        expect(documentFontOfStack(getFontFamily(name))).toBe(name);
    }
    expect(localDocumentFont('unknown; color:red')).toBeUndefined();
});

// Word source page references are not a calculation of the edited document's layout.
test('local font allowlist retains names without altering bundled fallback mappings', () => {
    expect(localDocumentFont(' HP Simplified Hans ')).toBe('HP Simplified Hans');
    expect(localDocumentFont('CONSOLAS')).toBe('Consolas');
    expect(localDocumentFont('Calibri Light')).toBe('Calibri Light');
});

test('cached TOC references accept Roman and Arabic page labels only', () => {
    expect(readTocSourcePages([{text:' Document Control ',page:'ii'},{text:'Chapter 1. Introduction',page:'1'},{text:'Invalid',page:'<script>'}])).toEqual([{text:'Document Control',page:'ii'},{text:'Chapter 1. Introduction',page:'1'}]);
});
