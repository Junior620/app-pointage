-- Supérieur hiérarchique en saisie libre (plus lié aux employés du pointage). Ajout uniquement ;
-- « manager_id » reste en base mais n'est plus utilisé.
ALTER TABLE "payroll_profiles" ADD COLUMN "manager_name" TEXT;

-- Reprise des supérieurs déjà choisis dans la liste.
UPDATE "payroll_profiles" p
SET "manager_name" = trim(e."last_name" || ' ' || e."first_name")
FROM "employees" e
WHERE e."id" = p."manager_id";
