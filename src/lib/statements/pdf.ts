import { baseUnits, formatAssetUnits, type StatementAsset } from "./csv";

export type Font = "/F1" | "/F2" | "/F3" | "/F4" | "/F5";

export interface StatementPaymentRow {
  /** ISO timestamp of the settled sale. */
  date: string;
  /** Product title and buyer label. */
  from: string;
  /** Asset minor units string (8 decimals for CKB, 6 decimals for RUSD). */
  amount: string;
  asset: StatementAsset;
  /** Direct Nervos Explorer URL for on-chain verification. */
  explorerUrl?: string;
}

export interface StatementCashoutRow {
  date: string;
  /** Destination address, abbreviated for the sheet. */
  to: string;
  /** Asset minor units string (8 decimals for CKB, 6 decimals for RUSD). */
  amount: string;
  asset: StatementAsset;
  /** Direct Nervos Explorer URL for on-chain verification. */
  explorerUrl?: string;
}

export interface StatementDocument {
  businessName: string;
  from: string;
  to: string;
  generatedAt: string;
  /** Fingerprint of the statement data; the envelope hashes the final PDF bytes. */
  fingerprint: string;
  payments: readonly StatementPaymentRow[];
  cashouts: readonly StatementCashoutRow[];
}

// Cartly Amazon Orange (#e47911) and warm light tint
const ACCENT = "0.894 0.475 0.067";
const ACCENT_TINT = "0.99 0.94 0.88";
const INK = "0.12 0.12 0.12";
const GRAY = "0.42 0.42 0.42";

const SPAGE_WIDTH = 595.28;
const SPAGE_HEIGHT = 841.89;
const SMARGIN = 45;
const SRIGHT = SPAGE_WIDTH - SMARGIN;
const SWIDTH = SRIGHT - SMARGIN;
const SFOOTER_Y = 34;
const SROW_H = 18;
const STABLE_HEADER_H = 22;

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

// Adobe standard-font widths (per 1000 em) for printable ASCII 0x20..0x7E.
const HELVETICA = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278,
  278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584,
  584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556,
  833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278,
  278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222,
  500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500,
  500, 334, 260, 334, 584,
];
const HELVETICA_BOLD = [
  278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278,
  278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584,
  584, 611, 975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611,
  833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333,
  278, 333, 584, 556, 333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278,
  556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556,
  500, 389, 280, 389, 584,
];
const TIMES_BOLD = [
  250, 333, 555, 500, 500, 1000, 833, 278, 333, 333, 500, 570, 250, 333, 250,
  278, 500, 500, 500, 500, 500, 500, 500, 500, 500, 500, 333, 333, 570, 570,
  570, 500, 930, 722, 667, 722, 722, 667, 611, 778, 778, 389, 500, 778, 667,
  944, 722, 778, 611, 778, 722, 556, 667, 722, 722, 1000, 722, 722, 667, 333,
  278, 333, 581, 500, 333, 500, 556, 444, 556, 444, 333, 500, 556, 278, 333,
  556, 278, 833, 556, 500, 556, 556, 444, 389, 333, 556, 500, 722, 500, 500,
  444, 394, 220, 394, 520,
];

interface PdfLinkAnnotation {
  pageIndex: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  uri: string;
}

interface StatementBuilder {
  pages: string[];
  annots: PdfLinkAnnotation[];
  content: string;
  y: number;
  page: number;
}

function escapePdfText(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u2012-\u2015\u2212]/g, "-")
    .replace(/\u2026/g, "...")
    .replace(/[^\x20-\x7e]/g, "?")
    .replace(/\\/g, "\\\\")
    .replace(/\(/g, "\\(")
    .replace(/\)/g, "\\)");
}

function glyphWidth(font: Font, char: string): number {
  const code = char.charCodeAt(0);
  if (font === "/F5") return 600;
  if (code < 0x20 || code > 0x7e) return font === "/F3" ? 500 : 556;
  const table =
    font === "/F2"
      ? HELVETICA_BOLD
      : font === "/F3"
        ? TIMES_BOLD
        : HELVETICA;
  return table[code - 0x20] ?? (font === "/F3" ? 500 : 556);
}

