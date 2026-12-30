import mongoose from "mongoose";
import { describe, expect, it } from "vitest";
import { Category } from "../models/category.model";
import { initializeDatabase } from "../services/database-init.service";

describe("initializeDatabase", () => {
  it("connects and seeds default categories once for concurrent callers", async () => {
    await Promise.all([initializeDatabase(), initializeDatabase()]);

    expect(mongoose.connection.readyState).toBe(1);
    expect(await Category.countDocuments({ isDefault: true })).toBe(20);
  });
});
