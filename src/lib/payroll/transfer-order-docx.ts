import { AlignmentType, BorderStyle, Paragraph, PatchType, Table, TableCell, TableLayoutType, TableRow, TextRun, UnderlineType, VerticalAlign, WidthType, patchDetector, patchDocument, type IRunOptions } from "docx";
import { fmtMoney } from "./labels";
import { bankOf, branchOf, formatAccount, formatRib, introText, letterDate, numberInWords, ofMonth, type TransferGroup, type TransferLayout, type TransferSettings } from "./transfer-order";

/** Repère à placer dans le corps du papier à en-tête : l'ordre de virement le remplace. */
const MARKER = "ordre";

export async function hasOrderMarker(data: Buffer): Promise<boolean> {
  return (await patchDetector({ data })).includes(MARKER);
}

export type TransferLetter = { reference: string; group: TransferGroup };
export type TransferDocument = { layout: TransferLayout; month: string; date: string; city: string | null; account: string; settings: TransferSettings; letters: TransferLetter[] };

const run = (text: string, o: Partial<IRunOptions> = {}) => new TextRun({ text, font: "Times New Roman", size: 24, color: "000000", ...o });
const underline = { type: UnderlineType.SINGLE };
const none = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" } as const;
const single = { style: BorderStyle.SINGLE, size: 6, color: "000000" } as const;
/** Colonnes du modèle : nom, compte, banque, net (twips). */
const COLS = [2900, 2750, 2350, 1400];
const WIDTH = COLS.reduce((a, b) => a + b, 0);

function cell(text: string, i: number, o: { bold?: boolean; center?: boolean } = {}) {
  return new TableCell({
    width: { size: COLS[i], type: WidthType.DXA },
    verticalAlign: VerticalAlign.CENTER,
    margins: { top: 30, bottom: 30, left: 90, right: 90 },
    children: [new Paragraph({ alignment: o.center ? AlignmentType.CENTER : AlignmentType.LEFT, children: [run(text, { bold: o.bold })] })],
  });
}

/** Signataires côte à côte, avec la place de signer dessous. */
function signatures(all: TransferSettings["signatories"], width: number): Table[] {
  const signatories = all.filter((x) => x.name);
  if (signatories.length === 0) return [];
  const half = Math.floor(width / Math.max(signatories.length, 2));
  return [
    new Table({
      width: { size: half * Math.max(signatories.length, 2), type: WidthType.DXA },
      columnWidths: Array.from({ length: Math.max(signatories.length, 2) }, () => half),
      layout: TableLayoutType.FIXED,
      borders: { top: none, bottom: none, left: none, right: none, insideHorizontal: none, insideVertical: none },
      rows: [
        new TableRow({
          cantSplit: true,
          children: Array.from({ length: Math.max(signatories.length, 2) }, (_, i) => signatories[i]).map(
            (x) =>
              new TableCell({
                width: { size: half, type: WidthType.DXA },
                children: x
                  ? [
                      new Paragraph({ alignment: AlignmentType.CENTER, children: [run(x.name, { bold: true })] }),
                      new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 1100 }, children: [run(x.title, { bold: true, underline })] }),
                    ]
                  : [new Paragraph("")],
              })
          ),
        }),
      ],
    }),
  ];
}

const linesOf = (text: string) => text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
const capital = (text: string) => text[0].toUpperCase() + text.slice(1);
/** Montant insécable : jamais coupé en fin de ligne. */
const solid = (text: string) => text.replace(/\s/g, "\u00a0");

