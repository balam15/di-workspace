import { randomUUID } from "node:crypto";
import { loadConfig } from "@/lib/config";
import { s3Put } from "@/lib/s3";
export function validDiagram(xml: unknown): xml is string {
  return typeof xml === "string" && Buffer.byteLength(xml, "utf8") <= 5 * 1024 * 1024 &&
    /^\s*(?:<\?xml[^?]*\?>\s*)?<(?:mxfile|mxGraphModel)(?:\s|\/?>)/.test(xml) && !/<!DOCTYPE|<!ENTITY/i.test(xml);
}
export async function snapshotDiagram(id: string, xml: string): Promise<string | null> {
  const { s3 } = await loadConfig();
  if (!s3.enabled) return null;
  const key = [s3.prefix || "di-inventory", "diagrams", encodeURIComponent(id), `${randomUUID()}.drawio`].join("/");
  const result = await s3Put(s3, key, Buffer.from(xml, "utf8"), "application/xml");
  if (!result.ok) throw new Error("Diagram S3 save failed: " + result.message);
  return key;
}
