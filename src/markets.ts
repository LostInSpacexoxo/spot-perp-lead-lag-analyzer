import {
	SpotClient as HtxSpot,
	FuturesClient as HtxPerp,
} from "@siebly/htx-api";
import { RestClient as Hyperliquid } from "@siebly/hyperliquid-api";
import {
	SpotClient as KrakenSpot,
	DerivativesClient as KrakenPerp,
} from "@siebly/kraken-api";
import { MainClient, USDMClient } from "binance";
import { RestClientV2 } from "bitget-api";
import { RestClientV5 } from "bybit-api";
import {
	CBAdvancedTradeClient,
	CBAdvancedTradeGlobalClient,
} from "coinbase-api";
import { RestClient as Gate } from "gateio-api";
import { SpotClient as KuSpot, FuturesClient as KuPerp } from "kucoin-api";
import { RestClient as Okx } from "okx-api";
import {
	type Candle,
	type Interval,
	type Series,
	minutes,
} from "./analysis.js";

export const exchanges = [
	"gateio",
	"kucoin",
	"coinbase",
	"hyperliquid",
	"kraken",
	"htx",
	"binance",
	"bybit",
	"okx",
	"bitget",
] as const;
export type Exchange = (typeof exchanges)[number];
export interface RequestOptions {
	symbol: string;
	exchanges?: readonly Exchange[];
	interval?: Interval;
	limit?: number;
}
const resolutions = {
	"1m": "1",
	"5m": "5",
	"15m": "15",
	"30m": "30",
	"1h": "60",
} as const;
const periods = {
	"1m": "1min",
	"5m": "5min",
	"15m": "15min",
	"30m": "30min",
	"1h": "1hour",
} as const;
const granularities = {
	"1m": "ONE_MINUTE",
	"5m": "FIVE_MINUTE",
	"15m": "FIFTEEN_MINUTE",
	"30m": "THIRTY_MINUTE",
	"1h": "ONE_HOUR",
} as const;
const network = { timeout: 12000 };
function candle(time: unknown, close: unknown, unit = 1): Candle {
	return { time: Number(time) * unit, close: Number(close) };
}
function ohlc(row: readonly unknown[]) {
	return candle(row[0], row[4]);
}

