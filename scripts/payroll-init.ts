/**
 * Active l'espace Paie d'une entreprise et prépare ses données de départ :
 *
 *   pnpm payroll:init --slug groupe
 *
 * - une fiche employeur par structure (SCPB, AFREXIA…), à compléter dans Paie › Paramètres ;
 * - les rubriques de paie et les paramètres légaux camerounais, marqués « à valider » ;
 * - rien n'est écrasé : relancer la commande ne recrée que ce qui manque.
 * Les accès paie se donnent ensuite dans Paie › Accès (compte administrateur).
 */
process.loadEnvFile?.(".env");
export {};

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1]?.trim() : undefined;
}

async function main() {
  const slug = arg("slug");
  if (!slug) {
    console.error("✖ Usage : pnpm payroll:init --slug <entreprise>");
    process.exit(1);
  }
  const { prisma } = await import("../src/lib/prisma");
  const { tenantScope } = await import("../src/lib/tenant");
  const { initPayroll } = await import("../src/lib/payroll/setup");

  const org = await prisma.organization.findUnique({ where: { slug } });
  if (!org) {
    console.error(`✖ Entreprise « ${slug} » introuvable.`);
    process.exit(1);
  }
  const created = await initPayroll(tenantScope(org.id), org.structures);
  await prisma.organization.update({ where: { id: org.id }, data: { payrollEnabled: true } });
  console.log(`✔ Paie activée pour ${org.name} (${org.slug}).`);
  console.log(`  Employeurs créés : ${created.employers}, rubriques : ${created.rubrics}, paramètres : ${created.parameters}.`);
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
