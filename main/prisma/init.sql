-- Initial schema for DI Inventory. No destructive statements.
-- Matches the existing schema.prisma models. Applied under bootstrap advisory lock.

CREATE TABLE "servers" (
    "id" TEXT NOT NULL,
    "app" TEXT,
    "host" TEXT,
    "env" TEXT,
    "platform" TEXT,
    "status" TEXT,
    "project" TEXT,
    "source" TEXT,
    "data" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "servers_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "licenses" (
    "id" TEXT NOT NULL,
    "app" TEXT,
    "env" TEXT,
    "status" TEXT,
    "expiry" TEXT,
    "project" TEXT,
    "source" TEXT,
    "data" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "licenses_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ssl_certs" (
    "id" TEXT NOT NULL,
    "app" TEXT,
    "env" TEXT,
    "enabled" TEXT,
    "expiry" TEXT,
    "project" TEXT,
    "data" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ssl_certs_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "proxies" (
    "id" TEXT NOT NULL,
    "name" TEXT,
    "env" TEXT,
    "app" TEXT,
    "status" TEXT,
    "project" TEXT,
    "data" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "proxies_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "users" (
    "id" TEXT NOT NULL,
    "username" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'Viewer',
    "status" TEXT NOT NULL DEFAULT 'Active',
    "source" TEXT NOT NULL DEFAULT 'local',
    "passwordHash" TEXT,
    "lastLogin" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "diagrams" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "filename" TEXT NOT NULL,
    "app" TEXT NOT NULL DEFAULT 'Unassigned',
    "project" TEXT NOT NULL DEFAULT 'Unassigned',
    "platform" TEXT NOT NULL DEFAULT '',
    "env" TEXT NOT NULL DEFAULT 'ALL',
    "objectKey" TEXT,
    "xml" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "diagrams_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "tools" (
    "project" TEXT,
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "category" TEXT NOT NULL DEFAULT '',
    "logo" TEXT NOT NULL DEFAULT '',
    "sort" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "tools_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "config" (
    "id" TEXT NOT NULL DEFAULT 'singleton',
    "data" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "config_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "servers_env_idx" ON "servers"("env");

CREATE INDEX "servers_app_idx" ON "servers"("app");

CREATE INDEX "licenses_env_idx" ON "licenses"("env");

CREATE INDEX "licenses_expiry_idx" ON "licenses"("expiry");

CREATE INDEX "ssl_certs_env_idx" ON "ssl_certs"("env");

CREATE INDEX "ssl_certs_expiry_idx" ON "ssl_certs"("expiry");

CREATE INDEX "proxies_env_idx" ON "proxies"("env");

CREATE UNIQUE INDEX "users_username_key" ON "users"("username");
