import { connectDB } from "../config/database";
import { seedDefaultCategories } from "../seeds/categories.seed";

let seedPromise: Promise<void> | undefined;

export async function initializeDatabase(): Promise<void> {
  await connectDB();

  if (!seedPromise) {
    seedPromise = seedDefaultCategories().catch((error: unknown) => {
      seedPromise = undefined;
      throw error;
    });
  }

  await seedPromise;
}
