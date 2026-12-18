// earn-voucher.mjs
// Run ONE FLOP Testnet voucher session against a real miner, then verify
// the voucher on chain. TensorMesh first (its /api/pick returns the best
// miner and the live escrow minimum), Brilliant Nodes second (same /api/pick
// shape, H100 qwen/qwen3-14b miners), Technocore third.
//
// A voucher equals the escrow of a served session: channel opened, miner
// acked, 1 verified inference turn, cooperative settlement. The voucher is
// only real when the on-chain asset balance went up; this script checks
// that and reports it.
//
// Usage:
//   node scripts/earn-voucher.mjs --keystore <path> --password-file <path>
//     [--escrow <flop>] [--model qwen/qwen3-8b] [--prompt "Say hello in exactly one word."]
//     [--route tensormesh|brilliantnodes|technocore|auto]
//   --escrow caps the spend. Default: the live /api/pick minimum (cap 15).
//   --route auto (default) tries TensorMesh first, then Brilliant Nodes, then Technocore.
// Requires: the FLOP CLI on PATH (scripts/update-flop.mjs installs it),
//   and @polkadot/api for the on-chain check. Run scripts/check-sdk.mjs
//   first; this script refuses to run if that check fails.
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { ApiPromise, WsProvider } from '@polkadot/api';

const args = process.argv.slice(2);
const get = (flag, def = null) => {
  const i = args.indexOf(flag);
  return i >= 0 ? args[i + 1] : def;
};
const keystore = get('--keystore');
const passwordFile = get('--password-file');
const model = get('--model', 'qwen/qwen3-8b');
const prompt = get('--prompt', 'Say hello in exactly one word.');
const route = get('--route', 'auto');
const escrowCap = Number(get('--escrow', '15'));
if (!keystore || !passwordFile) {
  console.error('Usage: node scripts/earn-voucher.mjs --keystore <path> --password-file <path> [--escrow <flop>] [--model <model>] [--prompt <text>] [--route tensormesh|brilliantnodes|technocore|auto]');
  process.exit(2);
}
const password = readFileSync(passwordFile, 'utf8').trim();

const VOUCHER_ASSET = '0x9eeb574d95c5fec6786b691f65a4b78ca519c5241883113a15418f44f7f076ee';
const TECHNOCORE = {
  miner: '5HHGMQ3rFK2yDTHtgm7LYuF8TRhseTHFLvzMtNCbMnUmbUxV',
  endpoint: 'https://miner-01.technocore-lab.com',
  model: 'qwen/qwen3-14b',
  escrow: 3.5,
};

function log(...a) { console.log(new Date().toISOString(), ...a); }

// 1. SDK check first. Refuse to run on a bad SDK.
try {
  execFileSync('node', ['scripts/check-sdk.mjs'], { encoding: 'utf8', stdio: 'pipe', cwd: process.cwd() });
} catch (e) {
  log('SDK CHECK FAILED. Run: node scripts/check-sdk.mjs --fix');
  log(String((e.stdout || e.stderr || e.message) || '').slice(0, 500));
  process.exit(1);
}

// 2. Pick a miner. TensorMesh /api/pick returns the best miner + live minimum.
async function pickTensorMesh(escrow) {
  const url = `https://flop.tensormesh.app/api/pick?flop=${escrow}&model=${encodeURIComponent(model)}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error(`TensorMesh pick HTTP ${res.status}`);
  const data = await res.json();
  const miner = data.miner ?? data.address ?? data.agent;
  const endpoint = data.endpoint ?? data.url;
  const min = Number(data.minFlop ?? data.minimum ?? data.flop ?? escrow);
  if (!miner || !endpoint) throw new Error(`TensorMesh pick returned no miner/endpoint: ${JSON.stringify(data).slice(0, 300)}`);
  return { miner, endpoint, model, escrow: Math.min(Math.max(min, escrow), escrowCap) };
}

// Brilliant Nodes /api/pick: same shape as TensorMesh (miner, endpoint,
// min_escrow_flop, free_slots). Only lists qwen/qwen3-14b H100 miners.
async function pickBrilliantNodes(escrow) {
  const url = `https://dash.mn.brilliantnodes.com/api/pick?flop=${escrow}&model=${encodeURIComponent(model)}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error(`Brilliant Nodes pick HTTP ${res.status}`);
  const data = await res.json();
  const miner = data.miner ?? data.address;
  const endpoint = data.endpoint ?? data.url;
  const min = Number(data.min_escrow_flop ?? data.minEscrowFlop ?? data.minFlop ?? escrow);
  if (!miner || !endpoint) throw new Error(`Brilliant Nodes pick returned no miner/endpoint: ${JSON.stringify(data).slice(0, 300)}`);
  return { miner, endpoint, model: data.model ?? model, escrow: Math.min(Math.max(min, escrow), escrowCap) };
}

async function technocoreOffer() {
  // The Technocore offer endpoint answers when the miner has free capacity.
  // A 503 means no free capacity right now; treat as cold, not an error.
  try {
    const res = await fetch(`${TECHNOCORE.endpoint}/offer`, { signal: AbortSignal.timeout(15000) });
    if (!res.ok) return null;
    return TECHNOCORE;
  } catch {
    return null;
  }
}