export function measureTextWidth(font: Font, value: string, size: number): number {
  let units = 0;
  for (const char of value) units += glyphWidth(font, char);
  return (units / 1000) * size;
}

function fitText(value: string, maxWidth: number, size: number, font: Font): string {
  if (measureTextWidth(font, value, size) <= maxWidth) return value;
  let lo = 0;
  let hi = value.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (measureTextWidth(font, `${value.slice(0, mid)}...`, size) <= maxWidth) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  return `${value.slice(0, lo)}...`;
}

function text(
  builder: StatementBuilder,
  x: number,
  y: number,
  size: number,
  font: Font,
  color: string,
  value: string,
  align: "left" | "right" = "left",
): void {
  const escaped = escapePdfText(value);
  const startX = align === "right" ? x - measureTextWidth(font, value, size) : x;
  builder.content += `BT\n${font} ${size} Tf\n${color} rg\n1 0 0 1 ${startX.toFixed(2)} ${y.toFixed(2)} Tm\n(${escaped}) Tj\nET\n`;
}

function line(
  builder: StatementBuilder,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  width: number,
  color: string,
): void {
  builder.content += `${color} RG\n${width} w\n${x1.toFixed(2)} ${y1.toFixed(2)} m ${x2.toFixed(2)} ${y2.toFixed(2)} l S\n`;
}

function fillRect(
  builder: StatementBuilder,
  x: number,
  y: number,
  w: number,
  h: number,
  color: string,
): void {
  builder.content += `${color} rg\n${x.toFixed(2)} ${y.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re f\n`;
}

function drawCorners(builder: StatementBuilder): void {
  builder.content += `${ACCENT} rg\n0 ${(SPAGE_HEIGHT - 95).toFixed(2)} m 0 ${SPAGE_HEIGHT.toFixed(2)} l 128 ${SPAGE_HEIGHT.toFixed(2)} l f\n`;
  builder.content += `${ACCENT_TINT} rg\n0 ${(SPAGE_HEIGHT - 145).toFixed(2)} m 0 ${SPAGE_HEIGHT.toFixed(2)} l 74 ${SPAGE_HEIGHT.toFixed(2)} l f\n`;
  builder.content += `${ACCENT} rg\n${SPAGE_WIDTH.toFixed(2)} 0 m ${SPAGE_WIDTH.toFixed(2)} 96 l ${(SPAGE_WIDTH - 122).toFixed(2)} 0 l f\n`;
  builder.content += `${ACCENT_TINT} rg\n${SPAGE_WIDTH.toFixed(2)} 0 m ${SPAGE_WIDTH.toFixed(2)} 142 l ${(SPAGE_WIDTH - 72).toFixed(2)} 0 l f\n`;
}

function sBeginPage(
  builder: StatementBuilder,
  continuation: string | null,
  topInset = 0,
): void {
  if (builder.content !== "") builder.pages.push(builder.content);
  builder.page += 1;
  builder.content = "";
  builder.y = SPAGE_HEIGHT - SMARGIN - topInset;
  drawCorners(builder);
  if (continuation !== null) {
    text(builder, 150, builder.y, 10, "/F2", GRAY, continuation);
    builder.y -= 22;
  }
}

function formatDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return iso;
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return iso;
  return `${MONTHS[month - 1]} ${day}, ${m[1]}`;
}

function formatDateTime(iso: string): string {
  const date = formatDate(iso);
  const time = /T(\d{2}):(\d{2})/.exec(iso);
  return time ? `${date} ${time[1]}:${time[2]} UTC` : date;
}

function statementPeriod(from: string, to: string): string {
  const a = /^(\d{4})-(\d{2})-(\d{2})/.exec(from);
  const b = /^(\d{4})-(\d{2})-(\d{2})/.exec(to);
  if (!a || !b) return `${from} to ${to}`;
  if (a[1] === b[1]) {
    return `${MONTHS[Number(a[2]) - 1] ?? ""} ${Number(a[3])} to ${MONTHS[Number(b[2]) - 1] ?? ""} ${Number(b[3])}, ${a[1]}`;
  }
  return `${formatDate(from)} to ${formatDate(to)}`;
}

