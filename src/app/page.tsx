import Link from "next/link";
import { CartlyLogo } from "@/components/ui/primitives";

export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-4xl flex-col justify-center px-6 py-20">
      <div className="flex items-center gap-3">
        <CartlyLogo className="size-10" />
        <span className="inline-flex w-fit items-center rounded-full bg-accent-container px-3 py-1 text-xs font-semibold text-accent-text">
          Powered by Nervos Fiber Network
        </span>
      </div>
      <h1 className="mt-6 font-heading text-4xl font-semibold tracking-tight text-fg sm:text-5xl">
        Cartly
      </h1>
      <p className="mt-4 max-w-2xl text-lg text-muted">
        Instant hosted merchant checkout on Fiber Network. Create digital
        products unlocked atomically by Fiber payment preimages, or physical
        products with sub-second settlement, shipping collection, and signed
        webhooks.
      </p>
      <div className="mt-7 flex flex-wrap gap-3">
        <Link
          href="/app/overview"
          className="inline-flex h-11 items-center rounded-control bg-accent px-5 text-sm font-semibold text-accent-ink transition-colors hover:bg-accent-hover"
        >
          Open Merchant Dashboard
        </Link>
        <Link
          href="/app/payments"
          className="inline-flex h-11 items-center rounded-control border border-line bg-surface px-5 text-sm font-semibold text-fg transition-colors hover:bg-surface-2"
        >
          View Payments
        </Link>
      </div>
    </main>
  );
}
