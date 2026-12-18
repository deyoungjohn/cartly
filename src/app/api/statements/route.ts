import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import {
  resolveChannelFundingTxMap,
  resolvePaymentExplorerUrl,
} from "@/lib/fiber/explorer";
import { getActiveMerchant } from "@/lib/merchant-session";
import {
  baseUnits,
  buildCsvEnvelope,
  buildStatementFilename,
  formatAssetUnits,
  parseInclusiveUtcRange,
  sha256Hex0x,
  type StatementAsset,
  type StatementEnvelope,
  type StatementSaleCsvRow,
} from "@/lib/statements/csv";
import {
  renderStatementPdf,
  type StatementCashoutRow,
  type StatementDocument,
  type StatementPaymentRow,
} from "@/lib/statements/pdf";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const from = (searchParams.get("from") ?? "").trim();
    const to = (searchParams.get("to") ?? "").trim();
    const format = (searchParams.get("format") ?? "pdf").trim().toLowerCase();

    if (format !== "csv" && format !== "pdf") {
      return NextResponse.json(
        { error: "format must be 'csv' or 'pdf'" },
        { status: 400 },
      );
    }

    let range: { fromMs: number; toMs: number };
    try {
      range = parseInclusiveUtcRange(from, to);
    } catch {
      return NextResponse.json(
        { error: "Provide valid YYYY-MM-DD 'from' and 'to' dates (to >= from)." },
        { status: 400 },
      );
    }

    const { merchant, isDemo } = await getActiveMerchant();
    const startDate = new Date(range.fromMs);
    const endDate = new Date(range.toMs);

    const orders = await db.order.findMany({
      where: {
        merchantId: merchant.id,
        productType: "DIGITAL",
        status: "PAID",
        OR: [
          { paidAt: { gte: startDate, lt: endDate } },
          { paidAt: null, createdAt: { gte: startDate, lt: endDate } },
        ],
      },
      include: {
        product: {
          select: { title: true, type: true },
        },
      },
      orderBy: [{ paidAt: "asc" }, { createdAt: "asc" }],
    });

    const now = new Date();
    const channelTxMap = await resolveChannelFundingTxMap();

    if (format === "csv") {
      const csvRows: StatementSaleCsvRow[] = orders.map((order) => {
        const asset: StatementAsset = order.asset as StatementAsset;
        const settledAt = (order.paidAt ?? order.createdAt).toISOString();
        return {
          order_id: order.id,
          date_utc: settledAt,
          product_title: order.product.title,
          product_type: order.productType,
          buyer_name: isDemo ? "Demo Buyer" : (order.buyerName ?? ""),
          buyer_email: isDemo ? "" : (order.buyerEmail ?? ""),
          asset,
          amount_minor_units: baseUnits(order.amount),
          amount_display: formatAssetUnits(order.amount, asset),
          status: order.status,
          fulfillment_status: order.fulfillmentStatus,
          explorer_url: resolvePaymentExplorerUrl({
            asset,
            channelFundingTxHash: order.channelFundingTxHash,
            txMap: channelTxMap,
          }),
        };
      });

      const envelope = buildCsvEnvelope(csvRows, from, to, now, merchant.name);
      return NextResponse.json(envelope, { status: 200 });
    }

    const payments: StatementPaymentRow[] = orders.map((order) => {
      const asset: StatementAsset = order.asset as StatementAsset;
      const settledAt = (order.paidAt ?? order.createdAt).toISOString();
      const buyerLabel = isDemo ? "Demo Buyer" : (order.buyerName || order.buyerEmail || "");
      const fromLabel = buyerLabel
        ? `${order.product.title} (${buyerLabel})`
        : order.product.title;
      return {
        date: settledAt,
        from: fromLabel,
        amount: order.amount,
        asset,
        explorerUrl: resolvePaymentExplorerUrl({
          asset,
          channelFundingTxHash: order.channelFundingTxHash,
          txMap: channelTxMap,
        }),
      };
    });

    const cashouts: StatementCashoutRow[] = [];

    const fingerprint = sha256Hex0x(
      JSON.stringify({
        businessName: merchant.name,
        from,
        to,
        payments,
        cashouts,
      }),
    );

    const generatedAt = now.toISOString().replace(/\.\d{3}Z$/, "Z");
    const document: StatementDocument = {
      businessName: merchant.name,
      from,
      to,
      generatedAt,
      fingerprint,
      payments,
      cashouts,
    };

    const pdf = renderStatementPdf(document);
    const filename = buildStatementFilename(merchant.name, from, to, "pdf");

    if (searchParams.get("raw") === "1") {
      const encoded = encodeURIComponent(filename);
      return new NextResponse(Buffer.from(pdf), {
        status: 200,
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": `inline; filename="${filename}"; filename*=UTF-8''${encoded}`,
          "Cache-Control": "no-store",
        },
      });
    }

    const envelope: StatementEnvelope = {
      format: "pdf",
      filename,
      content_type: "application/pdf",
      content_base64: Buffer.from(pdf).toString("base64"),
      sha256: sha256Hex0x(pdf),
      generated_at: generatedAt,
      from,
      to,
    };

    return NextResponse.json(envelope, { status: 200 });
  } catch (err) {
    console.error("[GET /api/statements] failed:", err);
    return NextResponse.json(
      { error: "Failed to generate statement" },
      { status: 500 },
    );
  }
}
