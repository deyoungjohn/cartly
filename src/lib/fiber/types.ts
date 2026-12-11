export type FiberCurrency = "Fibb" | "Fibt" | "Fibd";

export interface UdtTypeScript {
  code_hash: string;
  hash_type: "data" | "type" | "data1" | "data2";
  args: string;
}

export interface NodeInfoResult {
  version: string;
  commit_hash: string;
  node_id: string;
  node_name?: string;
  addresses: string[];
  chain_hash: string;
  open_channel_auto_accept_min_ckb_funding_amount?: string;
}

export interface ChannelInfo {
  channel_id: string;
  channel_outpoint?: string | { tx_hash?: string; index?: string } | null;
  peer_id: string;
  state: {
    state_name: string;
    state_flags?: string[];
  };
  local_balance: string;
  remote_balance: string;
  funding_udt_type_script?: UdtTypeScript | null;
  enabled: boolean;
}

export interface ListChannelsResult {
  channels: ChannelInfo[];
}

export interface NewInvoiceParams {
  amount: string; // Hex-encoded uint128, e.g. "0x..."
  description?: string;
  currency: FiberCurrency;
  payment_preimage?: string; // 0x + 64 hex chars
  payment_hash?: string; // 0x + 64 hex chars (for Hold Invoices)
  expiry?: string; // Hex-encoded seconds, e.g. "0x384"
  fallback_address?: string;
  final_expiry_delta?: string;
  udt_type_script?: UdtTypeScript;
  hash_algorithm?: "sha256" | "ckb_hash";
}

export interface InvoiceData {
  timestamp: string;
  payment_hash: string;
  attrs: unknown[];
}

export interface InvoiceObject {
  currency: FiberCurrency;
  amount?: string;
  data: InvoiceData;
}

export interface NewInvoiceResult {
  invoice_address: string;
  invoice: InvoiceObject;
}

export type FiberInvoiceStatus =
  | "Open"
  | "Cancelled"
  | "Expired"
  | "Received"
  | "Paid";

export interface GetInvoiceResult {
  invoice_address: string;
  invoice: InvoiceObject;
  status: FiberInvoiceStatus;
}

export interface SendPaymentParams {
  invoice?: string;
  target_pubkey?: string;
  amount?: string;
  payment_hash?: string;
  final_tlc_expiry_delta?: string;
  tlc_expiry_limit?: string;
  keysend?: boolean;
  udt_type_script?: UdtTypeScript;
  allow_self_payment?: boolean;
  custom_records?: Record<string, string>;
  dry_run?: boolean;
}

export type FiberPaymentStatus = "Created" | "Inflight" | "Success" | "Failed";

export interface SendPaymentResult {
  payment_hash: string;
  status: FiberPaymentStatus;
  created_at: string;
  last_updated_at: string;
  failed_error?: string | null;
  fee: string;
  custom_records?: Record<string, string> | null;
}

export interface JsonRpcError {
  code: number;
  message: string;
  data?: unknown;
}

export interface JsonRpcResponse<T> {
  jsonrpc: "2.0";
  id: number | string;
  result?: T;
  error?: JsonRpcError;
}
