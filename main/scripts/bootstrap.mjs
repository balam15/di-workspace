// Runtime bootstrap for the STANDALONE image — plain Node + @prisma/client only
// (no prisma CLI, no tsx). Creates the schema from prisma/init.sql if missing,
// ensures the config singleton + admin account, and imports the bundled server
// inventory on an empty DB. Non-destructive and idempotent.
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { scryptSync, randomBytes } from "node:crypto";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error("DATABASE_URL is required");
const adapter = new PrismaPg({ connectionString, max: 2, connectionTimeoutMillis: 5000 }, { schema: "public" });
const prisma = new PrismaClient({ adapter });
const ROOT = process.cwd();

function hashPassword(pw) {
  const salt = randomBytes(16);
  const hash = scryptSync(pw, salt, 64);
  return `scrypt$${salt.toString("hex")}$${hash.toString("hex")}`;
}

const DEFAULT_CONFIG = {
  days: 30, early: 90,
  ldap: { enabled: false, url: "ldaps://ldap.example.internal:636", baseDN: "", bindDN: "", bindPassword: "", userFilter: "(sAMAccountName={username})", groupDN: "", tls: true, defaultRole: "Viewer" },
  smtp: { enabled: false, host: "smtp.example.internal", port: 587, security: "STARTTLS", sender: "", username: "", password: "", recipients: "" },
  s3: { enabled: false, endpoint: "", region: "ap-southeast-3", bucket: "", prefix: "di-inventory", kms: "", accessKey: "", secretKey: "", versioning: true },
};

async function ensureSchema(tx) {
  const tables = ["users", "config", "servers", "licenses", "ssl_certs", "proxies", "diagrams", "tools"];
  const rows = await tx.$queryRawUnsafe("SELECT tablename FROM pg_tables WHERE schemaname = 'public'");
  const present = tables.filter(t => rows.some(r => r.tablename === t));
  if (present.length === tables.length) { console.log("▶ Schema already present."); return; }
  if (present.length) throw new Error("Partial schema; restore/migrate explicitly before startup");
  const sqlPath = join(ROOT, "prisma", "init.sql");
  if (!existsSync(sqlPath)) { throw new Error("prisma/init.sql missing — cannot create schema"); }
  const raw = readFileSync(sqlPath, "utf8");
  const clean = raw.split("\n").filter((l) => !l.trim().startsWith("--")).join("\n");
  const stmts = clean.split(";").map((s) => s.trim()).filter(Boolean);
  for (const st of stmts) await tx.$executeRawUnsafe(st);
  console.log(`▶ Schema created (${stmts.length} statements).`);
}

async function ensureAdmin(tx) {
  const cfg = await tx.config.findUnique({ where: { id: "singleton" } });
  if (!cfg) await tx.config.create({ data: { id: "singleton", data: DEFAULT_CONFIG } });
  if ((await tx.user.count()) > 0) { console.log("▶ Admin: account(s) already present."); return; }
  const username = process.env.ADMIN_USERNAME || "admin";
  const password = process.env.ADMIN_PASSWORD || "";
  if (password.length < 14) throw new Error("ADMIN_PASSWORD must contain at least 14 characters for initial bootstrap");
  const name = process.env.ADMIN_NAME || "Administrator";
  await tx.user.create({
    data: { id: "admin", username, name, email: process.env.ADMIN_EMAIL || "", role: "Admin", status: "Active", source: "local", passwordHash: hashPassword(password) },
  });
  console.log(`▶ Admin: created "${username}".`);
}

async function importServers(tx) {
  const file = join(ROOT, "prisma", "master-servers.json");
  if (process.env.IMPORT_MASTER !== "true") return;
  if (!existsSync(file)) { console.log("▶ Import: no master-servers.json, skipping."); return; }
  if ((await tx.server.count()) > 0) { console.log("▶ Import: servers already present, skipping."); return; }
  const rows = JSON.parse(readFileSync(file, "utf8"));
  const SOURCE = "Excel import (Master Inventory)";
  let n = 0;
  for (const r of rows) {
    await tx.server.create({
      data: {
        id: r.id, app: r.app ?? null, host: r.host ?? null, env: r.env ?? null,
        platform: r.platform ?? null, status: r.status ?? null,
        project: r.project ?? "Unassigned", source: SOURCE, data: r,
      },
    });
    n++;
  }
  console.log(`▶ Import: added ${n} servers.`);
}

