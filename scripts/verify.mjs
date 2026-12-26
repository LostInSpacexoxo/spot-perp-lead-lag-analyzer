import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "spot-perp-pack-"));
const name = "spot-perp-lead-lag-analyzer";
function run(cmd, args, cwd = dir) {
	return execFileSync(cmd, args, { cwd, encoding: "utf8", timeout: 120000 });
}
try {
	const [pack] = JSON.parse(
		run("npm", ["pack", "--json", "--pack-destination", dir], process.cwd()),
	);
	const archive = join(dir, pack.filename);
	const expected = [
		"LICENSE",
		"README.md",
		"package.json",
		...["index", "analysis", "markets", "report", "cli"].flatMap((mod) => [
			`dist/${mod}.js`,
			`dist/${mod}.d.ts`,
		]),
	];
	const files = run("tar", ["-tzf", archive]).trim().split("\n");
	assert.deepEqual(files.sort(), expected.map((f) => `package/${f}`).sort());
	for (const file of files) {
		const contents = run("tar", ["-xOzf", archive, file]);
		const forbidden =
			/\/(?:home|Users|workspace|tmp)\/|[A-Za-z]:\\Users\\|file:\/\/|-----BEGIN [^\n]*PRIVATE KEY|(?:api[_-]?(?:secret|key)|password|_authToken|access[_-]?token)["']?\s*[:=]\s*["']?[^\s"',}]{6,}|(?:ghp_|npm_)[a-zA-Z0-9]{30,}/i;
		assert.ok(
			!forbidden.test(contents) && !contents.includes(process.cwd()),
			`Unexpected sensitive content in ${file}`,
		);
	}
	writeFileSync(
		join(dir, "package.json"),
		JSON.stringify({ private: true, type: "module" }),
	);
	run("npm", [
		"install",
		"--ignore-scripts",
		"--no-audit",
		"--no-fund",
		archive,
	]);
	const help = run(join(dir, "node_modules", ".bin", name), ["--help"]);
	assert.ok(help.includes(name) && help.includes("matrix"));
	run(process.execPath, [
		"--input-type=module",
		"-e",
		`
 import {analyze,exchanges,crossCorrelation,scan} from '${name}'
 if(exchanges.length!==10||typeof scan!=='function'||analyze([]).pairs.length||crossCorrelation([1,2,3],[1,2,3],0).peakLag!==0)process.exit(1)
 `,
	]);
	console.log(
		`Verified ${pack.filename} (${files.length} files), installed CLI and ESM exports`,
	);
} finally {
	rmSync(dir, { recursive: true, force: true });
}
