export const metadata = {
	spotMeta: {
		tokens: [
			{ name: "USDC", index: 0, szDecimals: 2 },
			{ name: "UBTC", index: 1, szDecimals: 5 },
		],
		universe: [{ name: "@1", index: 1, tokens: [1, 0] }],
	},
	allPerpMetas: [{ universe: [{ name: "BTC", szDecimals: 5 }] }],
	perpDexs: [null],
};
export const now = 1800000000000;
export const prices = [
	100, 102, 101, 104, 102, 105, 106, 108, 109, 112, 111, 113,
];
export function rows(pricesInOrder = prices) {
	return pricesInOrder.map((close, i) => [
		now - (prices.length - i) * 60000,
		1,
		1,
		1,
		String(close),
		10,
		10,
		10,
		1,
	]);
}
