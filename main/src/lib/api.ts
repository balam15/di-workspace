import { appPath } from "@/lib/paths";
import { API_PATH, type Kind, type Rec, type UserRec, type DiagramRec, type ToolRec, type Config } from "@/lib/model";

/** Parse a JSON response, throwing the server's error message when present. */
async function j<T>(res: Response): Promise<T> {
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    const msg = body && typeof body === "object" && "error" in body ? String((body as { error: unknown }).error) : body && typeof body === "object" && "message" in body ? String(body.message) : `${res.status} ${res.statusText}`;
    throw new Error(msg);
  }
  return body as T;
}

const jsonInit = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

import type {EditorPermissions} from "@/lib/role-policy";
export interface SessionUser {
  editorPermissions?:EditorPermissions;
  id: string; username: string; name: string; email: string; role: string; status: string; source: string;
}
export interface TestResult { ok: boolean; message: string }

export const api = {
  // ---- auth ----
  me: () => fetch(appPath(`/api/auth/me`), { cache: "no-store", credentials: "same-origin" }).then((r) => j<{ user: SessionUser }>(r)).then((d) => d.user),
  login: (username: string, password: string) =>
    fetch(appPath(`/api/auth/login`), { ...jsonInit("POST", { username, password }), cache: "no-store", credentials: "same-origin" }).then((r) => j<{ user: SessionUser }>(r)).then((d) => d.user),
  logout: () => fetch(appPath(`/api/auth/logout`), { method: "POST" }).then((r) => j<{ ok: boolean }>(r)),

  // ---- inventory ----
  list: (k: Kind) => fetch(appPath(`/api/${API_PATH[k]}`)).then((r) => j<Rec[]>(r)),
  create: (k: Kind, body: Rec) => fetch(appPath(`/api/${API_PATH[k]}`), jsonInit("POST", body)).then((r) => j<Rec>(r)),
  update: (k: Kind, id: string, body: Rec) => fetch(appPath(`/api/${API_PATH[k]}/${encodeURIComponent(id)}`), jsonInit("PUT", body)).then((r) => j<Rec>(r)),
  remove: (k: Kind, id: string) => fetch(appPath(`/api/${API_PATH[k]}/${encodeURIComponent(id)}`), { method: "DELETE" }).then((r) => j<{ ok: boolean }>(r)),

  // ---- users ----
  users: () => fetch(appPath(`/api/users`)).then((r) => j<UserRec[]>(r)),
  createUser: (body: Partial<UserRec>) => fetch(appPath(`/api/users`), jsonInit("POST", body)).then((r) => j<UserRec>(r)),
  updateUser: (id: string, body: Partial<UserRec>) => fetch(appPath(`/api/users/${encodeURIComponent(id)}`), jsonInit("PUT", body)).then((r) => j<UserRec>(r)),
  removeUser: (id: string) => fetch(appPath(`/api/users/${encodeURIComponent(id)}`), { method: "DELETE" }).then((r) => j<{ ok: boolean }>(r)),

  // ---- diagrams ----
  diagrams: () => fetch(appPath(`/api/diagrams`)).then((r) => j<DiagramRec[]>(r)),
  createDiagram: (body: Partial<DiagramRec>) => fetch(appPath(`/api/diagrams`), jsonInit("POST", body)).then((r) => j<DiagramRec>(r)),
  updateDiagram: (id: string, body: Partial<DiagramRec>) => fetch(appPath(`/api/diagrams/${encodeURIComponent(id)}`), jsonInit("PUT", body)).then((r) => j<DiagramRec>(r)),
  removeDiagram: (id: string) => fetch(appPath(`/api/diagrams/${encodeURIComponent(id)}`), { method: "DELETE" }).then((r) => j<{ ok: boolean }>(r)),

  // ---- tools portal ----
  tools: () => fetch(appPath(`/api/tools`)).then((r) => j<ToolRec[]>(r)),
  createTool: (body: Partial<ToolRec>) => fetch(appPath(`/api/tools`), jsonInit("POST", body)).then((r) => j<ToolRec>(r)),
  updateTool: (id: string, body: Partial<ToolRec>) => fetch(appPath(`/api/tools/${encodeURIComponent(id)}`), jsonInit("PUT", body)).then((r) => j<ToolRec>(r)),
  removeTool: (id: string) => fetch(appPath(`/api/tools/${encodeURIComponent(id)}`), { method: "DELETE" }).then((r) => j<{ ok: boolean }>(r)),

  // ---- config + integrations ----
  config: () => fetch(appPath(`/api/config`)).then((r) => j<Config>(r)),
  saveConfig: (body: Partial<Config> | Record<string, unknown>) => fetch(appPath(`/api/config`), jsonInit("PUT", body)).then((r) => j<Config>(r)),
  testIntegration: (target: "ldap" | "smtp" | "s3", body: unknown) =>
    fetch(appPath(`/api/settings/${target}/test`), jsonInit("POST", body)).then((r) => j<TestResult>(r)),
  inspectCertificate: (id: string) => fetch(appPath(`/api/s3/inspect-certificate`), jsonInit("POST", {id})).then(r=>j<Rec>(r)),
  uploadS3: (form: FormData) => fetch(appPath(`/api/s3/upload`), { method: "POST", body: form }).then((r) => j<{ ok: boolean; objectKey: string; name: string; size: number; status: string; record: Rec }>(r)),
};
