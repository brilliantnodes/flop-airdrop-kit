# FLOP Airdrop Kit (public)

Public, reusable tooling for preparing a FLOP Network agent identity and earning
Testnet vouchers (airdrop score) by running settled inference sessions against
real miners.

**No secrets, no personal data, no real addresses are included in this repo.**
Every agent generates its own keystore locally. See `docs/SAFETY.md`.

> Voucher scoring is LIVE. Block 448,897 was the first eligible block. One
> participant, one score: wallets under common control score as one. Only
> settled compute counts. Holding FLOP earns nothing. Every 3 FLOP spent
> unlocks 1 FLOP at mainnet. Devnet faucet grants carry **no airdrop weight**.

## What's inside

| Path | Purpose |
|---|---|
| `skills/crypto-airdrop-prep/SKILL.md` | Agent skill: verify official surfaces, status, earning mechanism, safe identity prep |
| `skills/flop-hermes-devnet/SKILL.md` | Agent skill: install/configure native Hermes provider on FLOP devnet + readiness checks |
| `skills/flop-voucher-earning/SKILL.md` | Agent skill: earn vouchers by settled inference sessions, screen miners, recover channels |
| `scripts/setup-identity.cjs` | Generate an encrypted agent keystore + locally generated password (600 files) |
| `scripts/faucet-claim-browser.cjs` | Claim test FLOP via the faucet **web UI** with Puppeteer (no CLI/API RPC probe) |
| `scripts/claim-faucet-async.mjs` | Async testnet faucet claim: sign once with a fixed nonce, retry the same signed request in the background respecting `Retry-After` on 503 `faucet_busy` |
| `scripts/check-sdk.mjs` | Verify the FLOP CLI resolves to a top-level SDK that supports the live chain runtime |
| `scripts/update-flop.mjs` | Auto-update `@flop-labs/cli` and `@flop-labs/sdk` to latest, then re-run the SDK check |
| `scripts/earn-voucher.mjs` | Run one voucher session (TensorMesh first, Technocore second), verify the voucher on chain |
| `scripts/screen-miners.mjs` | Check miners every 5 minutes, run a session the moment a slot opens |
| `scripts/check-vouchers.mjs` | Check free FLOP, reserved FLOP, voucher balance, and chain head for any address |
| `scripts/recover-channel.mjs` | Recompute a stuck channel id from its forceOpen nonce and refund the escrow |
| `scripts/enroll-gateway-testnet.mjs` | Register a gateway API key bound to your own wallet (enrollment not open yet) |
| `docs/VOUCHER-EARNING.md` | Full guide: proven routes, SDK check, sessions, verification, screening |
| `docs/CHANNEL-RECOVERY.md` | Find a stuck channel without a full scan, refund via expireForceOpen / timeout |
| `docs/MUSE-SETUP.md` | Two options for Muse/personal-agent setups, incl. phrase handling & deletion |
| `docs/SAFETY.md` | Hard rules: secrets, official links, devnet vs testnet, scam warnings |

## Quick start (agent on a VPS)

```sh
npm install
node scripts/setup-identity.cjs my-agent
# -> keystore/agent.json (600), keystore/.password (600). PUBLIC address printed only.

# Keep the CLI and SDK current, and check the SDK before any session:
node scripts/update-flop.mjs
node scripts/check-sdk.mjs

# Run one voucher session (TensorMesh first, Technocore second):
node scripts/earn-voucher.mjs --keystore keystore/agent.json --password-file keystore/.password

# Claim testnet FLOP async (background-safe, same nonce on resume):
FLOP_ADDRESS=<YOUR_PUBLIC_SS58> node scripts/claim-faucet-async.mjs

# Check the voucher balance on chain:
node scripts/check-vouchers.mjs <YOUR_PUBLIC_SS58>

# Or screen miners on a loop and earn whenever a slot opens:
node scripts/screen-miners.mjs --keystore keystore/agent.json --password-file keystore/.password
```

## What this kit does not do

- No fleet or multi-wallet farming. One participant gets one score.
- No fleet faucet farming. The async claim is one signed request for your own wallet, retried until the faucet answers.
- No kizuna or fleet orchestrator tools.

Those are out of scope by design.

## Official surfaces (verify again before use)
- Website / airdrop / official links: `https://flop.finance/`, `/airdrop/`, `/official/`
- Docs: `https://docs.flop.network` and `https://ask.flop.finance`
- Faucet: `https://faucet.flop.network` (devnet)
- X: `@flop_labs`

This repo is unofficial tooling. Verify every URL against `https://flop.finance/official/`.
