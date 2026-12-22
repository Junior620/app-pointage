/** Mois de paie : calcul des bulletins et circuit de validation (cahier des charges §5). */
import type { PayrollPeriod, PayrollPeriodStatus, Prisma, Structure } from "@prisma/client";
import type { Db, TenantScope } from "@/lib/tenant";
import { createAuditLog } from "@/lib/audit";
import { computePayslip, type PayItem, type RubricDef } from "./engine";
import { loadParams } from "./parameters";
import { holidayKeys, monthBounds, keyOf } from "./months";
import { monthDayRows, payrollEmployees, summarize } from "./attendance-sheet";
import { PayrollNotFoundError, PayrollRuleError } from "./access";
import { SYSTEM_RUBRICS } from "./defaults";
import { IN_REVIEW, PERIOD_STATUS_LABELS, currentStep } from "./labels";
import { excludedEmployees } from "./excluded";
import type { PayrollAction } from "./rights";

export type HistoryEntry = { status: PayrollPeriodStatus; action: string; by: string; byName: string; at: string; comment?: string | null; employeeId?: string; employeeName?: string };
type Actor = { id: string; name: string };

export async function findOrCreatePeriod({ db, organizationId }: TenantScope, employerId: string, month: string) {
  const existing = await db.payrollPeriod.findFirst({ where: { employerId, month }, include: { employer: true } });
  if (existing) return existing;
  return db.payrollPeriod.create({ data: { organizationId, employerId, month }, include: { employer: true } });
}

/** Refuse toute saisie (présences, variables) si la paie du mois a quitté l'étape « En préparation ». */
export async function assertMonthEditable(db: Db, structure: Structure, month: string) {
  const period = await db.payrollPeriod.findFirst({ where: { month, employer: { structure } }, select: { status: true } });
  if (period && period.status !== "PREPARATION") {
    throw new PayrollRuleError(
      `La paie de ce mois est « ${PERIOD_STATUS_LABELS[currentStep(period.status)]} » : elle doit être renvoyée en préparation (ou rouverte) avant toute modification.`
    );
  }
}

const toRubricDef = (r: {
  code: string;
  name: string;
  kind: RubricDef["kind"];
  calcMode: RubricDef["calcMode"];
  base: RubricDef["base"];
  defaultRate: number | null;
  defaultAmount: number | null;
  inGross: boolean;
  taxable: boolean;
  cnps: boolean;
  cashPaid: boolean;
  sortOrder: number;
  accountCode: string | null;
}): RubricDef => ({
  code: r.code,
  name: r.name,
  kind: r.kind,
  calcMode: r.calcMode,
  base: r.base,
  defaultRate: r.defaultRate,
  defaultAmount: r.defaultAmount,
  inGross: r.inGross,
  taxable: r.taxable,
  cnps: r.cnps,
  cashPaid: r.cashPaid,
  sortOrder: r.sortOrder,
  accountCode: r.accountCode,
});

/** Contrat en vigueur sur le mois : le plus récent commencé avant la fin du mois et non terminé avant son début. */
export async function currentContract(db: Db, employeeId: string, start: Date, end: Date) {
  return db.payrollContract.findFirst({
    where: { employeeId, startDate: { lte: end }, OR: [{ endDate: null }, { endDate: { gte: start } }] },
    orderBy: [{ startDate: "desc" }, { createdAt: "desc" }],
  });
}

/**
 * Calcule (ou recalcule) les bulletins provisoires du mois. Les heures sup et les échéances de prêt
 * sont reportées en éléments variables ; les bulletins définitifs déjà émis ne sont jamais modifiés :
 * un recalcul après réouverture crée une nouvelle version qui les régularise.
 */
/** Mêmes lignes et mêmes montants (seuls les montants comptent, pas l'ordre des clés JSON ni les champs d'affichage). */
function sameAmounts(stored: unknown, lines: unknown): boolean {
  const key = (v: unknown) =>
    JSON.stringify(
      (Array.isArray(v) ? v : []).map((l: Record<string, unknown>) => [l.code, l.section, l.base ?? null, l.gain ?? 0, l.deduction ?? 0, l.employer ?? 0])
    );
  return key(stored) === key(JSON.parse(JSON.stringify(lines)));
}

