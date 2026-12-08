// This preloader only runs in the isolated enquiry test child, never in a release.
import assert from 'node:assert/strict';
import {appendFile} from 'node:fs/promises';

const previous=globalThis.fetch;
let rejectedOnce=false;
globalThis.fetch=async (input,options)=>{
 if(String(input)!=='https://api.postmarkapp.com/email')return previous(input,options);
 const headers=new Headers(options.headers);
 assert.equal(headers.get('X-Postmark-Server-Token'),process.env.AXIS_TEST_POSTMARK_TOKEN);
 assert.equal(options.method,'POST');
 assert.equal(options.redirect,'error');
 assert.ok(options.signal instanceof AbortSignal);
 const message=JSON.parse(options.body);
 await appendFile(process.env.AXIS_TEST_POSTMARK_CALLS,JSON.stringify(message)+'\n',{mode:0o600});
 if(message.TextBody.includes('timeout after acceptance'))throw Error('mock response lost after acceptance');
 if(message.TextBody.includes('explicit reject once')&&!rejectedOnce){
  rejectedOnce=true;return Response.json({ErrorCode:406},{status:422});
 }
 return Response.json({ErrorCode:0,MessageID:'axis-local-mock-id'});
};
