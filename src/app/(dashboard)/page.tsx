import type { Metadata } from "next";
import { getSession } from "@/lib/auth";
import { redirect } from "next/navigation";
import DashboardClient from "./DashboardClient";

export const metadata: Metadata = {
  title: "Tableau de bord",
};

export default async function DashboardPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  // DAF / Comptabilité : n'accède qu'à l'espace Paie.
  if (session.role === "DAF") redirect("/payroll");

  return <DashboardClient userName={session.name} />;
}