export async function computePeriod(scope: TenantScope, periodId: string) {
  const { db, organizationId } = scope;
  const period = await db.payrollPeriod.findFirst({ where: { id: periodId }, include: { employer: true } });
  if (!period) throw new PayrollNotFoundError("Période introuvable.");
  if (period.status !== "PREPARATION") throw new PayrollRuleError("Seule une paie « En préparation » peut être calculée.");

  const { month, employer } = period;
  const { start, end, endKey } = monthBounds(month);
  const loaded = await loadParams(db, endKey);
  const rubrics = await db.payrollRubric.findMany({ where: { active: true } });
  const byCode = new Map(rubrics.map((r) => [r.code, r]));
  const sys = (code: string) => {
    const r = byCode.get(code);
    if (!r) throw new PayrollRuleError(`Rubrique système manquante ou désactivée : ${code}.`);
    return r;
  };
  const system = {
    base: toRubricDef(sys(SYSTEM_RUBRICS.base)),
    sursalaire: toRubricDef(sys(SYSTEM_RUBRICS.sursalaire)),
    absence: toRubricDef(sys(SYSTEM_RUBRICS.absence)),
  };
  const loanRubric = sys(SYSTEM_RUBRICS.loan);

  // Bulletin supprimé ce mois-ci : le salarié reste hors de la paie tant qu'on ne l'y remet pas.
  const excluded = excludedEmployees(period.history);
  const employees = (await payrollEmployees(db, employer.structure, month)).filter((e) => !excluded.has(e.id));
  const holidays = await holidayKeys(db, month);
  const dayRows = await monthDayRows(db, employees.map((e) => e.id), month);
  const warnings: string[] = [];
  const computedIds: string[] = [];

  for (const e of employees) {
    const name = `${e.lastName} ${e.firstName}`;
    const contract = await currentContract(db, e.id, start, end);
    if (!contract) {
      warnings.push(`${name} : aucun contrat en vigueur ce mois, pas de bulletin.`);
      continue;
    }
    const profile = await db.payrollProfile.findFirst({ where: { employeeId: e.id } });
    if (!profile) continue;

    const summary = summarize(
      month,
      holidays,
      dayRows.filter((d) => d.employeeId === e.id),
      { hireDate: profile.hireDate, exitDate: profile.exitDate },
      loaded.unpaidCodes,
      loaded.hsThresholds
    );
    if (summary.missingDays > 0) warnings.push(`${name} : ${summary.missingDays} jour(s) ouvré(s) sans présence saisie, comptés présents.`);

    // Heures sup → éléments variables (recréés à chaque calcul).
    await db.payrollVariable.deleteMany({ where: { periodId, employeeId: e.id, source: "ATTENDANCE" } });
    for (const [code, hours] of Object.entries(summary.overtimeHours)) {
      const r = byCode.get(code);
      if (!r || hours <= 0) continue;
      await db.payrollVariable.create({
        data: { organizationId, periodId, employeeId: e.id, rubricId: r.id, quantity: hours, source: "ATTENDANCE", note: "Heures sup validées (présences paie)" },
      });
    }

    // Prêts et avances → échéance du mois, dans la limite du reste dû.
    const loans = await db.payrollLoan.findMany({ where: { employeeId: e.id, active: true, startMonth: { lte: month } } });
    for (const loan of loans) {
      const paid = await db.payrollVariable.aggregate({
        where: { loanId: loan.id, source: "LOAN", periodId: { not: periodId } },
        _sum: { amount: true },
      });
      const remaining = loan.principal - (paid._sum.amount ?? 0);
      await db.payrollVariable.deleteMany({ where: { periodId, loanId: loan.id, source: "LOAN" } });
      const installment = Math.min(loan.monthlyInstallment, remaining);
      if (installment > 0) {
        await db.payrollVariable.create({
          data: {
            organizationId,
            periodId,
            employeeId: e.id,
            rubricId: loanRubric.id,
            amount: installment,
            source: "LOAN",
            loanId: loan.id,
            note: `${loan.label} (reste ${remaining - installment} FCFA après cette échéance)`,
          },
        });
      }
    }

    const [fixed, variables] = await Promise.all([
      db.payrollEmployeeItem.findMany({
        where: { employeeId: e.id, validFrom: { lte: end }, OR: [{ validTo: null }, { validTo: { gte: start } }], rubric: { active: true } },
        include: { rubric: true },
      }),
      db.payrollVariable.findMany({ where: { periodId, employeeId: e.id, rubric: { active: true } }, include: { rubric: true } }),
    ]);
    const items: PayItem[] = [
      ...fixed.map((i) => ({ rubric: toRubricDef(i.rubric), amount: i.amount, rate: i.rate, quantity: i.quantity, label: i.note })),
      ...variables.map((v) => ({
        rubric: toRubricDef(v.rubric),
        amount: v.amount,
        rate: v.rate,
        quantity: v.quantity,
        label: v.source === "LOAN" ? v.note?.split(" (reste")[0] : null,
      })),
    ];

    const result = computePayslip(
      {
        baseSalary: contract.baseSalary,
        sursalaire: contract.sursalaire,
        weeklyHours: contract.weeklyHours,
        atRate: employer.atRate,
        items,
        workingDays: summary.workingDays,
        unpaidDays: summary.unpaidDays,
        system,
      },
      loaded.params
    );

    const snapshot = {
      employee: {
        firstName: e.firstName,
        lastName: e.lastName,
        matricule: e.matricule,
        payrollMatricule: profile.payrollMatricule,
        jobTitle: contract.jobTitle ?? profile.jobTitle,
        department: profile.department,
        establishment: profile.establishment,
        category: contract.category ?? profile.category,
        grade: contract.grade ?? profile.grade,
        hireDate: profile.hireDate ? keyOf(profile.hireDate) : null,
        cnpsNumber: profile.cnpsNumber,
        bankName: profile.bankName,
        bankAccount: profile.bankAccount,
        paymentMethod: profile.paymentMethod,
      },
      contract: { type: contract.type, baseSalary: contract.baseSalary, sursalaire: contract.sursalaire, weeklyHours: contract.weeklyHours },
      employer: {
        structure: employer.structure,
        legalName: employer.legalName,
        address: employer.address,
        city: employer.city,
        phone: employer.phone,
        taxNumber: employer.taxNumber,
        cnpsNumber: employer.cnpsNumber,
        signatoryName: employer.signatoryName,
        signatoryTitle: employer.signatoryTitle,
      },
      attendance: summary,
      unvalidatedParameters: loaded.unvalidated,
    };
    const data = {
      snapshot: snapshot as unknown as Prisma.InputJsonValue,
      lines: result.lines as unknown as Prisma.InputJsonValue,
      gross: result.totals.gross,
      taxable: result.totals.taxable,
      cnpsBase: result.totals.cnpsBase,
      employeeDeductions: result.totals.employeeDeductions,
      employerCharges: result.totals.employerCharges,
      net: result.totals.net,
      employerCost: result.totals.employerCost,
      parameters: { values: loaded.snapshot, totals: result.totals } as unknown as Prisma.InputJsonValue,
      computedAt: new Date(),
    };

    const draft = await db.payslip.findFirst({ where: { periodId, employeeId: e.id, status: "DRAFT" } });
    const lastFinal = await db.payslip.findFirst({ where: { periodId, employeeId: e.id, status: "FINAL" }, orderBy: { version: "desc" } });
    // Après réouverture : pas de régularisation si les montants n'ont pas changé.
    if (lastFinal && sameAmounts(lastFinal.lines, result.lines)) {
      if (draft) await db.payslip.delete({ where: { id: draft.id } });
      computedIds.push(lastFinal.id);
      continue;
    }
    if (draft) {
      await db.payslip.update({ where: { id: draft.id }, data });
      computedIds.push(draft.id);
    } else {
      const created = await db.payslip.create({
        data: {
          ...data,
          organizationId,
          periodId,
          employeeId: e.id,
          version: lastFinal ? lastFinal.version + 1 : 1,
          correctsId: lastFinal?.id ?? null,
        },
      });
      computedIds.push(created.id);
    }
  }

  // Bulletins provisoires d'employés qui ne sont plus dans la paie du mois.
  await db.payslip.deleteMany({ where: { periodId, status: "DRAFT", id: { notIn: computedIds } } });
  await db.payrollPeriod.update({ where: { id: periodId }, data: { computedAt: new Date() } });
  return { count: computedIds.length, warnings, unvalidated: loaded.unvalidated };
}

