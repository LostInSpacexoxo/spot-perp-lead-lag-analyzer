export interface Candle {
	time: number;
	close: number;
}
export interface Series {
	exchange: string;
	market: "spot" | "perp";
	candles: Candle[];
}
export const minutes = {
	"1m": 1,
	"5m": 5,
	"15m": 15,
	"30m": 30,
	"1h": 60,
} as const;
export type Interval = keyof typeof minutes;
export interface Options {
	interval?: Interval;
	maxLag?: number;
}
type Values = readonly (number | null)[];

function valid(value: unknown): value is number {
	return typeof value === "number" && Number.isFinite(value);
}
function mean(values: number[]) {
	return values.reduce((a, b) => a + b, 0) / values.length;
}
function center(values: number[]) {
	const avg = values.every((x) => x === values[0])
		? (values[0] ?? 0)
		: mean(values);
	return values.map((x) => x - avg);
}
function dot(a: number[], b: number[]) {
	return a.reduce((sum, x, i) => sum + x * (b[i] ?? 0), 0);
}
export function logReturns(prices: Values) {
	return prices.slice(1).map((next, i) => {
		const prev = prices[i];
		return valid(next) && valid(prev) && prev > 0 && next > 0
			? Math.log(next / prev)
			: null;
	});
}
function overlap(a: Values, b: Values, lag: number) {
	const x: number[] = [],
		y: number[] = [];
	for (let i = 0; i < a.length; i++) {
		const u = a[i],
			v = b[i + lag];
		if (valid(u) && valid(v)) {
			x.push(u);
			y.push(v);
		}
	}
	return { x, y };
}
function pearson(x: number[], y: number[]) {
	if (x.length < 3) return null;
	const a = center(x),
		b = center(y);
	const scale = Math.sqrt(dot(a, a) * dot(b, b));
	return scale > 0 ? Math.max(-1, Math.min(1, dot(a, b) / scale)) : null;
}
function validateLag(maxLag: number) {
	if (!Number.isInteger(maxLag) || maxLag < 0 || maxLag > 1000)
		throw new RangeError("maxLag must be an integer from 0 to 1000");
}
export function crossCorrelation(a: Values, b: Values, maxLag = 5) {
	validateLag(maxLag);
	const lags = Array.from({ length: 2 * maxLag + 1 }, (_, i) => {
		const lag = i - maxLag;
		const { x, y } = overlap(a, b, lag);
		return { lag, samples: x.length, correlation: pearson(x, y) };
	});
	let peakLag: number | null = null,
		peakCorrelation: number | null = null;
	const differences: number[] = [];
	for (const { lag, correlation } of lags) {
		if (correlation === null) continue;
		if (
			peakCorrelation === null ||
			correlation > peakCorrelation + 1e-12 ||
			(Math.abs(correlation - peakCorrelation) <= 1e-12 &&
				Math.abs(lag) < Math.abs(peakLag ?? Infinity))
		) {
			peakCorrelation = correlation;
			peakLag = lag;
		}
		const opposite = lags[maxLag - lag]?.correlation;
		if (lag > 0 && valid(opposite)) differences.push(correlation - opposite);
	}
	// Do not award a directional win when opposite lags tie.
	if (peakLag && peakCorrelation !== null) {
		const mirror = lags[maxLag - peakLag]?.correlation;
		if (valid(mirror) && Math.abs(mirror - peakCorrelation) <= 1e-12)
			peakLag = null;
	}
	return {
		lags,
		peakLag,
		peakCorrelation,
		asymmetry: differences.length ? mean(differences) : null,
	};
}

// Partial R² of the source lag after projecting both variables on the target lag.
export function predictability(source: Values, target: Values) {
	const x: number[] = [],
		y: number[] = [],
		own: number[] = [];
	for (let i = 1; i < target.length; i++) {
		const s = source[i - 1],
			t = target[i],
			prev = target[i - 1];
		if (valid(s) && valid(t) && valid(prev)) {
			x.push(s);
			y.push(t);
			own.push(prev);
		}
	}
	if (x.length < 4) return null;
	const z = center(own),
		zz = dot(z, z);
	if (!zz) return null;
	function residual(values: number[]) {
		const v = center(values),
			beta = dot(v, z) / zz;
		const errors = v.map((a, i) => a - beta * (z[i] ?? 0));
		// Avoid treating rounding noise from a collinear fit as a predictor.
		return dot(errors, errors) <= Number.EPSILON * dot(v, v) ? null : errors;
	}
	const sourceErrors = residual(x),
		targetErrors = residual(y);
	if (!sourceErrors || !targetErrors) return null;
	const r = pearson(sourceErrors, targetErrors);
	return r === null ? null : r * r;
}

