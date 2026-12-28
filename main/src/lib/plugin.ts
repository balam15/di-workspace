// Server runtime configuration; never bake a deployment hostname into the client.
export function pluginUrl(raw: string | undefined): string {
  if (!raw) return "";
  try {
    const u = new URL(raw);
    if (!["https:", "http:"].includes(u.protocol) || u.username || u.password || u.search || u.hash) return "";
    return u.href.replace(/\/$/, "");
  } catch { return ""; }
}
export function trustedMessage(e: { origin: string; source: unknown }, origin: string, frame: unknown): boolean {
  return Boolean(origin && frame && e.origin === origin && e.source === frame);
}