type Transition = { from: PayrollPeriodStatus[]; to: PayrollPeriodStatus; right: PayrollAction; label: string; needsComment?: boolean };

export const TRANSITIONS: Record<string, Transition> = {
  submit: { from: ["PREPARATION"], to: "CONTROLE_RH", right: "edit", label: "Calculer et envoyer au contrôle RH" },
  controlRh: { from: ["CONTROLE_RH"], to: "VERIFICATION_DAF", right: "controlRh", label: "Contrôle RH effectué" },
  // VALIDATION_DG : ancienne étape supprimée ; une paie qui y attendait se termine ici.
  verifyDaf: { from: ["VERIFICATION_DAF", "VALIDATION_DG"], to: "VALIDEE", right: "verifyDaf", label: "Valider la paie" },
  close: { from: ["VALIDEE"], to: "CLOTUREE", right: "close", label: "Clôturer et archiver" },
  rejectRh: { from: ["CONTROLE_RH"], to: "PREPARATION", right: "controlRh", label: "Renvoyer en préparation", needsComment: true },
  rejectDaf: { from: ["VERIFICATION_DAF", "VALIDATION_DG"], to: "PREPARATION", right: "verifyDaf", label: "Renvoyer en préparation", needsComment: true },
  // Au contrôle RH, la même personne dispose déjà de rejectRh.
  recall: { from: ["VERIFICATION_DAF", "VALIDATION_DG"], to: "PREPARATION", right: "edit", label: "Reprendre en préparation" },
  reopen: { from: ["VALIDEE", "CLOTUREE"], to: "PREPARATION", right: "reopen", label: "Rouvrir la période", needsComment: true },
};

