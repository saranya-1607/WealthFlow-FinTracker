import type { Request, Response } from "express";
import { createApp } from "./index";
import { connectDatabase } from "./db/connection";
import { loadEnv } from "./config/env";
import { logger } from "./utils/logger";

const app = createApp();
let databaseConnection: Promise<void> | undefined;

export default async function handler(req: Request, res: Response): Promise<void> {
  try {
    if (!databaseConnection) {
      databaseConnection = connectDatabase(loadEnv().MONGODB_URI);
    }
    await databaseConnection;
  } catch (error) {
    databaseConnection = undefined;
    logger.error(
      { errorName: error instanceof Error ? error.name : "UnknownError" },
      "Context Engineering serverless database initialization failed"
    );
    res.status(503).json({
      success: false,
      error: {
        code: "DATABASE_UNAVAILABLE",
        message: "Context Engineering is temporarily unavailable",
      },
    });
    return;
  }

  app(req, res);
}
