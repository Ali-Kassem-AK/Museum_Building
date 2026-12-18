import { createRealtimeServer } from "./server.js";

const port = Number(process.env.PORT ?? 7860);
const handle = await createRealtimeServer(port);
console.log(`[museum-realtime] listening on http://0.0.0.0:${handle.port}`);
