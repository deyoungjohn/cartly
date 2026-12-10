import { NextResponse } from "next/server";
import {
  createDemoBuyerFiberClient,
  createMerchantFiberClient,
  getConfiguredRusdUdtScript,
} from "@/lib/fiber/client";
import type { UdtTypeScript } from "@/lib/fiber/types";
import { getActiveMerchant } from "@/lib/merchant-session";

export const runtime = "nodejs";

interface NodeHealth {
  configured: boolean;
  online: boolean;
  nodeId?: string;
  version?: string;
  channelCount?: number;
  udtChannelCount?: number;
  error?: string;
}

function matchesUdtScript(
  channelScript: UdtTypeScript | null | undefined,
  configured: UdtTypeScript | undefined
): boolean {
  if (!channelScript || !configured) return false;
  return (
    channelScript.code_hash.toLowerCase() === configured.code_hash.toLowerCase() &&
    channelScript.hash_type.toLowerCase() === configured.hash_type.toLowerCase() &&
    channelScript.args.toLowerCase() === configured.args.toLowerCase()
  );
}

async function probeNode(
  envVar: string,
  factory: () => ReturnType<typeof createMerchantFiberClient>,
  includeDetails: boolean,
  rusdScript: UdtTypeScript | undefined
): Promise<{ health: NodeHealth; rusdReady: boolean }> {
  if (!process.env[envVar]) {
    return {
      health: {
        configured: false,
        online: false,
        ...(includeDetails ? { error: `${envVar} not set` } : {}),
      },
      rusdReady: false,
    };
  }
  try {
    const client = factory();
    const [info, channels] = await Promise.all([
      client.nodeInfo(),
      client.listChannels({ include_closed: false }),
    ]);
    const udtChannels = channels.channels.filter((ch) =>
      Boolean(ch.funding_udt_type_script)
    );
    const rusdReady = rusdScript
      ? udtChannels.some((ch) =>
          matchesUdtScript(ch.funding_udt_type_script, rusdScript)
        )
      : false;

    return {
      health: {
        configured: true,
        online: true,
        ...(includeDetails
          ? {
              nodeId: info.node_id,
              version: info.version,
              channelCount: channels.channels.length,
              udtChannelCount: udtChannels.length,
            }
          : {}),
      },
      rusdReady,
    };
  } catch (err) {
    return {
      health: {
        configured: true,
        online: false,
        ...(includeDetails
          ? { error: err instanceof Error ? err.message : "Unreachable" }
          : {}),
      },
      rusdReady: false,
    };
  }
}

export async function GET() {
  let includeDetails = false;
  try {
    const { isDemo } = await getActiveMerchant();
    includeDetails = !isDemo;
  } catch {
    includeDetails = false;
  }

  let rusdScript: UdtTypeScript | undefined;
  try {
    rusdScript = getConfiguredRusdUdtScript();
  } catch {
    rusdScript = undefined;
  }

  const [merchantProbe, demoBuyerProbe] = await Promise.all([
    probeNode(
      "MERCHANT_FNN_RPC_URL",
      createMerchantFiberClient,
      includeDetails,
      rusdScript
    ),
    probeNode(
      "DEMO_BUYER_FNN_RPC_URL",
      createDemoBuyerFiberClient,
      includeDetails,
      rusdScript
    ),
  ]);

  const status = merchantProbe.health.online ? "ok" : "degraded";

  return NextResponse.json({
    status,
    currency: process.env.FIBER_CURRENCY ?? "Fibt",
    rusdConfigured: Boolean(rusdScript),
    rusdChannelReady: merchantProbe.rusdReady,
    merchantNode: merchantProbe.health,
    demoBuyerNode: demoBuyerProbe.health,
  });
}
