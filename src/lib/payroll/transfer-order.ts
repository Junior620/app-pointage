/** Ordre de virement des salaires : textes et regroupements (fonctions pures, sans accès à la base). */

/**
 * Forme de la lettre : LETTRE (modèle AFREXIA : un ordre par banque, deux signataires) ou
 * LISTE (modèle SCPB : tableau numéroté, agence sous la banque, un seul ordre).
 */
export type TransferLayout = "LETTRE" | "LISTE";
export const TRANSFER_LAYOUTS: Record<TransferLayout, string> = { LETTRE: "Lettre par banque (modèle AFREXIA)", LISTE: "Liste numérotée (modèle SCPB)" };

/** Réglages d'une société, saisis dans Paie › Paramètres. */
export type TransferSettings = {
  /** Absent : forme habituelle de la société (layoutOf). */
  layout?: TransferLayout;
  /** « A MONSIEUR LE DIRECTEUR GENERAL DE … », une ou plusieurs lignes. */
  bankAddressee: string;
  bankAddress: string;
  attention: string;
  /** « Monsieur le Chef d'Agence » */
  greeting: string;
  /** Début de la référence : « DG/XX » donne DG/XX/001/2026. */
  refPrefix: string;
  signatories: { name: string; title: string }[];
};

export const EMPTY_TRANSFER_SETTINGS: TransferSettings = { bankAddressee: "", bankAddress: "", attention: "", greeting: "", refPrefix: "", signatories: [] };

export const layoutOf = (s: Pick<TransferSettings, "layout"> | null | undefined, structure: string): TransferLayout => s?.layout ?? (structure === "SCPB" ? "LISTE" : "LETTRE");

export type TransferLine = { employeeId: string; name: string; bankName: string; account: string; net: number };
/** `bank` : banque commune à toutes les lignes, null si l'ordre mélange plusieurs banques. */
export type TransferGroup = { bank: string | null; lines: TransferLine[]; total: number };

const UNITS = ["zéro", "un", "deux", "trois", "quatre", "cinq", "six", "sept", "huit", "neuf", "dix", "onze", "douze", "treize", "quatorze", "quinze", "seize", "dix-sept", "dix-huit", "dix-neuf"];
const TENS = ["", "", "vingt", "trente", "quarante", "cinquante", "soixante"];

function below100(n: number, final: boolean): string {
  if (n < 20) return UNITS[n];
  if (n >= 80) return n === 80 ? `quatre-vingt${final ? "s" : ""}` : `quatre-vingt-${UNITS[n - 80]}`;
  const ten = n >= 60 ? 6 : Math.floor(n / 10);
  const rest = n - ten * 10;
  if (rest === 0) return TENS[ten];
  return rest === 1 || rest === 11 ? `${TENS[ten]} et ${UNITS[rest]}` : `${TENS[ten]}-${UNITS[rest]}`;
}

function below1000(n: number, final: boolean): string {
  const h = Math.floor(n / 100);
  const rest = n % 100;
  if (h === 0) return below100(rest, final);
  const hundred = h === 1 ? "cent" : `${UNITS[h]} cent${rest === 0 && final ? "s" : ""}`;
  return rest === 0 ? hundred : `${hundred} ${below100(rest, final)}`;
}

/** Nombre entier en toutes lettres (« cent » et « vingt » prennent un s seulement en fin de nombre ou devant million). */
export function numberInWords(n: number): string {
  if (!Number.isInteger(n) || n < 0 || n >= 1e12) throw new RangeError(`Montant hors limites : ${n}`);
  if (n === 0) return UNITS[0];
  const parts: string[] = [];
  const billions = Math.floor(n / 1e9);
  const millions = Math.floor(n / 1e6) % 1000;
  const thousands = Math.floor(n / 1000) % 1000;
  const rest = n % 1000;
  if (billions) parts.push(`${below1000(billions, true)} milliard${billions > 1 ? "s" : ""}`);
  if (millions) parts.push(`${below1000(millions, true)} million${millions > 1 ? "s" : ""}`);
  if (thousands) parts.push(thousands === 1 ? "mille" : `${below1000(thousands, false)} mille`);
  if (rest) parts.push(below1000(rest, true));
  return parts.join(" ");
}

