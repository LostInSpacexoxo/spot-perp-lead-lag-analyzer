import test from "node:test";
import assert from "node:assert/strict";
import {
	analyze,
	crossCorrelation,
	basisStats,
	predictability,
	logReturns,
} from "../dist/index.js";

const near = (x, y) =>
	assert.ok(Number.isFinite(x) && Math.abs(x - y) < 1e-9, `${x} != ${y}`);
const moves = Array.from({ length: 90 }, (_, i) => Math.sin(i * i + 1) * 0.01);
function series(exchange, market, changes, scale = 100) {
	let close = scale;
	return {
		exchange,
		market,
		candles: [0, ...changes].map((r, i) => {
			close *= Math.exp(r);
			return { time: i * 60000, close };
		}),
	};
}
test("exact delayed peak, direction, leadership and all spot/perp combinations", () => {
	const a = series("a", "spot", moves);
	const b = series("b", "perp", [0, 0, ...moves.slice(0, -2)]);
	const result = analyze([a, b]);
	const pair = result.pairs[0];
	assert.equal(pair.peakLag, 2);
	near(pair.peakCorrelation, 1);
	assert.equal(pair.leader, "a:spot");
	assert.equal(pair.lagger, "b:perp");
	assert.equal(result.ranking[0].wins, 1);
	assert.equal(analyze([b, a]).pairs[0].peakLag, -2);
	near(analyze([b, a]).pairs[0].asymmetry, -pair.asymmetry);
	assert.equal(
		analyze([a, b, { ...a, market: "perp" }, { ...b, market: "spot" }]).basis
			.length,
		4,
	);
});
test("overlap-centered Pearson and signed asymmetry", () => {
	const x = [1, 2, 3, 4],
		y = [4, 1, 2, 3];
	const { lags, asymmetry } = crossCorrelation(x, y, 1);
	near(lags[1].correlation, -0.2);
	near(lags[2].correlation, 1);
	near(lags[0].correlation, -Math.sqrt(3 / 7));
	near(asymmetry, 1 + Math.sqrt(3 / 7));
	assert.equal(crossCorrelation(x, [1, 1, 1, 1], 1).peakLag, null);
	assert.equal(crossCorrelation(x, x, 1).peakLag, 0);
});
test("UTC bucketing keeps the latest close and never bridges missing bars", () => {
	const a = series("a", "spot", moves);
	a.candles = [
		{ time: 60001, close: 4 },
		{ time: 0, close: 1 },
		{ time: 60000, close: 2 },
		{ time: 180000, close: 8 },
	];
	assert.deepEqual(logReturns([1, 4, null, 8]), [Math.log(4), null, null]);
	const r = analyze([a, series("b", "perp", [0, 0, 0], 4)], { maxLag: 0 });
	assert.equal(r.pairs[0].lags[0].samples, 1);
	near(r.basis[0].mean, (3 + 0 - 0.5) / 3);
});
test("fractional basis with population deviation and AR(1) half-life", () => {
	const { mean, std, zScore, halfLife } = basisStats([1, 1, 1], [2, 1.5, 1.25]);
	near(mean, 7 / 12);
	near(std, Math.sqrt(7 / 72));
	near(zScore, -1 / 3 / std);
	near(halfLife, 1);
	assert.equal(basisStats([1, 1, 1], [2, 2, 2]).zScore, null);
	assert.equal(basisStats([1, null, 1], [2, 1.5, 1.25]).halfLife, null);
});
test("own lag controlled directional return predictability", () => {
	const delayed = [0, ...moves.slice(0, -1)];
	near(predictability(moves, delayed), 1);
	assert.ok(predictability(delayed, moves) < 0.2);
	assert.equal(predictability(moves, moves), null);
});
test("venue ranking excludes internal pairs and avoids directional tie bias", () => {
	const a = series("a", "spot", moves),
		b = series("b", "perp", [0, ...moves.slice(0, -1)]);
	assert.deepEqual(analyze([a, { ...b, exchange: "a" }, b]).venueRanking, [
		{ id: "a", wins: 1, losses: 0, net: 1 },
		{ id: "b", wins: 0, losses: 1, net: -1 },
	]);
	assert.equal(
		crossCorrelation([1, -1, 1, -1], [-1, 1, -1, 1], 1).peakLag,
		null,
	);
	assert.equal(basisStats(Array(8).fill(10), Array(8).fill(11)).zScore, null);
	assert.throws(() => analyze([], { maxLag: -1 }), RangeError);
});
test("scaled copies of the target lag cannot explain additional variance", () => {
	const returns = [1, 4, 2, 7, 5, 8, 0, 9];
	assert.equal(
		predictability(
			returns.map((a) => a * 0.1),
			returns.map((a) => a * 0.7),
		),
		null,
	);
});
