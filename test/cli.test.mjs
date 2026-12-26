import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
function cli(...args) {
	const r = spawnSync(
		process.execPath,
		["--import", "./test/offline.mjs", "dist/cli.js", ...args],
		{ encoding: "utf8", timeout: 10000 },
	);
	assert.ifError(r.error);
	return r;
}
const flags = [
	"--symbol",
	"BTC/USDT",
	"--exchanges",
	"binance",
	"--limit",
	"12",
	"--max-lag",
	"2",
];
test("analyze renders Markdown, with direction, scores and basis", () => {
	const r = cli("analyze", ...flags);
	assert.equal(r.status, 0, r.stderr);
	assert.match(r.stdout, /### Pairs/);
	assert.match(r.stdout, /binance:spot \| binance:perp \| 1 \| 1/);
	assert.match(r.stdout, /halfLife/);
	assert.match(r.stdout, /aPredictsB/);
	assert.match(r.stdout, /### Venue ranking/);
});
test("analyze JSON contains complete lag data, diagnostics and ranking", () => {
	const r = cli("analyze", ...flags, "--format", "json");
	assert.equal(r.status, 0, r.stderr);
	const report = JSON.parse(r.stdout);
	assert.deepEqual(report.issues, []);
	assert.equal(report.pairs[0].lags.length, 5);
	assert.equal(report.pairs[0].leader, "binance:spot");
	assert.equal(report.ranking[0].net, 1);
});
test("matrix CSV yields rectangular data and lag columns", () => {
	const r = cli("matrix", ...flags, "--format", "csv");
	assert.equal(r.status, 0, r.stderr);
	const [header, ...body] = r.stdout
		.trim()
		.split(/\r?\n/)
		.map((line) => line.split(","));
	assert.deepEqual(header.slice(-5), [
		"lag-2",
		"lag-1",
		"lag0",
		"lag+1",
		"lag+2",
	]);
	assert.ok(body.every((row) => row.length === header.length));
	assert.equal(body.at(-1).at(-2), "1");
	assert.doesNotMatch(r.stdout, /halfLife/);
});
test("offline discovery and rejected flags", () => {
	assert.match(cli("--help").stdout, /--symbol/);
	assert.equal(cli("exchanges").stdout.trim().split("\n").length, 10);
	for (const args of [
		["--live"],
		["--limit", "10x"],
		["--max-lag", "11"],
		["--exchanges", "unknown"],
		["--interval", "2d"],
		["--symbol", "BTC"],
		["--format", "xml"],
	]) {
		const result = cli("analyze", ...flags, ...args);
		assert.equal(result.status, 1);
		assert.equal(result.stdout, "");
	}
});
test("unavailable markets are reported with nonzero exit if no pair survives", () => {
	const r = cli(
		"matrix",
		"--symbol",
		"BTC/USDT",
		"--exchanges",
		"kraken",
		"--format",
		"json",
	);
	assert.equal(r.status, 1);
	assert.equal(JSON.parse(r.stdout).issues.length, 2);
	assert.match(r.stderr, /Insufficient/);
});
