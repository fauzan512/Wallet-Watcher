import { Router, type IRouter } from "express";
import healthRouter from "./health.js";
import walletsRouter from "./wallets.js";

const router: IRouter = Router();

router.use(healthRouter);
router.use(walletsRouter);

export default router;
