import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { STRUCTURE_CODES } from "@/lib/brand";
import { payrollRoute, json, parseStructure } from "@/lib/payroll/api";
import { assertCan, PayrollNotFoundError, PayrollRuleError } from "@/lib/payroll/access";
import { structuresWith } from "@/lib/payroll/rights";
import { contractSchema, profileSchema, toDbFields } from "@/lib/payroll/schemas";
import { nextPayrollMatricule } from "@/lib/payroll/matricule";
import { generateUniqueMatricule } from "@/lib/employee-matricule";
import { listOrgServices, normalizeService } from "@/lib/services";
import { createAuditLog } from "@/lib/audit";
import { todayDate } from "@/lib/utils";

/** Dossiers paie (ou, avec ?candidats=1, employés de la société sans dossier paie). */
export const GET = payrollRoute(async (req, ctx) => {
  const sp = req.nextUrl.searchParams;
  const visible = structuresWith(ctx.access, "view");
  const structure = sp.get("structure") ? parseStructure(ctx, sp.get("structure")) : null;
  if (structure) assertCan(ctx.access, structure, "view");
  const structures = structure ? [structure] : visible;
  const q = sp.get("q")?.trim();
  const search: Prisma.EmployeeWhereInput = q
    ? {
        OR: [
          { firstName: { contains: q, mode: "insensitive" } },
          { lastName: { contains: q, mode: "insensitive" } },
          { matricule: { contains: q, mode: "insensitive" } },
          { payrollProfile: { payrollMatricule: { contains: q, mode: "insensitive" } } },
        ],
      }
    : {};

  if (sp.get("candidats") === "1") {
    const data = await ctx.db.employee.findMany({
      where: { structure: { in: structures }, active: true, payrollProfile: null, ...search },
      select: { id: true, firstName: true, lastName: true, matricule: true, service: true, structure: true, kind: true },
      orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
    });
    return json({ data });
  }

  const situation = sp.get("situation");
  const today = todayDate();
  const rows = await ctx.db.employee.findMany({
    where: {
      structure: { in: structures },
      payrollProfile: situation && situation !== "all" ? { situation: situation as never } : { isNot: null },
      ...search,
    },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      matricule: true,
      service: true,
      structure: true,
      clocksIn: true,
      payrollProfile: {
        select: { payrollMatricule: true, jobTitle: true, department: true, situation: true, hireDate: true, cnpsNumber: true, cnpsStatus: true, bankAccount: true },
      },
      payrollContracts: {
        where: { startDate: { lte: today } },
        orderBy: [{ startDate: "desc" }, { createdAt: "desc" }],
        take: 1,
        select: { type: true, baseSalary: true, sursalaire: true, endDate: true, trialEndDate: true },
      },
    },
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
  });
  const data = rows.map(({ payrollContracts, ...r }) => ({ ...r, contract: payrollContracts[0] ?? null }));
  return json({ data });
});

const createSchema = z.object({
  employeeId: z.string().nullish(),
  employee: z
    .object({
      firstName: z.string().trim().min(1, "Le prénom est requis"),
      lastName: z.string().trim().min(1, "Le nom est requis"),
      service: z.string().trim().min(1, "Le service est requis"),
      structure: z.enum(STRUCTURE_CODES),
    })
    .nullish(),
  profile: profileSchema,
  contract: contractSchema.nullish(),
});

/**
 * Ouvre un dossier paie : pour un employé existant (qui garde son pointage WhatsApp) ou pour un
 * nouveau salarié saisi par la gestionnaire, créé « sans pointage » (hors statistiques de présence).
 */
export const POST = payrollRoute(async (req, ctx) => {
  const body = createSchema.parse(await req.json());
  const { db, org, session, scope } = ctx;

  let employeeId: string;
  if (body.employeeId) {
    const employee = await db.employee.findFirst({ where: { id: body.employeeId } });
    if (!employee) throw new PayrollNotFoundError("Employé introuvable.");
    assertCan(ctx.access, employee.structure, "edit");
    if (await db.payrollProfile.findFirst({ where: { employeeId: employee.id } })) throw new PayrollRuleError("Cet employé a déjà un dossier paie.");
    employeeId = employee.id;
  } else if (body.employee) {
    const structure = parseStructure(ctx, body.employee.structure);
    assertCan(ctx.access, structure, "edit");
    const service = normalizeService(body.employee.service, await listOrgServices(db));
    const employee = await db.employee.create({
      data: {
        organizationId: org.id,
        firstName: body.employee.firstName,
        lastName: body.employee.lastName,
        service,
        structure,
        matricule: await generateUniqueMatricule(db, service, structure),
        clocksIn: false,
      },
    });
    await createAuditLog(scope, { actorId: session.id, action: "CREATE", entity: "Employee", entityId: employee.id, after: { ...employee, source: "payroll" } });
    employeeId = employee.id;
  } else {
    throw new PayrollRuleError("Choisissez un employé existant ou saisissez un nouveau salarié.");
  }

  const employee = await db.employee.findFirstOrThrow({ where: { id: employeeId } });
  const payrollMatricule = await nextPayrollMatricule(db, employee.structure, {
    department: body.profile?.department || employee.service,
    hireDate: body.profile?.hireDate || null,
  });
  const profile = await db.payrollProfile.create({
    data: { ...(toDbFields(body.profile) as object), organizationId: org.id, employeeId, payrollMatricule },
  });
  if (body.contract) {
    await db.payrollContract.create({
      data: { ...(toDbFields(body.contract) as Prisma.PayrollContractUncheckedCreateInput), organizationId: org.id, employeeId, createdById: session.id },
    });
  }
  await createAuditLog(scope, { actorId: session.id, action: "CREATE", entity: "PayrollProfile", entityId: profile.id, after: { payrollMatricule, employeeId } });
  return json({ data: { employeeId, payrollMatricule } }, 201);
});
