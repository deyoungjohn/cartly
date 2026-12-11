export interface ReceiptPdfData {
  orderId: string;
  productTitle: string;
  merchantName: string;
  amountDisplay: string;
  asset: string;
  productType: string;
  status: string;
  fulfillment: string;
  explorerUrl: string;
  commitment?: string | null;
  settledAt: string;
}

/**
 * Strips non-WinAnsi characters and escapes PDF string literals so Type1 fonts
 * never emit UTF-8 mojibake (such as "â" for em-dashes).
 */
export function sanitizePdfText(input: string): string {
  return input
    .replace(/[\u2014\u2013]/g, "-")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2022|\u00B7/g, "-")
    .replace(/[^\x20-\x7E]/g, " ")
    .replace(/\\/g, "\\\\")
    .replace(/\(/g, "\\(")
    .replace(/\)/g, "\\)");
}

function estimateTextWidth(
  raw: string,
  fontSize: number,
  font: "F1" | "F2" | "F3" | "F4"
): number {
  const s = raw.replace(/[^\x20-\x7E]/g, " ");
  if (font === "F3") {
    return s.length * fontSize * 0.6;
  }
  const narrow = new Set("ilI1.,:;|!'`tfrj()[] ");
  const wide = new Set("WMQGOD@%&#m");
  let units = 0;
  for (const ch of s) {
    if (narrow.has(ch)) units += 0.31;
    else if (wide.has(ch)) units += 0.78;
    else if (ch >= "A" && ch <= "Z") units += 0.66;
    else units += 0.53;
  }
  const boldFactor = font === "F4" ? 0.94 : font === "F2" ? 1.05 : 1.0;
  return units * fontSize * boldFactor;
}

function wrapFixed(text: string, maxChars: number): string[] {
  const clean = text.trim();
  if (clean.length <= maxChars) return [clean];
  const out: string[] = [];
  for (let i = 0; i < clean.length; i += maxChars) {
    out.push(clean.slice(i, i + maxChars));
  }
  return out;
}

function truncate(text: string, maxChars: number): string {
  const clean = text.trim();
  if (clean.length <= maxChars) return clean;
  return `${clean.slice(0, maxChars - 3)}...`;
}

/**
 * Generates a single-page editorial Cartly Receipt PDF (US Letter, 612x792pt)
 * with subtle burnt-orange accents, absolute `Tm` positioning, and zero
 * external dependencies.
 */
