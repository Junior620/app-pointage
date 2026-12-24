/** Droits de l'espace Paie, par structure (employeur). Utilisable côté client pour afficher les actions. */
import type { PayrollRole, Structure } from "@prisma/client";

export type PayrollAccessMap = Partial<Record<Structure, PayrollRole>>;

export type PayrollAction =
  | "view" // consulter dossiers, bulletins et états
  | "edit" // dossiers salariés, présences, variables, calcul
  | "settings" // rubriques, paramètres légaux, fiche employeur
  | "controlRh" // contrôle RH → vérification DAF
  | "verifyDaf" // vérification DAF → validée
  | "close" // clôture et archivage
  | "transfer" // ordres de virement
  | "reopen"; // réouverture d'une période validée ou clôturée

const RIGHTS: Record<PayrollAction, PayrollRole[]> = {
  view: ["GESTIONNAIRE", "ADMIN_FONCTIONNEL", "DAF", "DG", "LECTURE"],
  edit: ["GESTIONNAIRE", "ADMIN_FONCTIONNEL"],
  settings: ["ADMIN_FONCTIONNEL"],
  controlRh: ["GESTIONNAIRE", "ADMIN_FONCTIONNEL"],
  verifyDaf: ["DAF"],
  close: ["GESTIONNAIRE", "ADMIN_FONCTIONNEL", "DAF"],
  transfer: ["GESTIONNAIRE", "ADMIN_FONCTIONNEL", "DAF", "DG"],
  reopen: ["ADMIN_FONCTIONNEL", "DG"],
};

export function can(access: PayrollAccessMap, structure: Structure | string, action: PayrollAction): boolean {
  const role = access[structure as Structure];
  return !!role && RIGHTS[action].includes(role);
}

/** Au moins une structure où l'action est permise. */
export function canAny(access: PayrollAccessMap, action: PayrollAction): boolean {
  return Object.values(access).some((role) => !!role && RIGHTS[action].includes(role));
}

/** Structures où l'action est permise. */
export function structuresWith(access: PayrollAccessMap, action: PayrollAction): Structure[] {
  return (Object.keys(access) as Structure[]).filter((s) => can(access, s, action));
}
