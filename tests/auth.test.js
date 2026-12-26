// Run: node tests/auth.test.js. Email OTP only; no phone or password authentication.
const assert=require("node:assert/strict");
const {create}=require("../js/auth.js");
const mock=require("./mock-supabase.js");
const mem=()=>{const s={};return{getItem:k=>k in s?s[k]:null,setItem:(k,v)=>{s[k]=String(v);},removeItem:k=>{delete s[k];},s};};
const cfg={url:"https://x.supabase.co",key:"sb_publishable_x",emailLogin:true};
(async()=>{
 const srv=mock(),storage=mem();let now=Date.now(),signedOut=0;
 const mk=(st)=>create({cfg,fetch:srv.fetch,storage:st||mem(),now:()=>now,onSignOut:()=>signedOut++});
 const A=mk(storage);
 assert.equal(A.required(),true);assert.equal(create({cfg:{},fetch:srv.fetch,storage:mem(),now:()=>now}).required(),false);
 await A.sendSignupOtp("Test User","+919876543210","test@example.com");
 assert.equal(A.signedIn(),false);
 await assert.rejects(A.verify("test@example.com","000000",true),e=>/wrong or has expired/.test(A.explain(e)));
 await A.verify("test@example.com","123456",true);
 assert.equal(A.signedIn(),true);assert.equal(A.user().email,"test@example.com");assert.equal(A.user().name,"Test User");assert.equal(A.user().phone,"+919876543210");
 const token=await A.getToken();assert.ok(token);
 const B=mk();await B.sendLoginOtp("test@example.com");await B.verify("test@example.com","123456",false);assert.equal(B.user().id,A.user().id);
 await assert.rejects(mk().sendLoginOtp("missing@example.com"),e=>/No account/.test(mk().explain(e)));
 const C=mk();await C.sendSignupOtp("Other User","+919000000001","other@example.com");await C.verify("other@example.com","123456",true);assert.notEqual(C.user().id,A.user().id);
 const exp=mk({getItem:k=>k=== "expense-tracker:email-auth"?JSON.stringify({access_token:"x",refresh_token:"revoked",expires_at:1,user:{id:"u",email:"x@y.com"}}):null,setItem(){},removeItem(){}});
 assert.equal(await exp.getToken(),null);assert.equal(exp.signedIn(),false);assert.equal(signedOut,1);
 const rate=mk();const limited=create({cfg,fetch:mock({rateLimit:true}).fetch,storage:mem(),now:()=>now});await assert.rejects(limited.sendLoginOtp("x@y.com"),e=>/wait a minute/.test(limited.explain(e)));
 const down=create({cfg,fetch:async()=>{throw new TypeError("offline");},storage:mem(),now:()=>now});await assert.rejects(down.sendLoginOtp("x@y.com"),e=>e.net===true);
 assert.equal(srv.calls.some(x=>/phone|password/.test(x)),false);
 console.log("auth: all email OTP tests passed");
})().catch(e=>{console.error(e);process.exit(1);});
