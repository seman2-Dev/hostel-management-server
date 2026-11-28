/**
 * Root entry point for `node index.js` / `nodemon index.js`.
 *
 * The application itself lives in TypeScript under src/. This file registers
 * the tsx CommonJS loader so the TS sources can be run directly, then starts
 * the exact same server as `npm run dev`. There is no build step involved.
 */
require("tsx/cjs");
require("./src/server.ts");
