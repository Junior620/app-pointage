-- Ordres de virement des salaires (Word). Ajout uniquement.
ALTER TABLE "payroll_employers" ADD COLUMN "transfer_order" JSONB;
ALTER TABLE "payroll_employers" ADD COLUMN "transfer_year" INTEGER;
ALTER TABLE "payroll_employers" ADD COLUMN "transfer_seq" INTEGER NOT NULL DEFAULT 0;

CREATE TABLE "payroll_letterheads" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "structure" "Structure" NOT NULL,
    "file_name" TEXT NOT NULL,
    "data" BYTEA NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "payroll_letterheads_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "payroll_letterheads_organization_id_structure_key" ON "payroll_letterheads"("organization_id", "structure");

ALTER TABLE "payroll_letterheads" ADD CONSTRAINT "payroll_letterheads_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- RLS : pas d'accès PostgREST anon/authenticated.
ALTER TABLE "payroll_letterheads" ENABLE ROW LEVEL SECURITY;
