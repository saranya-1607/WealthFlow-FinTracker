
/**
 * Development entry point.
 * Uses MongoDB Atlas through the MONGODB_URI environment variable.
 */

async function startDev() {
  console.log("Connecting to MongoDB Atlas...");

  await import("./index");
}

startDev().catch((err) => {
  console.error("Failed to start dev server:", err);
  process.exit(1);
});
