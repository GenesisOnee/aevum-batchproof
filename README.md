# BatchProof

[Open the live demo](https://aevum-batchproof.wizzardone-genesis.workers.dev/) · [Watch the walkthrough](https://aevum-batchproof.wizzardone-genesis.workers.dev/walkthrough.mp4)

Before releasing a contractor or grant payout, an operator can check whether a recipient appears twice and whether the batch adds up. BatchProof charges a fixed 0.01 test tUSD8 for the report. The service has no ability to execute the payouts. The included sample has three rows and two recipients. Rows 2 and 4 repeat the same address, accounting for 15.000000 of the 18.250000 tUSD8 total.

## Try the payment flow

1. Open the demo and load the sample or paste up to 200 rows with the header `address,amount`. Use synthetic payout data for the demo.
2. Click **Get quote**. The browser generates a 16-byte random salt. The server normalizes the CSV, totals in integer micro-units, and quotes the exact transfer calldata. Inspect the contract, recipient and amount before approving.
3. Use an EVM wallet on **QDay Aevum Testnet (44005)** with tQDAY for gas and tUSD8 for the report. Click **Pay with test wallet**. The wallet submits one ERC-20 transfer. Manual clients must preserve the appended fingerprint.
4. After inclusion and one subsequent block, click **Retrieve report**. Download the JSON or reopen the quote in the same tab. A pending receipt can be checked again without another payment. If the wallet disconnects after submission, recover the hash from wallet activity.

## Architecture

```mermaid
flowchart TD
  A[Operator or API client] -->|CSV and salt| B[Quote API]
  B -->|Transaction data| A
  A -->|Signed transfer| C[Official tUSD8 contract on Aevum]
  A -->|CSV, salt and transaction hash| D[Report API]
  D -->|Read transaction, logs and canonical block| C
  D -->|Totals and duplicate line numbers| A
```

The service hashes a versioned JSON array containing chain, token, merchant, price, salt and ordered normalized rows. It appends this SHA-256 fingerprint to the ABI-encoded transfer. The payout CSV and salt stay offchain. The API processes the CSV in memory. The browser keeps the active quote and hash in session storage. A party with all three inputs can retrieve the same report, so treat the CSV and salt as private.

| Network setting | Value |
| --- | --- |
| RPC | https://rpc-test.qday.info |
| Explorer | https://explorer-test.qday.info |
| Official tUSD8 | `0x456569838f1d43009A91ebA4263147Afd7233483` |
| Test merchant | `0x56f887fd8892b9e5bd2c465506b9e7377d64767d` |
| Price | 10,000 base units (6 decimals) |

## Run locally

Use Node.js 24. The application uses platform APIs and has no npm runtime dependencies.

```sh
npm test
npm start
# Open http://localhost:8080
```

For Docker, run `docker build -t batchproof .` and `docker run --rm -p 8080:8080 batchproof`. The local server accepts an optional `PORT` (default 8080). On Cloudflare Workers, `worker.mjs` uses the same `service.mjs` and serves `public/` via the assets binding. No server wallet or signing secret is required.

## API example

```javascript
const base = 'https://aevum-batchproof.wizzardone-genesis.workers.dev';
const csv = 'address,amount\n0x1111111111111111111111111111111111111111,2.5';
const salt = Array.from(crypto.getRandomValues(new Uint8Array(16)), b =>
  b.toString(16).padStart(2, '0')).join('');
const post = (path, body) => fetch(base + path, {
  method: 'POST', headers: {'content-type': 'application/json'},
  body: JSON.stringify(body)
});
const quote = await (await post('/api/quote', {csv, salt})).json();
// Submit quote.transaction through your wallet on quote.chainId.
// Once you have txHash, use the same inputs with the report endpoint:
// await post('/api/report', {csv, salt, txHash})
```

`GET /api/network` returns the active network and fee. The report endpoint checks the chain, exact transaction calldata and value, successful receipt, token Transfer log for the sender, recipient and amount, and canonical block plus confirmation depth. HTTP 425 means check the same hash again. HTTP 402 means the payment did not match. HTTP 503 means retry after the RPC recovers.

## Limits and licensing

The parser accepts EVM addresses, positive decimal amounts with up to six fractional digits, and one recipient per line. Repeated recipients can represent legitimate split payments. The operator decides what to release. BatchProof does not establish recipient identity. This challenge build supports the listed test token and its transfer behavior.

Original application code is MIT licensed. Node.js is MIT licensed. The Docker recipe uses the official Node.js Alpine base image, whose operating-system packages retain their respective licenses.

A product of Delta Operations / Operation Delta.
