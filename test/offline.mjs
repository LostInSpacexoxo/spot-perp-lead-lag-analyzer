// Preload with node --import to reproduce the README example without network access.
import { now, prices, rows } from "./fixtures.mjs";
Date.now = () => now;
globalThis.fetch = async (url) => {
	const host = new URL(url).hostname;
	if (host === "api.binance.com") return Response.json(rows());
	if (host === "fapi.binance.com")
		return Response.json(rows([99, ...prices.slice(0, -1)]));
	throw new Error("Offline fixture has no data for this host");
};
