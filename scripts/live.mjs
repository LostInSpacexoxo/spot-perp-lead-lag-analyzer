if (process.env.RUN_LIVE_TESTS !== "1") {
	console.error("Public network tests require RUN_LIVE_TESTS=1");
	process.exit(1);
}
const { scan, exchanges } = await import("../dist/index.js");
const groups = [
	[
		"BTC/USDT",
		["gateio", "kucoin", "binance", "bybit", "okx", "bitget", "htx"],
	],
	["BTC/USD", ["kraken", "coinbase"]],
	["BTC/USDC", ["coinbase", "hyperliquid", "binance"]],
];
const covered = new Set();
for (const [symbol, venues] of groups) {
	const { markets, pairs, issues } = await scan({ symbol, exchanges: venues });
	for (const { exchange, market, reason } of issues)
		console.warn(exchange, market, reason);
	const usable = pairs.filter((p) => Number.isFinite(p.peakCorrelation));
	const participants = new Set(usable.flatMap((p) => [p.a, p.b]));
	for (const { exchange, market } of markets) {
		if (participants.has(`${exchange}:${market}`)) covered.add(exchange);
	}
	console.log(symbol, markets.length, "markets", usable.length, "usable pairs");
}
const missing = exchanges.filter((v) => !covered.has(v));
if (missing.length) {
	console.error("No usable live comparison for", missing.join(", "));
	process.exitCode = 1;
}
