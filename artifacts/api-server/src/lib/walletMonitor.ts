const CELO_RPC = "https://forno.celo.org";
const CELO_DECIMALS = 18;

const USDT_TOKEN_ADDRESS = "0x48065fbbe25f71c9282ddf5e1cd6d6a887483d5e";
const USDT_DECIMALS = 6;

const WALLETS = {
  depo: {
    name: "Wallet Depo",
    address: "0xcb205d7ca9840393f43941ddeac6a7bf8ded4c5a",
    tokenAddress: USDT_TOKEN_ADDRESS,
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
let lastCheckedBlock = 0;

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
  return BigInt(hex);
}

function balanceOf20(walletAddress: string): string {
  const addr = walletAddress.toLowerCase().replace("0x", "").padStart(64, "0");
  return "0x70a08231" + addr;
}

function transfer20Topic(walletAddress: string): string {
  return "0x000000000000000000000000" + walletAddress.toLowerCase().replace("0x", "");
}

async function fetchCeloPrice(): Promise<number> {
  try {
    const resp = await fetch(
      "https://api.coingecko.com/api/v3/simple/price?ids=celo&vs_currencies=usd",
      { signal: AbortSignal.timeout(8000) }
    );
    if (!resp.ok) return celoUsdPrice;
    const data = await resp.json() as { celo?: { usd?: number } };
    if (data.celo?.usd) {
      celoUsdPrice = data.celo.usd;
    }
    return celoUsdPrice;
  } catch {
    return celoUsdPrice;
  }
}

async function fetchTokenBalance(walletAddress: string, tokenAddress: string, decimals: number): Promise<{ raw: string; usd: number }> {
  try {
    const data = balanceOf20(walletAddress);
    const result = await rpcCall("eth_call", [{ to: tokenAddress, data }, "latest"]) as string;
    const raw = hexToDecimal(result).toString();
    const balance = Number(hexToDecimal(result)) / Math.pow(10, decimals);
    return { raw, usd: balance };
  } catch {
    return { raw: "0", usd: 0 };
  }
}

async function fetchNativeBalance(address: string, price: number): Promise<{ raw: string; usd: number }> {
  try {
    const result = await rpcCall("eth_getBalance", [address, "latest"]) as string;
    const raw = hexToDecimal(result).toString();
    const balance = Number(hexToDecimal(result)) / Math.pow(10, CELO_DECIMALS);
    return { raw, usd: balance * price };
  } catch {
    return { raw: "0", usd: 0 };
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

async function getTxReceipt(txHash: string): Promise<{ from: string; blockNumber: string } | null> {
  try {
    const tx = await rpcCall("eth_getTransactionByHash", [txHash]) as { from?: string; blockNumber?: string } | null;
    if (!tx) return null;
    return { from: tx.from || "unknown", blockNumber: tx.blockNumber || "0x0" };
  } catch {
    return null;
  }
}

async function checkIncomingERC20Transfers(walletKey: WalletKey, address: string, tokenAddress: string, fromBlock: string, price: number, tokenDecimals: number): Promise<Transaction[]> {
  const transactions: Transaction[] = [];
  try {
    const TRANSFER_TOPIC = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
    const toTopic = transfer20Topic(address);

    const logs = await rpcCall("eth_getLogs", [{
      fromBlock,
      toBlock: "latest",
      address: tokenAddress,
      topics: [TRANSFER_TOPIC, null, toTopic],
    }]) as Array<{ transactionHash: string; data: string; blockNumber: string }>;

    if (!Array.isArray(logs)) return transactions;

    const cutoff = Date.now() - 15 * 60 * 1000;

    for (const log of logs) {
      if (seenTxHashes.has(log.transactionHash)) continue;

      const raw = hexToDecimal(log.data).toString();
      const amount = Number(hexToDecimal(log.data)) / Math.pow(10, tokenDecimals);
      let usdValue = walletKey === "depo" ? amount : amount * price;

      if (usdValue < 1000) continue;

      const tx = await getTxReceipt(log.transactionHash);
      const blockTimestamp = await getBlockTimestamp(log.blockNumber);
      const txTime = blockTimestamp * 1000;

      if (txTime < cutoff) continue;

      transactions.push({
        wallet: walletKey,
        hash: log.transactionHash,
        amountUSD: usdValue,
        amountRaw: raw,
        timestamp: new Date(txTime).toISOString(),
        from: tx?.from || "unknown",
      });
    }
  } catch (err) {
    console.error(`[WalletMonitor] ERC20 transfer check error for ${walletKey}:`, err);
  }
  return transactions;
}

async function checkIncomingNativeTransfers(walletKey: WalletKey, address: string, fromBlock: string, price: number): Promise<Transaction[]> {
  const transactions: Transaction[] = [];
  try {
    const cutoff = Date.now() - 15 * 60 * 1000;
    const latestBlock = parseInt((await rpcCall("eth_blockNumber", [])) as string, 16);
    const fromBlockNum = parseInt(fromBlock, 16);
    const checkCount = Math.min(latestBlock - fromBlockNum + 1, 20);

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

        const raw = hexToDecimal(tx.value).toString();
        const celoAmount = Number(hexToDecimal(tx.value)) / Math.pow(10, CELO_DECIMALS);
        const usdValue = celoAmount * price;

        if (usdValue < 1000) continue;

        transactions.push({
          wallet: walletKey,
          hash: tx.hash,
          amountUSD: usdValue,
          amountRaw: raw,
          timestamp: new Date(blockTime).toISOString(),
          from: tx.from,
        });
      }
    }
  } catch (err) {
    console.error(`[WalletMonitor] Native transfer check error for ${walletKey}:`, err);
  }
  return transactions;
}

async function pollWallets() {
  try {
    const price = await fetchCeloPrice();
    const latestBlock = await getLatestBlock();
    const fromBlock = lastCheckedBlock > 0
      ? "0x" + Math.max(lastCheckedBlock - 5, 0).toString(16)
      : "0x" + Math.max(latestBlock - 50, 0).toString(16);

    const [depoBal, usaBal, europaBal] = await Promise.all([
      fetchTokenBalance(WALLETS.depo.address, USDT_TOKEN_ADDRESS, USDT_DECIMALS),
      fetchNativeBalance(WALLETS.usa.address, price),
      fetchNativeBalance(WALLETS.eropa.address, price),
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

    const newTxns: Transaction[] = [];

    if (latestBlock > lastCheckedBlock) {
      const [usaErc20, europaErc20, usaNative, europaNative] = await Promise.all([
        checkIncomingERC20Transfers("usa", WALLETS.usa.address, USDT_TOKEN_ADDRESS, fromBlock, price, USDT_DECIMALS),
        checkIncomingERC20Transfers("eropa", WALLETS.eropa.address, USDT_TOKEN_ADDRESS, fromBlock, price, USDT_DECIMALS),
        checkIncomingNativeTransfers("usa", WALLETS.usa.address, fromBlock, price),
        checkIncomingNativeTransfers("eropa", WALLETS.eropa.address, fromBlock, price),
      ]);
      newTxns.push(...usaErc20, ...europaErc20, ...usaNative, ...europaNative);
    }

    for (const tx of newTxns) {
      seenTxHashes.add(tx.hash);
    }

    if (newTxns.length > 0) {
      cachedTransactions = {
        transactions: [...newTxns, ...cachedTransactions.transactions].slice(0, 50),
        lastChecked: new Date().toISOString(),
      };
      console.log(`[WalletMonitor] NEW TRANSACTIONS: ${newTxns.map(t => `${t.wallet} $${t.amountUSD.toFixed(2)}`).join(", ")}`);
    } else {
      cachedTransactions = {
        ...cachedTransactions,
        lastChecked: new Date().toISOString(),
      };
    }

    lastCheckedBlock = latestBlock;
    console.log(`[WalletMonitor] Polled block=${latestBlock} - Depo: $${depoBal.usd.toFixed(2)}, USA: $${usaBal.usd.toFixed(2)}, Eropa: $${europaBal.usd.toFixed(2)}, CELO=$${price.toFixed(4)}`);
  } catch (err) {
    console.error("[WalletMonitor] Poll error:", err);
  }
}

let pollInterval: NodeJS.Timeout | null = null;

export function startMonitoring(intervalMs = 30000) {
  pollWallets();
  if (pollInterval) clearInterval(pollInterval);
  pollInterval = setInterval(pollWallets, intervalMs);
  console.log(`[WalletMonitor] Started monitoring every ${intervalMs / 1000}s using CELO Forno RPC`);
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
