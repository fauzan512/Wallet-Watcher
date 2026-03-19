import express, { type Express } from "express";
import cors from "cors";
import router from "./routes/index.js";
import { startMonitoring } from "./lib/walletMonitor.js";

const app: Express = express();

app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.use("/api", router);

startMonitoring(30000);

export default app;
