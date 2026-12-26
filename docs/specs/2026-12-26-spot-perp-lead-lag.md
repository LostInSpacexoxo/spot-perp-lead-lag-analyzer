# Spot and perpetual lead/lag v0.1.0

## Goal
Ship a read-only Node 20+ TypeScript ESM library and CLI for comparing price discovery across ten Siebly SDKs.

## Decisions
- Use public SDK candles, preserve SDK defaults and attribution, and omit order planning. Isolate individual market failures and report actual instruments. No implicit quote conversion.
- Align closed UTC bars on a regular grid. Preserve gaps and compute adjacent log returns only. Positive lag means the first series leads. Compare all pairs, rank leaders, and include spot/perpetual basis and directional predictive regression.
- Provide table, JSON and CSV reports. Keep help and the venue list offline.

## Acceptance criteria
- All ten venues have spot and perpetual adapters and independent diagnostics. The CLI and library share analysis and formatting.
- Synthetic data recovers a known delay. Constant, missing and insufficient observations produce explicit unavailable statistics.
- Offline SDK order fixtures verify attribution without sending orders. Live reads require explicit opt-in.
- The MIT package contains built ESM, declarations, CLI and usage documentation.

## Test plan
Run typecheck, lint, build and offline tests including numerical, CLI, adapter and signed request fixtures. Check rejection of ungated live tests. Pack, inspect, install and smoke-test the CLI and module in a temporary project. Leave live network checks to an authorized environment.
