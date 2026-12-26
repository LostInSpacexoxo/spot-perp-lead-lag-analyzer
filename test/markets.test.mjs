import test from "node:test";
import assert from "node:assert/strict";
import { fetchMarkets, exchanges, scan } from "../dist/index.js";
import { rows, prices, metadata, now } from "./fixtures.mjs";

const candles = rows();
const seconds = candles.map(([t, , , , c]) => [
	t / 1000,
	1,
	c,
	1,
	1,
	1,
	1,
	true,
]);
function mockData(url, body) {
	const { hostname: h, pathname: path } = new URL(url);
	if (h.includes("gateio"))
		return path.includes("spot")
			? seconds
			: seconds.map(([t, , c]) => ({ t, c }));
	if (h.includes("kucoin"))
		return { code: "200000", data: path.includes("query") ? candles : seconds };
	if (h.includes("coinbase")) {
		if (path.includes("candles"))
			return { candles: seconds.map(([start, , close]) => ({ start, close })) };
		return {
			jsonrpc: "2.0",
			id: body.id,
			result: { status: "ok", ticks: candles.map((r) => r[0]), close: prices },
		};
	}
	if (h.includes("hyperliquid"))
		return metadata[body.type] ?? candles.map(([t, , , , c]) => ({ t, c }));
	if (h.includes("kraken"))
		return path.includes("OHLC")
			? {
					error: [],
					result: {
						last: 0,
						XXBTZUSD: candles.map(([t, ...rest]) => [t / 1000, ...rest]),
					},
				}
			: { candles: candles.map(([time, , , , close]) => ({ time, close })) };
	if (h.includes("huobi") || h.includes("htx") || h.includes("hbdm"))
		return {
			status: "ok",
			data: seconds.map(([id, , close]) => ({ id, close })),
		};
	if (h.includes("binance")) return candles;
	if (h.includes("bybit"))
		return { retCode: 0, result: { list: candles.toReversed() } };
	if (h.includes("okx")) return { code: "0", msg: "", data: candles };
	if (h.includes("bitget")) return { code: "00000", data: candles };
	throw new Error("unhandled venue");
}
for (const venue of exchanges) {
	test(`${venue} uses both public SDK paths and normalizes timestamps and closes`, async (t) => {
		t.mock.method(Date, "now", () => now);
		const calls = [];
		t.mock.method(globalThis, "fetch", async (url, init) => {
			calls.push(url);
			const body = JSON.parse(init.body || "{}");
			return Response.json(mockData(url, body));
		});
		const quote =
			venue === "kraken"
				? "USD"
				: ["hyperliquid", "coinbase"].includes(venue)
					? "USDC"
					: "USDT";
		const { series, issues } = await fetchMarkets({
			symbol: `BTC/${quote}`,
			exchanges: [venue],
		});
		assert.deepEqual(issues, [], calls.join("\n"));
		assert.equal(series.length, 2);
		for (const s of series)
			assert.deepEqual(
				s.candles,
				candles.map(([time, , , , close]) => ({
					time,
					close: Number(close),
				})),
			);
	});
}
test("filters open bars, isolates SDK errors and suppresses error details", async (t) => {
	t.mock.method(Date, "now", () => now);
	t.mock.method(globalThis, "fetch", async (url) => {
		if (url.includes("fapi")) throw new Error("private details");
		return Response.json([...candles, [now, 0, 0, 0, "123"]]);
	});
	const result = await fetchMarkets({
		symbol: "BTC/USDT",
		limit: 6,
		exchanges: ["binance"],
	});
	assert.equal(result.series[0].candles.length, 6);
	assert.equal(result.issues.length, 1);
	assert.doesNotMatch(JSON.stringify(result), /private details/);
});
test("HTX requests 60-minute spot and swap candles for hourly analysis", async (t) => {
	const periods = [];
	t.mock.method(globalThis, "fetch", async (url) => {
		periods.push(new URL(url).searchParams.get("period"));
		return Response.json({ status: "ok", data: [] });
	});
	await fetchMarkets({
		symbol: "BTC/USDT",
		exchanges: ["htx"],
		interval: "1h",
	});
	assert.deepEqual(periods, ["60min", "60min"]);
});
test("scan rejects impossible lags before attempting SDK reads", async (t) => {
	const fetch = t.mock.method(globalThis, "fetch", async () =>
		Response.json([]),
	);
	await assert.rejects(
		scan({ symbol: "BTC/USDT", limit: 8, maxLag: 5 }),
		/max-lag/,
	);
	assert.equal(fetch.mock.callCount(), 0);
});
