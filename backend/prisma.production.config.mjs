import { defineConfig } from 'prisma/config';

// Offline build only: no env loader, datasource URL, introspection or DB target.
// Generate the existing transition client; runtime requires the admitted adapter.
export default defineConfig({ schema: 'prisma/transition/schema.prisma' });
