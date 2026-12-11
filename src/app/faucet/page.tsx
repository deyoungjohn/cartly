import type { Metadata } from "next";
import { CusdFaucetView } from "@/components/faucet/cusd-faucet-view";

export const metadata: Metadata = {
  title: "CUSD Testnet Faucet",
  description:
    "Claim 250 testnet CartlyUSD (CUSD) on Nervos Pudge Testnet to test Cartly Fiber Network checkout, Zero-Knowledge E2EE delivery, and merchant payouts.",
};

export default function FaucetPage() {
  return <CusdFaucetView />;
}
