import type { Metadata } from "next";
import { db } from "@/lib/db";
import {
  DEMO_DIGITAL_SPEC,
  DEMO_PHYSICAL_SPEC,
} from "@/lib/demo-seed";
import {
  DemoStoreView,
  type DemoProductCard,
} from "@/components/demo/demo-store-view";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Live Demo Store",
};

export default async function DemoStorePage() {
  const fallback: DemoProductCard[] = [
    {
      slug: DEMO_DIGITAL_SPEC.slug,
      type: "DIGITAL",
      title: DEMO_DIGITAL_SPEC.title,
      description: DEMO_DIGITAL_SPEC.description,
      priceDisplay: DEMO_DIGITAL_SPEC.priceDisplay,
      asset: DEMO_DIGITAL_SPEC.asset,
      fileName: DEMO_DIGITAL_SPEC.fileName,
      seeded: false,
    },
    {
      slug: DEMO_PHYSICAL_SPEC.slug,
      type: "PHYSICAL",
      title: DEMO_PHYSICAL_SPEC.title,
      description: DEMO_PHYSICAL_SPEC.description,
      priceDisplay: DEMO_PHYSICAL_SPEC.priceDisplay,
      asset: DEMO_PHYSICAL_SPEC.asset,
      stockCount: DEMO_PHYSICAL_SPEC.stockCount,
      seeded: false,
    },
  ];

  try {
    const dbProducts = await db.product.findMany({
      where: {
        slug: { in: [DEMO_DIGITAL_SPEC.slug, DEMO_PHYSICAL_SPEC.slug] },
      },
    });
    const bySlug = new Map(dbProducts.map((p) => [p.slug, p]));

    const hydrated: DemoProductCard[] = fallback.map((spec) => {
      const found = bySlug.get(spec.slug);
      if (!found) return spec;
      return {
        slug: found.slug,
        type: found.type,
        title: found.title,
        description: found.description,
        priceDisplay: found.priceDisplay,
        asset: found.asset,
        fileName: found.fileName,
        fileSha256: found.fileSha256,
        stockCount: found.stockCount,
        seeded: true,
      };
    });

    return <DemoStoreView initialProducts={hydrated} />;
  } catch {
    return <DemoStoreView initialProducts={fallback} />;
  }
}
