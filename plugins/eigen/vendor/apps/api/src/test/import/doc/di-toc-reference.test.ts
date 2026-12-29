import { expect, test } from 'bun:test';
import { cachedTocReference } from '../../../lib/import/doc/di-toc-reference';
test('cached roman and arabic references', () => {
    expect(cachedTocReference('Document Control\tii')).toEqual({ text: 'Document Control', page: 'ii' });
    expect(cachedTocReference('Chapter 1.\tIntroduction\t1')).toEqual({ text: 'Chapter 1. Introduction', page: '1' });
});
test('does not invent references', () => {
    expect(cachedTocReference('Chapter 2 no page')).toBeUndefined();
    expect(cachedTocReference('Invalid\t0')).toBeUndefined();
    expect(cachedTocReference('x\txyz')).toBeUndefined();
});
