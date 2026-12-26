#!/usr/bin/env node
import { parseArgs } from "node:util";
import { minutes, type Interval } from "./analysis.js";
import { exchanges, type Exchange } from "./markets.js";
import { scan, formatReport } from "./report.js";

const help = `spot-perp-lead-lag-analyzer 0.1.0

Usage
  spot-perp-lead-lag-analyzer analyze --symbol BTC/USDT [options]
  spot-perp-lead-lag-analyzer matrix --symbol BTC/USDT [options]
  spot-perp-lead-lag-analyzer exchanges

Options
  --exchanges all|binance,bybit,...  Default all
  --interval 1m|5m|15m|30m|1h       Default 1m
  --limit 4..299                     Closed bars, default 120
  --max-lag N                        Lag in bars, default 5 (up to limit minus 4)
  --format table|json|csv            Default table
  -h, --help                         Show this offline help

Read-only public SDK candles. Positive lag means A leads B.`;
function integer(value: string) {
	if (!/^\d+$/.test(value)) throw new Error("Expected a non-negative integer");
	return Number(value);
}
async function main(args: string[]) {
	if (!args.length || args.includes("--help") || args.includes("-h"))
		return console.log(help);
	const [command, ...flags] = args;
	if (command === "exchanges" && !flags.length)
		return console.log(exchanges.join("\n"));
	if (command !== "analyze" && command !== "matrix")
		throw new Error("Unknown command. See --help");
	const { values } = parseArgs({
		args: flags,
		options: {
			symbol: { type: "string" },
			exchanges: { type: "string", default: "all" },
			interval: { type: "string", default: "1m" },
			limit: { type: "string", default: "120" },
			"max-lag": { type: "string" },
			format: { type: "string", default: "table" },
		},
	});
	const { symbol, format, interval } = values;
	if (!symbol) throw new Error("Missing --symbol BASE/QUOTE");
	if (!Object.hasOwn(minutes, interval))
		throw new Error("Unsupported interval");
	if (format !== "table" && format !== "json" && format !== "csv")
		throw new Error("Unsupported format");
	const limit = integer(values.limit);
	const maxLag =
		values["max-lag"] === undefined
			? Math.min(5, limit - 4)
			: integer(values["max-lag"]);
	if (limit < 4 || limit > 299 || maxLag > limit - 4)
		throw new Error("Expected 4 to 299 bars and max-lag <= limit minus 4");
	const venues =
		values.exchanges === "all"
			? exchanges
			: values.exchanges
					.split(",")
					.map((s) => s.trim().toLowerCase() as Exchange);
	const report = await scan({
		symbol,
		exchanges: venues,
		interval: interval as Interval,
		limit,
		maxLag,
	});
	console.log(formatReport(report, format, command));
	if (!report.pairs.some((p) => p.peakCorrelation !== null)) {
		console.error("Insufficient overlapping, varying returns for a comparison");
		process.exitCode = 1;
	}
}

main(process.argv.slice(2)).catch((error) => {
	const message =
		error instanceof Error && !("code" in error)
			? error.message
			: "Invalid options. See --help";
	console.error(message);
	process.exitCode = 1;
});
