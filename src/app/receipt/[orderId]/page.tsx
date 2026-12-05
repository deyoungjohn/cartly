import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { decodeCartlyCustomRecords } from "@/lib/fiber/custom-records";
import { Card, CartlyLogo, Chip } from "@/components/ui/primitives";

export const dynamic = "force-dynamic";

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
      merchant: { select: { name: true } },
    },
  });

  if (!order) {
    notFound();
  }

  const decodedRecords =
    order.customRecordsJson && typeof order.customRecordsJson === "object"
      ? decodeCartlyCustomRecords(
          order.customRecordsJson as Record<string, string>
        )
      : null;

  return (
    <div className="min-h-dvh bg-bg px-4 py-12 text-fg">
      <div className="mx-auto max-w-2xl">
        <div className="mb-6 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <CartlyLogo className="size-8" />
            <span className="font-heading text-base font-semibold">Cartly</span>
          </div>
          <Chip
            tone={
              order.status === "PAID"
                ? "success"
                : order.status === "PENDING"
                  ? "warn"
                  : "danger"
            }
          >
            {order.status}
          </Chip>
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
              <dd className="font-medium text-fg">
                {order.fulfillmentStatus.replace(/_/g, " ")}
              </dd>
            </div>
            <div className="flex flex-col gap-1 py-3 sm:flex-row sm:justify-between">
              <dt className="text-muted">Fiber Payment Hash</dt>
              <dd className="break-all font-mono text-[12px] text-fg">
                {order.paymentHash}
              </dd>
            </div>
            {decodedRecords ? (
              <div className="flex flex-col gap-1 py-3 sm:flex-row sm:justify-between">
                <dt className="text-muted">
                  Fiber custom_records Commitment (SHA-256)
                </dt>
                <dd className="break-all font-mono text-[12px] text-crypto-accent">
                  {decodedRecords.commitment}
                </dd>
              </div>
            ) : null}
            <div className="flex justify-between gap-4 py-3">
              <dt className="text-muted">Settled At</dt>
              <dd className="tabular-nums text-fg">
                {order.paidAt ? order.paidAt.toISOString() : "Pending"}
              </dd>
            </div>
          </dl>

          <div className="mt-6 flex flex-wrap gap-3">
            <Link
              href={`/pay/${order.product.slug}`}
              className="inline-flex h-10 items-center rounded-control border border-line bg-surface px-4 text-[13px] font-semibold text-fg hover:bg-surface-2"
            >
              Back to checkout
            </Link>
            <Link
              href="/app/payments"
              className="inline-flex h-10 items-center rounded-control bg-accent px-4 text-[13px] font-semibold text-accent-ink hover:bg-accent-hover"
            >
              Merchant dashboard
            </Link>
          </div>
        </Card>
      </div>
    </div>
  );
}
