import { describe, expect, it } from "vitest";
import { PUDGE_CUSD_UDT_SCRIPT, PUDGE_SUSD_UDT_SCRIPT } from "@/lib/assets";
import {
  buildExplorerTxUrl,
  extractTxHashFromOutpoint,
  mapChannelsToFundingTx,
  PUDGE_EXPLORER_URL,
  resolvePaymentExplorerUrl,
} from "@/lib/fiber/explorer";

const TX_CKB = `0x${"1".repeat(64)}`;
const TX_CUSD = `0x${"2".repeat(64)}`;
const TX_SUSD = `0x${"3".repeat(64)}`;

describe("Nervos Explorer link resolution for Fiber payments", () => {
  it("extracts 32-byte L1 funding tx hash from Molecule hex outpoints and object outpoints", () => {
    expect(extractTxHashFromOutpoint(`${TX_CKB}00000000`)).toBe(TX_CKB);
    expect(
      extractTxHashFromOutpoint({ tx_hash: TX_CUSD, index: "0x0" }),
    ).toBe(TX_CUSD);
    expect(extractTxHashFromOutpoint("0x1234")).toBeNull();
    expect(extractTxHashFromOutpoint(null)).toBeNull();
  });

  it("maps active Fiber channels to per-asset on-chain funding tx hashes", () => {
    const cusdScript = PUDGE_CUSD_UDT_SCRIPT;
    const susdScript = PUDGE_SUSD_UDT_SCRIPT;

    const map = mapChannelsToFundingTx([
      {
        channel_id: "0xch1",
        channel_outpoint: `${TX_CKB}00000000`,
        peer_id: "p1",
        state: { state_name: "CHANNEL_READY" },
        local_balance: "0x1",
        remote_balance: "0x1",
        funding_udt_type_script: null,
        enabled: true,
      },
      {
        channel_id: "0xch2",
        channel_outpoint: `${TX_CUSD}00000000`,
        peer_id: "p1",
        state: { state_name: "CHANNEL_READY" },
        local_balance: "0x1",
        remote_balance: "0x1",
        funding_udt_type_script: cusdScript,
        enabled: true,
      },
      {
        channel_id: "0xch3",
        channel_outpoint: `${TX_SUSD}00000000`,
        peer_id: "p2",
        state: { state_name: "CHANNEL_READY" },
        local_balance: "0x1",
        remote_balance: "0x1",
        funding_udt_type_script: susdScript,
        enabled: true,
      },
    ]);

    expect(map.CKB).toBe(TX_CKB);
    expect(map.CUSD).toBe(TX_CUSD);
    expect(map.SUSD).toBe(TX_SUSD);
    expect(map.default).toBe(TX_CKB);
  });

  it("prefers persisted channelFundingTxHash, falls back to channel map, and never emits broken 404 tx links", () => {
    const txMap = { CKB: TX_CKB, CUSD: TX_CUSD, default: TX_CKB };

    expect(
      resolvePaymentExplorerUrl({
        asset: "CUSD",
        channelFundingTxHash: TX_SUSD,
        txMap,
      }),
    ).toBe(buildExplorerTxUrl(TX_SUSD));

    expect(
      resolvePaymentExplorerUrl({
        asset: "CUSD",
        channelFundingTxHash: null,
        txMap,
      }),
    ).toBe(buildExplorerTxUrl(TX_CUSD));

    expect(
      resolvePaymentExplorerUrl({
        asset: "CKB",
        channelFundingTxHash: null,
        txMap: {},
      }),
    ).toBe(PUDGE_EXPLORER_URL);
  });
});
