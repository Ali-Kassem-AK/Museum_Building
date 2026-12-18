import { buildApp } from "./app.js";

const port = Number(process.env.PORT ?? 7860);
const host = "0.0.0.0";

const app = await buildApp();
await app.listen({ port, host });
