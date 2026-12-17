"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  appendLinkKeyToUrl,
  getCheckoutSessionHash,
  getMerchantLinkKey,
} from "@/lib/crypto/browser";

export function ReceiptBackLink({
  slug,
  e2eeClientEncrypted,
  variant = "secondary",
}: {
  slug: string;
  e2eeClientEncrypted: boolean;
  variant?: "primary" | "secondary";
}) {
  const [href, setHref] = useState<string>(
    e2eeClientEncrypted ? "/" : `/pay/${slug}`
  );
  const [label, setLabel] = useState<string>(
    e2eeClientEncrypted ? "Back to Cartly" : "Back to checkout"
  );

  useEffect(() => {
    if (!e2eeClientEncrypted) {
      setHref(`/pay/${slug}`);
      setLabel("Back to checkout");
      return;
    }
    const key = getCheckoutSessionHash(slug) ?? getMerchantLinkKey(slug);
    if (key) {
      setHref(appendLinkKeyToUrl(`/pay/${slug}`, key));
      setLabel("Back to checkout");
    } else {
      setHref("/");
      setLabel("Back to Cartly");
    }
  }, [slug, e2eeClientEncrypted]);

  const className =
    variant === "primary"
      ? "inline-flex h-10 items-center rounded-control bg-accent px-4 text-[13px] font-semibold text-accent-ink hover:bg-accent-hover"
      : "inline-flex h-10 items-center rounded-control border border-line bg-surface px-4 text-[13px] font-semibold text-fg hover:bg-surface-2";

  return (
    <Link href={href} className={className}>
      {label}
    </Link>
  );
}
