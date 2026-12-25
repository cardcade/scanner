// A throwaway Postgres for trying the app without Neon. Data lives in .data/.
import { mkdirSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";

mkdirSync(".data", { recursive: true });
const db = await PGlite.create({ dataDir: ".data/pg", extensions: { pg_trgm } });
const server = new PGLiteSocketServer({ db, port: 5433, host: "127.0.0.1", maxConnections: 10 });
await server.start();
console.log("Local database ready: postgres://postgres:postgres@127.0.0.1:5433/postgres");
process.on("SIGINT", async () => { await server.stop(); await db.close(); process.exit(0); });
process.on("SIGTERM", async () => { await server.stop(); await db.close(); process.exit(0); });