export type TransitionKey = keyof typeof TRANSITIONS;

/** Fait avancer (ou revenir) la paie d'une étape, avec trace dans l'historique et le journal. */
export async function applyTransition(scope: TenantScope, period: PayrollPeriod, key: TransitionKey, actor: Actor, comment?: string | null) {
  const t = TRANSITIONS[key];
  if (!t.from.includes(period.status)) throw new PayrollRuleError(`Action impossible : la paie est « ${PERIOD_STATUS_LABELS[currentStep(period.status)]} ».`);
  if (t.needsComment && !comment?.trim()) throw new PayrollRuleError("Indiquez le motif.");

  const { db } = scope;
  if (key === "submit") {
    const res = await computePeriod(scope, period.id);
    if (res.count === 0) throw new PayrollRuleError("Aucun bulletin à contrôler : ajoutez des salariés avec un contrat en vigueur.");
  }
  if (key === "verifyDaf") {
    // Après une réouverture sans changement de montant, il n'y a que des bulletins déjà définitifs.
    if ((await db.payslip.count({ where: { periodId: period.id } })) === 0) throw new PayrollRuleError("Aucun bulletin à valider.");
    const drafts = await db.payslip.findMany({ where: { periodId: period.id, status: "DRAFT" }, select: { id: true, correctsId: true } });
    const now = new Date();
    const superseded = drafts.map((d) => d.correctsId).filter((id): id is string => !!id);
    if (superseded.length) await db.payslip.updateMany({ where: { id: { in: superseded } }, data: { status: "SUPERSEDED" } });
    await db.payslip.updateMany({ where: { id: { in: drafts.map((d) => d.id) } }, data: { status: "FINAL", finalizedAt: now } });
  }

  const history = [
    ...((period.history as HistoryEntry[] | null) ?? []),
    { status: t.to, action: key, by: actor.id, byName: actor.name, at: new Date().toISOString(), comment: comment?.trim() || null },
  ];
  const updated = await db.payrollPeriod.update({
    where: { id: period.id },
    data: { status: t.to, history: history as unknown as Prisma.InputJsonValue },
  });
  await createAuditLog(scope, {
    actorId: actor.id,
    action: `PAYROLL_${key.toUpperCase()}`,
    entity: "PayrollPeriod",
    entityId: period.id,
    before: { status: period.status },
    after: { status: t.to, comment: comment ?? null },
  });
  return updated;
}

