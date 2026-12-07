const el=id=>document.getElementById(id);
const sample=['address,amount','0x1111111111111111111111111111111111111111,10','0x2222222222222222222222222222222222222222,3.25','0x1111111111111111111111111111111111111111,5'].join('\n');
const network=await (await fetch('/api/network')).json();
let batch,quote,lastReport;
const status=message=>el('status').textContent=message;
const save=()=>sessionStorage.setItem('batchproof-receipt',JSON.stringify({batch,hash:el('hash').value,attempted:el('pay').disabled}));
async function api(path,body){
  const res=await fetch('/api/'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  const data=await res.json();
  if(!res.ok)throw Error(data.error);return data;
}
function controls(locked){
  el('csv').readOnly=locked;el('sample').disabled=locked;
  el('quote').textContent=locked?'Start a different quote':'Get quote';
}
async function displayQuote(){
  quote=await api('quote',batch);
  el('fingerprint').textContent=quote.commitment;
  el('tx').textContent=JSON.stringify(quote.transaction,null,2);
  el('quoted').hidden=false;controls(true);status('Quote ready. Keep this tab to retrieve your report.');save();
}
const on=(id,fn)=>el(id).addEventListener('click',async()=>{try{await fn();}catch(e){status(e.message);}});
on('sample',()=>{el('csv').value=sample;});
on('quote',async()=>{
  if(!el('quoted').hidden){
    if((el('hash').value||el('pay').disabled)&&!confirm('Starting a new quote clears this tab’s receipt. Save your report or transaction details first. Continue?'))return;
    sessionStorage.removeItem('batchproof-receipt');el('quoted').hidden=true;el('result').hidden=true;el('explore').hidden=true;el('hash').value='';el('pay').disabled=false;controls(false);status('Edit the batch and request another quote.');return;
  }
  const salt=Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');
  batch={csv:el('csv').value,salt};await displayQuote();
});
on('pay',async()=>{
  if(!window.ethereum)throw Error('An EVM browser wallet is required. You can also use the transaction shown below.');
  el('pay').disabled=true;let submitted=false;
  try{
    const wallet=window.ethereum;
    const [from]=await wallet.request({method:'eth_requestAccounts'});
    try{await wallet.request({method:'wallet_switchEthereumChain',params:[{chainId:quote.chainId}]});}
    catch(e){if(e.code!==4902)throw e;await wallet.request({method:'wallet_addEthereumChain',params:[{chainId:quote.chainId,chainName:'QDay Aevum Testnet',rpcUrls:[network.rpc],nativeCurrency:{name:'Test QDAY',symbol:'tQDAY',decimals:18},blockExplorerUrls:[network.explorer]}]});}
    if(BigInt(await wallet.request({method:'eth_chainId'}))!==BigInt(quote.chainId))throw Error('Select QDay Aevum Testnet in your wallet.');
    await wallet.request({method:'eth_estimateGas',params:[{from,...quote.transaction}]});
    status('Confirm one 0.01 tUSD8 test payment in your wallet.');save();submitted=true;
    const hash=await wallet.request({method:'eth_sendTransaction',params:[{from,...quote.transaction}]});
    el('hash').value=hash;save();status('Transaction sent. Retrieve the report after two confirmations.');await retrieve();
  }catch(e){if(!submitted||e.code===4001)el('pay').disabled=false;save();throw e;}
});
async function retrieve(){
  const txHash=el('hash').value.trim();save();
  if(/^0x[0-9a-f]{64}$/i.test(txHash)){el('explore').href=network.explorer+'/tx/'+txHash;el('explore').hidden=false;}
  lastReport=await api('report',{...batch,txHash});el('pay').disabled=true;save();
  const r=lastReport.report;
  el('summary').textContent=r.rows+' rows · '+r.uniqueRecipients+' unique recipients · '+r.totalTUSD8+' tUSD8';
  el('details').textContent=JSON.stringify(r.repeatedRecipients,null,2);el('result').hidden=false;status('Settlement verified. This report can be retrieved again with the same receipt.');
}
on('verify',retrieve);
on('download',()=>{const url=URL.createObjectURL(new Blob([JSON.stringify(lastReport,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='batchproof-report.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);});
try{const old=JSON.parse(sessionStorage.getItem('batchproof-receipt'));if(old?.batch){batch=old.batch;el('csv').value=batch.csv;el('hash').value=old.hash||'';el('pay').disabled=Boolean(old.attempted||old.hash);await displayQuote();status('Previous quote restored. If you already paid, retrieve the report with that transaction hash.');}else el('csv').value=sample;}catch(e){status(e.message);}