const MONTHS = ["Janvier", "Février", "Mars", "Avril", "Mai", "Juin", "Juillet", "Août", "Septembre", "Octobre", "Novembre", "Décembre"];

/** « 2026-08 » → « d'Août 2026 ». */
export function ofMonth(month: string): string {
  const [y, m] = month.split("-").map(Number);
  const name = MONTHS[m - 1];
  return `${/^[AO]/.test(name) ? "d'" : "de "}${name} ${y}`;
}

/** « 2026-09-01 » → { day: "01", suffix: "er", rest: "Septembre 2026" }. */
export function letterDate(date: string): { day: string; suffix: string; rest: string } {
  const [y, m, d] = date.split("-");
  return { day: d, suffix: d === "01" ? "er" : "", rest: `${MONTHS[Number(m) - 1]} ${y}` };
}

export const reference = (prefix: string, n: number, year: number) => [prefix.replace(/\/+$/, ""), String(n).padStart(3, "0"), year].filter(Boolean).join("/");

const compact = (account: string) => account.replace(/[\s.-]/g, "").toUpperCase();

/** IBAN regroupé par 4 ; tout autre numéro est laissé tel que saisi. */
export function formatAccount(account: string): string {
  const c = compact(account);
  return /^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(c) ? c.replace(/(.{4})(?=.)/g, "$1 ") : account.trim();
}

/** IBAN camerounais découpé comme un RIB : CM21 banque agence compte clé. */
export function formatRib(account: string): string {
  const m = /^(CM\d{2})(\d{5})(\d{5})(\d{11})(\d{2})$/.exec(compact(account));
  return m ? m.slice(1).join(" ") : formatAccount(account);
}

/** IBAN mal formé ou clé de contrôle fausse ; les numéros qui ne sont pas des IBAN ne sont pas contrôlés. */
export function suspiciousIban(account: string): boolean {
  const c = compact(account);
  if (!/^[A-Z]{2}\d{2}/.test(c)) return false;
  if (!/^[A-Z0-9]+$/.test(c) || (c.startsWith("CM") && c.length !== 27)) return true;
  let r = 0;
  for (const ch of c.slice(4) + c.slice(0, 4)) for (const d of String(parseInt(ch, 36))) r = (r * 10 + Number(d)) % 97;
  return r !== 1;
}

/** Banque sans l'agence : « Banque X-Akwa » et « Banque X, Bonanjo » → « Banque X ». */
export const bankOf = (bankName: string) => bankName.split(/\s*[-–—,(]\s*(?!bank)/i)[0].trim();
/** Agence : ce qui suit la banque (« Banque X-Akwa » → « Akwa »). */
export const branchOf = (bankName: string) => bankName.trim().slice(bankOf(bankName).length).replace(/^[\s\-–—,(]+|\)\s*$/g, "").trim();
const bankKey = (bankName: string) => bankOf(bankName).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");

export function groupLines(lines: TransferLine[], perBank: boolean): TransferGroup[] {
  const byKey = new Map<string, TransferLine[]>();
  for (const l of lines) byKey.set(bankKey(l.bankName), [...(byKey.get(bankKey(l.bankName)) ?? []), l]);
  const sets = perBank || byKey.size <= 1 ? [...byKey.values()] : [lines];
  return sets.map((set) => ({
    bank: perBank || byKey.size <= 1 ? bankOf(set[0].bankName) : null,
    lines: set,
    total: set.reduce((a, l) => a + l.net, 0),
  }));
}

/** Phrase d'introduction, au singulier pour un seul salarié. */
export function introText(account: string, group: TransferGroup): string {
  const one = group.lines.length === 1;
  const at = group.bank && (/^(soci[ée]t[ée]|banque|caisse|commercial)/i.test(group.bank) ? `à la ${group.bank}` : `à ${group.bank}`);
  const salaries = one ? "le salaire suivant" : "les salaires suivants";
  const accounts = one ? "dont le compte" : "dont les comptes";
  const where = at ? `${one ? "est domicilié" : "sont domiciliés"} ${at}` : "figurent ci-dessous";
  return `Par le débit de notre compte N° ${account} ouvert dans vos livres, nous vous prions de virer ${salaries} du personnel ${accounts} ${where} :`;
}
