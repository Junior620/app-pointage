import { isPayrollEnabled, getPayrollAccess } from "@/lib/payroll/access";
import { requireTenant, AuthUnavailableError, authUnavailableResponse } from "@/lib/auth";
import { NextResponse } from "next/server";

/** Profils paie de l'utilisateur et employeurs visibles (pilote l'affichage de l'espace Paie). */
export async function GET() {
  try {
    const { session, org, db } = await requireTenant(["HR", "ADMIN", "DG", "DAF"]);
    const enabled = await isPayrollEnabled(org.id);
    const access = enabled ? await getPayrollAccess(session.id) : {};
    const employers = enabled
      ? await db.payrollEmployer.findMany({
          where: { structure: { in: Object.keys(access) as never[] } },
          select: { id: true, structure: true, legalName: true, matriculePrefix: true },
          orderBy: { structure: "asc" },
        })
      : [];
    return NextResponse.json({ enabled, access, employers, isAdmin: session.role === "ADMIN", role: session.role, structures: org.structures });
  } catch (error) {
    if (error instanceof AuthUnavailableError) return authUnavailableResponse();
    if (error instanceof Error && error.message === "Non authentifié") return NextResponse.json({ error: error.message }, { status: 401 });
    if (error instanceof Error && error.message === "Accès interdit") return NextResponse.json({ error: error.message }, { status: 403 });
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500 });
  }
}