function sumByAsset(
  rows: readonly { amount: string; asset: StatementAsset }[],
): { ckb: bigint; susd: bigint; cusd: bigint; rusd: bigint } {
  let ckb = 0n;
  let susd = 0n;
  let cusd = 0n;
  let rusd = 0n;
  for (const row of rows) {
    if (row.asset === "CKB") ckb += baseUnits(row.amount);
    else if (row.asset === "SUSD") susd += baseUnits(row.amount);
    else if (row.asset === "CUSD") cusd += baseUnits(row.amount);
    else rusd += baseUnits(row.amount);
  }
  return { ckb, susd, cusd, rusd };
}

function formatAssetTotals(totals: {
  ckb: bigint;
  susd: bigint;
  cusd: bigint;
  rusd: bigint;
}): string {
  const parts: string[] = [];
  if (totals.susd > 0n) parts.push(formatAssetUnits(totals.susd, "SUSD"));
  if (totals.cusd > 0n) parts.push(formatAssetUnits(totals.cusd, "CUSD"));
  if (totals.rusd > 0n) parts.push(formatAssetUnits(totals.rusd, "RUSD"));
  if (totals.ckb > 0n) parts.push(formatAssetUnits(totals.ckb, "CKB"));
  return parts.length > 0 ? parts.join(" + ") : "0.00 CKB";
}

function drawStatementTableHeader(
  builder: StatementBuilder,
  kind: "sales" | "payouts",
): void {
  const top = builder.y;
  fillRect(builder, SMARGIN, top - STABLE_HEADER_H, SWIDTH, STABLE_HEADER_H, ACCENT);
  const title = kind === "sales" ? "SALES" : "PAYOUTS";
  text(
    builder,
    SMARGIN + SWIDTH / 2 - measureTextWidth("/F2", title, 11) / 2,
    top - 15,
    11,
    "/F2",
    "1 1 1",
    title,
  );
  builder.y = top - STABLE_HEADER_H;
  const columns: Array<[string, number]> =
    kind === "sales"
      ? [
          ["NO", SMARGIN + 8],
          ["DATE (UTC)", SMARGIN + 36],
          ["ITEM / BUYER", SMARGIN + 116],
          ["EXPLORER", SRIGHT - 132],
          ["AMOUNT", SRIGHT - 8],
        ]
      : [
          ["NO", SMARGIN + 8],
          ["DATE (UTC)", SMARGIN + 36],
          ["TO", SMARGIN + 116],
          ["EXPLORER", SRIGHT - 132],
          ["AMOUNT", SRIGHT - 8],
        ];
  for (const [label, x] of columns) {
    text(
      builder,
      x,
      builder.y - 14,
      7,
      "/F2",
      GRAY,
      label,
      label === "AMOUNT" ? "right" : "left",
    );
  }
  builder.y -= STABLE_HEADER_H;
  line(builder, SMARGIN, builder.y, SRIGHT, builder.y, 0.6, "0.82 0.82 0.82");
}

function ensureStatementSpace(builder: StatementBuilder, needed: number): boolean {
  if (builder.y - needed >= SMARGIN + 64) return false;
  sBeginPage(builder, null, 40);
  return true;
}

