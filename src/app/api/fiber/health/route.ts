import { NextResponse } from "next/server";
import {
  createDemoBuyerFiberClient,
  createMerchantFiberClient,
} from "@/lib/fiber/client";
import { getActiveMerchant } from "@/lib/merchant-session";

export const runtime = "nodejs";

interface NodeHealth {
  configured: boolean;
  online: boolean;
  nodeId?: string;
  version?: string;
  channelCount?: number;
  error?: string;
}

async function probeNode(
  envVar: string,
  factory: () => ReturnType<typeof createMerchantFiberClient>,
  includeDetails: boolean
): Promise<NodeHealth> {
  if (!process.env[envVar]) {
    return {
      configured: false,
      online: false,
      ...(includeDetails ? { error: `${envVar} not set` } : {}),
    };
  }
  try {
    const client = factory();
    const [info, channels] = await Promise.all([
      client.nodeInfo(),
      client.listChannels({ include_closed: false }),
    ]);
    return {
      configured: true,
      online: true,
      ...(includeDetails
        ? {
            nodeId: info.node_id,
            version: info.version,
            channelCount: channels.channels.length,
          }
        : {}),
    };
  } catch (err) {
    return {
      configured: true,
      online: false,
      ...(includeDetails
        ? { error: err instanceof Error ? err.message : "Unreachable" }
        : {}),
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

  const [merchantNode, demoBuyerNode] = await Promise.all([
    probeNode("MERCHANT_FNN_RPC_URL", createMerchantFiberClient, includeDetails),
    probeNode("DEMO_BUYER_FNN_RPC_URL", createDemoBuyerFiberClient, includeDetails),
  ]);

  const status = merchantNode.online ? "ok" : "degraded";

  return NextResponse.json({
    status,
    currency: process.env.FIBER_CURRENCY ?? "Fibt",
    merchantNode,
    demoBuyerNode,
  });
}
