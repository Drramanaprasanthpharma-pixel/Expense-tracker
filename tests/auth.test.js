// Run: node tests/auth.test.js. Phone OTP only; no email or password authentication.
const assert=require("node:assert/strict");
const {create}=require("../js/auth.js");
const mock=require("./mock-supabase.js");
const mem=()=>{const s={};return{getItem:k=>k in s?s[k]:null,setItem:(k,v)=>{s[k]=String(v);},removeItem:k=>{delete s[k];},s};};
const cfg={url:"https://x.supabase.co",key:"sb_publishable_x",phoneLogin:true};
(async()=>{
 const srv=mock(),storage=mem();let now=Date.now(),signedOut=0;
 const mk=(st,sv)=>create({cfg,fetch:(sv||srv).fetch,storage:st||mem(),now:()=>now,onSignOut:()=>signedOut++});
 const A=mk(storage);
 assert.equal(A.required(),true);assert.equal(create({cfg:{},fetch:srv.fetch,storage:mem(),now:()=>now}).required(),false);
 await A.sendSignupOtp("Test User","+919876543210");
 assert.equal(A.signedIn(),false);
 await assert.rejects(A.verify("+919876543210","000000"),e=>/wrong or has expired/.test(A.explain(e)));
 await A.verify("+919876543210","123456");
 assert.equal(A.signedIn(),true);assert.equal(A.user().phone,"+919876543210");assert.equal(A.user().name,"Test User");
 const token=await A.getToken();assert.ok(token);
 const B=mk();await B.sendLoginOtp("+919876543210");await B.verify("+919876543210","123456");assert.equal(B.user().id,A.user().id);
 const missing=mock();await assert.rejects(mk(undefined,missing).sendLoginOtp("+919000000000"),e=>/No account/.test(mk(undefined,missing).explain(e)));
 const C=mk();await C.sendSignupOtp("Other User","+919000000001");await C.verify("+919000000001","123456");assert.notEqual(C.user().id,A.user().id);
 const exp=mk({getItem:k=>k==="expense-tracker:phone-auth"?JSON.stringify({access_token:"x",refresh_token:"revoked",expires_at:1,user:{id:"u",phone:"+919000000002"}}):null,setItem(){},removeItem(){}});
 assert.equal(await exp.getToken(),null);assert.equal(exp.signedIn(),false);assert.equal(signedOut,1);
 const rate=mock({rateLimit:true}),limited=mk(undefined,rate);await assert.rejects(limited.sendLoginOtp("+919876543210"),e=>/wait before/.test(limited.explain(e)));
 const down=create({cfg,fetch:async()=>{throw new TypeError("offline");},storage:mem(),now:()=>now});await assert.rejects(down.sendLoginOtp("+919876543210"),e=>e.net===true);
 assert.equal(srv.calls.some(x=>/email|password/.test(x)),false);
 console.log("auth: all phone OTP tests passed");
})().catch(e=>{console.error(e);process.exit(1);});
