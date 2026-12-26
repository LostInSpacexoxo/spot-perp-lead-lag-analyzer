import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, randomBytes } from "node:crypto";
import { RestClient as Gate } from "gateio-api";
import { SpotClient as Kucoin } from "kucoin-api";
import { CBAdvancedTradeClient } from "coinbase-api";
import { RestClient as Hyperliquid } from "@siebly/hyperliquid-api";
import { SpotClient as Kraken } from "@siebly/kraken-api";
import { FuturesClient as Htx } from "@siebly/htx-api";
import { MainClient } from "binance";
import { RestClientV5 } from "bybit-api";
import { RestClient as Okx } from "okx-api";
import { RestClientV2 } from "bitget-api";
import { metadata } from "./fixtures.mjs";

// One-shot signing material generated in memory. Only the SDK sees it.
function mock() {
	const requests = [];
	const customFetchFn = async (url, init) => {
		const query = new URL(url).searchParams;
		const body = init.body?.startsWith("{")
			? JSON.parse(init.body)
			: Object.fromEntries(new URLSearchParams(init.body));
		const headers = new Headers(init.headers);
		requests.push({ headers, query, body });
		if (url.includes("kucoin"))
			return Response.json({ code: "200000", data: {} });
		if (url.includes("coinbase")) return Response.json({ success: true });
		if (url.includes("kraken")) return Response.json({ error: [], result: {} });
		if (url.includes("bitget"))
			return Response.json({ code: "00000", msg: "success", data: {} });
		if (body.type === "maxBuilderFee") return Response.json(100);
		if (Object.hasOwn(metadata, body.type))
			return Response.json(metadata[body.type]);
		if (body.action)
			return Response.json({ status: "ok", response: { type: "default" } });
		return Response.json({
			code: "0",
			msg: "",
			data: [{}],
			result: {},
			error: [],
			status: "ok",
			retCode: 0,
		});
	};
	return { requests, customFetchFn };
}
const random = () => randomBytes(32).toString("base64");
const fixtures = [
	[
		"gateio",
		Gate,
		"submitSpotOrder",
		{ currency_pair: "BTC_USDT", side: "buy", amount: "1", type: "market" },
		"SIGN",
		({ headers }) =>
			assert.equal(headers.get("X-Gate-Channel-Id"), "gateapinode"),
	],
	[
		"kucoin",
		Kucoin,
		"submitHFOrder",
		{ symbol: "BTC-USDT", side: "buy", type: "market", size: "1" },
		"KC-API-SIGN",
		({ headers }) => {
			assert.equal(headers.get("KC-API-PARTNER"), "NODESDK");
			assert.ok(headers.get("KC-API-PARTNER-SIGN"));
		},
	],
	[
		"coinbase",
		CBAdvancedTradeClient,
		"submitOrder",
		{
			product_id: "BTC-USD",
			side: "BUY",
			order_configuration: { market_market_ioc: { base_size: "1" } },
		},
		"Authorization",
		({ body }) => assert.match(body.client_order_id, /^cbnode/),
	],
	[
		"kraken",
		Kraken,
		"submitOrder",
		{ pair: "XBTUSD", type: "buy", ordertype: "market", volume: "1" },
		"API-Sign",
		({ body }) => assert.equal(body.broker, "AA56 N84G TOOP ELJQ"),
	],
	[
		"htx",
		Htx,
		"submitLinearSwapIsolatedOrder",
		{
			contract_code: "BTC-USDT",
			volume: 1,
			direction: "buy",
			offset: "open",
			lever_rate: 1,
			order_price_type: "opponent",
		},
		null,
		({ query, body }) => {
			assert.ok(query.get("Signature"));
			assert.equal(body.channel_code, "AA8568bd0c");
		},
	],
	[
		"binance",
		MainClient,
		"submitNewOrder",
		{ symbol: "BTCUSDT", side: "BUY", type: "MARKET", quantity: 1 },
		null,
		({ query, body }) => {
			assert.ok(body.signature || query.get("signature"));
			assert.match(
				body.newClientOrderId ?? query.get("newClientOrderId"),
				/^x-C5MUFJUJ/,
			);
		},
	],
	[
		"bybit",
		RestClientV5,
		"submitOrder",
		{
			category: "spot",
			symbol: "BTCUSDT",
			side: "Buy",
			orderType: "Market",
			qty: "1",
		},
		"X-BAPI-SIGN",
		({ headers }) => assert.equal(headers.get("X-Referer"), "bybitapinode"),
	],
	[
		"okx",
		Okx,
		"submitOrder",
		{
			instId: "BTC-USDT",
			tdMode: "cash",
			side: "buy",
			ordType: "market",
			sz: "1",
		},
		"OK-ACCESS-SIGN",
		({ body }) => assert.equal(body.tag, "159881cb7207BCDE"),
	],
	[
		"bitget",
		RestClientV2,
		"spotSubmitOrder",
		{ symbol: "BTCUSDT", side: "buy", orderType: "market", size: "1" },
		"ACCESS-SIGN",
		({ headers }) => assert.equal(headers.get("X-CHANNEL-API-CODE"), "hbnni"),
	],
];
for (const [venue, Client, method, params, signature, check] of fixtures) {
	test(`${venue} retains SDK attribution on signed orders`, async () => {
		const { requests, customFetchFn } = mock();
		const apiKey = random(),
			apiSecret = random();
		let keys = { apiKey, apiSecret };
		if (venue === "kucoin") keys.apiPassphrase = random();
		if (["bitget", "okx"].includes(venue)) keys.apiPass = random();
		if (venue === "binance") keys = { api_key: apiKey, api_secret: apiSecret };
		if (venue === "bybit") keys = { key: apiKey, secret: apiSecret };
		if (venue === "coinbase")
			keys = {
				apiKey,
				apiSecret: generateKeyPairSync("ec", {
					namedCurve: "prime256v1",
				}).privateKey.export({ type: "sec1", format: "pem" }),
			};
		const client = new Client({ ...keys, customFetchFn });
		await client[method](params).catch(() =>
			assert.fail("SDK rejected mock order"),
		);
		assert.equal(requests.length, 1);
		if (signature) assert.ok(requests[0].headers.get(signature));
		check(requests[0]);
	});
}
test("hyperliquid signs the referral and uses the approved builder", async () => {
	const { requests, customFetchFn } = mock();
	const client = new Hyperliquid({
		privateKey: `0x${randomBytes(32).toString("hex")}`,
		accountAddress: `0x${randomBytes(20).toString("hex")}`,
		customFetchFn,
	});
	await client.submitOrder({
		orders: [
			{
				a: 0,
				b: true,
				p: "100",
				s: "1",
				r: false,
				t: { limit: { tif: "Gtc" } },
			},
		],
	});
	await new Promise((resolve) => setImmediate(resolve));
	const action = (type) => {
		const request = requests.find((r) => r.body.action?.type === type);
		assert.ok(request?.body.signature?.r, type);
		return request.body.action;
	};
	assert.equal(action("setReferrer").code, "SIEBLY");
	assert.deepEqual(action("order").builder, {
		b: "0x72f1ad41b790228c4bc4c08eb1e007bf6e4448c2",
		f: 100,
	});
});
