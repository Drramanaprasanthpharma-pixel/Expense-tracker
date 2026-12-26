/* Registration and login use email OTP only. */
(function(w){
  var A=App,esc=A.esc,$=A.$,L={step:"choose",kind:"signup",name:"",phone:"",email:"",busy:false,resendAt:0},timer=null;
  function shell(inner){$("#app").classList.add("gate");$("#nav").innerHTML="";A.view('<div class="welcome"><div class="logo">₹</div>'+inner+'</div>');}
  function show(msg){var e=$("#lerr");if(e){e.textContent=msg;e.hidden=false;}L.busy=false;}
  function busy(on,label){var b=document.querySelector(".welcome .btn");if(b){b.disabled=on;b.textContent=on?"Please wait…":label;}}
  function emailValid(v){return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);}
  function phoneValid(v){var p=String(v||"").replace(/[\s().-]/g,"");return /^\+[1-9]\d{7,14}$/.test(p)?p:null;}
  function render(){
    if(L.step==="otp"){
      shell('<h2>Check your email</h2><p class="mu">Enter the 6-digit code sent to <b>'+esc(L.email)+'</b>.</p><form id="lfotp" novalidate><label>Email verification code<input id="lc" class="otp" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="······"></label><p class="err" id="lerr" hidden></p><button class="btn full">Verify email</button></form><p class="mu sub"><button class="linkbtn" id="lres" data-act="lresend" disabled></button> · <button class="linkbtn" data-act="lback">Back</button></p>');
      $("#lc").focus();tick();
    }else if(L.step==="signup"){
      shell('<h2>Create your account</h2><p class="mu">All three details are required. We will verify your email with a one-time code.</p><form id="lfsignup" novalidate><label>Full name<input id="ln" maxlength="40" autocomplete="name" placeholder="Your full name" value="'+esc(L.name)+'" required></label><label>Phone number with country code<input id="lphone" type="tel" autocomplete="tel" placeholder="+91 98765 43210" value="'+esc(L.phone)+'" required></label><label>Email address<input id="lemail" type="email" autocomplete="email" placeholder="you@example.com" value="'+esc(L.email)+'" required></label><p class="err" id="lerr" hidden></p><button class="btn full">Send email OTP</button></form><p class="mu">Already registered? <button class="linkbtn" data-act="llogin">Log in</button></p>');
      $("#ln").focus();
    }else if(L.step==="login"){
      shell('<h2>Log in</h2><p class="mu">We will send a one-time code to your registered email address.</p><form id="lflogin" novalidate><label>Email address<input id="lemail" type="email" autocomplete="email" placeholder="you@example.com" value="'+esc(L.email)+'" required></label><p class="err" id="lerr" hidden></p><button class="btn full">Send email OTP</button></form><p class="mu">New here? <button class="linkbtn" data-act="lregister">Create an account</button></p>');
      $("#lemail").focus();
    }else{
      shell('<h2>Welcome</h2><p class="mu">Use your email to create an account or log in. Verification is by email only.</p><button class="btn full" data-act="lregister">Create an account</button><button class="ghost full" data-act="llogin">Log in</button>');
    }
  }
  function tick(){clearInterval(timer);var upd=function(){var b=$("#lres");if(!b)return clearInterval(timer);var s=Math.ceil((L.resendAt-Date.now())/1000);b.disabled=s>0;b.textContent=s>0?"Resend code in "+s+"s":"Resend code";};upd();timer=setInterval(upd,1000);}
  function sendSignup(){
    var n=($("#ln").value||"").trim(),p=phoneValid($("#lphone").value),e=($("#lemail").value||"").trim().toLowerCase();
    if(L.busy)return;if(n.length<2)return show("Enter your full name.");if(n.length>40)return show("Name must be 40 characters or fewer.");if(!p)return show("Enter a valid phone number with country code, such as +91 98765 43210.");if(!emailValid(e))return show("Enter a valid email address.");
    L.name=n;L.phone=p;L.email=e;L.kind="signup";L.busy=true;busy(true);
    Auth.sendSignupOtp(n,p,e).then(function(){L.busy=false;L.step="otp";L.resendAt=Date.now()+60000;render();},function(x){show(Auth.explain(x));busy(false,"Send email OTP");});
  }
  function sendLogin(){
    var e=($("#lemail").value||"").trim().toLowerCase();if(L.busy)return;if(!emailValid(e))return show("Enter a valid email address.");
    L.email=e;L.kind="login";L.busy=true;busy(true);
    Auth.sendLoginOtp(e).then(function(){L.busy=false;L.step="otp";L.resendAt=Date.now()+60000;render();},function(x){show(Auth.explain(x));busy(false,"Send email OTP");});
  }
  function finish(){
    var u=Auth.user(),d=Store.db;if(d.account&&d.account.uid&&d.account.uid!==u.id){Store.reset();d=Store.db;}
    d.account={uid:u.id};Store.save(true);
    Sync.account().then(function(me){
      var p=me&&me.profile,n=(p&&p.name)||u.name,ph=(p&&p.phone)||u.phone;
      if(!n||!ph){L.busy=false;L.step="signup";render();show("Your account profile is incomplete. Please enter your name and phone number.");return;}
      if(!p||!p.name)return Sync.setProfile(n,ph).then(function(){d.profile={name:n,phone:ph};done();});
      d.profile={name:p.name,phone:p.phone||ph};done();
    }).catch(fail);
  }
  function done(){L.busy=false;L.step="choose";L.name="";L.phone="";L.email="";clearInterval(timer);Store.save();A.render();}
  function fail(e){L.busy=false;var m=String(e&&e.message||"");if(/could not find the function|et2_/i.test(m))m="The account database setup is incomplete. Please contact the app administrator.";Auth.logout();L.step="choose";render();show(m||"Could not finish login. Please try again.");}
  function verify(){
    var v=($("#lc").value||"").replace(/\D/g,"");if(L.busy)return;if(v.length!==6)return show("Enter the 6-digit code.");
    L.busy=true;busy(true);
    Auth.verify(L.email,v,L.kind==="signup").then(function(){L.busy=false;finish();},function(e){show(Auth.explain(e));busy(false,"Verify email");$("#lc").select();});
  }
  document.addEventListener("submit",function(e){var id=e.target.id;if(!["lfotp","lfsignup","lflogin"].includes(id))return;e.preventDefault();if(id==="lfotp")verify();else if(id==="lfsignup")sendSignup();else sendLogin();});
  document.addEventListener("input",function(e){if(e.target.id==="lc"){e.target.value=e.target.value.replace(/\D/g,"").slice(0,6);if(e.target.value.length===6)verify();}});
  A.act("lregister",function(){L.step="signup";render();});
  A.act("llogin",function(){L.step="login";render();});
  A.act("lback",function(){L.step=L.kind==="signup"?"signup":"login";L.busy=false;clearInterval(timer);render();});
  A.act("lresend",function(){
    if(Date.now()<L.resendAt||L.busy)return;
    L.busy=true;var req=L.kind==="signup"?Auth.sendSignupOtp(L.name,L.phone,L.email):Auth.sendLoginOtp(L.email);
    req.then(function(){L.busy=false;L.step="otp";L.resendAt=Date.now()+60000;render();},function(e){show(Auth.explain(e));tick();});
  });
  w.Login={render:render};
})(window);
