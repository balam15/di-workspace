import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth";
import { pluginUrl } from "@/lib/plugin";
import AppShell from "@/components/AppShell";

export const dynamic = "force-dynamic";

export default async function Page() {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  return <AppShell user={user} drawioUrl={pluginUrl(process.env.DRAWIO_URL)} />;
}
