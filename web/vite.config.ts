import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // NEXT_PUBLIC_ too, so the keys as Supabase's dashboard prints them work.
  envPrefix: ['VITE_', 'NEXT_PUBLIC_'],
  server: { port: 5173 },
  // The saved cache doesn't notice new files in supabase/migrations, so the database tests would skip them.
  test: { fsModuleCache: false },
});
