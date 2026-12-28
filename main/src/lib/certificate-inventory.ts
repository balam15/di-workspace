import { prisma } from "@/lib/prisma";
import { inspectCertificate } from "@/lib/certificate-info";
export async function certificateInfo(bytes: Uint8Array) {
  const ca = await prisma.$queryRaw<{name:string;pem:string}[]>`SELECT name,pem FROM public.workspace_trusted_ca ORDER BY name`;
  return inspectCertificate(bytes,ca);
}
