/**
 * Runs safely during Vercel builds (VERCEL=1) to baseline pre-existing manual schemas
 * if _prisma_migrations is uninitialized, and then executes `prisma migrate deploy`.
 * Outside Vercel (local dev / offline sandbox builds), exits immediately with code 0.
 */

const { execSync } = require("child_process");
const path = require("path");
const { PrismaClient } = require("@prisma/client");

if (process.env.VERCEL !== "1") {
  process.exit(0);
}

if (!process.env.DATABASE_URL) {
  console.log("[migrate-on-vercel] DATABASE_URL not set; skipping.");
  process.exit(0);
}

const ROOT = path.join(__dirname, "..");

function execPrisma(cmd) {
  execSync(cmd, {
    cwd: ROOT,
    stdio: "inherit",
    env: {
      ...process.env,
      PRISMA_SCHEMA_DISABLE_ADVISORY_LOCK: "1",
    },
  });
}

async function tableExists(prisma, tableName) {
  const rows = await prisma.$queryRaw`
    SELECT 1 AS ok
    FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = ${tableName}
    LIMIT 1
  `;
  return rows.length > 0;
}

async function columnExists(prisma, tableName, columnName) {
  const rows = await prisma.$queryRaw`
    SELECT 1 AS ok
    FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = ${tableName} AND column_name = ${columnName}
    LIMIT 1
  `;
  return rows.length > 0;
}

async function columnDataType(prisma, tableName, columnName) {
  const rows = await prisma.$queryRaw`
    SELECT data_type
    FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = ${tableName} AND column_name = ${columnName}
    LIMIT 1
  `;
  return rows[0]?.data_type || null;
}

async function indexExists(prisma, indexName) {
  const rows = await prisma.$queryRaw`
    SELECT 1 AS ok
    FROM pg_indexes
    WHERE schemaname = 'public' AND indexname = ${indexName}
    LIMIT 1
  `;
  return rows.length > 0;
}

async function getAppliedMigrations(prisma) {
  const hasMigrationsTable = await tableExists(prisma, "_prisma_migrations");
  if (!hasMigrationsTable) return new Set();
  const rows = await prisma.$queryRaw`
    SELECT migration_name
    FROM _prisma_migrations
    WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL
  `;
  return new Set(rows.map((r) => r.migration_name));
}

async function ensurePreexistingBaseline(prisma) {
  const applied = await getAppliedMigrations(prisma);

  const checks = [
    ["20261005163128_init", () => tableExists(prisma, "Appointment")],
    ["20261005163751_add_photo_setting", () => tableExists(prisma, "Photo")],
    ["20261005164404_add_post_image", () => columnExists(prisma, "Post", "image")],
    ["20261013120000_add_user_admin", () => tableExists(prisma, "User")],
    ["20261210204000_add_post_hero_badge", () => columnExists(prisma, "Post", "heroBadge")],
    ["20261211000000_admin_performance", () => tableExists(prisma, "seo_pages")],
    [
      "20261218000000_seo_pages_composite_indexes",
      () => indexExists(prisma, "idx_seo_pages_created_at_id_desc"),
    ],
    [
      "20261218120000_add_blog_structured_fields",
      () => columnExists(prisma, "Post", "fullContent"),
    ],
    [
      "20261224000000_internal_linking_manager",
      () => tableExists(prisma, "internal_link_rules"),
    ],
    [
      "20261225000000_unified_internal_destinations",
      () => tableExists(prisma, "internal_destinations"),
    ],
    [
      "20261225000001_internal_dest_post_id_string",
      async () => (await columnDataType(prisma, "internal_destinations", "post_id")) === "character varying",
    ],
  ];

  // Baseline only if a migration's target schema already exists in DB while missing from _prisma_migrations
  for (const [migrationName, existsFn] of checks) {
    if (applied.has(migrationName)) continue;
    if (await existsFn()) {
      console.log(`[migrate-on-vercel] Marking pre-existing migration as applied: ${migrationName}`);
      try {
        execPrisma(`npx prisma migrate resolve --applied ${migrationName}`);
      } catch (err) {
        console.warn(`[migrate-on-vercel] Could not resolve ${migrationName}:`, err?.message || err);
      }
    }
  }
}

async function main() {
  const prisma = new PrismaClient();
  try {
    await ensurePreexistingBaseline(prisma);
  } finally {
    await prisma.$disconnect();
  }

  console.log("[migrate-on-vercel] Running prisma migrate deploy...");
  try {
    execPrisma("npx prisma migrate deploy");
  } catch (firstErr) {
    console.warn("[migrate-on-vercel] First deploy attempt failed, retrying once...", firstErr?.message || firstErr);
    execPrisma("npx prisma migrate deploy");
  }
  console.log("[migrate-on-vercel] Database migrations up to date.");
}

main().catch((err) => {
  console.error("[migrate-on-vercel] Migration error:", err?.message || err);
  process.exit(1);
});
