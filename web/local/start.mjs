// npm run local: the whole app on this computer, with sample data.
import { createServer } from 'vite';
import { openDatabase, serve } from './server.mjs';
import { ADMIN, PASSWORD, seed, SHOP } from './seed.mjs';

const DB_PORT = 54329;
const APP_PORT = Number(process.env.PORT ?? 5174);

console.log('Setting up a local database from supabase/migrations…');
const pg = await openDatabase();
await serve(pg, await seed(pg), DB_PORT);

// These come before web/.env.local, so this never touches the real project.
process.env.VITE_SUPABASE_URL = `http://localhost:${DB_PORT}`;
process.env.VITE_SUPABASE_ANON_KEY = 'local';
// Its own cache folder, so it can run beside `npm run dev`.
const app = await createServer({ cacheDir: 'node_modules/.vite-local', server: { port: APP_PORT, strictPort: true } });
await app.listen();

console.log(`
  Open       http://localhost:${APP_PORT}
  Office     ${ADMIN}
  Shop       ${SHOP}
  Password   ${PASSWORD}  (both)

  Sample data only. Nothing is saved, and the real project isn't touched.
  Press Ctrl+C to stop.
`);
