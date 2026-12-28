// Deployment prefix must match next.config.ts and Nginx.
export const BASE_PATH = "/di-inventory";
export function appPath(path: string): string {
  if (!path.startsWith("/") || path.startsWith("//")) throw new Error("Expected application-relative path");
  return path === "/" ? BASE_PATH : BASE_PATH + path;
}
