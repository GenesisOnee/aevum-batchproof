export const NETWORK = {
  chainId: '0xabe5',
  token: '0x456569838f1d43009a91eba4263147afd7233483',
  merchant: '0x56f887fd8892b9e5bd2c465506b9e7377d64767d',
  rpc: 'https://rpc-test.qday.info',
  explorer: 'https://explorer-test.qday.info',
  feeUnits: 10000,
};
const transferEvent = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
const word = s => s.padStart(64, '0');
const hex = bytes => Array.from(new Uint8Array(bytes), x => x.toString(16).padStart(2,'0')).join('');
const json = (value,status=200) => Response.json(value,{status,headers:{'Cache-Control':'no-store'}});
class Problem extends Error {
  constructor(status,message){super(message);this.status=status;}
}
export function parseBatch(csv) {
  if(typeof csv !== 'string' || csv.length>24000) throw new Problem(400,'CSV must fit within 24,000 characters.');
  const lines=csv.trim().split(/\r?\n/);
  if(lines.shift()?.trim()!=='address,amount' || !lines.length || lines.length>200) throw new Problem(400,'Use the header address,amount followed by 1 to 200 rows.');
  return lines.map((line,index)=>{
    const cells=line.split(',').map(s=>s.trim());
    const [address,amount]=cells;
    if(cells.length!==2 || !/^0x[a-f\d]{40}$/i.test(address) || /^0x0{40}$/i.test(address)) throw new Problem(400,'Invalid recipient on CSV line '+(index+2)+'.');
    if(!/^(0|[1-9]\d{0,11})(\.\d{1,6})?$/.test(amount)) throw new Problem(400,'Use a positive amount with at most six decimal places on line '+(index+2)+'.');
    const [integer,fraction='']=amount.split('.');
    const units=BigInt(integer)*1000000n+BigInt(fraction.padEnd(6,'0'));
    if(units===0n) throw new Problem(400,'Zero amount on line '+(index+2)+'.');
    return {address:address.toLowerCase(),units:units.toString()};
  });
}
const decimal=units=>(units/1000000n)+'.'+(units%1000000n).toString().padStart(6,'0');
export function report(rows) {
  const recipients=new Map();
  let total=0n;
  rows.forEach(({address,units},index)=>{
    total+=BigInt(units);
    const entry=recipients.get(address)||{amount:0n,lines:[]};
    entry.amount+=BigInt(units);entry.lines.push(index+2);recipients.set(address,entry);
  });
  return {rows:rows.length,uniqueRecipients:recipients.size,totalTUSD8:decimal(total),
    repeatedRecipients:[...recipients].filter(([,r])=>r.lines.length>1).map(([address,r])=>({address,lines:r.lines,combinedTUSD8:decimal(r.amount)}))};
}
export async function quote(body) {
  if(!body || typeof body.salt!=='string' || !/^[0-9a-f]{32}$/.test(body.salt)) throw new Problem(400,'Provide a random 16-byte lowercase hex salt.');
  const rows=parseBatch(body.csv);
  const payload=JSON.stringify(['batchproof/v1',NETWORK.chainId,NETWORK.token,NETWORK.merchant,NETWORK.feeUnits,body.salt,rows]);
  const commitment=hex(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(payload)));
  const data='0xa9059cbb'+word(NETWORK.merchant.slice(2))+word(NETWORK.feeUnits.toString(16))+commitment;
  return {commitment,rowCount:rows.length,feeTUSD8:'0.010000',transaction:{to:NETWORK.token,data,value:'0x0'},chainId:NETWORK.chainId};
}
export async function rpc(method,params) {
  const res=await fetch(NETWORK.rpc,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params}),signal:AbortSignal.timeout(10000)});
  if(!res.ok) throw new Problem(503,'Aevum RPC unavailable. Retry with the same transaction.');
  const value=await res.json();
  if(value.error) throw new Problem(503,'Aevum RPC could not complete this read.');
  return value.result;
}
export async function verify(body,call=rpc) {
  const q=await quote(body);
  if(!/^0x[0-9a-f]{64}$/i.test(body.txHash||'')) throw new Problem(400,'Enter a 32-byte transaction hash.');
  const [chain,tx,receipt,tip]=await Promise.all([call('eth_chainId',[]),call('eth_getTransactionByHash',[body.txHash]),call('eth_getTransactionReceipt',[body.txHash]),call('eth_blockNumber',[])]);
  if(BigInt(chain)!==BigInt(NETWORK.chainId)) throw new Problem(503,'RPC chain mismatch.');
  if(!tx||!receipt) throw new Problem(425,'Waiting for inclusion on Aevum. Retry the same hash.');
  if(receipt.status!=='0x1'||tx.to?.toLowerCase()!==NETWORK.token||tx.input?.toLowerCase()!==q.transaction.data||BigInt(tx.value)!==0n) throw new Problem(402,'This transaction did not settle the quoted operation.');
  if(receipt.blockHash!==tx.blockHash||receipt.transactionHash?.toLowerCase()!==body.txHash.toLowerCase()) throw new Problem(425,'Receipt changed. Retry after the next block.');
  const canonical=await call('eth_getBlockByNumber',[receipt.blockNumber,false]);
  if(canonical?.hash!==receipt.blockHash||BigInt(tip)<BigInt(receipt.blockNumber)+1n) throw new Problem(425,'Waiting for a second confirmation. Retry this hash.');
  const matches=receipt.logs.some(l=>!l.removed && l.address?.toLowerCase()===NETWORK.token && l.topics?.length===3 && l.topics[0]===transferEvent && l.topics[1]?.toLowerCase()==='0x'+word(tx.from.slice(2).toLowerCase()) && l.topics[2]?.toLowerCase()==='0x'+word(NETWORK.merchant.slice(2)) && BigInt(l.data)===BigInt(NETWORK.feeUnits));
  if(!matches) throw new Problem(402,'The token receipt has no matching payment.');
  return {status:'settled',commitment:q.commitment,txHash:body.txHash,block:receipt.blockNumber,report:report(parseBatch(body.csv))};
}
export async function handle(request) {
  try {
    const path=new URL(request.url).pathname;
    if(request.method==='GET' && path==='/api/network') return json(NETWORK);
    if(request.method!=='POST'||!['/api/quote','/api/report'].includes(path)) return json({error:'Route unavailable.'},404);
    const reader=request.body?.getReader();if(!reader)throw new Problem(400,'JSON body required.');
    const chunks=[];let bytes=0;
    for(;;){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>32000){await reader.cancel();throw new Problem(413,'Request too large.');}chunks.push(value);}
    let body;try{body=JSON.parse(await new Blob(chunks).text());}catch{throw new Problem(400,'Invalid JSON.');}
    return path==='/api/quote'?json(await quote(body)):json(await verify(body));
  } catch(e){return json({error:e.status?e.message:'Temporary service error. Retry the same request.'},e.status||503);}
}
