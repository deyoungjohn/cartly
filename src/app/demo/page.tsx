import type { Metadata } from "next";
import { db } from "@/lib/db";
import {
  DEMO_DIGITAL_E2EE_LINK_KEY,
  DEMO_DIGITAL_SPEC,
  DEMO_STABLECOIN_E2EE_LINK_KEY,
  DEMO_STABLECOIN_SPEC,
  seedDemoStore,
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
      e2eeClientEncrypted: true,
      demoLinkKey: DEMO_DIGITAL_E2EE_LINK_KEY,
      seeded: false,
    },
    {
      slug: DEMO_STABLECOIN_SPEC.slug,
      type: "DIGITAL",
      title: DEMO_STABLECOIN_SPEC.title,
      description: DEMO_STABLECOIN_SPEC.description,
      priceDisplay: DEMO_STABLECOIN_SPEC.priceDisplay,
      asset: DEMO_STABLECOIN_SPEC.asset,
      fileName: DEMO_STABLECOIN_SPEC.fileName,
      e2eeClientEncrypted: true,
      demoLinkKey: DEMO_STABLECOIN_E2EE_LINK_KEY,
      seeded: false,
    },
  ];

  const demoSlugs = [DEMO_DIGITAL_SPEC.slug, DEMO_STABLECOIN_SPEC.slug];
  const linkKeyBySlug: Record<string, string> = {
    [DEMO_DIGITAL_SPEC.slug]: DEMO_DIGITAL_E2EE_LINK_KEY,
    [DEMO_STABLECOIN_SPEC.slug]: DEMO_STABLECOIN_E2EE_LINK_KEY,
  };

  try {
    let dbProducts = await db.product.findMany({
      where: {
        slug: { in: demoSlugs },
      },
    });

    if (
      dbProducts.length < 2 ||
      dbProducts.some((p) => !p.e2eeClientEncrypted)
    ) {
      await seedDemoStore();
      dbProducts = await db.product.findMany({
        where: {
          slug: { in: demoSlugs },
        },
      });
    }

    const bySlug = new Map(dbProducts.map((p) => [p.slug, p]));

    const hydrated: DemoProductCard[] = fallback.map((spec) => {
      const found = bySlug.get(spec.slug);
      if (!found) return spec;
      return {
        slug: found.slug,
        type: "DIGITAL",
        title: found.title,
        description: found.description,
        priceDisplay: found.priceDisplay,
        asset: found.asset,
        fileName: found.fileName,
        fileSha256: found.fileSha256,
        e2eeClientEncrypted: found.e2eeClientEncrypted,
        demoLinkKey: found.e2eeClientEncrypted
          ? (linkKeyBySlug[found.slug] ?? null)
          : null,
        seeded: true,
      };
    });

    return <DemoStoreView initialProducts={hydrated} />;
  } catch {
    return <DemoStoreView initialProducts={fallback} />;
  }
}
