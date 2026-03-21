const CELO_RPC = "https://forno.celo.org";

const USDT_TOKEN = "0x48065fbbe25f71c9282ddf5e1cd6d6a887483d5e";
const USDC_TOKEN = "0xceba9300f2b948710d2653dd7b07f33a8b32118c";

const WALLETS = {
  depo: {
    name: "Depo USDT",
    address: "0xcb205d7ca9840393f43941ddeac6a7bf8ded4c5a",
    tokenAddress: USDT_TOKEN,
    tokenSymbol: "USDT",
    decimals: 6,
  },
  depoUsdc: {
    name: "Depo USDC",
    address: "0xcb205d7ca9840393f43941ddeac6a7bf8ded4c5a",
    tokenAddress: USDC_TOKEN,
    tokenSymbol: "USDC",
    decimals: 6,
  },
  usa: {
    name: "Wallet USA",
    address: "0x74667d9edd871150ce38ebc26355758ba31f44b5",
    tokenAddress: USDC_TOKEN,
    tokenSymbol: "USDC",
    decimals: 6,
  },
  eropa: {
    name: "Wallet Eropa",
    address: "0x65cc602e616ca786bdb4bab00a6272060f0082fb",
    tokenAddress: USDC_TOKEN,
    tokenSymbol: "USDC",
    decimals: 6,
  },
} as const;

type WalletKey = keyof typeof WALLETS;

interface WalletInfo {
  name: string;
  address: string;
  balanceUSD: number;
  balanceRaw: string;
  lastUpdated: string;
}

interface Transaction {
  wallet: string;
  hash: string;
  amountUSD: number;
  amountRaw: string;
  timestamp: string;
  from: string;
  tokenSymbol: string;
}

interface WalletBalances {
  depo: WalletInfo;
  depoUsdc: WalletInfo;
  usa: WalletInfo;
  eropa: WalletInfo;
  lastPolled: string;
}

interface RecentTransactions {
  transactions: Transaction[];
  lastChecked: string;
}

let cachedBalances: WalletBalances | null = null;
let cachedTransactions: RecentTransactions = {
  transactions: [],
  lastChecked: new Date().toISOString(),
};

const seenTxHashes = new Set<string>();
let lastCheckedBlock = 0;
let isPolling = false;

async function rpcCall(method: string, params: unknown[]): Promise<unknown> {
  const resp = await fetch(CELO_RPC, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", method, params, id: 1 }),
    signal: AbortSignal.timeout(10000),
  });
  const data = await resp.json() as { result?: unknown; error?: unknown };
  if (data.error) throw new Error(`RPC error: ${JSON.stringify(data.error)}`);
  return data.result;
}

function hexToBigInt(hex: string): bigint {
  if (!hex || hex === "0x") return 0n;
  return BigInt(hex);
}

function balanceOfData(walletAddress: string): string {
  const addr = walletAddress.toLowerCase().replace("0x", "").padStart(64, "0");
  return "0x70a08231" + addr;
}

function toTransferTopic(walletAddress: string): string {
  return "0x000000000000000000000000" + walletAddress.toLowerCase().replace("0x", "");
}

async function fetchTokenBalance(walletAddress: string, tokenAddress: string, decimals: number): Promise<{ usd: number; raw: string }> {
  try {
    const data = balanceOfData(walletAddress);
    const result = await rpcCall("eth_call", [{ to: tokenAddress, data }, "latest"]) as string;
    if (!result || result === "0x") return { usd: 0, raw: "0" };
    const raw = hexToBigInt(result).toString();
    const usd = Number(hexToBigInt(result)) / Math.pow(10, decimals);
    return { usd, raw };
  } catch {
    return { usd: 0, raw: "0" };
  }
}

async function getLatestBlock(): Promise<number> {
  try {
    const result = await rpcCall("eth_blockNumber", []) as string;
    return parseInt(result, 16);
  } catch {
    return 0;
  }
}

