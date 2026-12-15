import { seedDemoStore } from "../src/lib/demo-seed";

async function main() {
  const { merchant, digital, stablecoinDigital } = await seedDemoStore();
  console.log(`Seeded merchant: ${merchant.name} (${merchant.slug})`);
  console.log(`  DIGITAL (CKB) : /pay/${digital.slug} (${digital.priceDisplay} ${digital.asset})`);
  console.log(`  DIGITAL (CUSD): /pay/${stablecoinDigital.slug} (${stablecoinDigital.priceDisplay} ${stablecoinDigital.asset})`);
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("Seed failed:", err);
    process.exit(1);
  });
