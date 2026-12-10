"use client";

import { ccc } from "@ckb-ccc/connector-react";
import { useMemo, type ReactNode } from "react";

export function CccProvider({ children }: { children: ReactNode }) {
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

  return (
    <ccc.Provider
      name="Cartly"
      icon="/icon.svg"
      defaultClient={defaultClient}
      clientOptions={clientOptions}
    >
      {children}
    </ccc.Provider>
  );
}
