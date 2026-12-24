import { Router, type Request, type Response } from "express";
import { whisperStatus } from "../lib/whisper.js";

const router = Router();

router.get("/status", (_req: Request, res: Response) => {
  res.json(whisperStatus());
});

export default router;
