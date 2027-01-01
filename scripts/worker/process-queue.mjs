import { processQueue } from "../../src/server/screening.ts";
if (process.env.STORAGE_MODE !== "firestore")
  throw new Error("Use on-demand screening for in-memory sessions.");
await processQueue();
