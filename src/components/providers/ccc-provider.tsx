"use client";

import { ccc } from "@ckb-ccc/connector-react";
import { useCallback, useMemo, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";

type WalletCategoryTab = "ckb" | "other";

function CccWalletCategoryTabs({
  activeTab,
  onSelectTab,
}: {
  activeTab: WalletCategoryTab;
  onSelectTab: (tab: WalletCategoryTab) => void;
}) {
  const { isOpen, wallet } = ccc.useCcc();

  if (!isOpen || wallet) return null;

  return (
    <div
      role="tablist"
      aria-label="Wallet network category"
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      className="fixed left-1/2 top-4 z-[1001] flex -translate-x-1/2 items-center gap-1 rounded-full border border-line bg-surface/95 p-1 shadow-[0_12px_36px_-10px_rgba(0,0,0,0.55)] backdrop-blur-md"
    >
      <button
        type="button"
        role="tab"
        aria-selected={activeTab === "ckb"}
        onClick={() => onSelectTab("ckb")}
        className={cn(
          "rounded-full px-3.5 py-1.5 text-[12px] font-semibold transition-all duration-150",
          activeTab === "ckb"
            ? "bg-accent text-accent-ink shadow-xs"
            : "text-muted hover:text-fg"
        )}
      >
        CKB &amp; Fiber
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={activeTab === "other"}
        onClick={() => onSelectTab("other")}
        className={cn(
          "rounded-full px-3.5 py-1.5 text-[12px] font-semibold transition-all duration-150",
          activeTab === "other"
            ? "bg-accent text-accent-ink shadow-xs"
            : "text-muted hover:text-fg"
        )}
      >
        EVM &amp; Other
      </button>
    </div>
  );
}

export function CccProvider({ children }: { children: ReactNode }) {
  const [walletTab, setWalletTab] = useState<WalletCategoryTab>("ckb");
  const defaultClient = useMemo(() => new ccc.ClientPublicTestnet(), []);
  const clientOptions = useMemo(
    () => [
      {
        name: "CKB Testnet (Pudge)",
        client: defaultClient,
      },
      {
        name: "CKB Mainnet",
        client: new ccc.ClientPublicMainnet(),
      },
    ],
    [defaultClient]
  );

  const signerFilter = useCallback(
    async (signerInfo: ccc.SignerInfo) => {
      const isNativeCkb = signerInfo.signer.type === ccc.SignerType.CKB;
      return walletTab === "ckb" ? isNativeCkb : !isNativeCkb;
    },
    [walletTab]
  );

  return (
    <ccc.Provider
      name="Cartly"
      icon="/icon.svg"
      defaultClient={defaultClient}
      clientOptions={clientOptions}
      signerFilter={signerFilter}
      hideKhie={walletTab !== "ckb"}
    >
      {children}
      <CccWalletCategoryTabs
        activeTab={walletTab}
        onSelectTab={setWalletTab}
      />
    </ccc.Provider>
  );
}