function drawStatementTable(
  builder: StatementBuilder,
  kind: "sales" | "payouts",
  rows: readonly {
    date: string;
    from?: string;
    to?: string;
    amount: string;
    asset: StatementAsset;
    explorerUrl?: string;
  }[],
  totalLabel: string,
  emptyText: string,
): void {
  ensureStatementSpace(builder, 80);
  drawStatementTableHeader(builder, kind);
  if (rows.length === 0) {
    if (ensureStatementSpace(builder, SROW_H + 18)) {
      drawStatementTableHeader(builder, kind);
    }
    text(builder, SMARGIN + 8, builder.y - 13, 9, "/F1", GRAY, emptyText);
    builder.y -= SROW_H;
    line(builder, SMARGIN, builder.y, SRIGHT, builder.y, 0.35, "0.82 0.82 0.82");
  }
  for (const [index, row] of rows.entries()) {
    if (ensureStatementSpace(builder, SROW_H + 12)) {
      drawStatementTableHeader(builder, kind);
    }
    const y = builder.y - 13;
    const explorerX = SRIGHT - 132;
    text(builder, SMARGIN + 8, y, 8, "/F1", INK, String(index + 1));
    text(builder, SMARGIN + 36, y, 8, "/F1", INK, formatDate(row.date));
    text(
      builder,
      SMARGIN + 116,
      y,
      8,
      "/F1",
      INK,
      fitText(row.from ?? row.to ?? "", explorerX - (SMARGIN + 116) - 10, 8, "/F1"),
    );
    if (row.explorerUrl) {
      const label = "Explorer ->";
      text(builder, explorerX, y, 7.5, "/F2", ACCENT, label);
      builder.annots.push({
        pageIndex: builder.page - 1,
        x1: explorerX - 2,
        y1: y - 3,
        x2: explorerX + measureTextWidth("/F2", label, 7.5) + 4,
        y2: y + 9,
        uri: row.explorerUrl,
      });
    } else {
      text(builder, explorerX, y, 7.5, "/F1", GRAY, "-");
    }
    text(
      builder,
      SRIGHT - 8,
      y,
      8,
      "/F1",
      INK,
      formatAssetUnits(row.amount, row.asset),
      "right",
    );
    builder.y -= SROW_H;
    line(builder, SMARGIN, builder.y, SRIGHT, builder.y, 0.35, "0.88 0.88 0.88");
  }
  if (ensureStatementSpace(builder, 26)) drawStatementTableHeader(builder, kind);
  const y = builder.y - 13;
  text(builder, SMARGIN + 8, y, 9, "/F2", INK, totalLabel);
  text(
    builder,
    SRIGHT - 8,
    y,
    9,
    "/F2",
    ACCENT,
    formatAssetTotals(sumByAsset(rows)),
    "right",
  );
  builder.y -= 23;
  line(builder, SMARGIN, builder.y, SRIGHT, builder.y, 0.8, ACCENT);
  builder.y -= 18;
}

function drawStatementFooter(
  builder: StatementBuilder,
  page: number,
  total: number,
  brand = "Cartly",
): void {
  const baseline = SFOOTER_Y + 8;
  text(builder, SMARGIN, baseline, 7, "/F1", GRAY, `Powered by ${brand}`);
  text(builder, SRIGHT - 40, baseline, 8, "/F1", GRAY, `${page} / ${total}`, "right");
  line(builder, SMARGIN, SFOOTER_Y - 4, SRIGHT, SFOOTER_Y - 4, 0.35, "0.86 0.86 0.86");
}

