import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { HostedCheckout } from "@/components/checkout/hosted-checkout";
import { resolveProductImageUrls } from "@/lib/product-images";
import { isSporeMintConfigured } from "@/lib/spore/receipt";

export const dynamic = "force-dynamic";

export default async function PayProductPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ embed?: string }>;
}) {
  const { slug } = await params;
  const { embed } = await searchParams;

  const product = await db.product.findUnique({
    where: { slug },
    include: { merchant: { select: { name: true, slug: true } } },
  });

  if (!product || product.type !== "DIGITAL") {
    notFound();
  }

  return (
    <HostedCheckout
      embedded={embed === "true"}
      sporeConfigured={isSporeMintConfigured()}
      product={{
        id: product.id,
        slug: product.slug,
        type: "DIGITAL",
        title: product.title,
        description: product.description,
        images: resolveProductImageUrls(product.imageKeys, product.imageUrl),
        priceDisplay: product.priceDisplay,
        asset: product.asset,
        e2eeClientEncrypted: product.e2eeClientEncrypted,
        e2eeKeyCommitment: product.e2eeKeyCommitment,
        fileName: product.fileName,
        fileSizeBytes: product.fileSizeBytes,
        fileSha256: product.fileSha256,
        merchantName: product.merchant.name,
        isDemoProduct: product.merchant.slug === "nusantara-studio",
        active: product.active,
      }}
    />
  );
}
