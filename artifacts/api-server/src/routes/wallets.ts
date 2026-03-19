import { Router, type IRouter } from "express";
import {
  GetWalletBalancesResponse,
  GetRecentTransactionsResponse,
} from "@workspace/api-zod";
import { getBalances, getRecentTransactions, getDefaultBalances, forceRefresh } from "../lib/walletMonitor.js";

const router: IRouter = Router();

router.get("/wallets/balances", (_req, res) => {
  const balances = getBalances() ?? getDefaultBalances();
  const data = GetWalletBalancesResponse.parse(balances);
  res.json(data);
});

router.get("/wallets/transactions/recent", (_req, res) => {
  const txns = getRecentTransactions();
  const data = GetRecentTransactionsResponse.parse(txns);
  res.json(data);
});

router.post("/wallets/refresh", async (_req, res) => {
  await forceRefresh();
  const balances = getBalances() ?? getDefaultBalances();
  const data = GetWalletBalancesResponse.parse(balances);
  res.json(data);
});

export default router;
