import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { HostedCheckout } from "@/components/checkout/hosted-checkout";
import { resolveProductImageUrls } from "@/lib/product-images";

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

  if (!product) {
    notFound();
  }

  return (
    <HostedCheckout
      embedded={embed === "true"}
      product={{
        id: product.id,
        slug: product.slug,
        type: product.type,
        title: product.title,
        description: product.description,
        images: resolveProductImageUrls(product.imageKeys, product.imageUrl),
        priceDisplay: product.priceDisplay,
        asset: product.asset,
        e2eeClientEncrypted: product.e2eeClientEncrypted,
        fileName: product.fileName,
        fileSizeBytes: product.fileSizeBytes,
        fileSha256: product.fileSha256,
        stockCount: product.stockCount,
        showInventory: product.showInventory,
        merchantName: product.merchant.name,
        isDemoProduct: product.merchant.slug === "nusantara-studio",
        active: product.active,
      }}
    />
  );
}
