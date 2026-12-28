import { z } from "zod";
import type { PayrollPeriod, PayrollEmployer } from "@prisma/client";
import { payrollRoute, json, periodWithRight, type PayrollCtx } from "@/lib/payroll/api";
import { PayrollRuleError } from "@/lib/payroll/access";
import { latestPerEmployee } from "@/lib/payroll/payslips";
import { EMPTY_TRANSFER_SETTINGS, groupLines, layoutOf, reference, suspiciousIban, type TransferLine, type TransferSettings } from "@/lib/payroll/transfer-order";
import { transferOrderDocx } from "@/lib/payroll/transfer-order-docx";
import { createAuditLog } from "@/lib/audit";

type Period = PayrollPeriod & { employer: PayrollEmployer };
type Slip = { employee?: { bankAccount?: string | null } };

const settingsOf = (e: PayrollEmployer): TransferSettings => ({ ...EMPTY_TRANSFER_SETTINGS, ...((e.transferOrder as Partial<TransferSettings> | null) ?? {}) });

/** Ce qui empêche d'éditer l'ordre, en clair pour la gestionnaire. */
function blockers(period: Period, hasLetterhead: boolean): string[] {
  const e = period.employer;
  const s = settingsOf(e);
  const missing = [
    !hasLetterhead && "le papier à en-tête Word",
    !e.bankAccount && "le n° de compte de la société",
    !s.bankAddressee && "le destinataire à la banque",
    !s.greeting && "la formule d'appel",
    layoutOf(s, e.structure) === "LETTRE" && !s.signatories.some((x) => x.name) && "au moins un signataire",
  ].filter(Boolean);
  return [
    ...(period.status === "VALIDEE" || period.status === "CLOTUREE" ? [] : ["La paie doit d'abord être validée par la DAF : les montants peuvent encore changer."]),
    ...(missing.length ? [`À compléter dans Paie › Paramètres › Sociétés (${e.structure}) : ${missing.join(", ")}.`] : []),
  ];
}

/** Salariés à payer : le compte vient du dossier actuel, le net du bulletin. */
async function transferLines(ctx: PayrollCtx, period: Period) {
  const slips = latestPerEmployee(await ctx.db.payslip.findMany({ where: { periodId: period.id }, include: { employee: { select: { firstName: true, lastName: true } } } }));
  const profiles = await ctx.db.payrollProfile.findMany({ where: { employeeId: { in: slips.map((s) => s.employeeId) } }, select: { employeeId: true, bankName: true, bankAccount: true, paymentMethod: true } });
  const lines: (TransferLine & { warnings: string[] })[] = [];
  const excluded: { name: string; reason: string }[] = [];
  for (const s of slips) {
    const name = `${s.employee.lastName} ${s.employee.firstName}`;
    const p = profiles.find((x) => x.employeeId === s.employeeId);
    if (p && p.paymentMethod !== "VIREMENT") excluded.push({ name, reason: p.paymentMethod === "CHEQUE" ? "payé par chèque" : "payé en espèces" });
    else if (!p?.bankAccount || !p.bankName) excluded.push({ name, reason: `${[!p?.bankName && "banque", !p?.bankAccount && "n° de compte"].filter(Boolean).join(" et ")} à compléter dans son dossier` });
    else if (s.net <= 0) excluded.push({ name, reason: "net à payer nul" });
    else {
      const used = (s.snapshot as Slip)?.employee?.bankAccount;
      lines.push({
        employeeId: s.employeeId,
        name,
        bankName: p.bankName,
        account: p.bankAccount,
        net: s.net,
        warnings: [
          suspiciousIban(p.bankAccount) && "IBAN à vérifier",
          !!used && used !== p.bankAccount && "compte différent de celui du bulletin",
          !!s.correctsId && "régularisation : ne virez que la différence si le premier bulletin a déjà été payé",
        ].filter((w): w is string => !!w),
      });
    }
  }
  lines.sort((a, b) => a.name.localeCompare(b.name, "fr"));
  return { lines, excluded };
}

const letterheadWhere = (period: Period) => ({ where: { structure: period.employer.structure } });

/** Aperçu avant édition : salariés, exclus, points à compléter, prochain numéro. */
export const GET = payrollRoute(async (_req, ctx, { id }) => {
  const period = await periodWithRight(ctx.db, ctx, id, "transfer");
  const hasLetterhead = (await ctx.db.payrollLetterhead.count(letterheadWhere(period))) > 0;
  const { transferYear, transferSeq } = period.employer;
  return json({ ...(await transferLines(ctx, period)), blockers: blockers(period, hasLetterhead), layout: layoutOf(settingsOf(period.employer), period.employer.structure), refPrefix: settingsOf(period.employer).refPrefix, last: { year: transferYear, number: transferSeq } });
});

const schema = z.object({
  date: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, "Date invalide"),
  number: z.number().int().min(1, "Numéro invalide").max(9999, "Numéro invalide"),
  perBank: z.boolean(),
  employeeIds: z.array(z.string()).min(1, "Choisissez au moins un salarié"),
});

/** Ordre(s) de virement au format Word, sur le papier à en-tête de la société. */
export const POST = payrollRoute(async (req, ctx, { id }) => {
  const input = schema.parse(await req.json());
  const period = await periodWithRight(ctx.db, ctx, id, "transfer");
  const { employer } = period;
  const letterhead = await ctx.db.payrollLetterhead.findFirst(letterheadWhere(period));
  const problems = blockers(period, !!letterhead);
  if (!letterhead || problems.length) throw new PayrollRuleError(problems.join(" "));
  const lines = (await transferLines(ctx, period)).lines.filter((l) => input.employeeIds.includes(l.employeeId));
  if (lines.length !== new Set(input.employeeIds).size) throw new PayrollRuleError("La liste des salariés a changé : fermez la fenêtre et recommencez.");

  const settings = settingsOf(employer);
  const year = Number(input.date.slice(0, 4));
  const letters = groupLines(lines, input.perBank).map((group, i) => ({ group, reference: reference(settings.refPrefix, input.number + i, year) }));
  const file = await transferOrderDocx(Buffer.from(letterhead.data), { layout: layoutOf(settings, employer.structure), month: period.month, date: input.date, city: employer.city, account: employer.bankAccount!, settings, letters });

  const lastNumber = input.number + letters.length - 1;
  if (employer.transferYear !== year || lastNumber > employer.transferSeq) {
    await ctx.db.payrollEmployer.update({ where: { id: employer.id }, data: { transferYear: year, transferSeq: lastNumber } });
  }
  await createAuditLog(ctx.scope, {
    actorId: ctx.session.id,
    action: "PAYROLL_TRANSFER_ORDER",
    entity: "PayrollPeriod",
    entityId: id,
    after: { date: input.date, orders: letters.map((l) => ({ reference: l.reference, bank: l.group.bank, total: l.group.total, lines: l.group.lines })) },
  });
  return new Response(new Uint8Array(file), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "Content-Disposition": `attachment; filename="ordre-virement-${employer.structure.toLowerCase()}-${period.month}.docx"`,
      "Cache-Control": "no-store",
    },
  });
});
