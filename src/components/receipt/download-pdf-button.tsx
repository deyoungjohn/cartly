"use client";

export interface ReceiptPdfData {
  orderId: string;
  productTitle: string;
  merchantName: string;
  amountDisplay: string;
  asset: string;
  productType: string;
  status: string;
  fulfillment: string;
  paymentHash: string;
  commitment?: string | null;
  settledAt: string;
}

function escapePdfText(input: string): string {
  return input
    .replace(/[^\x20-\x7E]/g, " ")
    .replace(/\\/g, "\\\\")
    .replace(/\(/g, "\\(")
    .replace(/\)/g, "\\)");
}

/**
 * Generates a valid single-page PDF 1.4 receipt client-side with zero external dependencies.
 */
function buildReceiptPdfBytes(data: ReceiptPdfData): Uint8Array {
  const lines: string[] = [
    "BT",
    "/F2 18 Tf 50 750 Td (CARTLY — VERIFIABLE FIBER RECEIPT) Tj",
    "/F1 10 Tf 0 -22 Td (Non-custodial checkout settled on Nervos Fiber Network) Tj",
    "ET",
    "0.90 0.88 0.85 RG 1 w 50 712 m 562 712 l S",
  ];

  const rows: Array<[string, string]> = [
    ["Order ID", data.orderId],
    ["Product", data.productTitle],
    ["Merchant", data.merchantName],
    ["Amount", `${data.amountDisplay} ${data.asset}`],
    ["Product Type", data.productType],
    ["Status", data.status],
    ["Fulfillment", data.fulfillment],
    ["Settled At", data.settledAt],
    ["Fiber Payment Hash", data.paymentHash],
  ];

  if (data.commitment) {
    rows.push(["SHA-256 Commitment", data.commitment]);
  }

  let y = 682;
  for (const [label, val] of rows) {
    lines.push("BT");
    lines.push(`/F2 10 Tf 50 ${y} Td (${escapePdfText(label)}:) Tj`);
    if (val.length > 52) {
      lines.push(`/F3 8.5 Tf 50 ${y - 14} Td (${escapePdfText(val)}) Tj`);
      y -= 36;
    } else {
      lines.push(`/F1 10 Tf 185 ${y} Td (${escapePdfText(val)}) Tj`);
      y -= 24;
    }
    lines.push("ET");
  }

  lines.push("0.90 0.88 0.85 RG 1 w 50 110 m 562 110 l S");
  lines.push("BT");
  lines.push(
    "/F1 9 Tf 50 92 Td (Verified cryptographically via Nervos Fiber Network HTLC settlement.) Tj"
  );
  lines.push("ET");

  const stream = lines.join("\n");
  const encoder = new TextEncoder();
  const streamLen = encoder.encode(stream).length;

  const objects: string[] = [
    "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
    "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
    "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R /F2 5 0 R /F3 6 0 R >> >> /Contents 7 0 R >>\nendobj\n",
    "4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
    "5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n",
    "6 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>\nendobj\n",
    `7 0 obj\n<< /Length ${streamLen} >>\nstream\n${stream}\nendstream\nendobj\n`,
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

export function DownloadPdfButton({ data }: { data: ReceiptPdfData }) {
  const handleDownload = () => {
    const bytes = buildReceiptPdfBytes(data);
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const blob = new Blob([copy.buffer], { type: "application/pdf" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `cartly-receipt-${data.orderId}.pdf`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <button
      type="button"
      onClick={handleDownload}
      className="inline-flex h-10 items-center gap-2 rounded-control bg-accent px-4 text-[13px] font-semibold text-accent-ink transition-colors hover:bg-accent-hover"
    >
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="size-4"
        aria-hidden="true"
      >
        <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
        <polyline points="7 10 12 15 17 10" />
        <line x1="12" x2="12" y1="15" y2="3" />
      </svg>
      Download PDF
    </button>
  );
}