function letter(d: TransferDocument, { reference, group }: TransferLetter, first: boolean): (Paragraph | Table)[] {
  const { settings: s } = d;
  const when = letterDate(d.date);
  const p = (children: TextRun[], after = 160, o: object = {}) => new Paragraph({ spacing: { after }, children, ...o });
  const to = { indent: { left: 4100 } };
  const words = numberInWords(group.total);
  return [
    p([run(`${d.city ? `${d.city}, le` : "Le"} ${when.day}`), ...(when.suffix ? [run(when.suffix, { superScript: true })] : []), run(` ${when.rest}`)], 280, { alignment: AlignmentType.RIGHT, pageBreakBefore: !first }),
    ...[...linesOf(s.bankAddressee), ...linesOf(s.bankAddress)].map((l, i, all) => p([run(l, { bold: true })], i === all.length - 1 ? 100 : 0, to)),
    ...(s.attention ? [p([run("Attn :", { bold: true, italics: true, underline, size: 22 }), run(` ${s.attention}`, { bold: true, italics: true, size: 22 })], 0, to)] : []),
    p([run("N/Ref : ", { bold: true }), run(reference, { italics: true })], 40, { spacing: { before: 240, after: 40 } }),
    p([run("Objet :", { bold: true, underline }), run(` Ordre de virement des salaires ${ofMonth(d.month)}`, { bold: true, italics: true })], 240),
    p([run(`${s.greeting},`, { bold: true })], 200),
    p([run(introText(d.account, group))], 200, { alignment: AlignmentType.JUSTIFIED }),
    new Table({
      width: { size: WIDTH, type: WidthType.DXA },
      columnWidths: COLS,
      layout: TableLayoutType.FIXED,
      borders: { top: single, bottom: single, left: single, right: single, insideHorizontal: single, insideVertical: single },
      rows: [
        new TableRow({ tableHeader: true, cantSplit: true, children: ["Nom(s) & Prénom(s)", "Numéro compte bancaire (IBAN)", "Banque", "Net à payer"].map((t, i) => cell(t, i, { bold: true, center: true })) }),
        ...group.lines.map((l) => new TableRow({ cantSplit: true, children: [cell(l.name.toUpperCase(), 0), cell(formatAccount(l.account), 1), cell(l.bankName, 2), cell(fmtMoney(l.net), 3, { center: true })] })),
      ],
    }),
    // keepNext : le total, la formule de politesse et les signatures restent sur la même page.
    p([run("Soit un total de "), run(`F CFA ${capital(words)} (${solid(`${fmtMoney(group.total)} francs`)}).`, { bold: true })], 80, { spacing: { before: 200, after: 80 }, keepNext: true, keepLines: true }),
    p([run("Comptant sur votre diligence habituelle,")], 120, { keepNext: true }),
    p([run("Veuillez agréer, "), run(s.greeting, { bold: true }), run(", nos salutations les plus distinguées.")], 360, { keepNext: true }),
    ...signatures(s.signatories, WIDTH),
  ];
}

/** Colonnes du modèle en liste : n°, nom, compte, banque et agence, net (twips). */
const LIST_COLS = [480, 2700, 3350, 2480, 1200];
const LIST_WIDTH = LIST_COLS.reduce((a, b) => a + b, 0);

