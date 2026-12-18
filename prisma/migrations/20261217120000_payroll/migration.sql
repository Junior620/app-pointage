-- Espace Paie : tables propres au module, ajout uniquement (aucune donnée existante modifiée).


-- CreateEnum
CREATE TYPE "PayrollRole" AS ENUM ('GESTIONNAIRE', 'ADMIN_FONCTIONNEL', 'DAF', 'DG', 'LECTURE');

-- CreateEnum
CREATE TYPE "PayrollPeriodStatus" AS ENUM ('PREPARATION', 'CONTROLE_RH', 'VERIFICATION_DAF', 'VALIDATION_DG', 'VALIDEE', 'CLOTUREE');

-- CreateEnum
CREATE TYPE "PayrollContractType" AS ENUM ('CDI', 'CDD', 'TEMPORAIRE', 'APPRENTISSAGE', 'AUTRE');

-- CreateEnum
CREATE TYPE "PayrollSituation" AS ENUM ('ACTIF', 'SUSPENDU', 'CONGE', 'SORTI');

-- CreateEnum
CREATE TYPE "PayrollCnpsStatus" AS ENUM ('IMMATRICULE', 'EN_COURS', 'NON_IMMATRICULE');

-- CreateEnum
CREATE TYPE "PayrollPaymentMethod" AS ENUM ('VIREMENT', 'CHEQUE', 'ESPECES');

-- CreateEnum
CREATE TYPE "PayrollRubricKind" AS ENUM ('GAIN', 'DEDUCTION', 'EMPLOYER', 'INFO');

-- CreateEnum
CREATE TYPE "PayrollRubricFrequency" AS ENUM ('FIXE', 'VARIABLE', 'PONCTUELLE');

-- CreateEnum
CREATE TYPE "PayrollCalcMode" AS ENUM ('AMOUNT', 'RATE', 'HOURS');

-- CreateEnum
CREATE TYPE "PayrollRubricBase" AS ENUM ('BASE_SALARY', 'BASE_SURSALAIRE', 'TAXABLE_CASH', 'GROSS_CASH');

-- CreateEnum
CREATE TYPE "PayrollDayCode" AS ENUM ('PRESENT', 'ABSENCE_JUSTIFIEE', 'ABSENCE_INJUSTIFIEE', 'RETARD', 'DEPART_ANTICIPE', 'PERMISSION', 'CONGE_ANNUEL', 'CONGE_MALADIE', 'CONGE_TECHNIQUE', 'MISSION', 'FERIE', 'REPOS');

-- CreateEnum
CREATE TYPE "PayrollEntrySource" AS ENUM ('PREFILL', 'MANUAL');

-- CreateEnum
CREATE TYPE "PayrollVariableSource" AS ENUM ('MANUAL', 'ATTENDANCE', 'LOAN');

-- CreateEnum
CREATE TYPE "PayslipStatus" AS ENUM ('DRAFT', 'FINAL', 'SUPERSEDED');

-- AlterEnum
ALTER TYPE "Role" ADD VALUE 'DAF';