async function main() {
  if ((process.env.APP_SECRET || "").length < 32) throw new Error("APP_SECRET must contain at least 32 characters");
  // wait for DB
  for (let i = 1; i <= 30; i++) {
    try { await prisma.$queryRawUnsafe("SELECT 1"); break; }
    catch { if (i === 30) throw new Error("Database not reachable"); await new Promise((r) => setTimeout(r, 2000)); }
  }
  await prisma.$transaction(async tx => {
    await tx.$queryRawUnsafe("SELECT 1 FROM pg_advisory_xact_lock(13002612)");
    await tx.$executeRawUnsafe('SET LOCAL search_path TO public');
    await ensureSchema(tx);
    // RC10: additive operational tables, installed under the existing startup lock.
    await tx.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS public.di_inventory_audit (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
      actor_id text, actor text NOT NULL, dataset text NOT NULL, record_id text NOT NULL, record_label text NOT NULL,
      operation text NOT NULL CHECK(operation IN ('INSERT','UPDATE','DELETE')),
      before_values jsonb NOT NULL, after_values jsonb NOT NULL)`);
    await tx.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS di_inventory_audit_lookup ON public.di_inventory_audit(dataset,record_id,id DESC)`);
    await tx.$executeRawUnsafe(`CREATE OR REPLACE FUNCTION public.di_inventory_audit_capture() RETURNS trigger LANGUAGE plpgsql AS $$
      DECLARE a jsonb := '{}'::jsonb; b jsonb := '{}'::jsonb; av jsonb := '{}'::jsonb; bv jsonb := '{}'::jsonb;
      k text; rid text; fields text[];
      BEGIN
        IF TG_OP <> 'INSERT' THEN a := COALESCE(OLD.data,'{}'::jsonb); rid := OLD.id; END IF;
        IF TG_OP <> 'DELETE' THEN b := COALESCE(NEW.data,'{}'::jsonb); rid := NEW.id; END IF;
        IF TG_OP = 'UPDATE' AND a IS NOT DISTINCT FROM b THEN RETURN NEW; END IF;
        fields := CASE TG_TABLE_NAME
          WHEN 'servers' THEN ARRAY['host','app','project','env','ip','platform','virtualization','os','cpu','memory','disk','status','monitoringTools','monitoringStatus','owner','resourceType','instance','docker0','docker_gwbridge','docker_swarm','docker_ingress']
          WHEN 'licenses' THEN ARRAY['app','project','env','type','quantity','expiry','vendor','owner','pic','update','status']
          WHEN 'ssl_certs' THEN ARRAY['app','project','env','enabled','cn','type','expiry','pic','cert','key','csr','file_cert','file_key','file_csr','certificateInfo']
          ELSE ARRAY['name','app','project','env','sourceIP','sourceNAT','destIP','destNAT','protocol','port','type','status'] END;
        FOREACH k IN ARRAY fields LOOP
          IF a->k IS DISTINCT FROM b->k THEN
            IF k IN ('file_cert','file_key','file_csr','certificateInfo') THEN
              av := av || jsonb_build_object(k,CASE WHEN a ? k THEN '[metadata present]' ELSE '[not present]' END);
              bv := bv || jsonb_build_object(k,CASE WHEN b ? k THEN '[metadata changed/present]' ELSE '[not present]' END);
            ELSIF k = 'monitoringTools' THEN
              av := av || jsonb_build_object(k,CASE WHEN jsonb_typeof(a->k)='array' THEN (SELECT COALESCE(jsonb_agg(x ORDER BY x),'[]'::jsonb) FROM jsonb_array_elements_text(a->k) AS t(x) WHERE x IN ('prometheus','dynatrace','manageengine','grafana','zabbix','elastic')) ELSE 'null'::jsonb END);
              bv := bv || jsonb_build_object(k,CASE WHEN jsonb_typeof(b->k)='array' THEN (SELECT COALESCE(jsonb_agg(x ORDER BY x),'[]'::jsonb) FROM jsonb_array_elements_text(b->k) AS t(x) WHERE x IN ('prometheus','dynatrace','manageengine','grafana','zabbix','elastic')) ELSE 'null'::jsonb END);
            ELSIF k IN ('key','cert','csr') THEN
              av := av || jsonb_build_object(k,CASE WHEN a->>k IN ('Unverified','Stored','Not stored') THEN a->>k ELSE '[status omitted]' END);
              bv := bv || jsonb_build_object(k,CASE WHEN b->>k IN ('Unverified','Stored','Not stored') THEN b->>k ELSE '[status omitted]' END);
            ELSE
              -- Persist only bounded scalar values. Never persist arbitrary JSON, notes, credentials, file references or binary data.
              av := av || jsonb_build_object(k,CASE WHEN jsonb_typeof(a->k) IN ('string','number','boolean') THEN left(a->>k,512) WHEN a ? k THEN '[structured value]' ELSE NULL END);
              bv := bv || jsonb_build_object(k,CASE WHEN jsonb_typeof(b->k) IN ('string','number','boolean') THEN left(b->>k,512) WHEN b ? k THEN '[structured value changed]' ELSE NULL END);
            END IF;
          END IF;
        END LOOP;
        INSERT INTO public.di_inventory_audit(actor_id,actor,dataset,record_id,record_label,operation,before_values,after_values)
        VALUES(NULLIF(current_setting('di.audit_actor_id',true),''),COALESCE(NULLIF(current_setting('di.audit_actor',true),''),'Unattributed database change'),TG_TABLE_NAME,rid,left(COALESCE(b->>'host',a->>'host',b->>'app',a->>'app',b->>'name',a->>'name',rid),160),TG_OP,av,bv);
        IF TG_OP='DELETE' THEN RETURN OLD; END IF; RETURN NEW;
      END; $$`);
    for (const table of ['servers','licenses','ssl_certs','proxies']) {
      await tx.$executeRawUnsafe(`CREATE OR REPLACE TRIGGER di_inventory_audit_trigger AFTER INSERT OR UPDATE OR DELETE ON public.${table} FOR EACH ROW EXECUTE FUNCTION public.di_inventory_audit_capture()`);
    }
    await tx.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS public.di_meetings (
      id text PRIMARY KEY, title text NOT NULL, meeting_date date NOT NULL, kind text NOT NULL,
      attendees text NOT NULL DEFAULT '', raw_notes text NOT NULL DEFAULT '', mom text NOT NULL DEFAULT '',
      state text NOT NULL DEFAULT 'Draft' CHECK(state IN ('Draft','Final')), revision integer NOT NULL DEFAULT 1,
      created_by text NOT NULL, updated_by text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now())`);
    await tx.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS di_meetings_date ON public.di_meetings(meeting_date DESC,id)`);
    await tx.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS public.di_meeting_actions (
      id text PRIMARY KEY, meeting_id text NOT NULL REFERENCES public.di_meetings(id), project text NOT NULL DEFAULT '',
      task text NOT NULL, pic text NOT NULL DEFAULT '', due_date date, priority text NOT NULL CHECK(priority IN ('High','Medium','Low')),
      status text NOT NULL CHECK(status IN ('Open','In Progress','Blocked','Completed')), blocker text NOT NULL DEFAULT '',
      revision integer NOT NULL DEFAULT 1, created_by text NOT NULL, updated_by text NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now())`);
    await tx.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS di_meeting_actions_status ON public.di_meeting_actions(status,due_date,id)`);
    await tx.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS public.di_meeting_history (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, entity text NOT NULL, entity_id text NOT NULL,
      revision integer NOT NULL, actor text NOT NULL, occurred_at timestamptz NOT NULL DEFAULT now(),
      snapshot jsonb NOT NULL, UNIQUE(entity,entity_id,revision))`);

    // Additive workspace schema; existing inventory models and data stay untouched.
    await tx.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS public.workspace_projects (
      name text PRIMARY KEY, owner text NOT NULL DEFAULT '', description text NOT NULL DEFAULT '',
      status text NOT NULL DEFAULT 'Not assessed', progress integer CHECK(progress BETWEEN 0 AND 100),
      target text NOT NULL DEFAULT '', members text[] NOT NULL DEFAULT '{}')`);
    await tx.$executeRawUnsafe(`ALTER TABLE public.workspace_projects ADD COLUMN IF NOT EXISTS pic text[] NOT NULL DEFAULT '{}', ADD COLUMN IF NOT EXISTS project_type text NOT NULL DEFAULT '', ADD COLUMN IF NOT EXISTS start_date text NOT NULL DEFAULT ''`);
    await tx.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS public.di_role_policy (role text PRIMARY KEY CHECK(role='Editor'),permissions jsonb NOT NULL,revision integer NOT NULL DEFAULT 1 CHECK(revision>0),updated_by text NOT NULL DEFAULT 'system',updated_at timestamptz NOT NULL DEFAULT now())`);
    await tx.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS public.di_role_policy_history (revision integer PRIMARY KEY,actor text NOT NULL,before_permissions jsonb NOT NULL,after_permissions jsonb NOT NULL,changed_at timestamptz NOT NULL DEFAULT now())`);
    await tx.$executeRawUnsafe(`INSERT INTO public.di_role_policy(role,permissions) VALUES ('Editor','{"inventory":true,"diagrams":true,"wiki":true,"incidents":true,"meetings":true,"tools":true,"projects":true}'::jsonb) ON CONFLICT(role) DO NOTHING`);
    await tx.$executeRawUnsafe(`ALTER TABLE public.tools ADD COLUMN IF NOT EXISTS project text`);
    await tx.$executeRawUnsafe(`DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='tools_project_fk' AND conrelid='public.tools'::regclass) THEN ALTER TABLE public.tools ADD CONSTRAINT tools_project_fk FOREIGN KEY (project) REFERENCES public.workspace_projects(name) ON DELETE RESTRICT; END IF; END; $$`);
    await tx.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS tools_project_idx ON public.tools(project)`);
    await tx.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS public.workspace_files (
      id text PRIMARY KEY, project text NOT NULL REFERENCES public.workspace_projects(name),
      parent text NOT NULL DEFAULT '', name text NOT NULL, kind text NOT NULL CHECK(kind IN ('folder','file')),
      size integer NOT NULL DEFAULT 0, version integer NOT NULL DEFAULT 0, owner text NOT NULL,
      "updatedAt" timestamptz NOT NULL DEFAULT now(), UNIQUE(project,parent,name))`);
    await tx.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS public.workspace_versions (
      id text NOT NULL REFERENCES public.workspace_files(id), version integer NOT NULL, size integer NOT NULL,
      object_key text NOT NULL UNIQUE, bucket text NOT NULL, endpoint text NOT NULL, owner text NOT NULL,
      "createdAt" timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(id,version))`);

    // Shared incident register and tutorial wiki. No existing inventory table changed.
    await tx.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS public.workspace_knowledge (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, kind text NOT NULL CHECK(kind IN ('incident','wiki')),
      title text NOT NULL, category text NOT NULL, state text NOT NULL, project text NOT NULL DEFAULT '',
      payload jsonb NOT NULL DEFAULT '{}', revision integer NOT NULL DEFAULT 1 CHECK(revision>0),
      created_by text NOT NULL, updated_by text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now())`);
    await tx.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS workspace_knowledge_kind_updated_idx ON public.workspace_knowledge(kind,updated_at DESC)`);
    await tx.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS public.workspace_knowledge_history (
      entry_id bigint NOT NULL REFERENCES public.workspace_knowledge(id), revision integer NOT NULL, actor text NOT NULL,
      changed_at timestamptz NOT NULL DEFAULT now(), snapshot jsonb NOT NULL, PRIMARY KEY(entry_id,revision))`);
    await tx.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS public.workspace_knowledge_images (
      entry_id bigint NOT NULL REFERENCES public.workspace_knowledge(id), image_id uuid NOT NULL,
      data bytea NOT NULL CHECK(octet_length(data)<=2097152), width integer NOT NULL CHECK(width BETWEEN 1 AND 2400),
      height integer NOT NULL CHECK(height BETWEEN 1 AND 2400), created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(entry_id,image_id))`);
    // Additive migration: existing images and article snapshots remain readable.
    await tx.$executeRawUnsafe(`ALTER TABLE public.workspace_knowledge_images ALTER COLUMN data DROP NOT NULL`);
    await tx.$executeRawUnsafe(`ALTER TABLE public.workspace_knowledge_images ADD COLUMN IF NOT EXISTS object_key text, ADD COLUMN IF NOT EXISTS bucket text, ADD COLUMN IF NOT EXISTS endpoint text, ADD COLUMN IF NOT EXISTS sha256 text, ADD COLUMN IF NOT EXISTS size integer`);
    await tx.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS public.workspace_knowledge_uploads (
      token uuid PRIMARY KEY, image_id uuid NOT NULL, username text NOT NULL, kind text NOT NULL,
      project text NOT NULL, target_id text NOT NULL, object_key text NOT NULL UNIQUE, bucket text NOT NULL,
      endpoint text NOT NULL, sha256 text NOT NULL, size integer NOT NULL, width integer NOT NULL, height integer NOT NULL,
      expires_at timestamptz NOT NULL DEFAULT now()+interval '24 hours')`);
    // Bounded, transient upload parts only. Permanent images continue to use S3.
    await tx.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS public.workspace_knowledge_upload_parts (
      username text NOT NULL, kind text NOT NULL CHECK(kind IN ('incident','wiki')),
      project text NOT NULL, target_id text NOT NULL, image_id uuid NOT NULL,
      sha256 text NOT NULL, total_size integer NOT NULL CHECK(total_size BETWEEN 1 AND 2097152),
      part_no integer NOT NULL CHECK(part_no BETWEEN 0 AND 21),
      data bytea NOT NULL CHECK(octet_length(data) BETWEEN 1 AND 98304),
      expires_at timestamptz NOT NULL DEFAULT now()+interval '1 hour',
      PRIMARY KEY(username,kind,project,target_id,image_id,sha256,part_no))`);
    await tx.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS workspace_knowledge_upload_parts_exp_idx ON public.workspace_knowledge_upload_parts(expires_at)`);
    await tx.$executeRawUnsafe(`DELETE FROM public.workspace_knowledge_upload_parts WHERE expires_at<=now()`);
    await tx.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS public.workspace_knowledge_content (
      entry_id bigint NOT NULL REFERENCES public.workspace_knowledge(id), revision integer NOT NULL,
      object_key text NOT NULL UNIQUE,bucket text NOT NULL,endpoint text NOT NULL,sha256 text NOT NULL,size integer NOT NULL,
      image_ids text[] NOT NULL DEFAULT '{}',PRIMARY KEY(entry_id,revision))`);
    await tx.$executeRawUnsafe(`ALTER TABLE public.workspace_knowledge_content ADD COLUMN IF NOT EXISTS image_ids text[] NOT NULL DEFAULT '{}'`);
    await tx.$executeRawUnsafe(`ALTER TABLE public.workspace_knowledge ADD COLUMN IF NOT EXISTS search_vector tsvector`);
    await tx.$executeRawUnsafe(`ALTER TABLE public.workspace_knowledge ADD COLUMN IF NOT EXISTS deleted_at timestamptz, ADD COLUMN IF NOT EXISTS deleted_by text`);
    await tx.$executeRawUnsafe(`ALTER TABLE public.workspace_files ADD COLUMN IF NOT EXISTS deleted_at timestamptz, ADD COLUMN IF NOT EXISTS deleted_by text, ADD COLUMN IF NOT EXISTS deleted_name text`);
    await tx.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS workspace_knowledge_search_idx ON public.workspace_knowledge USING gin(search_vector)`);
    await ensureAdmin(tx);
    await importServers(tx);
    // Populate project directory from existing promoted inventory/diagram names, no overwrites.
    await tx.$executeRawUnsafe(`INSERT INTO public.workspace_projects(name)
      SELECT DISTINCT btrim(project) FROM (
        SELECT project FROM public.servers UNION ALL SELECT project FROM public.licenses
        UNION ALL SELECT project FROM public.ssl_certs UNION ALL SELECT project FROM public.proxies
        UNION ALL SELECT project FROM public.diagrams
      ) AS inventory_projects WHERE project IS NOT NULL AND btrim(project) NOT IN ('','Unassigned')
      ON CONFLICT(name) DO NOTHING`);
    await tx.$executeRawUnsafe(`CREATE UNIQUE INDEX IF NOT EXISTS workspace_projects_name_normalized_uq ON public.workspace_projects(lower(btrim(name)))`);
    // Keep promoted columns and JSON inventory project values aligned with the master.
    for (const table of ["servers", "licenses", "ssl_certs", "proxies"]) {
      await tx.$executeRawUnsafe(`UPDATE public.${table} r SET project=p.name,
        data=jsonb_set(r.data,'{project}',to_jsonb(p.name),true)
        FROM public.workspace_projects p WHERE lower(btrim(r.project))=lower(btrim(p.name))
        AND jsonb_typeof(r.data)='object' AND (r.project IS DISTINCT FROM p.name OR r.data->>'project' IS DISTINCT FROM p.name)`);
    }
    await tx.$executeRawUnsafe(`UPDATE public.diagrams d SET project=p.name,"updatedAt"=now()
      FROM public.workspace_projects p WHERE lower(btrim(d.project))=lower(btrim(p.name)) AND d.project IS DISTINCT FROM p.name`);
    await tx.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS public.workspace_trusted_ca (fingerprint text PRIMARY KEY, name text NOT NULL, subject text NOT NULL, issuer text NOT NULL, expires text NOT NULL, pem text NOT NULL, actor text NOT NULL, created_at timestamptz NOT NULL DEFAULT now())`);
    // One-time scope migration: promote only the two CAs explicitly requested by the administrator.
    // NULL marks pre-migration rows; future explicit scope changes survive restarts.
    await tx.$executeRawUnsafe(`ALTER TABLE public.workspace_trusted_ca ADD COLUMN IF NOT EXISTS scope text CHECK (scope IN ('ldap','s3','smtp','all'))`);
    await tx.$executeRawUnsafe(`UPDATE public.workspace_trusted_ca SET scope=CASE WHEN lower(btrim(name)) IN ('cersubca.crt','dnroot-ca.crt') THEN 'all' ELSE 'ldap' END WHERE scope IS NULL`);
    await tx.$executeRawUnsafe(`ALTER TABLE public.workspace_trusted_ca ALTER COLUMN scope SET DEFAULT 'ldap', ALTER COLUMN scope SET NOT NULL`);
    await tx.$executeRawUnsafe(`INSERT INTO public.workspace_files(id,project,parent,name,kind,owner)
      SELECT 'system-' || md5(p.name || ':' || f.name), p.name, '', f.name, 'folder', 'system'
      FROM public.workspace_projects p CROSS JOIN (VALUES ('Knowledge Base'),('Procurement')) AS f(name)
      ON CONFLICT(project,parent,name) DO NOTHING`);
  }, { timeout: 120000, maxWait: 30000 });
}

main()
  .catch((e) => { console.error("bootstrap failed:", e.message); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
