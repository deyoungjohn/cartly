import { NextResponse } from "next/server";
import { PUDGE_SUSD_FIBER_HUB } from "@/lib/assets";
import {
  createDemoBuyerFiberClient,
  createMerchantFiberClient,
  getConfiguredCusdUdtScript,
  getConfiguredRusdUdtScript,
  getConfiguredSusdUdtScript,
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
  scripts: {
    rusd?: UdtTypeScript;
    susd: UdtTypeScript;
    cusd: UdtTypeScript;
  }
): Promise<{
  health: NodeHealth;
  rusdReady: boolean;
  susdReady: boolean;
  cusdReady: boolean;
}> {
  if (!process.env[envVar]) {
    return {
      health: {
        configured: false,
        online: false,
        ...(includeDetails ? { error: `${envVar} not set` } : {}),
      },
      rusdReady: false,
      susdReady: false,
      cusdReady: false,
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
    const rusdReady = scripts.rusd
      ? udtChannels.some((ch) =>
          matchesUdtScript(ch.funding_udt_type_script, scripts.rusd)
        )
      : false;
    const susdReady = udtChannels.some((ch) =>
      matchesUdtScript(ch.funding_udt_type_script, scripts.susd)
    );
    const cusdReady = udtChannels.some((ch) =>
      matchesUdtScript(ch.funding_udt_type_script, scripts.cusd)
    );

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
      susdReady,
      cusdReady,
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
      susdReady: false,
      cusdReady: false,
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
  const susdScript = getConfiguredSusdUdtScript();
  const cusdScript = getConfiguredCusdUdtScript();

  const [merchantProbe, demoBuyerProbe] = await Promise.all([
    probeNode(
      "MERCHANT_FNN_RPC_URL",
      createMerchantFiberClient,
      includeDetails,
      { rusd: rusdScript, susd: susdScript, cusd: cusdScript }
    ),
    probeNode(
      "DEMO_BUYER_FNN_RPC_URL",
      createDemoBuyerFiberClient,
      includeDetails,
      { rusd: rusdScript, susd: susdScript, cusd: cusdScript }
    ),
  ]);

  const status = merchantProbe.health.online ? "ok" : "degraded";

  return NextResponse.json({
    status,
    currency: process.env.FIBER_CURRENCY ?? "Fibt",
    rusdConfigured: Boolean(rusdScript),
    rusdChannelReady: merchantProbe.rusdReady,
    susdConfigured: true,
    susdChannelReady: merchantProbe.susdReady,
    susdFaucetUrl: PUDGE_SUSD_FIBER_HUB.faucetUrl,
    cusdConfigured: true,
    cusdChannelReady: merchantProbe.cusdReady,
    merchantNode: merchantProbe.health,
    demoBuyerNode: demoBuyerProbe.health,
  });
}