-- AlterTable
ALTER TABLE "employees" ADD COLUMN     "clocks_in" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "organizations" ADD COLUMN     "payroll_enabled" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "payroll_employers" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "structure" "Structure" NOT NULL,
    "legal_name" TEXT NOT NULL,
    "address" TEXT,
    "city" TEXT,
    "phone" TEXT,
    "email" TEXT,
    "tax_number" TEXT,
    "trade_register" TEXT,
    "cnps_number" TEXT,
    "bank_name" TEXT,
    "bank_account" TEXT,
    "establishments" TEXT,
    "at_rate" DOUBLE PRECISION NOT NULL DEFAULT 1.75,
    "signatory_name" TEXT,
    "signatory_title" TEXT,
    "matricule_prefix" TEXT NOT NULL,
    "next_matricule" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "payroll_employers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payroll_accesses" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "structure" "Structure" NOT NULL,
    "role" "PayrollRole" NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payroll_accesses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payroll_profiles" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "employee_id" TEXT NOT NULL,
    "payroll_matricule" TEXT NOT NULL,
    "gender" TEXT,
    "birth_date" DATE,
    "birth_place" TEXT,
    "nationality" TEXT,
    "id_number" TEXT,
    "address" TEXT,
    "phone" TEXT,
    "email" TEXT,
    "emergency_name" TEXT,
    "emergency_phone" TEXT,
    "job_title" TEXT,
    "department" TEXT,
    "establishment" TEXT,
    "manager_id" TEXT,
    "category" TEXT,
    "grade" TEXT,
    "hire_date" DATE,
    "cnps_number" TEXT,
    "cnps_status" "PayrollCnpsStatus" NOT NULL DEFAULT 'EN_COURS',
    "bank_name" TEXT,
    "bank_account" TEXT,
    "payment_method" "PayrollPaymentMethod" NOT NULL DEFAULT 'VIREMENT',
    "situation" "PayrollSituation" NOT NULL DEFAULT 'ACTIF',
    "exit_date" DATE,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "payroll_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payroll_contracts" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "employee_id" TEXT NOT NULL,
    "type" "PayrollContractType" NOT NULL,
    "is_amendment" BOOLEAN NOT NULL DEFAULT false,
    "start_date" DATE NOT NULL,
    "end_date" DATE,
    "trial_end_date" DATE,
    "job_title" TEXT,
    "category" TEXT,
    "grade" TEXT,
    "base_salary" INTEGER NOT NULL,
    "sursalaire" INTEGER NOT NULL DEFAULT 0,
    "weekly_hours" DOUBLE PRECISION NOT NULL DEFAULT 40,
    "reason" TEXT,
    "created_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payroll_contracts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payroll_rubrics" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" "PayrollRubricKind" NOT NULL,
    "frequency" "PayrollRubricFrequency" NOT NULL DEFAULT 'VARIABLE',
    "calc_mode" "PayrollCalcMode" NOT NULL DEFAULT 'AMOUNT',
    "base" "PayrollRubricBase",
    "default_rate" DOUBLE PRECISION,
    "default_amount" INTEGER,
    "in_gross" BOOLEAN NOT NULL DEFAULT true,
    "taxable" BOOLEAN NOT NULL DEFAULT true,
    "cnps" BOOLEAN NOT NULL DEFAULT true,
    "cash_paid" BOOLEAN NOT NULL DEFAULT true,
    "account_code" TEXT,
    "valid_from" DATE,
    "valid_to" DATE,
    "sort_order" INTEGER NOT NULL DEFAULT 100,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "system" BOOLEAN NOT NULL DEFAULT false,
    "notes" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "payroll_rubrics_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payroll_employee_items" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "employee_id" TEXT NOT NULL,
    "rubric_id" TEXT NOT NULL,
    "amount" INTEGER,
    "rate" DOUBLE PRECISION,
    "quantity" DOUBLE PRECISION,
    "valid_from" DATE NOT NULL,
    "valid_to" DATE,
    "note" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payroll_employee_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payroll_parameters" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "value" DOUBLE PRECISION,
    "table" JSONB,
    "effective_from" DATE NOT NULL,
    "effective_to" DATE,
    "validated" BOOLEAN NOT NULL DEFAULT false,
    "validated_by_id" TEXT,
    "validated_at" TIMESTAMP(3),
    "source" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "payroll_parameters_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payroll_periods" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "employer_id" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "status" "PayrollPeriodStatus" NOT NULL DEFAULT 'PREPARATION',
    "payment_date" DATE,
    "computed_at" TIMESTAMP(3),
    "history" JSONB NOT NULL DEFAULT '[]',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "payroll_periods_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payroll_attendance_days" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "employee_id" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "code" "PayrollDayCode" NOT NULL,
    "overtime_minutes" INTEGER NOT NULL DEFAULT 0,
    "source" "PayrollEntrySource" NOT NULL DEFAULT 'MANUAL',
    "note" TEXT,
    "updated_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "payroll_attendance_days_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payroll_variables" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "period_id" TEXT NOT NULL,
    "employee_id" TEXT NOT NULL,
    "rubric_id" TEXT NOT NULL,
    "amount" INTEGER,
    "rate" DOUBLE PRECISION,
    "quantity" DOUBLE PRECISION,
    "source" "PayrollVariableSource" NOT NULL DEFAULT 'MANUAL',
    "loan_id" TEXT,
    "note" TEXT,
    "created_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "payroll_variables_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payroll_loans" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "employee_id" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "principal" INTEGER NOT NULL,
    "monthly_installment" INTEGER NOT NULL,
    "start_month" TEXT NOT NULL,
    "granted_at" DATE NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "note" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payroll_loans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payslips" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "period_id" TEXT NOT NULL,
    "employee_id" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "status" "PayslipStatus" NOT NULL DEFAULT 'DRAFT',
    "corrects_id" TEXT,
    "snapshot" JSONB NOT NULL,
    "lines" JSONB NOT NULL,
    "gross" INTEGER NOT NULL,
    "taxable" INTEGER NOT NULL,
    "cnps_base" INTEGER NOT NULL,
    "employee_deductions" INTEGER NOT NULL,
    "employer_charges" INTEGER NOT NULL,
    "net" INTEGER NOT NULL,
    "employer_cost" INTEGER NOT NULL,
    "parameters" JSONB NOT NULL,
    "computed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finalized_at" TIMESTAMP(3),

    CONSTRAINT "payslips_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payroll_documents" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "employee_id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "path" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "uploaded_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payroll_documents_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "payroll_employers_organization_id_structure_key" ON "payroll_employers"("organization_id", "structure");

-- CreateIndex
CREATE INDEX "payroll_accesses_organization_id_idx" ON "payroll_accesses"("organization_id");

-- CreateIndex
CREATE UNIQUE INDEX "payroll_accesses_user_id_structure_key" ON "payroll_accesses"("user_id", "structure");

-- CreateIndex
CREATE UNIQUE INDEX "payroll_profiles_employee_id_key" ON "payroll_profiles"("employee_id");