export function basisStats(spot: Values, perp: Values) {
	const spread = spot.map((s, i) => {
		const p = perp[i];
		return valid(s) && s > 0 && valid(p) && p > 0 ? p / s - 1 : null;
	});
	const values = spread.filter(valid);
	const samples = values.length;
	const avg = samples ? mean(values) : null;
	const deviations = center(values);
	const std = samples ? Math.sqrt(dot(deviations, deviations) / samples) : null;
	const zScore = std ? (deviations.at(-1) ?? 0) / std : null;
	const { x, y } = overlap(spread, spread, 1);
	const prior = center(x);
	const phi = dot(prior, center(y)) / dot(prior, prior);
	const halfLife = phi > 0 && phi < 1 ? Math.log(0.5) / Math.log(phi) : null;
	return { samples, mean: avg, std, zScore, halfLife };
}

export function analyze(
	series: readonly Series[],
	{ interval = "1m", maxLag = 5 }: Options = {},
) {
	validateLag(maxLag);
	const step = minutes[interval] * 60000;
	if (!step) throw new Error("Unsupported interval");
	const buckets = series.map(({ candles }) => {
		const bars = new Map<number, Candle>();
		for (const bar of candles) {
			if (!valid(bar.time) || !valid(bar.close) || bar.close <= 0) continue;
			const slot = Math.floor(bar.time / step);
			if ((bars.get(slot)?.time ?? -Infinity) <= bar.time) bars.set(slot, bar);
		}
		return bars;
	});
	let start = Infinity,
		end = -Infinity;
	for (const bars of buckets)
		for (const slot of bars.keys()) {
			start = Math.min(start, slot);
			end = Math.max(end, slot);
		}
	const length = Math.max(0, end - start + 1);
	if (length > 100000)
		throw new RangeError(
			"Window exceeds 100000 buckets, check timestamps in milliseconds",
		);
	const venues = new Map(
		series.map((s) => [s.exchange, { id: s.exchange, wins: 0, losses: 0 }]),
	);
	const markets = series.map(({ exchange, market }, i) => {
		const prices = Array.from(
			{ length },
			(_, j) => buckets[i]?.get(start + j)?.close ?? null,
		);
		return {
			id: `${exchange}:${market}`,
			venue: venues.get(exchange),
			market,
			prices,
			returns: logReturns(prices),
			wins: 0,
			losses: 0,
		};
	});
	if (new Set(markets.map((m) => m.id)).size !== markets.length)
		throw new Error("Duplicate market");
	const pairs = markets.flatMap((a, i) =>
		markets.slice(i + 1).map((b) => {
			const stats = crossCorrelation(a.returns, b.returns, maxLag);
			const [first, second] = (stats.peakLag ?? 0) > 0 ? [a, b] : [b, a];
			const led = !!stats.peakLag && (stats.peakCorrelation ?? 0) > 0;
			if (led) {
				first.wins++;
				second.losses++;
				if (first.venue && second.venue && first.venue !== second.venue) {
					first.venue.wins++;
					second.venue.losses++;
				}
			}
			return {
				a: a.id,
				b: b.id,
				...stats,
				leader: led ? first.id : null,
				lagger: led ? second.id : null,
				aPredictsB: predictability(a.returns, b.returns),
				bPredictsA: predictability(b.returns, a.returns),
			};
		}),
	);
	const basis = markets
		.filter((m) => m.market === "spot")
		.flatMap((s) =>
			markets
				.filter((m) => m.market === "perp")
				.map((p) => ({
					spot: s.id,
					perp: p.id,
					...basisStats(s.prices, p.prices),
				})),
		);
	function rank(items: { id: string; wins: number; losses: number }[]) {
		return items
			.map(({ id, wins, losses }) => ({ id, wins, losses, net: wins - losses }))
			.sort(
				(a, b) => b.net - a.net || b.wins - a.wins || a.id.localeCompare(b.id),
			);
	}
	return {
		interval,
		maxLag,
		start: length ? start * step : null,
		end: length ? end * step : null,
		pairs,
		basis,
		ranking: rank(markets),
		venueRanking: rank([...venues.values()]),
	};
}
export type Analysis = ReturnType<typeof analyze>;
