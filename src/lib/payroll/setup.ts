import type { Prisma, Structure } from "@prisma/client";
import { STRUCTURE_BRANDS, isStructureCode } from "@/lib/brand";
import type { TenantScope } from "@/lib/tenant";
import { DEFAULT_EFFECTIVE_FROM, DEFAULT_RUBRICS, EXTRA_PARAMETER_DEFS, PARAMETER_DEFS } from "./defaults";
import { utcDay } from "./months";

/** Préfixe de matricule paie par défaut (cahier des charges : SCPB-001, AFR-001). */
const MATRICULE_PREFIX: Partial<Record<Structure, string>> = { SCPB: "SCPB", AFREXIA: "AFR", GOLDENBEANS: "GB" };

/**
 * Prépare l'espace Paie d'une entreprise : une fiche employeur par structure, les rubriques et les
 * paramètres par défaut (marqués « à valider »). N'écrase rien de ce qui existe déjà.
 */
export async function initPayroll({ db, organizationId }: TenantScope, structures: Structure[]) {
  const created = { employers: 0, rubrics: 0, parameters: 0 };

  for (const structure of structures) {
    const exists = await db.payrollEmployer.findFirst({ where: { structure } });
    if (exists) continue;
    const brand = isStructureCode(structure) ? STRUCTURE_BRANDS[structure] : null;
    await db.payrollEmployer.create({
      data: {
        organizationId,
        structure,
        legalName: brand?.name ?? structure,
        matriculePrefix: MATRICULE_PREFIX[structure] ?? structure,
      },
    });
    created.employers++;
  }

  for (const r of DEFAULT_RUBRICS) {
    const exists = await db.payrollRubric.findFirst({ where: { code: r.code } });
    if (exists) continue;
    await db.payrollRubric.create({
      data: {
        organizationId,
        code: r.code,
        name: r.name,
        kind: r.kind,
        frequency: r.frequency,
        calcMode: r.calcMode,
        base: r.base ?? null,
        defaultRate: r.defaultRate ?? null,
        inGross: r.inGross,
        taxable: r.taxable,
        cnps: r.cnps,
        cashPaid: r.cashPaid,
        sortOrder: r.sortOrder,
        system: r.system ?? false,
        notes: r.notes ?? null,
      },
    });
    created.rubrics++;
  }

  const defs = [
    ...PARAMETER_DEFS.map((d) => ({ key: d.key, label: d.label, value: d.value ?? null, table: d.table ?? null, source: d.source })),
    ...EXTRA_PARAMETER_DEFS.map((d) => ({ key: d.key, label: d.label, value: null, table: d.table, source: d.source })),
  ];
  for (const d of defs) {
    const exists = await db.payrollParameter.findFirst({ where: { key: d.key } });
    if (exists) continue;
    await db.payrollParameter.create({
      data: {
        organizationId,
        key: d.key,
        label: d.label,
        value: d.value,
        table: (d.table ?? undefined) as Prisma.InputJsonValue | undefined,
        effectiveFrom: utcDay(DEFAULT_EFFECTIVE_FROM),
        source: d.source,
      },
    });
    created.parameters++;
  }
  return created;
}
