import { defineConfig } from "prisma/config";

// Generation is schema-only. Database setup uses checked-in SQL at runtime.
export default defineConfig({
  schema: "prisma/schema.prisma",
});
