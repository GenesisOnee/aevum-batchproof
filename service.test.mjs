import test from 'node:test';
import assert from 'node:assert/strict';
import {NETWORK,quote,report,parseBatch,verify,handle} from './service.mjs';
const a='0x'+'11'.repeat(20),b='0x'+'22'.repeat(20);
const input={csv:['address,amount',a+',10',b+',3.25',a+',5'].join('\n'),salt:'ab'.repeat(16)};
const txHash='0x'+'15'.repeat(32),blockHash='0x'+'ab'.repeat(32);
const pad=a=>'0x'+a.slice(2).padStart(64,'0');
async function fixture(){
 const q=await quote(input);
 const tx={from:a,to:NETWORK.token,input:q.transaction.data,value:'0x0',blockHash};
 const receipt={transactionHash:txHash,status:'0x1',blockHash,blockNumber:'0x10',logs:[{address:NETWORK.token,topics:['0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef',pad(a),pad(NETWORK.merchant)],data:pad('0x2710')}]};
 const values={eth_chainId:NETWORK.chainId,eth_getBlockByNumber:{hash:blockHash},eth_blockNumber:'0x11',eth_getTransactionByHash:tx,eth_getTransactionReceipt:receipt};
 return {values,tx,receipt,run:body=>verify({...input,txHash,...body},async m=>values[m])};
}
test('cash precision and duplicate line evidence',()=>{const r=report(parseBatch(input.csv));assert.equal(r.totalTUSD8,'18.250000');assert.deepEqual(r.repeatedRecipients,[{address:a,lines:[2,4],combinedTUSD8:'15.000000'}]);});
test('rejects malformed amounts, recipient, and empty batch',()=>{for(const line of [a+',0',a+',1e3',a+',1.0000001','unknown,1'])assert.throws(()=>parseBatch('address,amount\n'+line));assert.throws(()=>parseBatch('address,amount'));});
test('quote binds batch and salt; whitespace normalizes',async()=>{const q=await quote(input);assert.equal((await quote({...input,csv:input.csv.replaceAll('\n','\r\n')})).commitment,q.commitment);assert.notEqual((await quote({...input,salt:'cd'.repeat(16)})).commitment,q.commitment);});
test('paid retrieval is idempotent; changed batch cannot reuse payment',async()=>{const f=await fixture();assert.deepEqual(await f.run(),await f.run());await assert.rejects(f.run({csv:input.csv.replace(',10',',11')}),/quoted operation/);});
test('requires exact transfer log and token',async()=>{const f=await fixture();f.receipt.logs[0].data='0x01';await assert.rejects(f.run(),/matching payment/);f.tx.to=b;await assert.rejects(f.run(),/quoted operation/);});
test('rejects reverted, pending, stale fork, shallow or wrong-chain receipts',async()=>{const f=await fixture();f.receipt.status='0x0';await assert.rejects(f.run(),/quoted operation/);f.receipt.status='0x1';f.values.eth_blockNumber='0x10';await assert.rejects(f.run(),/confirmation/);f.values.eth_blockNumber='0x11';f.values.eth_getBlockByNumber.hash='0xdead';await assert.rejects(f.run(),/confirmation/);f.values.eth_getTransactionReceipt=null;await assert.rejects(f.run(),/inclusion/);f.values.eth_chainId='0x1';await assert.rejects(f.run(),/chain mismatch/);});
test('HTTP entry point validates request size and returns quote',async()=>{const post=body=>handle(new Request('https://example.test/api/quote',{method:'POST',body}));assert.equal((await post(JSON.stringify(input))).status,200);assert.equal((await post('x'.repeat(33000))).status,413);assert.equal((await post('{')).status,400);});
