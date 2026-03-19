const CELO_RPC = "https://forno.celo.org";
const CELO_DECIMALS = 18;

const KNOWN_TOKENS: { address: string; symbol: string; decimals: number; isStable: boolean }[] = [
  { address: "0x48065fbbe25f71c9282ddf5e1cd6d6a887483d5e", symbol: "USDT", decimals: 6, isStable: true },
  { address: "0xcebA9300f2b948710d2653dD7B07f33A8B32118C", symbol: "USDC", decimals: 6, isStable: true },
  { address: "0x765DE816845861e75A25fCA122bb6898B8B1282a", symbol: "cUSD", decimals: 18, isStable: true },
  { address: "0xD8763CBa276a3738E6DE85b4b3bF5FDed6D6cA73", symbol: "cEUR", decimals: 18, isStable: false },
  { address: "0xe8537a3d056DA446677B9E9d6c5dB704EaAb4787", symbol: "cREAL", decimals: 18, isStable: false },
];

const DEPO_TOKEN = "0x48065fbbe25f71c9282ddf5e1cd6d6a887483d5e";

const WALLETS = {
  depo: {
    name: "Wallet Depo",
    address: "0xcb205d7ca9840393f43941ddeac6a7bf8ded4c5a",
    tokenAddress: DEPO_TOKEN,
    isToken: true,
  },
  usa: {
    name: "Wallet USA",
    address: "0x74667d9edd871150ce38ebc26355758ba31f44b5",
    tokenAddress: null,
    isToken: false,
  },
  eropa: {
    name: "Wallet Eropa",
    address: "0x65cc602e616ca786bdb4bab00a6272060f0082fb",
    tokenAddress: null,
    isToken: false,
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
}

interface WalletBalances {
  depo: WalletInfo;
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

let seenTxHashes = new Set<string>();
let celoUsdPrice = 0.75;
let eurUsdRate = 1.08;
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

function hexToDecimal(hex: string): bigint {
  if (!hex || hex === "0x") return 0n;
  return BigInt(hex);
}

function balanceOf20(walletAddress: string): string {
  const addr = walletAddress.toLowerCase().replace("0x", "").padStart(64, "0");
  return "0x70a08231" + addr;
}

function transfer20ToTopic(walletAddress: string): string {
  return "0x000000000000000000000000" + walletAddress.toLowerCase().replace("0x", "");
}

async function fetchPrices(): Promise<void> {
  try {
    const resp = await fetch(
      "https://api.coingecko.com/api/v3/simple/price?ids=celo,euro&vs_currencies=usd",
      { signal: AbortSignal.timeout(8000) }
    );
    if (!resp.ok) return;
    const data = await resp.json() as { celo?: { usd?: number }; euro?: { usd?: number } };
    if (data.celo?.usd) celoUsdPrice = data.celo.usd;
    if (data.euro?.usd) eurUsdRate = data.euro.usd;
  } catch {
    // Keep old price
  }
}

async function fetchTokenBalance(walletAddress: string, tokenAddress: string, decimals: number): Promise<number> {
  try {
    const data = balanceOf20(walletAddress);
    const result = await rpcCall("eth_call", [{ to: tokenAddress, data }, "latest"]) as string;
    if (!result || result === "0x") return 0;
    return Number(hexToDecimal(result)) / Math.pow(10, decimals);
  } catch {
    return 0;
  }
}

async function fetchNativeBalance(address: string): Promise<number> {
  try {
    const result = await rpcCall("eth_getBalance", [address, "latest"]) as string;
    return Number(hexToDecimal(result)) / Math.pow(10, CELO_DECIMALS);
  } catch {
    return 0;
  }
}

async function fetchTotalUSDBalance(address: string, isDepo: boolean, depoTokenAddress?: string): Promise<{ usd: number; raw: string }> {
  if (isDepo && depoTokenAddress) {
    const bal = await fetchTokenBalance(address, depoTokenAddress, 6);
    const rawVal = Math.round(bal * 1e6).toString();
    return { usd: bal, raw: rawVal };
  }

  const [nativeCelo, ...tokenBalances] = await Promise.all([
    fetchNativeBalance(address),
    ...KNOWN_TOKENS.map(async (token) => {
      const bal = await fetchTokenBalance(address, token.address, token.decimals);
      let usd = 0;
      if (token.isStable) {
        if (token.symbol === "cEUR") {
          usd = bal * eurUsdRate;
        } else {
          usd = bal;
        }
      } else {
        usd = bal * celoUsdPrice;
      }
      return { bal, usd, symbol: token.symbol };
    }),
  ]);

  const nativeUSD = nativeCelo * celoUsdPrice;
  const tokensUSD = tokenBalances.reduce((sum, t) => sum + t.usd, 0);
  const totalUSD = nativeUSD + tokensUSD;
  const raw = Math.round(nativeCelo * 1e18).toString();

  return { usd: totalUSD, raw };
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

async function checkIncomingERC20Transfers(
  walletKey: WalletKey,
  address: string,
  fromBlock: string,
): Promise<Transaction[]> {
  const transactions: Transaction[] = [];
  const TRANSFER_TOPIC = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
  const toTopic = transfer20ToTopic(address);
  const cutoff = Date.now() - 15 * 60 * 1000;

  for (const token of KNOWN_TOKENS) {
    try {
      const logs = await rpcCall("eth_getLogs", [{
        fromBlock,
        toBlock: "latest",
        address: token.address,
        topics: [TRANSFER_TOPIC, null, toTopic],
      }]) as Array<{ transactionHash: string; data: string; blockNumber: string }>;

      if (!Array.isArray(logs)) continue;

      for (const log of logs) {
        if (seenTxHashes.has(log.transactionHash)) continue;

        const blockTimestamp = await getBlockTimestamp(log.blockNumber);
        const txTime = blockTimestamp * 1000;
        if (txTime < cutoff) continue;

        const raw = hexToDecimal(log.data).toString();
        const amount = Number(hexToDecimal(log.data)) / Math.pow(10, token.decimals);
        let usdValue = 0;
        if (token.isStable) {
          usdValue = token.symbol === "cEUR" ? amount * eurUsdRate : amount;
        } else {
          usdValue = amount * celoUsdPrice;
        }

        if (usdValue < 1000) continue;

        const from = await getTxFrom(log.transactionHash);
        transactions.push({
          wallet: walletKey,
          hash: log.transactionHash,
          amountUSD: usdValue,
          amountRaw: raw,
          timestamp: new Date(txTime).toISOString(),
          from,
        });
      }
    } catch {
      // Ignore per-token errors
    }
  }
  return transactions;
}

async function checkIncomingNativeCelo(
  walletKey: WalletKey,
  address: string,
  fromBlock: string,
): Promise<Transaction[]> {
  const transactions: Transaction[] = [];
  try {
    const cutoff = Date.now() - 15 * 60 * 1000;
    const latestBlock = parseInt((await rpcCall("eth_blockNumber", [])) as string, 16);
    const fromBlockNum = parseInt(fromBlock, 16);
    const checkCount = Math.min(latestBlock - fromBlockNum + 1, 15);

    for (let i = 0; i < checkCount; i++) {
      const blockNum = latestBlock - i;
      const blockHex = "0x" + blockNum.toString(16);
      const block = await rpcCall("eth_getBlockByNumber", [blockHex, true]) as {
        transactions: Array<{ hash: string; to: string | null; from: string; value: string }>;
        timestamp: string;
      } | null;

      if (!block?.transactions) continue;
      const blockTime = parseInt(block.timestamp, 16) * 1000;
      if (blockTime < cutoff) break;

      for (const tx of block.transactions) {
        if (!tx.to || tx.to.toLowerCase() !== address.toLowerCase()) continue;
        if (seenTxHashes.has(tx.hash)) continue;

        const celoAmount = Number(hexToDecimal(tx.value)) / Math.pow(10, CELO_DECIMALS);
        const usdValue = celoAmount * celoUsdPrice;
        if (usdValue < 1000) continue;

        transactions.push({
          wallet: walletKey,
          hash: tx.hash,
          amountUSD: usdValue,
          amountRaw: tx.value,
          timestamp: new Date(blockTime).toISOString(),
          from: tx.from,
        });
      }
    }
  } catch (err) {
    console.error(`[WalletMonitor] Native CELO check error for ${walletKey}:`, err);
  }
  return transactions;
}

async function pollWallets() {
  if (isPolling) return;
  isPolling = true;
  try {
    await fetchPrices();
    const latestBlock = await getLatestBlock();
    const fromBlock = lastCheckedBlock > 0
      ? "0x" + Math.max(lastCheckedBlock - 5, 0).toString(16)
      : "0x" + Math.max(latestBlock - 50, 0).toString(16);

    const [depoBal, usaBal, europaBal] = await Promise.all([
      fetchTotalUSDBalance(WALLETS.depo.address, true, WALLETS.depo.tokenAddress),
      fetchTotalUSDBalance(WALLETS.usa.address, false),
      fetchTotalUSDBalance(WALLETS.eropa.address, false),
    ]);

    cachedBalances = {
      depo: {
        name: WALLETS.depo.name,
        address: WALLETS.depo.address,
        balanceUSD: depoBal.usd,
        balanceRaw: depoBal.raw,
        lastUpdated: new Date().toISOString(),
      },
      usa: {
        name: WALLETS.usa.name,
        address: WALLETS.usa.address,
        balanceUSD: usaBal.usd,
        balanceRaw: usaBal.raw,
        lastUpdated: new Date().toISOString(),
      },
      eropa: {
        name: WALLETS.eropa.name,
        address: WALLETS.eropa.address,
        balanceUSD: europaBal.usd,
        balanceRaw: europaBal.raw,
        lastUpdated: new Date().toISOString(),
      },
      lastPolled: new Date().toISOString(),
    };

    if (latestBlock > lastCheckedBlock) {
      const [usaErc20, europaErc20, usaNative, europaNative] = await Promise.all([
        checkIncomingERC20Transfers("usa", WALLETS.usa.address, fromBlock),
        checkIncomingERC20Transfers("eropa", WALLETS.eropa.address, fromBlock),
        checkIncomingNativeCelo("usa", WALLETS.usa.address, fromBlock),
        checkIncomingNativeCelo("eropa", WALLETS.eropa.address, fromBlock),
      ]);

      const newTxns = [...usaErc20, ...europaErc20, ...usaNative, ...europaNative];
      for (const tx of newTxns) seenTxHashes.add(tx.hash);

      if (newTxns.length > 0) {
        cachedTransactions = {
          transactions: [...newTxns, ...cachedTransactions.transactions].slice(0, 50),
          lastChecked: new Date().toISOString(),
        };
        console.log(`[WalletMonitor] NEW TXNs: ${newTxns.map(t => `${t.wallet} $${t.amountUSD.toFixed(2)}`).join(", ")}`);
      } else {
        cachedTransactions = { ...cachedTransactions, lastChecked: new Date().toISOString() };
      }
    }

    lastCheckedBlock = latestBlock;
    console.log(`[WalletMonitor] block=${latestBlock} | Depo: $${depoBal.usd.toFixed(2)} | USA: $${usaBal.usd.toFixed(2)} | Eropa: $${europaBal.usd.toFixed(2)} | CELO=$${celoUsdPrice.toFixed(4)}`);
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
    usa: { name: WALLETS.usa.name, address: WALLETS.usa.address, balanceUSD: 0, balanceRaw: "0", lastUpdated: now },
    eropa: { name: WALLETS.eropa.name, address: WALLETS.eropa.address, balanceUSD: 0, balanceRaw: "0", lastUpdated: now },
    lastPolled: now,
  };
}
