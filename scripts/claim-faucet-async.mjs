// Async faucet claim: sign once with a fixed nonce, then retry the same signed
// request in the background, respecting Retry-After on 503 faucet_busy.
// Usage: FLOP_ADDRESS=<SS58> node scripts/claim-faucet-async.mjs [nonce] [maxAttempts]
// Optional env: FLOP_KEYSTORE, FLOP_PASSFILE, FLOP_RECORD, FLOP_LOG.
// Reuse the same nonce when resuming a stopped claim.
import { readFileSync, writeFileSync, appendFileSync } from 'node:fs';
import { cryptoWaitReady } from '@polkadot/util-crypto';
import { Keyring } from '@polkadot/keyring';
import { stringToU8a, u8aToHex } from '@polkadot/util';
const GENESIS='0x918abd58fb16306b30ef3886514cfaebffecb4de43e82b6f8ec4795c43cfd800';
const ADDRESS=process.env.FLOP_ADDRESS; if(!ADDRESS) throw new Error('set FLOP_ADDRESS to your public SS58 address');
const KEYSTORE=process.env.FLOP_KEYSTORE||'keystore/agent.json';
const PASSFILE=process.env.FLOP_PASSFILE||'keystore/.password';
const FAUCET='https://faucet.flop.network/v1/testnet/agent-claims';
const RECORD=process.env.FLOP_RECORD||'keystore/agent-claim.json';
const LOG=process.env.FLOP_LOG||'keystore/faucet-async.log';
const nonce=process.argv[2] ?? String(Date.now());
const maxAttempts=Number(process.argv[3] ?? 120); // ~1 hour at 30s
const log=m=>{const s=`${new Date().toISOString()} ${m}`;console.log(s);appendFileSync(LOG,s+'\n');};
await cryptoWaitReady();
const pair=new Keyring({type:'sr25519',ss58Format:42}).addFromJson(JSON.parse(readFileSync(KEYSTORE,'utf8')));
pair.unlock(readFileSync(PASSFILE,'utf8').trim());
if(pair.address!==ADDRESS) throw new Error('address mismatch');
const message=`flop-faucet-agent/v1|${GENESIS}|${ADDRESS}|${nonce}`;
const signature=u8aToHex(pair.sign(stringToU8a(message)));
log(`START nonce=${nonce} max=${maxAttempts}`);
for(let i=1;i<=maxAttempts;i++){
  try{
    const res=await fetch(FAUCET,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({address:ADDRESS,nonce,signature}),signal:AbortSignal.timeout(30000)});
    const text=await res.text();
    log(`attempt ${i} HTTP ${res.status} ${text.slice(0,300)}`);
    let data=null; try{data=JSON.parse(text)}catch{}
    writeFileSync(RECORD,JSON.stringify({address:ADDRESS,nonce,message,signature,httpStatus:res.status,response:data??text,attempt:i,at:new Date().toISOString()},null,2));
    if(res.status>=200&&res.status<300){log('SUCCESS');pair.lock();process.exit(0);}
    if(res.status===429){log('RATE LIMITED final for now');pair.lock();process.exit(2);}
    if(res.status!==503&&res.status!==502&&res.status!==504){log('FINAL non-retryable');pair.lock();process.exit(3);}
    const ra=Number(res.headers.get('retry-after') ?? data?.retryAfterSeconds);
    const wait=Number.isFinite(ra)&&ra>0?ra*1000:30000;
    log(`retry in ${wait/1000}s`);
    await new Promise(r=>setTimeout(r,wait));
  }catch(e){log(`attempt ${i} error ${e.message}, retry 30s`);await new Promise(r=>setTimeout(r,30000));}
}
log('MAX ATTEMPTS reached');pair.lock();process.exit(4);
