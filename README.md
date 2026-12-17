# PostProof

**zkTLS escrow for paid X promos, settled with Primus attestations.**

A brand locks a payment in a contract. After the agreed live period, anyone proves with [Primus](https://primuslabs.xyz) zkTLS that the creator's X post is still live, was written by the agreed account and contains the agreed text. The contract verifies the proof on-chain and pays the creator. If no valid proof arrives before the deadline, the brand gets a refund.

No middleman, no screenshots, no X login.

**Live demo page:** https://olric3015.github.io/primus-escrow/
**Contract (Ethereum Sepolia):** [`0x50B5D2818A5AdbfD246048C159f2Fc25176C5888`](https://sepolia.etherscan.io/address/0x50B5D2818A5AdbfD246048C159f2Fc25176C5888)

> Testnet demo. Not audited. Do not use with real funds.

## End-to-end run on Sepolia

| Step | Transaction |
|---|---|
| Deploy `PromoEscrow` | [0xa47497fe…](https://sepolia.etherscan.io/tx/0xa47497fed5fccc5435cec7513c009918936030bcc48a6609743bb49659f6c9fc) |
| Brand locks 0.001 ETH for [this post](https://x.com/OlricOnlyfornft/status/2125942324018520183) (required text `@primus_labs`, 2-minute live period for the demo) | [0x66afa770…](https://sepolia.etherscan.io/tx/0x66afa7708dfc0ae8e1cd42134dbcc9cbf089605633032b4d243c7cb2fdac27bd) |
| Real Primus attestation submitted, contract verifies it and pays the creator | [0x7b255486…](https://sepolia.etherscan.io/tx/0x7b255486bdeeead5d0fbb14bd22c33324cf442fc842eff3e043db6571f0bf010) |

## How it works

1. **Lock** – `createDeal(creator, tweetId, handle, tag, minLiveSeconds, deadline)` with the payment attached.
2. **Prove** – `zktls-core-sdk` fetches `https://cdn.syndication.twimg.com/tweet-result?id=<tweetId>` (X's public embed endpoint, no login needed) through Primus and reveals `id_str`, `user.screen_name`, `text` and `created_at`. The attestation is bound to the creator's wallet (`recipient`).
3. **Claim** – `claim(dealId, attestation)` checks, all on-chain:
   - the Primus attestor's ECDSA signature over the attestation (same encoding as Primus' `verifyAttestation`)
   - the request URL is exactly the endpoint for this post
   - the revealed keys map to the expected JSON paths (so `author` really is the screen name)
   - `author` and `id` match the deal, the required text appears in `text`
   - the proof was taken after `createdAt + minLiveSeconds` and before the deadline
   - `recipient` is the deal's creator

   Then it pays the creator. Anyone may submit; the payment always goes to the creator.
4. **Refund** – after the deadline the brand can call `refund(dealId)`.

Because the post is public, a proof can be produced by the creator, the brand or a keeper bot. Nobody has to hand over X credentials.

## Why the signature is verified inside the contract

The Primus verifier contracts listed in the docs for testnets (Base Sepolia, Sepolia, BNB testnet, Unichain Sepolia) register attestor `0xdb736b13…8ef6`, while attestations from the current `zktls-core-sdk` are signed by `0x5ed31760…c14d` (the attestor registered on mainnet deployments such as Base and Arbitrum). Valid proofs are rejected on testnet with `Invalid signature`. This was reported to Primus.

So `PromoEscrow` runs the same open-source verification logic, pinned to the Primus attestor `0x5ed3176045f68617b0958a61ac1868875c98c14d`. On mainnet it could call the official Primus contract instead.

Also found while building: `zktls-core-sdk` needs `tslib` at runtime but lists it only as a dev dependency ([PR #19](https://github.com/primus-labs/zktls-core-sdk/pull/19)).

## Repo layout

```
contracts/PromoEscrow.sol     escrow + on-chain Primus attestation check
contracts/PromoEscrow.json    compiled ABI + bytecode used by the scripts
test/PromoEscrow.test.js      13 tests (one uses a real Primus attestation)
deploy.js                     deploy to Sepolia (writes deployed-sepolia.json)
1-anlasma-olustur.js          demo: brand locks a payment
2-kanit-uret.js               demo: produce a Primus attestation for the post
3-odeme-al.js                 demo: submit the proof, creator gets paid
docs/                         demo page (GitHub Pages), reads the contract live
```

## Run it

```bash
npm install --ignore-scripts      # WASM build of the Primus SDK, no native toolchain needed
npm test                          # contract tests

# Primus credentials (Developer Hub, backend project) in anahtarlar.txt:
#   PRIMUS_APP_ID=...
#   PRIMUS_APP_SECRET=...
node test-cuzdan-olustur.js       # throwaway testnet key for the brand/deployer (test-cuzdan.txt)
node creator-cuzdan-olustur.js    # throwaway testnet wallet that receives the payment (creator-cuzdan.txt)
node deploy.js
node 1-anlasma-olustur.js
node 2-kanit-uret.js
node 3-odeme-al.js
```

`anahtarlar.txt`, `test-cuzdan.txt` and `creator-cuzdan.txt` are git-ignored. Never commit them.

## Limits

- The X embed endpoint is public but unofficial; X can change it. The official API needs paid credentials.
- A proof shows the post was live at one moment. A creator could delete it afterwards. Several checkpoints (e.g. day 3 and day 7) would narrow this.
- Testnet only, not audited.

## Related work

On-chain promo escrows exist in other stacks, for example Chainfluence (Chainlink CRE + X API) and DASHH (Solana + Reclaim, view-based). PostProof is a Primus-native version: verification happens in the contract itself, with no oracle network or backend in between.

## License

MIT