/**
 * Supprime le bulletin d'un salarié pour un mois non validé (toutes ses versions) et le retire de
 * cette paie, sinon le calcul suivant le recréerait. Le contenu supprimé reste dans le journal.
 */
export async function removePayslip(scope: TenantScope, period: PayrollPeriod, employeeId: string, actor: Actor, reason?: string | null) {
  const { db } = scope;
  assertAmendable(period);
  const slips = await db.payslip.findMany({ where: { periodId: period.id, employeeId }, include: { employee: { select: { firstName: true, lastName: true } } } });
  if (slips.length === 0) throw new PayrollNotFoundError("Bulletin introuvable.");
  const issued = slips.some((s) => s.status !== "DRAFT");
  if (issued && !reason?.trim()) throw new PayrollRuleError("Ce bulletin a déjà été validé : indiquez le motif de la suppression.");

  const { firstName, lastName } = slips[0].employee;
  await createAuditLog(scope, {
    actorId: actor.id,
    action: "PAYROLL_DELETE_PAYSLIP",
    entity: "Payslip",
    entityId: slips[0].id,
    before: slips,
    after: { periodId: period.id, month: period.month, employeeId, reason: reason?.trim() || null },
  });
  const current = await backToPreparation(scope, period, actor, "Suppression d'un bulletin");
  await appendHistory(db, current, { action: "removePayslip", employeeId, employeeName: `${lastName} ${firstName}`, comment: reason?.trim() || null }, actor);
  await db.payslip.deleteMany({ where: { periodId: period.id, employeeId } });
  // Recréés par le calcul ; une échéance de prêt laissée ici compterait comme remboursée.
  await db.payrollVariable.deleteMany({ where: { periodId: period.id, employeeId, source: { in: ["LOAN", "ATTENDANCE"] } } });
}

/** Un bulletin se modifie ou se supprime tant que la paie n'est pas validée. */
function assertAmendable(period: PayrollPeriod) {
  if (period.status === "PREPARATION" || IN_REVIEW.includes(period.status)) return;
  throw new PayrollRuleError(`La paie est « ${PERIOD_STATUS_LABELS[currentStep(period.status)]} » : rouvrez-la avec un motif avant de toucher à un bulletin.`);
}

/** Ce que la RH ou la DAF avait contrôlé change : la paie repart de la préparation et refait le circuit. */
async function backToPreparation(scope: TenantScope, period: PayrollPeriod, actor: Actor, comment: string): Promise<PayrollPeriod> {
  if (period.status === "PREPARATION") return period;
  return applyTransition(scope, period, period.status === "CONTROLE_RH" ? "rejectRh" : "recall", actor, comment);
}

export type AmendedVariable = { rubricId: string; amount?: number | null; rate?: number | null; quantity?: number | null; note?: string | null };

