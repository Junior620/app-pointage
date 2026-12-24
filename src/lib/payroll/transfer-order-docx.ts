import { AlignmentType, BorderStyle, Paragraph, PatchType, Table, TableCell, TableLayoutType, TableRow, TextRun, UnderlineType, VerticalAlign, WidthType, patchDetector, patchDocument, type IRunOptions } from "docx";
import { fmtMoney } from "./labels";
import { formatAccount, introText, letterDate, numberInWords, ofMonth, type TransferGroup, type TransferSettings } from "./transfer-order";

/** Repère à placer dans le corps du papier à en-tête : l'ordre de virement le remplace. */
const MARKER = "ordre";

export async function hasOrderMarker(data: Buffer): Promise<boolean> {
  return (await patchDetector({ data })).includes(MARKER);
}

export type TransferLetter = { reference: string; group: TransferGroup };
export type TransferDocument = { month: string; date: string; city: string | null; account: string; settings: TransferSettings; letters: TransferLetter[] };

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

function letter(d: TransferDocument, { reference, group }: TransferLetter, first: boolean): (Paragraph | Table)[] {
  const { settings: s } = d;
  const when = letterDate(d.date);
  const p = (children: TextRun[], after = 160, o: object = {}) => new Paragraph({ spacing: { after }, children, ...o });
  const to = { indent: { left: 4100 } };
  const words = numberInWords(group.total);
  const signatories = s.signatories.filter((x) => x.name);
  const half = Math.floor(WIDTH / Math.max(signatories.length, 2));
  return [
    p([run(`${d.city ? `${d.city}, le` : "Le"} ${when.day}`), ...(when.suffix ? [run(when.suffix, { superScript: true })] : []), run(` ${when.rest}`)], 280, { alignment: AlignmentType.RIGHT, pageBreakBefore: !first }),
    p([run(s.bankAddressee, { bold: true })], 0, to),
    ...(s.bankAddress ? [p([run(s.bankAddress, { bold: true })], 100, to)] : []),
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
    p([run("Soit un total de "), run(`F CFA ${words[0].toUpperCase()}${words.slice(1)} (${`${fmtMoney(group.total)} francs`.replace(/\s/g, "\u00a0")}).`, { bold: true })], 80, { spacing: { before: 200, after: 80 }, keepNext: true, keepLines: true }),
    p([run("Comptant sur votre diligence habituelle,")], 120, { keepNext: true }),
    p([run("Veuillez agréer, "), run(s.greeting, { bold: true }), run(", nos salutations les plus distinguées.")], 360, { keepNext: true }),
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

/** Un ou plusieurs ordres (un par page) sur le papier à en-tête de la société. */
export async function transferOrderDocx(letterhead: Buffer, d: TransferDocument): Promise<Buffer> {
  const children = d.letters.flatMap((l, i) => letter(d, l, i === 0));
  // Word exige un paragraphe après un tableau en fin de document.
  children.push(new Paragraph({ spacing: { line: 20 }, children: [] }));
  return patchDocument({ outputType: "nodebuffer", data: letterhead, patches: { [MARKER]: { type: PatchType.DOCUMENT, children } }, keepOriginalStyles: false });
}
