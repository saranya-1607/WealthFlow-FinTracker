import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { afterAll, afterEach, beforeAll } from "vitest";

let mongoServer: MongoMemoryServer | undefined;

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  try {
    await mongoose.connect(mongoServer.getUri());
  } catch (error) {
    const server = mongoServer;
    mongoServer = undefined;
    try {
      if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
    } finally {
      await server.stop();
    }
    throw error;
  }
});

afterEach(async () => {
  if (mongoose.connection.readyState !== 1) return;
  const collections = mongoose.connection.collections;
  await Promise.all(Object.values(collections).map((collection) => collection.deleteMany({})));
});

afterAll(async () => {
  try {
    if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
  } finally {
    if (mongoServer) {
      const server = mongoServer;
      mongoServer = undefined;
      await server.stop();
    }
  }
});
