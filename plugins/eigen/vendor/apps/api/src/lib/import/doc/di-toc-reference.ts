// Parse a cached Word TOC entry, never invent a page number. Internal tabs may be heading number separators.
export function cachedTocReference(value: string): { text: string; page: string } | undefined {
    const tab = value.lastIndexOf('\t');
    if (tab < 0) return undefined;
    const text = value.slice(0, tab).replace(/\s+/g, ' ').trim();
    const page = value.slice(tab + 1).trim();
    if (!text || text.length > 1024 || !/^(?:[1-9][0-9]{0,4}|[ivxlcdm]{1,12})$/i.test(page)) return undefined;
    return { text, page };
}
