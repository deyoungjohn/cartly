"use client";

import { ccc } from "@ckb-ccc/connector-react";
import { useEffect, useState } from "react";
import { FloatingLabelInput } from "@/components/spectrumui/floating-label-input";
import { Card, Chip } from "@/components/ui/primitives";

interface SporeReceiptState {
  explorerUrl: string;
  ownerAddress: string | null;
  mintedAt: string | null;
}

export function MintSporeCard({
  orderId,
  initialSpore,
  sporeConfigured,
  embedded = false,
}: {
  orderId: string;
  initialSpore: SporeReceiptState | null;
  sporeConfigured: boolean;
  embedded?: boolean;
}) {
  const { open: openCccModal, wallet: cccWallet } = ccc.useCcc();
  const cccSigner = ccc.useSigner();

  const [spore, setSpore] = useState<SporeReceiptState | null>(initialSpore);
  const [recipientAddress, setRecipientAddress] = useState("");
  const [connectedAddr, setConnectedAddr] = useState<string | null>(null);
  const [minting, setMinting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    if (!cccSigner) {
      setConnectedAddr(null);
      return;
    }
    void cccSigner
      .getRecommendedAddress()
      .then((addr) => {
        if (active && addr) {
          setConnectedAddr(addr);
        }
      })
      .catch(() => {
        if (active) setConnectedAddr(null);
      });
    return () => {
      active = false;
    };
  }, [cccSigner]);

  const handleUseWallet = () => {
    if (connectedAddr) {
      setRecipientAddress(connectedAddr);
      setError(null);
    } else {
      openCccModal();
    }
  };

  const handleMint = async () => {
    setError(null);
    setMinting(true);
    try {
      const res = await fetch(`/api/orders/${encodeURIComponent(orderId)}/mint-spore`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          recipientAddress: recipientAddress.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to mint on-chain Spore DOB receipt.");
      }
      setSpore({
        explorerUrl: data.explorerUrl,
        ownerAddress: data.ownerAddress ?? null,
        mintedAt: data.mintedAt ?? null,
      });
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Failed to mint on-chain Spore DOB receipt."
      );
    } finally {
      setMinting(false);
    }
  };

  if (spore) {
    const mintedBody = (
      <>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-[12px] font-semibold uppercase tracking-wider text-success">
              CKB Layer 1 Permanent Proof
            </p>
            <h2 className="mt-1 font-heading text-lg font-semibold text-fg">
              On-Chain Spore DOB Minted
            </h2>
            <p className="mt-1 text-[13px] leading-relaxed text-muted">
              This Fiber Network receipt is permanently inscribed on CKB Pudge
              Testnet as a Spore V2 Digital Object containing the signed
              settlement metadata and SHA-256 commitment.
            </p>
          </div>
          <Chip tone="success">Spore V2 DOB</Chip>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <a
            href={spore.explorerUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-10 items-center rounded-control bg-accent px-4 text-[13px] font-semibold text-accent-ink hover:bg-accent-hover"
          >
            View Spore DOB on Nervos Explorer
          </a>
        </div>
      </>
    );

    if (embedded) {
      return (
        <div className="mt-6 border-t border-line pt-6">
          <div className="rounded-[14px] border border-success/30 bg-success-bg/25 p-4 sm:p-5">
            {mintedBody}
          </div>
        </div>
      );
    }

    return (
      <Card className="mt-5 border-success/30 bg-success-bg/25 p-5 sm:p-6">
        {mintedBody}
      </Card>
    );
  }

  const formBody = (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[12px] font-semibold uppercase tracking-wider text-crypto-accent">
            Optional CKB Layer 1 Inscription
          </p>
          <h2 className="mt-1 font-heading text-lg font-semibold text-fg">
            Mint On-Chain Spore DOB Receipt
          </h2>
          <p className="mt-1 text-[13px] leading-relaxed text-muted">
            Inscribe this Fiber L2 payment receipt permanently onto CKB Layer 1
            as a Spore V2 Digital Object. Cartly sponsors the testnet CKB cell
            capacity and network fee.
          </p>
        </div>
        <Chip tone="teal">CKB Pudge Testnet</Chip>
      </div>

      {error ? (
        <div className="mt-4 rounded-control bg-danger-bg px-4 py-2.5 text-[13px] font-medium text-danger">
          {error}
        </div>
      ) : null}

      <div className="mt-4 flex flex-col gap-3">
        <FloatingLabelInput
          id="receipt-spore-recipient"
          label="Recipient CKB testnet address (optional, ckt1...)"
          value={recipientAddress}
          onChange={(e) => setRecipientAddress(e.target.value)}
          className="font-mono text-[13px]"
        />

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={minting || !sporeConfigured}
            onClick={() => void handleMint()}
            className="inline-flex h-10 items-center rounded-control bg-accent px-4 text-[13px] font-semibold text-accent-ink hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-50"
          >
            {minting ? "Minting Spore DOB on CKB…" : "Mint On-Chain Spore DOB"}
          </button>

          <button
            type="button"
            disabled={minting}
            onClick={handleUseWallet}
            className="inline-flex h-10 items-center rounded-control border border-line bg-surface px-4 text-[13px] font-semibold text-fg hover:bg-surface-2 disabled:opacity-50"
          >
            {connectedAddr
              ? `Use connected wallet${cccWallet?.name ? ` (${cccWallet.name})` : ""}`
              : "Connect CKB wallet"}
          </button>
        </div>

        {!sporeConfigured ? (
          <p className="text-[12px] text-muted">
            On-chain Spore minting treasury is not configured on this server.
          </p>
        ) : (
          <p className="text-[12px] text-muted">
            Leave the recipient blank to archive the Spore DOB in Cartly&apos;s
            public Pudge testnet vault, or enter your own ckt1... address to
            receive ownership directly.
          </p>
        )}
      </div>
    </>
  );

  if (embedded) {
    return (
      <div className="mt-6 border-t border-line pt-6">
        <div className="rounded-[14px] border border-line bg-surface-2/35 p-4 sm:p-5">
          {formBody}
        </div>
      </div>
    );
  }

  return <Card className="mt-5 p-5 sm:p-6">{formBody}</Card>;
}