/** Forme LISTE (modèle SCPB). */
function listLetter(d: TransferDocument, { reference, group }: TransferLetter, first: boolean): (Paragraph | Table)[] {
  const { settings: s } = d;
  const [y, m, day] = d.date.split("-").map(Number);
  const month = letterDate(d.date).rest.split(" ")[0].toLowerCase();
  const p = (children: TextRun[], o: object = {}) => new Paragraph({ children, ...o });
  const to = { alignment: AlignmentType.CENTER, indent: { left: 4700 } };
  const text = { indent: { left: 567, right: 567 }, spacing: { line: 340, after: 80 }, alignment: AlignmentType.JUSTIFIED };
  const sans = (t: string, o: Partial<IRunOptions> = {}) => run(t, { font: "Calibri", size: 21, ...o });
  const c = (i: number, content: TextRun[][], center: boolean) =>
    new TableCell({
      width: { size: LIST_COLS[i], type: WidthType.DXA },
      verticalAlign: VerticalAlign.CENTER,
      margins: { top: 25, bottom: 25, left: 70, right: 70 },
      children: content.map((children) => new Paragraph({ alignment: center ? AlignmentType.CENTER : AlignmentType.LEFT, children })),
    });
  return [
    p([run(`${d.city ? `${d.city} le` : "Le"} ${day}`), ...(day === 1 ? [run("er", { superScript: true })] : []), run(` ${month} ${y}`)], { alignment: AlignmentType.RIGHT, spacing: { after: 160 }, pageBreakBefore: !first }),
    ...linesOf(s.bankAddressee).map((l, i) => {
      // « DE BANQUE X » : seul le nom de la banque est souligné.
      const [, of = "", bank = l] = /^(DE\s+)(.+)$/i.exec(l) ?? [];
      return i === 0 ? p([run(l, { size: 26, bold: true })], to) : p([run(of, { bold: true }), run(bank, { bold: true, underline })], to);
    }),
    ...linesOf(s.bankAddress).map((l) => p([run(l, { size: 22, underline })], to)),
    ...(s.attention ? [p([run(`Attn : ${s.attention}`, { size: 22, italics: true, underline })], to)] : []),
    p([sans("N/ref : ", { bold: true, size: 22 }), sans(reference, { italics: true, size: 22 })], { spacing: { before: 120, after: 60 } }),
    p([run(`Objet : Ordre de virement salaires ${ofMonth(d.month).replace(/[A-ZÀ-Ý]/, (x) => x.toLowerCase())}`, { bold: true })], { spacing: { after: 200 } }),
    p([run(`${s.greeting},`)], text),
    p([run("Par le débit de notre compte "), run(solid(`N° ${d.account}`), { bold: true }), run(" ouvert dans vos livres, nous vous prions d'effectuer les virements des salaires au personnel mentionné ci-dessous :")], { ...text, spacing: { line: 340, after: 160 } }),
    new Table({
      width: { size: LIST_WIDTH, type: WidthType.DXA },
      columnWidths: LIST_COLS,
      layout: TableLayoutType.FIXED,
      borders: { top: single, bottom: single, left: single, right: single, insideHorizontal: single, insideVertical: single },
      rows: [
        new TableRow({ tableHeader: true, cantSplit: true, children: ["", "Nom(s) & Prénom(s)", "Numéro compte bancaire (IBAN)", "BANQUE", "Net à payer"].map((t, i) => c(i, [[sans(t, { bold: true })]], i > 1)) }),
        ...group.lines.map((l, i) => {
          const branch = branchOf(l.bankName);
          return new TableRow({
            cantSplit: true,
            children: [
              c(0, [[sans(String(i + 1).padStart(2, "0"))]], true),
              c(1, [[sans(l.name.toUpperCase())]], false),
              c(2, [[sans(solid(formatRib(l.account)), { size: 20 })]], true),
              c(3, [[sans(bankOf(l.bankName).toUpperCase())], ...(branch ? [[sans(branch)]] : [])], true),
              c(4, [[sans(solid(fmtMoney(l.net)))]], true),
            ],
          });
        }),
      ],
    }),
    p([run("Soit un total de "), run(`${solid(fmtMoney(group.total))} (${capital(numberInWords(group.total))}) FCFA.`, { bold: true })], { ...text, spacing: { line: 340, before: 200, after: 80 }, keepNext: true, keepLines: true }),
    p([run("Comptant sur votre diligence habituelle, veuillez agréer "), run(s.greeting, { bold: true }), run(", nos salutations distinguées.")], { ...text, spacing: { line: 340, after: 240 }, keepNext: s.signatories.some((x) => x.name), keepLines: true }),
    ...signatures(s.signatories, LIST_WIDTH),
  ];
}

/** Un ou plusieurs ordres (un par page) sur le papier à en-tête de la société. */
export async function transferOrderDocx(letterhead: Buffer, d: TransferDocument): Promise<Buffer> {
  const children = d.letters.flatMap((l, i) => (d.layout === "LISTE" ? listLetter : letter)(d, l, i === 0));
  // Word exige un paragraphe après un tableau en fin de document.
  children.push(new Paragraph({ spacing: { line: 20 }, children: [] }));
  return patchDocument({ outputType: "nodebuffer", data: letterhead, patches: { [MARKER]: { type: PatchType.DOCUMENT, children } }, keepOriginalStyles: false });
}
