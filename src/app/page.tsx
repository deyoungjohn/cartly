export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-4xl flex-col justify-center px-6 py-20">
      <span className="inline-flex w-fit items-center rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-300">
        Powered by Nervos Fiber Network
      </span>
      <h1 className="mt-6 text-4xl font-semibold tracking-tight text-white sm:text-5xl">
        Cartly
      </h1>
      <p className="mt-4 max-w-2xl text-lg text-slate-300">
        Instant hosted merchant checkout on Fiber Network. Create digital
        products unlocked atomically by Fiber payment preimages, or physical
        products with sub-second settlement, shipping collection, and signed
        webhooks.
      </p>
      <div className="mt-8 grid gap-4 sm:grid-cols-2">
        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-emerald-400">
            Digital Products
          </h2>
          <p className="mt-2 text-sm text-slate-300">
            Envelope AES-256-GCM encryption where the Fiber HTLC preimage
            atomically unlocks the decryption key in-browser.
          </p>
        </div>
        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-sky-400">
            Physical Products
          </h2>
          <p className="mt-2 text-sm text-slate-300">
            Instant hosted payment links, shipping address capture, atomic
            inventory tracking, and HMAC-signed webhooks.
          </p>
        </div>
      </div>
    </main>
  );
}
