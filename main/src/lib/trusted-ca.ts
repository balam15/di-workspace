import * as tls from "node:tls";
import { prisma } from "@/lib/prisma";
import { scopedCA, type TlsService } from "@/lib/ca-scope";

// Preserve default public trust; add only CAs authorized for the requested integration.
export async function loadTrustedCA(service:TlsService):Promise<string[] | undefined> {
  const rows = await prisma.$queryRaw<{pem:string;scope:string}[]>`SELECT pem,scope FROM public.workspace_trusted_ca WHERE scope IN (${service},'all')`;
  const custom = scopedCA(rows, service);
  if (!custom.length) return undefined;
  const getCA = (tls as unknown as {getCACertificates?:(type:string)=>string[]}).getCACertificates;
  return [...new Set([...(getCA ? getCA("default") : tls.rootCertificates), ...custom])];
}
