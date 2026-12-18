import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { decodeCartlyCustomRecords } from "@/lib/fiber/custom-records";
import { buildExplorerTxUrl, resolveOrderExplorerInfo } from "@/lib/fiber/explorer";
import { isSporeMintConfigured } from "@/lib/spore/receipt";
import { getActiveMerchant } from "@/lib/merchant-session";
import { CopyableHash } from "@/components/receipt/copyable-hash";
import { DownloadPdfButton } from "@/components/receipt/download-pdf-button";
import { MintSporeCard } from "@/components/receipt/mint-spore-card";
import { ReceiptBackLink } from "@/components/receipt/receipt-back-link";
import { Card, CartlyLogo, Chip } from "@/components/ui/primitives";

export const dynamic = "force-dynamic";

function formatSettledTime(date: Date | null): string {
  if (!date) return "Pending";
  return `${new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
    timeZone: "UTC",
  }).format(date)} UTC`;
}

export default async function PublicReceiptPage({
  params,
}: {
  params: Promise<{ orderId: string }>;
}) {
  const { orderId } = await params;

  const order = await db.order.findUnique({
    where: { id: orderId },
    include: {
      product: true,
      merchant: { select: { id: true, name: true } },
    },
  });

  if (!order) {
    notFound();
  }

  const effectiveStatus =
    order.status === "PENDING" && order.expiresAt < new Date()
      ? "EXPIRED"
      : order.status;

  if (effectiveStatus === "EXPIRED" && order.status === "PENDING") {
    await db.order.update({
      where: { id: order.id },
      data: { status: "EXPIRED" },
    });
  }

  let isProductOwner = false;
  try {
    const { merchant, isDemo } = await getActiveMerchant();
    isProductOwner = !isDemo && merchant.id === order.merchantId;
  } catch {
    isProductOwner = false;
  }

  const decodedRecords =
    order.customRecordsJson && typeof order.customRecordsJson === "object"
      ? decodeCartlyCustomRecords(
          order.customRecordsJson as Record<string, string>
        )
      : null;

  const settledAtDisplay = formatSettledTime(order.paidAt);
  const fulfillmentDisplay = (() => {
    const cleaned = order.fulfillmentStatus.replace(/_/g, " ").toLowerCase();
    return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
  })();
  const { explorerUrl } = await resolveOrderExplorerInfo({
    asset: order.asset,
    channelFundingTxHash: order.channelFundingTxHash,
  });
  const initialSpore =
    order.sporeTxHash && order.sporeTxHash !== "PENDING" && order.sporeId
      ? {
          explorerUrl: buildExplorerTxUrl(order.sporeTxHash),
          ownerAddress: order.sporeOwnerAddress ?? null,
          mintedAt: order.sporeMintedAt?.toISOString() ?? null,
        }
      : null;
  const sporeConfigured = isSporeMintConfigured();

  if (effectiveStatus !== "PAID") {
    return (
      <div className="min-h-dvh bg-bg px-4 py-12 text-fg">
        <div className="mx-auto max-w-xl">
          <div className="mb-6 flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <CartlyLogo className="size-8" />
              <span className="font-heading text-base font-semibold">Cartly</span>
            </div>
            <Chip tone={effectiveStatus === "PENDING" ? "warn" : "danger"}>
              {effectiveStatus}
            </Chip>
          </div>

          <Card className="p-6 text-center sm:p-8">
            <p className="text-[12px] font-semibold uppercase tracking-wider text-muted">
              No Receipt Available
            </p>
            <h1 className="mt-1 font-heading text-2xl font-semibold tracking-tight text-fg">
              {effectiveStatus === "EXPIRED"
                ? "Checkout expired before payment"
                : "Payment has not been completed"}
            </h1>
            <p className="mx-auto mt-2 max-w-md text-[14px] text-muted">
              A verifiable Fiber receipt is only issued once{" "}
              <strong className="text-fg">
                {order.amountDisplay} {order.asset}
              </strong>{" "}
              for <strong className="text-fg">{order.product.title}</strong>{" "}
              settles on Nervos Fiber Network.
            </p>

            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              <ReceiptBackLink
                slug={order.product.slug}
                e2eeClientEncrypted={order.product.e2eeClientEncrypted}
                variant="primary"
              />
              {isProductOwner ? (
                <Link
                  href="/app/sales"
                  className="inline-flex h-10 items-center rounded-control border border-line bg-surface px-4 text-[13px] font-semibold text-fg hover:bg-surface-2"
                >
                  Merchant dashboard
                </Link>
              ) : null}
            </div>
          </Card>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-dvh bg-bg px-4 py-12 text-fg">
      <div className="mx-auto max-w-2xl">
        <div className="mb-6 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <CartlyLogo className="size-8" />
            <span className="font-heading text-base font-semibold">Cartly</span>
          </div>
          <Chip tone="success">{effectiveStatus}</Chip>
        </div>

        <Card className="p-6 sm:p-8">
          <p className="text-[12px] font-semibold uppercase tracking-wider text-accent-text">
            Verifiable Fiber Receipt
          </p>
          <h1 className="mt-1 font-heading text-2xl font-semibold tracking-tight text-fg">
            {order.product.title}
          </h1>
          <p className="mt-1 text-[14px] text-muted">
            Merchant: <strong className="text-fg">{order.merchant.name}</strong>
          </p>

          <dl className="mt-6 divide-y divide-line border-t border-b border-line text-[13px]">
            <div className="flex justify-between gap-4 py-3">
              <dt className="text-muted">Amount</dt>
              <dd className="font-heading text-base font-semibold tabular-nums text-fg">
                {order.amountDisplay} {order.asset}
              </dd>
            </div>
            <div className="flex justify-between gap-4 py-3">
              <dt className="text-muted">Product Type</dt>
              <dd>
                <Chip tone={order.productType === "DIGITAL" ? "teal" : "muted"}>
                  {order.productType}
                </Chip>
              </dd>
            </div>
            <div className="flex justify-between gap-4 py-3">
              <dt className="text-muted">Fulfillment</dt>
              <dd className="font-medium text-fg">{fulfillmentDisplay}</dd>
            </div>
            <div className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
              <dt className="text-muted">On-Chain Proof</dt>
              <dd>
                <a
                  href={explorerUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  title="View on-chain Fiber channel funding transaction on Nervos Pudge Explorer (off-chain Fiber payments routed over the same channel share this funding tx)"
                  className="inline-flex items-center gap-1 font-semibold text-accent-text hover:underline"
                >
                  View on Nervos Explorer
                </a>
              </dd>
            </div>
            {decodedRecords ? (
              <div className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
                <dt className="text-muted">
                  Fiber Receipt Commitment (SHA-256)
                </dt>
                <dd>
                  <CopyableHash value={decodedRecords.commitment} tone="teal" />
                </dd>
              </div>
            ) : null}
            <div className="flex justify-between gap-4 py-3">
              <dt className="text-muted">Settled At</dt>
              <dd className="tabular-nums text-fg">{settledAtDisplay}</dd>
            </div>
          </dl>

          <MintSporeCard
            orderId={order.id}
            initialSpore={initialSpore}
            sporeConfigured={sporeConfigured}
            embedded
          />

          <div className="mt-6 flex flex-wrap items-center justify-center gap-3 border-t border-line pt-6">
            <ReceiptBackLink
              slug={order.product.slug}
              e2eeClientEncrypted={order.product.e2eeClientEncrypted}
              variant="secondary"
            />
            <DownloadPdfButton
              data={{
                orderId: order.id,
                productTitle: order.product.title,
                merchantName: order.merchant.name,
                amountDisplay: order.amountDisplay,
                asset: order.asset,
                productType: order.productType,
                status: effectiveStatus,
                fulfillment: fulfillmentDisplay,
                explorerUrl,
                commitment: decodedRecords?.commitment ?? null,
                settledAt: settledAtDisplay,
              }}
            />
            {isProductOwner ? (
              <Link
                href="/app/sales"
                className="inline-flex h-10 items-center rounded-control border border-line bg-surface px-4 text-[13px] font-semibold text-fg hover:bg-surface-2"
              >
                Merchant dashboard
              </Link>
            ) : null}
          </div>
        </Card>
      </div>
    </div>
  );
}