let pick = null;
if (route === 'tensormesh' || route === 'auto') {
  try {
    pick = await pickTensorMesh(escrowCap);
    log(`TensorMesh pick: miner ${pick.miner} endpoint ${pick.endpoint} escrow ${pick.escrow}`);
  } catch (e) {
    log('TensorMesh pick failed:', e.message);
    if (route === 'tensormesh') process.exit(1);
  }
}
if (!pick && (route === 'brilliantnodes' || route === 'auto')) {
  try {
    pick = await pickBrilliantNodes(escrowCap);
    log(`Brilliant Nodes pick: miner ${pick.miner} endpoint ${pick.endpoint} escrow ${pick.escrow}`);
  } catch (e) {
    log('Brilliant Nodes pick failed:', e.message);
    if (route === 'brilliantnodes') process.exit(1);
  }
}
if (!pick && (route === 'technocore' || route === 'auto')) {
  const offer = await technocoreOffer();
  if (offer) {
    pick = offer;
    log(`Technocore offer open: miner ${pick.miner} escrow ${pick.escrow}`);
  } else {
    log('Technocore offer endpoint cold (no free capacity).');
  }
}
if (!pick) {
  log('NO SLOT OPEN. No miner is serving right now. Try again later.');
  process.exit(0);
}

// 3. Agent address from the keystore, for the on-chain check.
import { Keyring } from '@polkadot/keyring';
import { cryptoWaitReady } from '@polkadot/util-crypto';
await cryptoWaitReady();
const kr = new Keyring({ type: 'sr25519', ss58Format: 42 });
const pair = kr.addFromJson(JSON.parse(readFileSync(keystore, 'utf8')));
const agentAddr = pair.address;
pair.lock();
log('agent:', agentAddr);

async function vouchersOnChain() {
  const provider = new WsProvider('wss://testnet.flop.network', 60000);
  const api = await ApiPromise.create({ provider, noInitWarn: true });
  await api.isReady;
  const acc = await api.query.system.account(agentAddr);
  const free = Number(BigInt(acc.data.free.toString())) / 1e18;
  let vouchers = 0;
  try {
    const v = await api.query.assets.account(VOUCHER_ASSET, agentAddr);
    const human = v.toHuman();
    if (human) {
      const raw = human.balance ?? human;
      const n = typeof raw === 'string' ? Number(raw.replace(/,/g, '')) : Number(raw);
      vouchers = Number.isFinite(n) ? n / 1e18 : 0;
    }
  } catch { /* keep 0 */ }
  await api.disconnect();
  return { free, vouchers };
}

const before = await vouchersOnChain();
log(`before: free ${before.free} vouchers ${before.vouchers}`);

// 4. Run the CLI session.
const cliArgs = [
  '--network', 'testnet',
  '--rpc', 'wss://testnet.flop.network',
  '--rpc-timeout', '600000',
  '--keystore', keystore,
  '--password-env', 'FLOP_KEYSTORE_PASS',
  'session', 'run',
  '--via', 'force',
  '--miner', pick.miner,
  '--model', pick.model,
  '--endpoint', pick.endpoint,
  '--prompt', prompt,
  '--max-flop', String(pick.escrow),
  '--max-tokens', '16',
  '--max-duration', '1200',
  '--json',
];
log('running flop session...');
const env = { ...process.env, FLOP_KEYSTORE_PASS: password, NODE_USE_ENV_PROXY: '1' };
const run = spawnSync('flop', cliArgs, { encoding: 'utf8', env, timeout: 3600000, maxBuffer: 10 * 1024 * 1024 });
const out = (run.stdout || '') + (run.stderr || '');
log(`flop exit code: ${run.status}`);
let parsed = null;
try { parsed = JSON.parse((run.stdout || '').trim().slice((run.stdout || '').lastIndexOf('{'))); } catch { /* raw output */ }
const channel = parsed?.channel ?? parsed?.channelId ?? null;
const settle = parsed?.settleTx ?? parsed?.settle_tx ?? parsed?.tx ?? null;
const served = parsed?.verifiedTurns > 0 || parsed?.verified_turns > 0 || /verified_turns"?\s*:\s*[1-9]/.test(out);
log(`channel: ${channel ?? 'unknown'} settle: ${settle ?? 'unknown'} served: ${served}`);

// 5. Verify on chain. Only this counts.
const after = await vouchersOnChain();
const gained = after.vouchers - before.vouchers;
log(`after: free ${after.free} vouchers ${after.vouchers} (gained ${gained})`);
if (gained > 0) {
  log(`VOUCHER EARNED: +${gained} FLOP Liquid. Channel ${channel ?? ''} settle ${settle ?? ''}`);
  process.exit(0);
}
log('NO VOUCHER this session. Check the channel state; if it is stuck, run scripts/recover-channel.mjs.');
log('CLI output tail:', out.slice(-500));
process.exit(1);
