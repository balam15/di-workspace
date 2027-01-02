import type { Metadata } from "next";
import "./globals.css";
import "./flat-blue.css";
import { appPath } from "@/lib/paths";

export const metadata: Metadata = {
  title: "DI Workspace | Digital Infrastructure",
  applicationName: "DI Workspace",
  icons: { icon: [{ url: appPath("/icons/di-workspace.svg"), type: "image/svg+xml" }] },
  description: "Digital infrastructure management workspace",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
