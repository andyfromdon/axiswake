import {createHash,randomUUID} from 'node:crypto';
import {mkdir,writeFile,readFile,readdir,rename,unlink,stat} from 'node:fs/promises';
import path from 'node:path';
import nodemailer from 'nodemailer';
import models from '../../data/models.json';
export const runtime='nodejs';
const directory=process.env.ENQUIRY_DATA_DIR||'/container/application/.data/enquiries';
const destination=process.env.ENQUIRY_TO?.trim();
const allowedOrigins=new Set(
 (process.env.ENQUIRY_ALLOWED_ORIGINS||process.env.SITE_URL||'https://axisboats.co.nz')
  .split(',').map(origin=>origin.trim()).filter(Boolean),
);
const canonicalHost='axisboats.co.nz';
const canonicalOrigin='https://'+canonicalHost;
const selector=process.env.ENQUIRY_MAIL_TRANSPORT?.trim()||'sitehost';
const postmarkToken=process.env.ENQUIRY_POSTMARK_TOKEN?.trim()||'';
const postmarkEnabled=selector==='postmark'&&/^[a-z0-9-]{20,128}$/i.test(postmarkToken)&&postmarkToken!=='POSTMARK_API_TEST';
const postmarkFrom='Axis NZ website <website@apws.co.nz>';
class PostmarkRejection extends Error{}
type EnquiryMail={to:string;replyTo:string;replyName:string;subject:string;text:string};
async function sendViaPostmark(mail:EnquiryMail){
 const response=await fetch('https://api.postmarkapp.com/email',{
  method:'POST',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(12000),
  headers:{Accept:'application/json','Content-Type':'application/json','X-Postmark-Server-Token':postmarkToken},
  body:JSON.stringify({From:postmarkFrom,To:mail.to,ReplyTo:mail.replyTo,Subject:mail.subject,TextBody:mail.text,MessageStream:'outbound'}),
 });
 const result=await response.json();
 if(response.ok&&result?.ErrorCode===0&&typeof result?.MessageID==='string'&&result.MessageID)return;
 // Only an explicit provider rejection permits a retry. A transport error, gateway
 // failure, or malformed response can happen after Postmark accepted the message.
 if([401,422].includes(response.status)&&typeof result?.ErrorCode==='number'&&result.ErrorCode>0)throw new PostmarkRejection();
 throw Error('Postmark acceptance unconfirmed');
}
async function sendViaSiteHost(mail:EnquiryMail){
 const transport=nodemailer.createTransport({host:process.env.SMTP_HOST||'smtp.sitehost.co.nz',port:Number(process.env.SMTP_PORT||25),secure:process.env.SMTP_SECURE==='true',auth:process.env.SMTP_USER?{user:process.env.SMTP_USER,pass:process.env.SMTP_PASSWORD}:undefined,connectionTimeout:8000,greetingTimeout:8000,socketTimeout:12000});
 try{
  const result=await transport.sendMail({from:{name:'Axis NZ website',address:process.env.ENQUIRY_FROM||'hello@don.digital'},to:mail.to,replyTo:{name:mail.replyName,address:mail.replyTo},subject:mail.subject,text:mail.text,disableFileAccess:true,disableUrlAccess:true});
  if(!result.accepted.length)throw Error('not accepted');
 }finally{transport.close();}
}
const attempts:number[]=[];
const reply=(status:number,message:string,reference?:string)=>Response.json({message,reference},{status,headers:{'Cache-Control':'no-store'}});
export async function POST(request:Request){
 if(process.env.ENQUIRY_ENABLED!=='true'||!destination)return reply(503,'Online delivery is not enabled. Please email info@actionwatersports.co.nz or call 03 943 5391.');
 if(selector!=='sitehost'&&selector!=='postmark')return reply(503,'Online delivery is not enabled. Please call 03 943 5391.');
 if(selector==='postmark'){
  if(request.headers.get('host')!==canonicalHost||request.headers.get('origin')!==canonicalOrigin)return reply(403,'Postmark delivery is only available on the live Axis website.');
  if(!postmarkEnabled)return reply(503,'Online delivery is not enabled. Please call 03 943 5391.');
 }else if(!allowedOrigins.has(request.headers.get('origin')||''))return reply(403,'Please send your enquiry using the form on this website.');
 if(!request.headers.get('content-type')?.includes('application/json'))return reply(415,'Please use the enquiry form.');
 const now=Date.now();while(attempts.length&&attempts[0]<now-60000)attempts.shift();
 if(attempts.length>=30)return reply(429,'Please wait a minute before trying again.');attempts.push(now);
 let data:Record<string,unknown>;
 try{let text='';const reader=request.body?.getReader();if(!reader)return reply(400,'Please complete the form.');let size=0;const decoder=new TextDecoder();while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>16000){await reader.cancel();return reply(413,'Your message is too long.');}text+=decoder.decode(value,{stream:true});}text+=decoder.decode();data=JSON.parse(text);if(!data||typeof data!=='object'||Array.isArray(data))throw Error();}catch{return reply(400,'Please check your enquiry and try again.');}
 if(data.website)return reply(400,'Please check your enquiry and try again.');
 const limits:Record<string,number>={first:80,last:80,email:254,phone:40,location:120,model:80,message:4000,page:200};
 const fields:Record<string,string>={};
 for(const [key,max] of Object.entries(limits)){if(typeof data[key]!=='string'||(data[key] as string).length>max)return reply(400,'Please check your details and keep your message under 4,000 characters.');fields[key]=(data[key] as string).trim();if(key!=='message'&&/[\r\n\x00]/.test(fields[key]))return reply(400,'Please check your contact details.');}
 if(!fields.first||!fields.last||!fields.phone||fields.message.length<5||!/^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(fields.email)||(selector==='postmark'&&/[;,]/.test(fields.email))||data.consent!==true||!['Help me choose','Arrange a demo',...models.map(m=>m.name)].includes(fields.model)||!fields.page.startsWith('/'))return reply(400,'Please complete your name, email, phone number, boat interest, message and contact consent.');
 const category=data.category===undefined?'general':data.category;
 if(typeof category!=='string'||!['general','service','parts','sales','trade-in','finance','stock','model','demo'].includes(category))return reply(400,'Please choose a valid enquiry type.');
 const recipient=['service','parts'].includes(category)?'service@apws.co.nz':'sales@apws.co.nz';
 if(category!=='general')fields.category=category;
 const fingerprint=createHash('sha256').update(JSON.stringify(fields)).digest('hex');
 const file=path.join(directory,fingerprint+'.json');
 let locked=false;
 try{
  await mkdir(directory,{recursive:true,mode:0o700});
  try{const lock=await stat(file+'.lock');if(now-lock.mtimeMs>60000)await unlink(file+'.lock');}catch{}
  try{await writeFile(file+'.lock','',{flag:'wx',mode:0o600});locked=true;}catch{return reply(409,'This enquiry is being processed. Please wait a moment before trying again.');}
  let record;
  try{record=JSON.parse(await readFile(file,'utf8'));}catch{}
  const entries=await readdir(/* turbopackIgnore: true */ directory);let recent=0,sameEmail=0;
  for(const name of entries.filter(n=>n.endsWith('.json'))){
   const savedPath=path.join(/* turbopackIgnore: true */ directory,name);
   try{
    const saved=JSON.parse(await readFile(/* turbopackIgnore: true */ savedPath,'utf8'));
    const age=now-Date.parse(saved.createdAt);
    if(age>90*86400000){
     await unlink(savedPath);
     if(savedPath===file)record=undefined;
    }else if(age<3600000){
     recent++;
     if(saved.email.toLowerCase()===fields.email.toLowerCase())sameEmail++;
    }
   }catch(error){
    if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;
   }
  }
  if(record?.status==='sent')return reply(200,'Thanks — your enquiry has been sent to Action Water Sports.',record.reference);
  // An unconfirmed Postmark send remains reserved even if SMTP is selected
  // later. Reads or provider timeouts cannot prove that it was not sent.
  const uncertain='Your details have been saved, but delivery could not be confirmed. Please call 03 943 5391 rather than submitting again.';
  if(record?.status==='postmark_inflight')return reply(409,uncertain,record.reference);
  if(!record&&(recent>=60||sameEmail>=5))return reply(429,'We have received several enquiries recently. Please call 03 943 5391 or try again later.');
  const reference=record?.reference||randomUUID();
  record={...fields,reference,createdAt:record?.createdAt||new Date().toISOString(),status:selector==='postmark'?'postmark_inflight':'pending',consent:true,mailAcceptedAt:''};
  const save=async()=>{await writeFile(file+'.tmp',JSON.stringify(record),{mode:0o600});await rename(file+'.tmp',file);};
  await save();
  const mail={to:recipient,replyTo:fields.email,replyName:fields.first+' '+fields.last,subject:'Axis NZ enquiry — '+fields.model,text:`New Axis website enquiry\nReference: ${reference}\n\nName: ${fields.first} ${fields.last}\nEmail: ${fields.email}\nPhone: ${fields.phone}\nTown / city: ${fields.location||'Not provided'}\nInterested in: ${fields.model}\nPage: ${fields.page}\n\n${fields.message}\n\nThe visitor agreed to be contacted about this enquiry.`};
  try{
   if(selector==='postmark')await sendViaPostmark(mail);
   else await sendViaSiteHost(mail);
  }catch(error){
   const ambiguous=selector==='postmark'&&!(error instanceof PostmarkRejection);
   record.status=ambiguous?'postmark_inflight':'mail_failed';await save();
   console.error('Enquiry email failed; private record retained:',reference);
   return reply(503,ambiguous?uncertain:'Your details have been saved, but the email could not be sent. Please call 03 943 5391 or try again shortly.',reference);
  }
  record.status='sent';record.mailAcceptedAt=new Date().toISOString();await save();
  return reply(200,'Thanks — your enquiry has been sent to Action Water Sports.',reference);
 }catch{console.error('Enquiry storage unavailable');return reply(503,'We could not process your enquiry. Please call 03 943 5391 or email info@actionwatersports.co.nz.');}
 finally{if(locked)await unlink(file+'.lock').catch(()=>{});}
}
