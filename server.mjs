import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {handle} from './service.mjs';
const files=new Map([['/',['index.html','text/html']],['/style.css',['style.css','text/css']],['/app.js',['app.js','text/javascript']],['/walkthrough.mp4',['walkthrough.mp4','video/mp4']]]);
createServer(async(req,res)=>{
  try{
    const url=new URL(req.url,'http://localhost');
    if(req.method==='GET'&&files.has(url.pathname)){
      const [file,type]=files.get(url.pathname);
      res.writeHead(200,{'Content-Type':type.startsWith('text/')?type+'; charset=utf-8':type});res.end(await readFile(new URL('./public/'+file,import.meta.url)));return;
    }
    const params={method:req.method,headers:req.headers};
    if(!['GET','HEAD'].includes(req.method)){params.body=req;params.duplex='half';}
    const response=await handle(new Request(url,params));res.writeHead(response.status,Object.fromEntries(response.headers));res.end(await response.text());
  }catch{if(!res.headersSent)res.writeHead(500);res.end();}
}).listen(Number(process.env.PORT||8080),'0.0.0.0');