interface Window {
	base: string;
	quote: string;
	interval: Interval;
	start: number;
	end: number;
	count: number;
}
function unsupported(): never {
	throw new RangeError("Unsupported market");
}
async function read(
	exchange: Exchange,
	spot: boolean,
	{ base, quote, interval, start, end, count }: Window,
) {
	const options = { customFetchFn: fetch };
	const symbol = base + quote,
		pair = `${base}-${quote}`;
	const resolution = resolutions[interval],
		period = periods[interval];
	const xbt = base === "BTC" ? "XBT" : base;
	const from = start / 1000,
		to = end / 1000 - 1;
	const bar = interval === "1h" ? "1H" : interval;
	const limit = String(count);
	function result(instrument: string, candles: Candle[]) {
		return { instrument, candles };
	}
	switch (exchange) {
		case "binance": {
			const client = spot
				? new MainClient(options, network)
				: new USDMClient(options, network);
			return result(
				symbol,
				(await client.getKlines({ symbol, interval, limit: count })).map(ohlc),
			);
		}
		case "bybit": {
			const r = await new RestClientV5(options, network).getKline({
				category: spot ? "spot" : "linear",
				symbol,
				interval: resolution,
				limit: count,
			});
			return result(symbol, r.result.list.map(ohlc));
		}
		case "okx": {
			const instId = spot ? pair : `${pair}-SWAP`;
			const rows = await new Okx(options, network).getCandles({
				instId,
				bar,
				limit,
			});
			return result(instId, rows.filter((r) => String(r[8]) !== "0").map(ohlc));
		}
		case "bitget": {
			const client = new RestClientV2(options, network);
			if (spot) {
				const r = await client.getSpotCandles({
					symbol,
					granularity: period === "1hour" ? "1h" : period,
					limit,
				});
				return result(symbol, r.data.map(ohlc));
			}
			if (quote !== "USDC" && quote !== "USDT") return unsupported();
			const r = await client.getFuturesCandles({
				symbol,
				productType: `${quote}-FUTURES`,
				granularity: bar,
				limit,
			});
			return result(symbol, r.data.map(ohlc));
		}
		case "gateio": {
			const client = new Gate(options, network);
			const contract = `${base}_${quote}`;
			if (spot) {
				const rows = await client.getSpotCandles({
					currency_pair: contract,
					interval,
					limit: count,
				});
				return result(
					contract,
					rows.map((r) => candle(r[0], r[2], 1000)),
				);
			}
			if (quote !== "USDT" && quote !== "USD") return unsupported();
			const rows = await client.getFuturesCandles({
				settle: quote === "USDT" ? "usdt" : "usd",
				contract,
				interval,
				limit: count,
			});
			return result(
				contract,
				rows.map((r) => candle(r.t, r.c, 1000)),
			);
		}
		case "kucoin": {
			if (spot) {
				const r = await new KuSpot(options, network).getKlines({
					symbol: pair,
					type: period,
					startAt: from,
					endAt: to,
				});
				return result(
					pair,
					r.data.map((row) => candle(row[0], row[2], 1000)),
				);
			}
			const contract = `${xbt}${quote}M`;
			const r = await new KuPerp(options, network).getKlines({
				symbol: contract,
				granularity: minutes[interval],
				from: start,
				to: end - 1,
			});
			return result(contract, r.data.map(ohlc));
		}
		case "coinbase": {
			if (spot) {
				const r = await new CBAdvancedTradeClient(
					options,
					network,
				).getPublicProductCandles({
					product_id: pair,
					granularity: granularities[interval],
					start: String(from),
					end: String(to),
					limit: count,
				});
				return result(
					pair,
					r.candles.map((row) => candle(row.start, row.close, 1000)),
				);
			}
			if (quote !== "USDC") return unsupported();
			const instrument_name = `${base}_USDC-PERPETUAL`;
			const r = await new CBAdvancedTradeGlobalClient(
				options,
				network,
			).getTradingviewChartData({
				instrument_name,
				resolution,
				start_timestamp: start,
				end_timestamp: end - 1,
			});
			return result(
				instrument_name,
				(r.ticks ?? []).map((t, i) => candle(t, r.close?.[i])),
			);
		}
		case "hyperliquid": {
			const client = new Hyperliquid(options, network);
			let coin = base;
			if (spot) {
				const meta = await client.getSpotMetadata();
				const tokens = new Map(meta.tokens.map((t) => [t.index, t.name]));
				const findPair = (name: string) =>
					meta.universe.find(
						(p) =>
							tokens.get(p.tokens[0]) === name &&
							tokens.get(p.tokens[1]) === quote,
					);
				const match =
					findPair(base) ?? (base === "BTC" ? findPair("UBTC") : undefined);
				if (!match) return unsupported();
				coin = match.name;
			} else if (quote !== "USDC") return unsupported();
			const rows = await client.getCandles({
				coin,
				interval,
				startTime: start,
				endTime: end - 1,
			});
			return result(
				coin,
				rows.map((r) => candle(r.t, r.c)),
			);
		}
		case "kraken": {
			if (spot) {
				const instrument = xbt + quote;
				const r = await new KrakenSpot(options, network).getCandles({
					pair: instrument,
					interval: minutes[interval],
					since: from,
				});
				const rows = Object.values(r.result).find((v) => Array.isArray(v));
				return result(
					instrument,
					Array.isArray(rows) ? rows.map((r) => candle(r[0], r[4], 1000)) : [],
				);
			}
			if (quote !== "USD") return unsupported();
			const instrument = `PF_${xbt}USD`;
			const r = await new KrakenPerp(options, network).getCandles({
				tickType: "trade",
				symbol: instrument,
				resolution: interval,
				from,
				to,
			});
			return result(
				instrument,
				r.candles.map((r) => candle(r.time, r.close)),
			);
		}
		case "htx": {
			const instrument = spot ? symbol.toLowerCase() : pair;
			const htxPeriod = period === "1hour" ? "60min" : period;
			const r = spot
				? await new HtxSpot(options, network).getKlines({
						symbol: instrument,
						period: htxPeriod,
						size: count,
					})
				: await new HtxPerp(options, network).getLinearSwapKlines({
						contract_code: instrument,
						period: htxPeriod,
						size: count,
					});
			return result(
				instrument,
				r.data.map((row) => candle(row.id, row.close, 1000)),
			);
		}
	}
}
export interface MarketSeries extends Series {
	instrument: string;
}
export interface Issue {
	exchange: Exchange;
	market: Series["market"];
	reason: string;
}
export async function fetchMarkets({
	symbol,
	exchanges: venues = exchanges,
	interval = "1m",
	limit = 120,
}: RequestOptions) {
	const match = /^([A-Z0-9]{1,20})\/([A-Z0-9]{1,20})$/.exec(
		symbol.toUpperCase(),
	);
	const base = match?.[1],
		quote = match?.[2];
	if (!base || !quote || base === quote)
		throw new Error("Expected symbol BASE/QUOTE");
	if (!Object.hasOwn(minutes, interval))
		throw new Error("Unsupported interval");
	if (!Number.isInteger(limit) || limit < 4 || limit > 299)
		throw new Error("Limit must be an integer from 4 to 299");
	if (!venues.length || venues.some((v) => !exchanges.includes(v)))
		throw new Error("Unknown exchange");
	const step = minutes[interval] * 60000;
	const end = Math.floor(Date.now() / step) * step;
	const start = end - limit * step;
	const jobs = [...new Set(venues)].flatMap((exchange) =>
		(["spot", "perp"] as const).map((market) => ({ exchange, market })),
	);
	const results = await Promise.all(
		jobs.map(async ({ exchange, market }): Promise<MarketSeries | Issue> => {
			try {
				const r = await read(exchange, market === "spot", {
					base,
					quote,
					interval,
					start,
					end,
					count: limit + 1,
				});
				const closed = r.candles.filter(
					(c) =>
						Number.isFinite(c.close) &&
						c.close > 0 &&
						c.time >= start &&
						c.time < end &&
						c.time % step === 0,
				);
				const candles = [
					...new Map(closed.map((c) => [c.time, c])).values(),
				].sort((a, b) => a.time - b.time);
				if (!candles.length)
					return { exchange, market, reason: "no closed candles" };
				return { exchange, market, instrument: r.instrument, candles };
			} catch (error) {
				return {
					exchange,
					market,
					reason:
						error instanceof RangeError
							? "unsupported market"
							: "SDK request or response failed",
				};
			}
		}),
	);
	const series = results.filter((r): r is MarketSeries => "candles" in r);
	const issues = results.filter((r): r is Issue => "reason" in r);
	return { symbol: `${base}/${quote}`, interval, limit, series, issues };
}