async function getBlockTimestamp(blockHex: string): Promise<number> {
  try {
    const block = await rpcCall("eth_getBlockByNumber", [blockHex, false]) as { timestamp?: string } | null;
    if (!block?.timestamp) return Date.now() / 1000;
    return parseInt(block.timestamp, 16);
  } catch {
    return Date.now() / 1000;
  }
}

async function getTxFrom(txHash: string): Promise<string> {
  try {
    const tx = await rpcCall("eth_getTransactionByHash", [txHash]) as { from?: string } | null;
    return tx?.from || "unknown";
  } catch {
    return "unknown";
  }
}

async function checkIncomingERC20(
  walletKey: WalletKey,
  address: string,
  tokenAddress: string,
  tokenSymbol: string,
  decimals: number,
  fromBlock: string,
  minUSD: number,
): Promise<Transaction[]> {
  const TRANSFER_TOPIC = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
  const toTopic = toTransferTopic(address);
  const cutoffMs = Date.now() - 5 * 60 * 1000;
  const results: Transaction[] = [];

  try {
    const logs = await rpcCall("eth_getLogs", [{
      fromBlock,
      toBlock: "latest",
      address: tokenAddress,
      topics: [TRANSFER_TOPIC, null, toTopic],
    }]) as Array<{ transactionHash: string; data: string; blockNumber: string }>;

    if (!Array.isArray(logs)) return results;

    for (const log of logs) {
      if (seenTxHashes.has(log.transactionHash)) continue;
      const blockTimestamp = await getBlockTimestamp(log.blockNumber);
      const txTimeMs = blockTimestamp * 1000;
      if (txTimeMs < cutoffMs) continue;

      const raw = hexToBigInt(log.data).toString();
      const amount = Number(hexToBigInt(log.data)) / Math.pow(10, decimals);
      if (amount < minUSD) continue;

      const from = await getTxFrom(log.transactionHash);
      results.push({
        wallet: walletKey,
        hash: log.transactionHash,
        amountUSD: amount,
        amountRaw: raw,
        timestamp: new Date(txTimeMs).toISOString(),
        from,
        tokenSymbol,
      });
    }
  } catch (err) {
    console.error(`[WalletMonitor] ERC20 check error (${walletKey}):`, err);
  }
  return results;
}

