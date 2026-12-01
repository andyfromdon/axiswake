// Connectivity check only: no email or visitor data is sent.
const selector=process.env.ENQUIRY_MAIL_TRANSPORT?.trim()||'sitehost';
async function verify(){
 if(selector==='postmark'){
  const token=process.env.ENQUIRY_POSTMARK_TOKEN?.trim()||'';
  if(!/^[a-z0-9-]{20,128}$/i.test(token)||token==='POSTMARK_API_TEST')throw Error('Postmark key not configured');
  const response=await fetch('https://api.postmarkapp.com/message-streams/outbound',{
   redirect:'error',signal:AbortSignal.timeout(8000),
   headers:{Accept:'application/json','X-Postmark-Server-Token':token},
  });
  const data=await response.json();
  if(!response.ok||data?.ID!=='outbound'||data?.MessageStreamType!=='Transactional'||data?.ArchivedAt)throw Error('Postmark outbound stream not available');
  console.log('Postmark outbound stream verified (no message sent).');return;
 }
 if(selector!=='sitehost')throw Error('Unknown mail transport');
 const nodemailer=require('nodemailer');
 const transport=nodemailer.createTransport({host:process.env.SMTP_HOST||'smtp.sitehost.co.nz',port:Number(process.env.SMTP_PORT||25),secure:process.env.SMTP_SECURE==='true',auth:process.env.SMTP_USER?{user:process.env.SMTP_USER,pass:process.env.SMTP_PASSWORD}:undefined,connectionTimeout:8000,greetingTimeout:8000,socketTimeout:12000});
 try{await transport.verify();console.log('SiteHost mail connection verified (no message sent).');}finally{transport.close();}
}
verify().catch(()=>{console.error('Selected mail transport could not be verified.');process.exitCode=1;});
