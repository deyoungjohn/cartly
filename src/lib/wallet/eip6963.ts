"use client";

import { useEffect, useState } from "react";

export interface Eip1193Provider {
  request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
}

export interface Eip6963ProviderInfo {
  uuid: string;
  name: string;
  icon: string;
  rdns: string;
}

export interface Eip6963ProviderDetail {
  info: Eip6963ProviderInfo;
  provider: Eip1193Provider;
}

interface Eip6963AnnounceEvent extends Event {
  detail: Eip6963ProviderDetail;
}

/**
 * Discovers all installed EIP-6963 browser EVM wallets (MetaMask, Rabby, OKX,
 * Phantom, Backpack, Coinbase, etc.) so multi-wallet browsers are never hijacked
 * by whichever extension overwrote window.ethereum.
 */
export function useEip6963Providers(): Eip6963ProviderDetail[] {
  const [providers, setProviders] = useState<Eip6963ProviderDetail[]>([]);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const map = new Map<string, Eip6963ProviderDetail>();

    const onAnnounce = (event: Event) => {
      const detail = (event as Eip6963AnnounceEvent).detail;
      if (!detail?.info?.uuid || !detail?.provider) return;
      const key = detail.info.rdns || detail.info.uuid;
      if (!map.has(key)) {
        map.set(key, detail);
        setProviders(Array.from(map.values()));
      }
    };

    window.addEventListener("eip6963:announceProvider", onAnnounce);
    window.dispatchEvent(new Event("eip6963:requestProvider"));

    return () => {
      window.removeEventListener("eip6963:announceProvider", onAnnounce);
    };
  }, []);

  return providers;
}