async function pollWallets() {
  if (isPolling) return;
  isPolling = true;
  try {
    const latestBlock = await getLatestBlock();
    const fromBlock = lastCheckedBlock > 0
      ? "0x" + Math.max(lastCheckedBlock - 2, 0).toString(16)
      : "0x" + Math.max(latestBlock - 20, 0).toString(16);

    const [depoBal, depoUsdcBal, usaBal, europaBal] = await Promise.all([
      fetchTokenBalance(WALLETS.depo.address, WALLETS.depo.tokenAddress, WALLETS.depo.decimals),
      fetchTokenBalance(WALLETS.depoUsdc.address, WALLETS.depoUsdc.tokenAddress, WALLETS.depoUsdc.decimals),
      fetchTokenBalance(WALLETS.usa.address, WALLETS.usa.tokenAddress, WALLETS.usa.decimals),
      fetchTokenBalance(WALLETS.eropa.address, WALLETS.eropa.tokenAddress, WALLETS.eropa.decimals),
    ]);

    cachedBalances = {
      depo: { name: WALLETS.depo.name, address: WALLETS.depo.address, balanceUSD: depoBal.usd, balanceRaw: depoBal.raw, lastUpdated: new Date().toISOString() },
      depoUsdc: { name: WALLETS.depoUsdc.name, address: WALLETS.depoUsdc.address, balanceUSD: depoUsdcBal.usd, balanceRaw: depoUsdcBal.raw, lastUpdated: new Date().toISOString() },
      usa: { name: WALLETS.usa.name, address: WALLETS.usa.address, balanceUSD: usaBal.usd, balanceRaw: usaBal.raw, lastUpdated: new Date().toISOString() },
      eropa: { name: WALLETS.eropa.name, address: WALLETS.eropa.address, balanceUSD: europaBal.usd, balanceRaw: europaBal.raw, lastUpdated: new Date().toISOString() },
      lastPolled: new Date().toISOString(),
    };

    if (latestBlock > lastCheckedBlock) {
      const [usaIncoming, europaIncoming, depoUsdt, depoUsdc] = await Promise.all([
        checkIncomingERC20("usa", WALLETS.usa.address, WALLETS.usa.tokenAddress, WALLETS.usa.tokenSymbol, WALLETS.usa.decimals, fromBlock, 1000),
        checkIncomingERC20("eropa", WALLETS.eropa.address, WALLETS.eropa.tokenAddress, WALLETS.eropa.tokenSymbol, WALLETS.eropa.decimals, fromBlock, 1000),
        checkIncomingERC20("depo", WALLETS.depo.address, WALLETS.depo.tokenAddress, WALLETS.depo.tokenSymbol, WALLETS.depo.decimals, fromBlock, 1000),
        checkIncomingERC20("depoUsdc", WALLETS.depoUsdc.address, WALLETS.depoUsdc.tokenAddress, WALLETS.depoUsdc.tokenSymbol, WALLETS.depoUsdc.decimals, fromBlock, 1000),
      ]);

      const newTxns = [...usaIncoming, ...europaIncoming, ...depoUsdt, ...depoUsdc];
      for (const tx of newTxns) seenTxHashes.add(tx.hash);

      if (newTxns.length > 0) {
        cachedTransactions = {
          transactions: [...newTxns, ...cachedTransactions.transactions].slice(0, 50),
          lastChecked: new Date().toISOString(),
        };
        console.log(`[WalletMonitor] NEW: ${newTxns.map(t => `${t.wallet}(${t.tokenSymbol}) $${t.amountUSD.toFixed(2)}`).join(", ")}`);
      } else {
        cachedTransactions = { ...cachedTransactions, lastChecked: new Date().toISOString() };
      }
    }

    lastCheckedBlock = latestBlock;
    console.log(`[WalletMonitor] block=${latestBlock} | DepoUSDT: $${depoBal.usd.toFixed(2)} | DepoUSDC: $${depoUsdcBal.usd.toFixed(2)} | USA: $${usaBal.usd.toFixed(2)} | Eropa: $${europaBal.usd.toFixed(2)}`);
  } catch (err) {
    console.error("[WalletMonitor] Poll error:", err);
  } finally {
    isPolling = false;
  }
}

let pollInterval: NodeJS.Timeout | null = null;

export function startMonitoring(intervalMs = 30000) {
  pollWallets();
  if (pollInterval) clearInterval(pollInterval);
  pollInterval = setInterval(pollWallets, intervalMs);
  console.log(`[WalletMonitor] Started, polling every ${intervalMs / 1000}s`);
}

export async function forceRefresh(): Promise<void> {
  await pollWallets();
}

export function getBalances(): WalletBalances | null {
  return cachedBalances;
}

export function getRecentTransactions(): RecentTransactions {
  return cachedTransactions;
}

export function getDefaultBalances(): WalletBalances {
  const now = new Date().toISOString();
  return {
    depo: { name: WALLETS.depo.name, address: WALLETS.depo.address, balanceUSD: 0, balanceRaw: "0", lastUpdated: now },
    depoUsdc: { name: WALLETS.depoUsdc.name, address: WALLETS.depoUsdc.address, balanceUSD: 0, balanceRaw: "0", lastUpdated: now },
    usa: { name: WALLETS.usa.name, address: WALLETS.usa.address, balanceUSD: 0, balanceRaw: "0", lastUpdated: now },
    eropa: { name: WALLETS.eropa.name, address: WALLETS.eropa.address, balanceUSD: 0, balanceRaw: "0", lastUpdated: now },
    lastPolled: now,
  };
}