-- CreateIndex
CREATE UNIQUE INDEX "payroll_profiles_organization_id_payroll_matricule_key" ON "payroll_profiles"("organization_id", "payroll_matricule");

-- CreateIndex
CREATE INDEX "payroll_contracts_organization_id_employee_id_start_date_idx" ON "payroll_contracts"("organization_id", "employee_id", "start_date");

-- CreateIndex
CREATE UNIQUE INDEX "payroll_rubrics_organization_id_code_key" ON "payroll_rubrics"("organization_id", "code");

-- CreateIndex
CREATE INDEX "payroll_employee_items_organization_id_employee_id_idx" ON "payroll_employee_items"("organization_id", "employee_id");

-- CreateIndex
CREATE UNIQUE INDEX "payroll_parameters_organization_id_key_effective_from_key" ON "payroll_parameters"("organization_id", "key", "effective_from");

-- CreateIndex
CREATE UNIQUE INDEX "payroll_periods_organization_id_employer_id_month_key" ON "payroll_periods"("organization_id", "employer_id", "month");

-- CreateIndex
CREATE INDEX "payroll_attendance_days_organization_id_date_idx" ON "payroll_attendance_days"("organization_id", "date");

-- CreateIndex
CREATE UNIQUE INDEX "payroll_attendance_days_employee_id_date_key" ON "payroll_attendance_days"("employee_id", "date");

-- CreateIndex
CREATE INDEX "payroll_variables_organization_id_period_id_idx" ON "payroll_variables"("organization_id", "period_id");

-- CreateIndex
CREATE INDEX "payroll_loans_organization_id_employee_id_idx" ON "payroll_loans"("organization_id", "employee_id");

-- CreateIndex
CREATE INDEX "payslips_organization_id_period_id_idx" ON "payslips"("organization_id", "period_id");

-- CreateIndex
CREATE INDEX "payslips_organization_id_employee_id_idx" ON "payslips"("organization_id", "employee_id");

-- CreateIndex
CREATE INDEX "payroll_documents_organization_id_employee_id_idx" ON "payroll_documents"("organization_id", "employee_id");

-- AddForeignKey
ALTER TABLE "payroll_employers" ADD CONSTRAINT "payroll_employers_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_accesses" ADD CONSTRAINT "payroll_accesses_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_accesses" ADD CONSTRAINT "payroll_accesses_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_profiles" ADD CONSTRAINT "payroll_profiles_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_profiles" ADD CONSTRAINT "payroll_profiles_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_profiles" ADD CONSTRAINT "payroll_profiles_manager_id_fkey" FOREIGN KEY ("manager_id") REFERENCES "employees"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_contracts" ADD CONSTRAINT "payroll_contracts_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_contracts" ADD CONSTRAINT "payroll_contracts_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_rubrics" ADD CONSTRAINT "payroll_rubrics_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_employee_items" ADD CONSTRAINT "payroll_employee_items_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_employee_items" ADD CONSTRAINT "payroll_employee_items_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_employee_items" ADD CONSTRAINT "payroll_employee_items_rubric_id_fkey" FOREIGN KEY ("rubric_id") REFERENCES "payroll_rubrics"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_parameters" ADD CONSTRAINT "payroll_parameters_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_periods" ADD CONSTRAINT "payroll_periods_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_periods" ADD CONSTRAINT "payroll_periods_employer_id_fkey" FOREIGN KEY ("employer_id") REFERENCES "payroll_employers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_attendance_days" ADD CONSTRAINT "payroll_attendance_days_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_attendance_days" ADD CONSTRAINT "payroll_attendance_days_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_variables" ADD CONSTRAINT "payroll_variables_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_variables" ADD CONSTRAINT "payroll_variables_period_id_fkey" FOREIGN KEY ("period_id") REFERENCES "payroll_periods"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_variables" ADD CONSTRAINT "payroll_variables_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_variables" ADD CONSTRAINT "payroll_variables_rubric_id_fkey" FOREIGN KEY ("rubric_id") REFERENCES "payroll_rubrics"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_variables" ADD CONSTRAINT "payroll_variables_loan_id_fkey" FOREIGN KEY ("loan_id") REFERENCES "payroll_loans"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_loans" ADD CONSTRAINT "payroll_loans_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_loans" ADD CONSTRAINT "payroll_loans_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payslips" ADD CONSTRAINT "payslips_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payslips" ADD CONSTRAINT "payslips_period_id_fkey" FOREIGN KEY ("period_id") REFERENCES "payroll_periods"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payslips" ADD CONSTRAINT "payslips_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_documents" ADD CONSTRAINT "payroll_documents_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll_documents" ADD CONSTRAINT "payroll_documents_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- RLS (comme 20260403120000_enable_rls_public_tables) : pas d'accès PostgREST anon/authenticated.
ALTER TABLE "payroll_employers" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "payroll_accesses" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "payroll_profiles" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "payroll_contracts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "payroll_rubrics" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "payroll_employee_items" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "payroll_parameters" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "payroll_periods" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "payroll_attendance_days" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "payroll_variables" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "payroll_loans" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "payslips" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "payroll_documents" ENABLE ROW LEVEL SECURITY;
