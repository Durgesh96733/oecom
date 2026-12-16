{
  "name": {{project.name}},
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "engines": { "node": ">=22.12.0" },
  "packageManager": "pnpm@10.28.0",
  "scripts": {
    "setup": "prisma generate && prisma db push && tsx prisma/seed.ts",
    "dev": "next dev",
    "build": "prisma generate && next build && node scripts/check-bundle-secrets.mjs",
    "start": "next start",
    "typecheck": "tsc --noEmit",
    "test": "vitest run",
    "db:push": "prisma db push",
    "db:seed": "tsx prisma/seed.ts",
    "check:bundle": "node scripts/check-bundle-secrets.mjs"
  },
  "dependencies": {
    "@libsql/client": "0.18.0",
    "@node-rs/argon2": "2.2.2",
    "@prisma/adapter-libsql": "7.10.1",
    "@prisma/adapter-pg": "7.10.1",
    "@prisma/client": "7.10.1",
    "better-auth": "1.7.29",
    "next": "16.5.0",
    "react": "19.3.1",
    "react-dom": "19.3.1",
    "server-only": "0.0.1",
    "stripe": "23.2.0",
    "zod": "4.6.7"
  },
  "devDependencies": {
    "@tailwindcss/postcss": "4.3.5",
    "@types/node": "22.20.7",
    "@types/react": "19.3.3",
    "@types/react-dom": "19.3.0",
    "prisma": "7.10.1",
    "tailwindcss": "4.3.5",
    "tsx": "4.23.15",
    "typescript": "6.0.3",
    "vitest": "5.1.2"
  },
  "pnpm": {
    "overrides": {
      "effect": "3.22.6"
    }
  }
}