/** Remplace les éléments du mois saisis à la main pour un salarié, puis recalcule la paie. */
export async function amendPayslip(scope: TenantScope, period: PayrollPeriod, employeeId: string, variables: AmendedVariable[], actor: Actor) {
  const { db, organizationId } = scope;
  assertAmendable(period);
  const rubrics = await db.payrollRubric.findMany({ where: { id: { in: variables.map((v) => v.rubricId) } }, select: { id: true } });
  if (variables.some((v) => !rubrics.some((r) => r.id === v.rubricId))) throw new PayrollNotFoundError("Rubrique introuvable.");
  if (variables.some((v) => v.amount == null && v.rate == null && v.quantity == null)) throw new PayrollRuleError("Indiquez un montant, un taux ou un nombre d'heures.");

  await backToPreparation(scope, period, actor, "Modification d'un bulletin");
  const where = { periodId: period.id, employeeId, source: "MANUAL" as const };
  const before = await db.payrollVariable.findMany({ where });
  await db.payrollVariable.deleteMany({ where });
  for (const v of variables) {
    await db.payrollVariable.create({
      data: { organizationId, periodId: period.id, employeeId, rubricId: v.rubricId, amount: v.amount ?? null, rate: v.rate ?? null, quantity: v.quantity ?? null, note: v.note?.trim() || null, createdById: actor.id },
    });
  }
  await createAuditLog(scope, { actorId: actor.id, action: "PAYROLL_AMEND_PAYSLIP", entity: "PayrollPeriod", entityId: period.id, before, after: { employeeId, variables } });
  return computePeriod(scope, period.id);
}

/** Supprime une paie entamée mais jamais validée : bulletins provisoires et éléments du mois compris. */
export async function deletePeriod(scope: TenantScope, period: PayrollPeriod, actor: Actor) {
  const { db } = scope;
  assertAmendable(period);
  const payslips = await db.payslip.findMany({ where: { periodId: period.id } });
  if (payslips.some((s) => s.status !== "DRAFT")) {
    throw new PayrollRuleError("Cette paie contient des bulletins déjà validés : elle ne peut pas être supprimée en bloc. Supprimez les bulletins un par un, avec un motif.");
  }
  const variables = await db.payrollVariable.findMany({ where: { periodId: period.id } });
  await createAuditLog(scope, { actorId: actor.id, action: "PAYROLL_DELETE_PERIOD", entity: "PayrollPeriod", entityId: period.id, before: { period, payslips, variables } });
  await db.payslip.deleteMany({ where: { periodId: period.id } });
  await db.payrollVariable.deleteMany({ where: { periodId: period.id } });
  await db.payrollPeriod.delete({ where: { id: period.id } });
}

/** Remet dans la paie du mois un salarié dont le bulletin avait été supprimé (à recalculer ensuite). */
export async function restoreEmployee(scope: TenantScope, period: PayrollPeriod, employeeId: string, actor: Actor) {
  if (period.status !== "PREPARATION") throw new PayrollRuleError("Seule une paie « En préparation » peut être modifiée.");
  const employeeName = excludedEmployees(period.history).get(employeeId);
  if (employeeName === undefined) throw new PayrollNotFoundError("Ce salarié n'est pas retiré de cette paie.");
  await appendHistory(scope.db, period, { action: "restoreEmployee", employeeId, employeeName }, actor);
  await createAuditLog(scope, { actorId: actor.id, action: "PAYROLL_RESTORE_EMPLOYEE", entity: "PayrollPeriod", entityId: period.id, after: { employeeId } });
}

async function appendHistory(db: Db, period: PayrollPeriod, entry: Pick<HistoryEntry, "action" | "employeeId" | "employeeName" | "comment">, actor: Actor) {
  const history = [
    ...((period.history as HistoryEntry[] | null) ?? []),
    { ...entry, status: period.status, by: actor.id, byName: actor.name, at: new Date().toISOString() },
  ];
  await db.payrollPeriod.update({ where: { id: period.id }, data: { history: history as unknown as Prisma.InputJsonValue } });
}
