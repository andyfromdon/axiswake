import net from 'node:net';
import http from 'node:http';
import {spawn} from 'node:child_process';
import {mkdtemp,readdir,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const releaseRequire=createRequire(path.resolve('release/check-mail.cjs'));
assert(releaseRequire.resolve('nodemailer').startsWith(path.resolve('release/node_modules')+path.sep),'Mail probe dependency missing from release');
const folder=await mkdtemp(path.join(tmpdir(),'axis-enquiry-'));
let messages=[],reject=false;
const smtp=net.createServer(socket=>{socket.setEncoding('utf8');socket.write('220 localhost ESMTP\r\n');let buffer='',inData=false,message='';socket.on('data',data=>{buffer+=data;while(buffer.includes('\r\n')){const i=buffer.indexOf('\r\n');const line=buffer.slice(0,i);buffer=buffer.slice(i+2);if(inData){if(line==='.'){inData=false;messages.push(message);message='';socket.write('250 Queued\r\n');}else message+=line+'\n';}else if(/^EHLO/.test(line))socket.write('250 localhost\r\n');else if(/^DATA/.test(line)){if(reject)socket.write('451 Try later\r\n');else{inData=true;socket.write('354 Continue\r\n');}}else if(/^QUIT/.test(line)){socket.end('221 Bye\r\n');}else socket.write('250 OK\r\n');}});});
await new Promise(r=>smtp.listen(0,'127.0.0.1',r));
const base='http://127.0.0.1:3188';
const child=spawn(process.execPath,['app.js'],{cwd:'release',env:{...process.env,ENQUIRY_MAIL_TRANSPORT:'',ENQUIRY_POSTMARK_TOKEN:'',ENQUIRY_ENABLED:'true',ENQUIRY_TO:'axis-recipient@example.test',PORT:'3188',SITE_URL:'https://old-site.example.test',ENQUIRY_ALLOWED_ORIGINS:base+',https://www.axisboats.co.nz',SMTP_HOST:'127.0.0.1',SMTP_PORT:String(smtp.address().port),ENQUIRY_DATA_DIR:folder},stdio:'pipe'});
const lead={first:'Test',last:'Visitor',email:'visitor@example.test',phone:'+64 21 555 0101',location:'Auckland',model:'A245',message:'Local automated enquiry test only.',page:'/boat/a245',website:'',consent:true};
const send=(data,origin=base)=>fetch(base+'/api/enquiry',{method:'POST',headers:{'Origin':origin,'Content-Type':'application/json'},body:JSON.stringify(data)});
try{
 let ready=false;for(let i=0;i<50;i++){try{if((await fetch(base+'/api/health')).ok){ready=true;break;}}catch{}await new Promise(r=>setTimeout(r,200));}assert(ready);
 assert.equal((await send(lead,'https://other.test')).status,403);
 assert.equal((await send(lead,'https://old-site.example.test')).status,403);
 for(const field of ['first','last','phone']){
  const response=await send({...lead,[field]:'  '});
  assert.equal(response.status,400,field+' is required');
  assert.match((await response.json()).message,/name, email, phone number/);
 }
 assert.equal((await send({...lead,email:'bad'})).status,400);
 assert.equal((await send({...lead,consent:false})).status,400);
 assert.equal((await send({...lead,website:'spam'})).status,400);
 assert.equal((await send({...lead,model:'US-only'})).status,400);
 assert.equal((await send({...lead,message:'x'.repeat(17000)})).status,413);
 assert.equal(messages.length,0);
 assert.equal((await send(lead)).status,200);assert.equal(messages.length,1);
 assert.match(messages[0],/To: sales@apws.co.nz/);assert.match(messages[0],/Reply-To: Test Visitor <visitor@example.test>/);
 assert.match(messages[0],/Phone: \+64 21 555 0101/);
 assert.equal((await send(lead)).status,200);assert.equal(messages.length,1,'Retry duplicated email');
 assert.equal((await send({...lead,category:'general'})).status,200);assert.equal(messages.length,1,'Explicit General duplicated legacy enquiry');
 reject=true;const failed={...lead,message:'Simulate failed email delivery.'};assert.equal((await send(failed)).status,503);
 const records=await Promise.all((await readdir(folder)).filter(n=>n.endsWith('.json')).map(async n=>JSON.parse(await readFile(path.join(folder,n),'utf8'))));assert(records.some(r=>r.status==='mail_failed'));
 reject=false;assert.equal((await send(failed,'https://www.axisboats.co.nz')).status,200);assert.equal(messages.length,2);
 // Route General and legacy submissions to sales; keep service and parts separate.
 for(const [index,category] of ['general','service','parts','sales','trade-in','finance','stock','model','demo'].entries()){
  const routed={...lead,email:`route-${index}@example.test`,category,message:'Routing mock: '+category};
  assert.equal((await send(routed)).status,200);
  const expected=['service','parts'].includes(category)?'service@apws.co.nz':'sales@apws.co.nz';
  assert(messages.at(-1).includes('To: '+expected),category+' recipient');
 }
 const beforeInvalid=messages.length;
 assert.equal((await send({...lead,category:'attacker@example.test'})).status,400);
 assert.equal((await send({...lead,category:{to:'attacker@example.test'}})).status,400);
 assert.equal(messages.length,beforeInvalid,'Invalid category sent mail');
 assert.equal((await fetch(base+'/.data/enquiries')).status,404);
 console.log('Enquiries verified: validation, origin, honeypot, size limits, SMTP acceptance, deduplication, private retention, failure recovery. No external email sent.');
}finally{child.kill();smtp.close();await rm(folder,{recursive:true,force:true});}

const postmarkFolder=await mkdtemp(path.join(tmpdir(),'axis-postmark-'));
const pmBase='http://127.0.0.1:3189';
const calls=path.join(postmarkFolder,'postmark.jsonl');
const testToken='axis-dedicated-mock-token-1234';
const mockImport=new URL('./mock-postmark.mjs',import.meta.url).href;
let api;
// Use raw local HTTP rather than Fetch, which owns the connection Host header.
const pmSend=(data,host='axisboats.co.nz',origin='https://axisboats.co.nz')=>new Promise((resolve,reject)=>{
 const body=JSON.stringify(data);
 const req=http.request(pmBase+'/api/enquiry',{agent:false,method:'POST',headers:{Host:host,Origin:origin,'Content-Type':'application/json','Content-Length':Buffer.byteLength(body)}},res=>{
  const chunks=[];res.on('data',chunk=>chunks.push(chunk));res.on('error',reject);
  res.on('end',()=>resolve({status:res.statusCode,json:()=>JSON.parse(Buffer.concat(chunks).toString('utf8'))}));
 });
 req.on('error',reject);req.setTimeout(15000,()=>req.destroy(Error('mock enquiry HTTP timeout')));req.end(body);
});
const recorded=async()=>{try{return (await readFile(calls,'utf8')).trim().split('\n').filter(Boolean).map(JSON.parse);}catch(error){if(error.code==='ENOENT')return [];throw error;}};
async function startPostmark(token){
 api=spawn(process.execPath,['--import',mockImport,'app.js'],{cwd:'release',env:{...process.env,ENQUIRY_MAIL_TRANSPORT:'postmark',ENQUIRY_POSTMARK_TOKEN:token,ENQUIRY_ENABLED:'true',ENQUIRY_TO:'axis-recipient@example.test',PORT:'3189',ENQUIRY_ALLOWED_ORIGINS:'https://axisboats.co.nz,https://axis-demo.don.digital',ENQUIRY_DATA_DIR:postmarkFolder,AXIS_TEST_POSTMARK_CALLS:calls,AXIS_TEST_POSTMARK_TOKEN:testToken},stdio:'pipe'});
 let diagnostics='';api.stderr.on('data',chunk=>{diagnostics+=chunk;});
 for(let i=0;i<50;i++){if(api.exitCode!==null)throw Error('Test server exited: '+diagnostics);try{if((await fetch(pmBase+'/api/health')).ok)return;}catch{}await new Promise(r=>setTimeout(r,200));}
 throw Error('Postmark mock test server not ready: '+diagnostics);
}
async function stopPostmark(){if(!api||api.exitCode!==null)return;const stopped=new Promise(r=>api.once('exit',r));api.kill();await stopped;}
try{
 await startPostmark('');
 assert.equal((await pmSend(lead)).status,503,'missing dedicated token must fail closed');
 assert.equal((await recorded()).length,0);
 await stopPostmark();
 await startPostmark(testToken);
 assert.equal((await pmSend(lead,'axis-demo.don.digital')).status,403,'production Origin is not enough on the demo');
 assert.equal((await pmSend(lead,'www.axisboats.co.nz','https://www.axisboats.co.nz')).status,403);
 assert.equal((await pmSend(lead,'axisboats.co.nz','https://axis-demo.don.digital')).status,403);
 assert.equal((await recorded()).length,0,'rejected requests cannot reach Postmark');
 const sales={...lead,email:'axis-sales@example.test',message:'Postmark mock: sales.'};
 const service={...lead,email:'axis-service@example.test',category:'parts',message:'Postmark mock: parts.'};
 assert.equal((await pmSend(sales)).status,200);
 assert.equal((await pmSend(sales)).status,200);
 assert.equal((await pmSend(service)).status,200);
 const deliveries=await recorded();
 assert.equal(deliveries.length,2,'a repeated submission must not send again');
 for(const [index,route] of ['sales','service'].entries()){
  assert.equal(deliveries[index].To,route+'@apws.co.nz');
  assert.equal(deliveries[index].ReplyTo,'axis-'+route+'@example.test');
  assert.equal(deliveries[index].From,'Axis NZ website <website@apws.co.nz>');
  assert.equal(deliveries[index].MessageStream,'outbound');
 }
 const uncertain={...lead,email:'axis-timeout@example.test',message:'Postmark mock: timeout after acceptance.'};
 const initial=await pmSend(uncertain);
 assert.equal(initial.status,503);
 assert.match((await initial.json()).message,/rather than submitting again/);
 await stopPostmark();await startPostmark(testToken);
 assert.equal((await pmSend(uncertain)).status,409,'restarting the site cannot duplicate unconfirmed mail');
 assert.equal((await recorded()).length,3);
 const rejected={...lead,email:'axis-rejected@example.test',message:'Postmark mock: explicit reject once.'};
 assert.equal((await pmSend(rejected)).status,503);
 assert.equal((await pmSend(rejected)).status,200,'explicit provider rejection permits a retry');
 assert.equal((await recorded()).length,5);
 console.log('Postmark verified: fixed sender and delivery target, canonical-only host+origin, no token fallback, and durable retry suppression. No external email sent.');
}finally{await stopPostmark();await rm(postmarkFolder,{recursive:true,force:true});}
