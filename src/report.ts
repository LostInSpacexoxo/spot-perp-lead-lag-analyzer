import { analyze, type Analysis } from "./analysis.js";
import { fetchMarkets, type RequestOptions, type Issue } from "./markets.js";

export type Format = "table" | "csv" | "json";
export interface Report extends Analysis {
	symbol: string;
	limit: number;
	markets: {
		exchange: string;
		market: string;
		instrument: string;
		bars: number;
	}[];
	issues: Issue[];
}
export async function scan(
	options: RequestOptions & { maxLag?: number },
): Promise<Report> {
	const maxAllowed = (options.limit ?? 120) - 4;
	const maxLag = options.maxLag ?? Math.min(5, maxAllowed);
	if (!Number.isInteger(maxLag) || maxLag < 0 || maxLag > maxAllowed)
		throw new RangeError("Expected 4 to 299 bars and max-lag <= limit minus 4");
	const { symbol, interval, limit, series, issues } =
		await fetchMarkets(options);
	return {
		symbol,
		limit,
		markets: series.map(({ exchange, market, instrument, candles }) => ({
			exchange,
			market,
			instrument,
			bars: candles.length,
		})),
		issues,
		...analyze(series, { interval, maxLag }),
	};
}
type Cell = number | string | null;
type Row = Record<string, Cell>;
function markdown(title: string, rows: Row[]) {
	const columns = Object.keys(rows[0] ?? {});
	function line(values: string[]) {
		return `| ${values.join(" | ")} |`;
	}
	function display(value: Cell | undefined) {
		if (value == null) return "—";
		if (typeof value === "number" && !Number.isInteger(value))
			return String(Number(value.toPrecision(6)));
		return String(value).replaceAll("|", "\\|");
	}
	return [
		`### ${title}`,
		line(columns),
		line(columns.map(() => "---")),
		...rows.map((row) => line(columns.map((key) => display(row[key])))),
	].join("\n");
}
function csvCell(value: Cell | undefined) {
	const s = String(value ?? "");
	return /[",\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
}
export function formatReport(
	report: Report,
	format: Format = "table",
	mode: "analyze" | "matrix" = "analyze",
) {
	const { pairs, ranking, venueRanking, basis, issues, markets, ...meta } =
		report;
	const matrix = pairs.map(({ a, b, lags }) => ({
		a,
		b,
		...Object.fromEntries(
			lags.map(({ lag, correlation }) => [
				`lag${lag > 0 ? "+" : ""}${lag}`,
				correlation,
			]),
		),
	}));
	if (format === "json")
		return JSON.stringify(
			mode === "matrix" ? { ...meta, markets, issues, matrix } : report,
			null,
			2,
		);
	const sections: Record<string, Row[]> = {
		Markets: markets,
		Unavailable: issues.map((i) => ({ ...i })),
	};
	if (mode === "analyze") {
		sections.Pairs = pairs.map(({ lags, ...p }) => ({
			...p,
			peakSamples: lags.find((l) => l.lag === p.peakLag)?.samples ?? null,
		}));
		sections["Basis (fraction)"] = basis;
		sections["Market ranking"] = ranking;
		sections["Venue ranking"] = venueRanking;
	}
	sections.Correlations = matrix;
	const entries = Object.entries(sections).filter(([, rows]) => rows.length);
	if (format === "csv") {
		const rows: Row[] = entries.flatMap(([section, data]) =>
			data.map((row) => ({ section, ...meta, ...row })),
		);
		const columns = [...new Set(rows.flatMap((r) => Object.keys(r)))];
		return [
			columns.join(","),
			...rows.map((row) => columns.map((c) => csvCell(row[c])).join(",")),
		].join("\r\n");
	}
	if (format !== "table") throw new Error("Unsupported format");
	const title = `## ${meta.symbol} · ${meta.interval} · ±${meta.maxLag} bars`;
	return [
		title,
		...entries.map(([section, rows]) => markdown(section, rows)),
	].join("\n\n");
}