export function buildReceiptPdfBytes(data: ReceiptPdfData): Uint8Array {
  const cmds: string[] = [];

  // Palette (subtle Cartly orange + warm editorial neutrals)
  const INK = "0.110 0.098 0.090"; // #1C1917
  const MUTED = "0.341 0.325 0.306"; // #57534E
  const LIGHT_MUTED = "0.520 0.495 0.470"; // #857E78
  const ORANGE = "0.761 0.349 0.039"; // #C2590A subtle burnt orange
  const ORANGE_RULE = "0.847 0.467 0.067"; // #D87711 warm amber-orange rule
  const RULE_GRAY = "0.880 0.858 0.835"; // #E0DBD5 hairline divider
  const TINT_BG = "0.992 0.973 0.953"; // #FDF8F3 subtle orange-cream box fill
  const TINT_BORDER = "0.937 0.855 0.776"; // #EFDAC6 subtle orange-cream border

  const LEFT = 54;
  const RIGHT = 558;

  const drawText = (
    text: string,
    x: number,
    y: number,
    size: number,
    font: "F1" | "F2" | "F3" | "F4",
    color = INK
  ) => {
    cmds.push(
      `BT ${color} rg /${font} ${size} Tf 1 0 0 1 ${x.toFixed(2)} ${y.toFixed(2)} Tm (${sanitizePdfText(text)}) Tj ET`
    );
  };

  const drawTextRight = (
    text: string,
    rightX: number,
    y: number,
    size: number,
    font: "F1" | "F2" | "F3" | "F4",
    color = INK
  ) => {
    const w = estimateTextWidth(text, size, font);
    drawText(text, Math.max(LEFT, rightX - w), y, size, font, color);
  };

  const drawTextCenter = (
    text: string,
    y: number,
    size: number,
    font: "F1" | "F2" | "F3" | "F4",
    color = LIGHT_MUTED
  ) => {
    const w = estimateTextWidth(text, size, font);
    drawText(text, (612 - w) / 2, y, size, font, color);
  };

  const drawLine = (
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    width: number,
    color: string
  ) => {
    cmds.push(
      `${color} RG ${width.toFixed(2)} w ${x1.toFixed(2)} ${y1.toFixed(2)} m ${x2.toFixed(2)} ${y2.toFixed(2)} l S`
    );
  };

  const drawRect = (
    x: number,
    y: number,
    w: number,
    h: number,
    fillColor: string,
    strokeColor: string
  ) => {
    cmds.push(
      `${fillColor} rg ${strokeColor} RG 0.75 w ${x.toFixed(2)} ${y.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re B`
    );
  };

  const amountText = `${data.amountDisplay} ${data.asset}`;
  const zeroFeeText = `0.00 ${data.asset}`;

  // ── 1. TOP HEADER BAND (FROM left, "Receipt" right) ──────────────────────
  drawText("FROM", LEFT, 734, 8.5, "F2", ORANGE);
  drawText(truncate(data.merchantName, 36), LEFT, 714, 15, "F4", INK);
  drawText("Cartly Merchant Store", LEFT, 697, 9.5, "F1", MUTED);
  drawText("Nervos Fiber Network", LEFT, 683, 9.5, "F1", MUTED);
  drawText("cartly.incepture.dev", LEFT, 669, 9.5, "F1", MUTED);

  drawTextRight("Receipt", RIGHT, 708, 34, "F4", INK);
  drawTextRight(truncate(data.orderId, 30), RIGHT, 688, 9.5, "F1", LIGHT_MUTED);

  // Double horizontal rule (subtle orange top + warm stone hairline bottom)
  drawLine(LEFT, 646, RIGHT, 646, 1.2, ORANGE_RULE);
  drawLine(LEFT, 642, RIGHT, 642, 0.5, RULE_GRAY);

  // ── 2. MIDDLE TWO-COLUMN METADATA BAND ───────────────────────────────────
  // Left column: Payment Rail summary
  drawText("PAYMENT RAIL", LEFT, 618, 8.5, "F2", ORANGE);
  drawText("Nervos Fiber Network", LEFT, 600, 12.5, "F4", INK);
  drawText("Non-custodial HTLC settlement", LEFT, 584, 9.5, "F1", MUTED);
  drawText(`Settlement Asset: ${data.asset}`, LEFT, 570, 9.5, "F1", MUTED);
  drawText("Public Verifiable Receipt", LEFT, 556, 9.5, "F1", MUTED);

  // Right column: Receipt Details key/value pairs
  drawTextRight("RECEIPT DETAILS", RIGHT, 618, 8.5, "F2", ORANGE);
  const detailRows: Array<[string, string]> = [
    ["ORDER ID", truncate(data.orderId, 28)],
    ["PRODUCT TYPE", data.productType],
    ["STATUS", data.status],
    ["FULFILLMENT", truncate(data.fulfillment, 26)],
    ["SETTLED AT", truncate(data.settledAt, 28)],
  ];
  let detailY = 599;
  for (const [k, v] of detailRows) {
    drawText(k, 338, detailY, 8, "F2", LIGHT_MUTED);
    drawTextRight(v, RIGHT, detailY, 9.5, "F1", INK);
    detailY -= 15.5;
  }

  // ── 3. LINE-ITEMS TABLE ──────────────────────────────────────────────────
  const tableHeaderY = 492;
  drawText("DESCRIPTION", LEFT, tableHeaderY, 8.5, "F2", ORANGE);
  drawText("TYPE", 336, tableHeaderY, 8.5, "F2", ORANGE);
  drawTextRight("QTY", 448, tableHeaderY, 8.5, "F2", ORANGE);
  drawTextRight("AMOUNT", RIGHT, tableHeaderY, 8.5, "F2", ORANGE);

  drawLine(LEFT, tableHeaderY - 8, RIGHT, tableHeaderY - 8, 1.0, ORANGE_RULE);

  // Purchased item row
  const row1Y = 463;
  drawText(truncate(data.productTitle, 44), LEFT, row1Y, 10.5, "F1", INK);
  drawText(data.productType, 336, row1Y, 9.5, "F1", MUTED);
  drawTextRight("1", 448, row1Y, 10, "F1", INK);
  drawTextRight(amountText, RIGHT, row1Y, 10.5, "F1", INK);
  drawLine(LEFT, row1Y - 12, RIGHT, row1Y - 12, 0.5, RULE_GRAY);

  // Two clean airy spacer rows mirroring the template layout
  drawLine(LEFT, row1Y - 40, RIGHT, row1Y - 40, 0.45, RULE_GRAY);
  drawLine(LEFT, row1Y - 68, RIGHT, row1Y - 68, 0.45, RULE_GRAY);

  // ── 4. TOTALS SUMMARY BLOCK (RIGHT-ALIGNED) ──────────────────────────────
  const subY = 368;
  drawText("Subtotal", 362, subY, 10, "F1", MUTED);
  drawTextRight(amountText, RIGHT, subY, 10, "F1", INK);

  const feeY = 348;
  drawText("Network Fee", 362, feeY, 10, "F1", MUTED);
  drawTextRight(zeroFeeText, RIGHT, feeY, 10, "F1", MUTED);

  // Double rule above TOTAL PAID
  drawLine(356, 336, RIGHT, 336, 1.0, ORANGE_RULE);
  drawLine(356, 332.5, RIGHT, 332.5, 0.5, RULE_GRAY);

  drawText("TOTAL PAID", 362, 313, 11, "F2", INK);
  drawTextRight(amountText, RIGHT, 313, 13.5, "F2", ORANGE);

  // ── 5. ON-CHAIN VERIFICATION SECTION ─────────────────────────────────────
  const cryptoHeadingY = 248;
  drawText("ON-CHAIN VERIFICATION", LEFT, cryptoHeadingY, 8.5, "F2", ORANGE);

  const urlLines = wrapFixed(data.explorerUrl, 76);
  const commitmentLines = data.commitment ? wrapFixed(data.commitment, 72) : [];
  const boxHeight = commitmentLines.length > 0 ? 104 : 66;
  const boxBottomY = cryptoHeadingY - 12 - boxHeight;

  drawRect(LEFT, boxBottomY, RIGHT - LEFT, boxHeight, TINT_BG, TINT_BORDER);

  let cy = cryptoHeadingY - 28;
  const linkTopY = cy + 8;
  drawText("View on Nervos Explorer ->", LEFT + 14, cy, 9, "F2", ORANGE);
  cy -= 13;
  for (const line of urlLines.slice(0, 2)) {
    drawText(line, LEFT + 14, cy, 8, "F3", INK);
    cy -= 11;
  }
  const linkBottomY = cy + 6;

  if (commitmentLines.length > 0) {
    cy -= 6;
    drawText("SHA-256 Commitment", LEFT + 14, cy, 8.5, "F2", MUTED);
    cy -= 13;
    for (const line of commitmentLines.slice(0, 2)) {
      drawText(line, LEFT + 14, cy, 8.5, "F3", INK);
      cy -= 12;
    }
  }

  // ── 6. FOOTER ────────────────────────────────────────────────────────────
  drawText("Thank you for paying with Cartly.", LEFT, 76, 9.5, "F1", MUTED);
  drawTextCenter(
    "Cartly - Verifiable non-custodial receipt settled on Nervos Fiber Network",
    44,
    8.5,
    "F1",
    LIGHT_MUTED
  );

  // Assemble PDF 1.4 document with accurate byte offsets
  const stream = cmds.join("\n");
  const encoder = new TextEncoder();
  const streamLen = encoder.encode(stream).length;

  const safeUri = sanitizePdfText(data.explorerUrl);
  const objects: string[] = [
    "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
    "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
    "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R /F2 5 0 R /F3 6 0 R /F4 7 0 R >> >> /Contents 8 0 R /Annots [9 0 R] >>\nendobj\n",
    "4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
    "5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n",
    "6 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>\nendobj\n",
    "7 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Times-Bold >>\nendobj\n",
    `8 0 obj\n<< /Length ${streamLen} >>\nstream\n${stream}\nendstream\nendobj\n`,
    `9 0 obj\n<< /Type /Annot /Subtype /Link /Border [0 0 0] /Rect [${(LEFT + 10).toFixed(2)} ${linkBottomY.toFixed(2)} ${(RIGHT - 10).toFixed(2)} ${linkTopY.toFixed(2)}] /A << /Type /Action /S /URI /URI (${safeUri}) >> >>\nendobj\n`,
  ];

  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(encoder.encode(pdf).length);
    pdf += obj;
  }

  const xrefOffset = encoder.encode(pdf).length;
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += "0000000000 65535 f \n";
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

  return encoder.encode(pdf);
}
