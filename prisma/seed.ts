import { seedDemoStore } from "../src/lib/demo-seed";

async function main() {
  const { merchant, digital, physical } = await seedDemoStore();
  console.log(`Seeded merchant: ${merchant.name} (${merchant.slug})`);
  console.log(`  DIGITAL : /pay/${digital.slug} (${digital.priceDisplay} ${digital.asset})`);
  console.log(`  PHYSICAL: /pay/${physical.slug} (${physical.priceDisplay} ${physical.asset}, stock=${physical.stockCount})`);
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("Seed failed:", err);
    process.exit(1);
  });
