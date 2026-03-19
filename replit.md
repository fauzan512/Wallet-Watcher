# Workspace

## Overview

CELO Wallet Monitor — Real-time monitoring dashboard for 3 CELO blockchain wallets. Displays live USD balances and sends audio alerts when large incoming transactions ($1000+) are detected.

## Stack

- **Monorepo tool**: pnpm workspaces
- **Node.js version**: 24
- **Package manager**: pnpm
- **TypeScript version**: 5.9
- **API framework**: Express 5
- **Database**: PostgreSQL + Drizzle ORM
- **Validation**: Zod (`zod/v4`), `drizzle-zod`
- **API codegen**: Orval (from OpenAPI spec)
- **Build**: esbuild (CJS bundle)
- **Frontend**: React + Vite, TailwindCSS, Framer Motion, React Query

## Wallets Monitored

- **Depo Wallet**: `0xcb205d7ca9840393f43941ddeac6a7bf8ded4c5a` — tracks USDT token balance (`0x48065fbbe25f71c9282ddf5e1cd6d6a887483d5e`)
- **USA Wallet**: `0x74667d9edd871150ce38ebc26355758ba31f44b5` — tracks native CELO balance
- **Eropa Wallet**: `0x65cc602e616ca786bdb4bab00a6272060f0082fb` — tracks native CELO balance

## Architecture

- **Backend** (`artifacts/api-server`): Polls CELO blockchain every 30s using `forno.celo.org` JSON-RPC. Checks for ERC20 and native CELO transfers. Caches results in memory.
- **Frontend** (`artifacts/celo-monitor`): React dashboard with dark crypto theme. Polls API every 30s. Plays loop audio alerts for incoming $1000+ transactions. USA gets `USA.mp3`, Eropa gets `EROPA.mp3`.
- **CELO Price**: Fetched from CoinGecko API for USD conversion of native CELO.

## Notification Logic

- Audio loops until user clicks "Stop" button on the notification banner
- If new transaction arrives while audio plays, it queues — doesn't interrupt current playback
- Each wallet has distinct banner colors: USA=blue, Eropa=green
- User must click "Start Monitoring" first (browser audio autoplay policy requires user gesture)

## Structure

```text
artifacts-monorepo/
├── artifacts/
│   ├── api-server/             # Express API server
│   │   └── src/lib/walletMonitor.ts  # CELO blockchain polling
│   └── celo-monitor/           # React frontend dashboard
│       └── public/             # USA.mp3, EROPA.mp3 audio files
├── lib/
│   ├── api-spec/               # OpenAPI spec + Orval codegen config
│   ├── api-client-react/       # Generated React Query hooks
│   ├── api-zod/                # Generated Zod schemas from OpenAPI
│   └── db/                     # Drizzle ORM schema + DB connection
├── pnpm-workspace.yaml
├── tsconfig.base.json
└── package.json
```

## Key Scripts

- `pnpm --filter @workspace/api-server run dev` — run API server
- `pnpm --filter @workspace/celo-monitor run dev` — run frontend
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API types