export function renderStatementPdf(document: StatementDocument): Uint8Array {
  const builder: StatementBuilder = {
    pages: [],
    annots: [],
    content: "",
    y: SPAGE_HEIGHT - SMARGIN,
    page: 0,
  };
  sBeginPage(builder, null);

  const business = fitText(document.businessName, SWIDTH - 40, 18, "/F2");
  text(
    builder,
    SMARGIN + (SWIDTH - measureTextWidth("/F2", business, 18)) / 2,
    SPAGE_HEIGHT - 92,
    18,
    "/F2",
    INK,
    business,
  );

  const titleY = SPAGE_HEIGHT - 142;
  const first = "Settled";
  const second = "Sales";
  const gap = 10;
  const titleWidth =
    measureTextWidth("/F2", first, 34) + gap + measureTextWidth("/F2", second, 34);
  const titleX = SMARGIN + (SWIDTH - titleWidth) / 2;
  text(builder, titleX, titleY, 34, "/F2", INK, first);
  text(
    builder,
    titleX + measureTextWidth("/F2", first, 34) + gap,
    titleY,
    34,
    "/F2",
    ACCENT,
    second,
  );

  const period = `Statement, ${statementPeriod(document.from, document.to)}`;
  text(
    builder,
    SMARGIN + (SWIDTH - measureTextWidth("/F1", period, 10)) / 2,
    titleY - 38,
    10,
    "/F1",
    GRAY,
    period,
  );
  builder.y = titleY - 76;

  drawStatementTable(
    builder,
    "sales",
    document.payments,
    "Total received",
    "None in this period",
  );
  drawStatementTable(
    builder,
    "payouts",
    document.cashouts,
    "Total sent out",
    "None in this period",
  );

  ensureStatementSpace(builder, 32);
  const received = sumByAsset(document.payments);
  const sentOut = sumByAsset(document.cashouts);
  const left = {
    ckb: received.ckb > sentOut.ckb ? received.ckb - sentOut.ckb : 0n,
    susd: received.susd > sentOut.susd ? received.susd - sentOut.susd : 0n,
    cusd: received.cusd > sentOut.cusd ? received.cusd - sentOut.cusd : 0n,
    rusd: received.rusd > sentOut.rusd ? received.rusd - sentOut.rusd : 0n,
  };
  text(builder, SMARGIN, builder.y, 12, "/F2", INK, "Net settled balance:");
  text(builder, SRIGHT, builder.y, 12, "/F2", ACCENT, formatAssetTotals(left), "right");
  builder.y -= 46;

  ensureStatementSpace(builder, 66);
  text(builder, SMARGIN, builder.y, 7, "/F1", GRAY, `Fingerprint: ${document.fingerprint}`);
  builder.y -= 12;
  text(
    builder,
    SMARGIN,
    builder.y,
    7,
    "/F1",
    GRAY,
    `Generated ${formatDateTime(document.generatedAt)}`,
  );
  builder.y -= 12;
  text(
    builder,
    SMARGIN,
    builder.y,
    7,
    "/F1",
    GRAY,
    "Amounts are CKB / SUSD / CUSD / RUSD settled on Nervos Fiber Network.",
  );
  builder.y -= 12;
  text(
    builder,
    SMARGIN,
    builder.y,
    7,
    "/F1",
    GRAY,
    "Totals are rounded once from exact minor units.",
  );

  if (builder.content !== "") builder.pages.push(builder.content);
  const totalPages = builder.pages.length;
  builder.pages = builder.pages.map((page, index) => {
    const pb: StatementBuilder = {
      pages: [],
      annots: [],
      content: page,
      y: 0,
      page: index + 1,
    };
    drawStatementFooter(pb, index + 1, totalPages, "Cartly");
    return pb.content;
  });

  // Assemble deterministic PDF-1.4 binary with exact byte-offset xref table
  // Objects 1..6: Catalog, Pages, 4 Type1 fonts
  // Objects 7..(6 + 2*N): Page & Content stream pairs
  // Objects (7 + 2*N)..: Link annotations (/Subtype /Link /URI)
  const annotStartObj = 7 + builder.pages.length * 2;
  const pageAnnotRefs: string[][] = builder.pages.map(() => []);
  const annotObjects: string[] = [];

  builder.annots.forEach((annot, idx) => {
    const objNum = annotStartObj + idx;
    if (annot.pageIndex >= 0 && annot.pageIndex < pageAnnotRefs.length) {
      pageAnnotRefs[annot.pageIndex]!.push(`${objNum} 0 R`);
    }
    annotObjects.push(
      `<< /Type /Annot /Subtype /Link /Border [0 0 0] /Rect [${annot.x1.toFixed(2)} ${annot.y1.toFixed(2)} ${annot.x2.toFixed(2)} ${annot.y2.toFixed(2)}] /A << /Type /Action /S /URI /URI (${escapePdfText(annot.uri)}) >> >>`,
    );
  });

  const objects: string[] = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${builder.pages.map((_, i) => `${7 + i * 2} 0 R`).join(" ")}] /Count ${builder.pages.length} >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Times-Bold >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Oblique >>",
  ];
  builder.pages.forEach((content, index) => {
    const annotsList = pageAnnotRefs[index] ?? [];
    const annotsEntry =
      annotsList.length > 0 ? ` /Annots [${annotsList.join(" ")}]` : "";
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${SPAGE_WIDTH} ${SPAGE_HEIGHT}] /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R /F4 6 0 R >> >> /Contents ${8 + index * 2} 0 R${annotsEntry} >>`,
    );
    objects.push(
      `<< /Length ${Buffer.byteLength(content, "latin1")} >>\nstream\n${content}endstream`,
    );
  });
  for (const aObj of annotObjects) {
    objects.push(aObj);
  }

  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((object, index) => {
    offsets.push(Buffer.byteLength(pdf, "latin1"));
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xrefOffset = Buffer.byteLength(pdf, "latin1");
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) {
    pdf += `${String(offset).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return new Uint8Array(Buffer.from(pdf, "latin1"));
}
