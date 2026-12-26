# spot-perp-lead-lag-analyzer

```sh
npm install spot-perp-lead-lag-analyzer
npx spot-perp-lead-lag-analyzer analyze --symbol BTC/USDT --exchanges binance,bybit
```

**Hyperliquid attribution** — [@siebly/hyperliquid-api](https://www.npmjs.com/package/@siebly/hyperliquid-api) uses referral code **SIEBLY** and supports a main-wallet **0.1% builder-fee approval**. The SDK includes its builder on orders after confirmation of approval. This analyzer only requests public data. It never submits orders, sets referrals, requests approval or reads wallet keys. See the [SDK’s referral and builder details](https://github.com/sieblyio/hyperliquid-api#referral--builder-codes-4-fee-discount).

To install from GitHub with npm and Git instead, run

```sh
npm install github:LostInSpacexoxo/spot-perp-lead-lag-analyzer
```

Node.js 20+ · TypeScript ESM · MIT. The CLI compares closed spot and perpetual candles across venues. The library can also analyze your own price series offline. There is no trading mode, telemetry or postinstall script.

## CLI

```sh
npx spot-perp-lead-lag-analyzer --help
npx spot-perp-lead-lag-analyzer exchanges
npx spot-perp-lead-lag-analyzer analyze --symbol BTC/USDT --exchanges all --interval 1m --limit 120 --max-lag 5 --format table
npx spot-perp-lead-lag-analyzer analyze --symbol BTC/USDT --exchanges binance,bybit --format json
npx spot-perp-lead-lag-analyzer matrix --symbol BTC/USDT --exchanges binance,bybit,okx --interval 5m --limit 120 --max-lag 5 --format csv
```

The first two commands work offline. The output of `exchanges` is

```text
gateio
kucoin
coinbase
hyperliquid
kraken
htx
binance
bybit
okx
bitget
```

Both analysis commands require `--symbol BASE/QUOTE`. They accept the same options.

| Option | Default | Values |
| --- | --- | --- |
| `--exchanges` | `all` | Comma-separated IDs from the list above or `all` |
| `--interval` | `1m` | `1m`, `5m`, `15m`, `30m`, `1h` |
| `--limit` | `120` | 4–299 closed buckets. The upper bound leaves room for an open candle in a 300-row request. |
| `--max-lag` | `5` | Integer from 0 to limit minus 4. The default shrinks for small windows. |
| `--format` | `table` | Markdown `table`, `json` or `csv` |

`matrix` shows each unordered market pair across all lag columns. `analyze` adds peaks, directional prediction, basis and rankings. JSON analysis includes each lag's sample count. CSV uses a single header with a `section` column. Missing statistics appear as a dash in tables, `null` in JSON and empty fields in CSV.

Every successful market lists its native instrument and bar count. The CLI reports skipped markets and keeps usable pairs, including spot-only or perp-only comparisons. Exit status is nonzero for invalid input or when no pair has a defined correlation. In the latter case the report still goes to stdout and the diagnostic to stderr.

### Reproduce a one-bar lead offline

From a checkout, the following commands replay synthetic candles through the real Binance SDK using a local mock transport. The fixture shifts the perpetual close by one bar. Here is the CLI output from that run.

```sh
npm ci
node --import ./test/offline.mjs dist/cli.js analyze --symbol BTC/USDT --exchanges binance --limit 12 --max-lag 2
```

```text
## BTC/USDT · 1m · ±2 bars

### Markets
| exchange | market | instrument | bars |
| --- | --- | --- | --- |
| binance | spot | BTCUSDT | 12 |
| binance | perp | BTCUSDT | 12 |

### Pairs
| a | b | peakLag | peakCorrelation | asymmetry | leader | lagger | aPredictsB | bPredictsA | peakSamples |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| binance:spot | binance:perp | 1 | 1 | 0.0411673 | binance:spot | binance:perp | 1 | 0.000305417 | 10 |

### Basis (fraction)
| spot | perp | samples | mean | std | zScore | halfLife |
| --- | --- | --- | --- | --- | --- | --- |
| binance:spot | binance:perp | 12 | -0.0108433 | 0.0153636 | -0.44624 | — |

### Market ranking
| id | wins | losses | net |
| --- | --- | --- | --- |
| binance:spot | 1 | 0 | 1 |
| binance:perp | 0 | 1 | -1 |

### Venue ranking
| id | wins | losses | net |
| --- | --- | --- | --- |
| binance | 0 | 0 | 0 |

### Correlations
| a | b | lag-2 | lag-1 | lag0 | lag+1 | lag+2 |
| --- | --- | --- | --- | --- | --- | --- |
| binance:spot | binance:perp | -0.507888 | 0.623162 | -0.780041 | 1 | -0.802391 |
```

## ESM library

```js
import { scan, formatReport } from 'spot-perp-lead-lag-analyzer'

const report = await scan({
  symbol: 'BTC/USDT',
  exchanges: ['binance', 'bybit'],
  interval: '1m',
  limit: 120,
  maxLag: 5
})
console.log(formatReport(report, 'table', 'matrix'))
console.log(report.pairs, report.basis, report.issues)
```

Use `fetchMarkets({ symbol, exchanges, interval, limit })` for normalized candle series, instrument IDs and diagnostics. Pass the resulting `series` or your own data to `analyze`. Supply UTC bucket start times in **milliseconds** and positive closes in the same quote currency.

```js
import { analyze } from 'spot-perp-lead-lag-analyzer'

const candles = prices => prices.map((close, i) => ({ time: i * 60000, close }))
const result = analyze([
  { exchange: 'a', market: 'spot', candles: candles([100, 102, 101, 104, 102, 105]) },
  { exchange: 'b', market: 'perp', candles: candles([99, 100, 102, 101, 104, 102]) }
], { interval: '1m', maxLag: 1 })
console.log(result.pairs[0].peakLag) // 1
```

Other exports include `logReturns(prices)`, `crossCorrelation(aReturns, bReturns, maxLag)`, `predictability(sourceReturns, targetReturns)` and `basisStats(spotPrices, perpPrices)`. Use `null` to preserve missing slots. Local analysis supports up to 100,000 time buckets and 1,000 lag steps on each side.

## Reading the numbers

- **Alignment** uses a shared UTC grid and the latest valid close in each bucket. Public reads exclude the open bucket. Returns are `ln(close[t] / close[t-1])`. A missing close invalidates both adjacent returns. No forward filling or time compression occurs.
- **Correlation** at lag k compares A[t] with B[t+k] using Pearson correlation over finite return pairs. Each lag needs three observations and variation on both sides. A positive peak lag means A leads B. The highest signed correlation wins, with ties resolved toward zero. Mirrored ties have no direction. Only a positive peak away from zero awards a win.
- **Asymmetry** averages `r(+k) - r(-k)` across valid mirrored lags for k > 0. Its range is −2 to 2. Positive values favor A. Rankings sort by wins minus losses, then wins, then ID. Venue counts exclude pairs from the same exchange.
- **Granger-style prediction** uses a one-bar regression with an intercept. `aPredictsB` is the partial R² from adding A[t-1] to a model for B[t] already using B[t-1]. The reverse score swaps A and B. These are in-sample, require four complete rows and are undefined for singular fits. They do not establish causality or statistical significance. Searching many lags or using very short overlaps can inflate apparent peaks.
- **Basis** is `perp / spot - 1` for each spot/perpetual combination. Multiply by 10,000 for basis points. The report uses population standard deviation and the last overlapping observation's z-score. Half-life in bars is `ln(0.5) / ln(phi)`, using the AR(1) slope with an intercept over adjacent basis observations. It is only reported for 0 < phi < 1.

## Market coverage and SDKs

All market reads go through the Siebly SDKs. Their typed clients handle venue-specific request formats and responses. The SDKs also provide signing and WebSocket reconnect logic for applications that need those features. This package uses public candle methods, leaves SDK attribution intact and uses the SDK's fetch transport hook. The test suite checks signed requests in memory using ephemeral signing material.

The analyzer never converts quote currencies. Try BTC/USDT for linear USDT markets, BTC/USD for Kraken derivatives and BTC/USDC for Hyperliquid and Coinbase Global derivatives. Listings, regional access and historical coverage vary. Hyperliquid spot resolves the token pair using metadata and accepts UBTC for BTC when needed. Its native perpetual is compared in the USDC group. Wrapped assets can introduce tracking differences.

| Venue | npm | GitHub | Instrument example or convention |
| --- | --- | --- | --- |
| Gate.io | [gateio-api](https://www.npmjs.com/package/gateio-api) | [sieblyio/gateio-api](https://github.com/sieblyio/gateio-api) | BTC_USDT |
| KuCoin | [kucoin-api](https://www.npmjs.com/package/kucoin-api) | [sieblyio/kucoin-api](https://github.com/sieblyio/kucoin-api) | BTC-USDT and XBTUSDTM |
| Coinbase | [coinbase-api](https://www.npmjs.com/package/coinbase-api) | [sieblyio/coinbase-api](https://github.com/sieblyio/coinbase-api) | Advanced Trade spot and [BTC_USDC-PERPETUAL](https://docs.cdp.coinbase.com/coinbase-app/advanced-trade-apis/guides/derivatives/technical) |
| Hyperliquid | [@siebly/hyperliquid-api](https://www.npmjs.com/package/@siebly/hyperliquid-api) | [sieblyio/hyperliquid-api](https://github.com/sieblyio/hyperliquid-api) | Spot metadata and native BTC |
| Kraken | [@siebly/kraken-api](https://www.npmjs.com/package/@siebly/kraken-api) | [sieblyio/kraken-api](https://github.com/sieblyio/kraken-api) | XBTUSD and [PF_XBTUSD](https://docs.kraken.com/api-reference/instrument-details/get-instruments) |
| HTX | [@siebly/htx-api](https://www.npmjs.com/package/@siebly/htx-api) | [sieblyio/htx-api](https://github.com/sieblyio/htx-api) | btcusdt and BTC-USDT |
| Binance | [binance](https://www.npmjs.com/package/binance) | [sieblyio/binance](https://github.com/sieblyio/binance) | BTCUSDT spot and USD-M |
| Bybit | [bybit-api](https://www.npmjs.com/package/bybit-api) | [sieblyio/bybit-api](https://github.com/sieblyio/bybit-api) | BTCUSDT spot and linear |
| OKX | [okx-api](https://www.npmjs.com/package/okx-api) | [sieblyio/okx-api](https://github.com/sieblyio/okx-api) | BTC-USDT and BTC-USDT-SWAP |
| Bitget | [bitget-api](https://www.npmjs.com/package/bitget-api) | [sieblyio/bitget-api](https://github.com/sieblyio/bitget-api) | BTCUSDT spot and USDT-FUTURES |

## Development

```sh
npm ci
npm run typecheck
npm run lint
npm run build
npm test
npm run verify:package
```

Tests are offline. Package verification requires npm registry access and `tar`. It checks the archive file list and content, installs the tarball in a temporary directory, runs CLI help and exercises ESM exports.

Only in an environment authorized for public exchange traffic, run `RUN_LIVE_TESTS=1 npm run test:live`. Without the flag this command exits nonzero before making requests. The live test groups by quote and requires every venue to participate in a usable comparison. It uses no credentials and places no orders.
