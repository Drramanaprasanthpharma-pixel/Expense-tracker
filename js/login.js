/* Name + phone registration, phone OTP verification, and phone-only returning login. */
(function(w){
  var A=App,esc=A.esc,$=A.$,L={step:"form",kind:"signup",name:"",phone:"",busy:false,resendAt:0},timer=null;
  function shell(inner){$("#app").classList.add("gate");$("#nav").innerHTML="";A.view('<div class="welcome"><div class="logo">₹</div>'+inner+'</div>');}
  function show(msg){var e=$("#lerr");if(e){e.textContent=msg;e.hidden=false;}L.busy=false;}
  function busy(on,label){var b=document.querySelector(".welcome .btn");if(b){b.disabled=on;b.textContent=on?"Please wait…":label;}}
  function phoneValid(v){var p=String(v||"").replace(/[\s().-]/g,"");return /^\+[1-9]\d{7,14}$/.test(p)?p:null;}
  function render(){
    if(L.step==="otp"){
      shell('<h2>Verify your phone</h2><p class="mu">Enter the 6-digit code sent to <b>'+esc(L.phone)+'</b>.</p><form id="lfotp" novalidate><label>SMS verification code<input id="lc" class="otp" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="······"></label><p class="err" id="lerr" hidden></p><button class="btn full">Verify phone</button></form><p class="mu sub"><button class="linkbtn" id="lres" data-act="lresend" disabled></button> · <button class="linkbtn" data-act="lback">Back</button></p>');
      $("#lc").focus();tick();
    }else if(L.kind==="signup"){
      shell('<h2>Create your account</h2><p class="mu">Enter your name and mobile number. We will verify that you own the number.</p><form id="lfform" novalidate><label>Full name<input id="ln" maxlength="40" autocomplete="name" placeholder="Your full name" value="'+esc(L.name)+'" required></label><label>Phone number with country code<input id="lphone" type="tel" autocomplete="tel" inputmode="tel" placeholder="+91 98765 43210" value="'+esc(L.phone)+'" required></label><p class="err" id="lerr" hidden></p><button class="btn full">Continue</button></form><p class="mu">Already registered? <button class="linkbtn" data-act="llogin">Log in</button></p>');
      $("#ln").focus();
    }else{
      shell('<h2>Log in</h2><p class="mu">Enter your registered mobile number. We will send you a verification code.</p><form id="lfform" novalidate><label>Phone number with country code<input id="lphone" type="tel" autocomplete="tel" inputmode="tel" placeholder="+91 98765 43210" value="'+esc(L.phone)+'" required></label><p class="err" id="lerr" hidden></p><button class="btn full">Send SMS code</button></form><p class="mu">New here? <button class="linkbtn" data-act="lregister">Create an account</button></p>');
      $("#lphone").focus();
    }
  }
  function tick(){clearInterval(timer);var upd=function(){var b=$("#lres");if(!b)return clearInterval(timer);var s=Math.ceil((L.resendAt-Date.now())/1000);b.disabled=s>0;b.textContent=s>0?"Resend code in "+s+"s":"Resend code";};upd();timer=setInterval(upd,1000);}
  function send(){
    if(L.busy)return;
    var p=phoneValid($("#lphone").value);
    if(!p)return show("Enter a valid phone number with country code, such as +91 98765 43210.");
    if(L.kind==="signup"){
      var n=($("#ln").value||"").trim();
      if(n.length<2)return show("Enter your full name.");
      if(n.length>40)return show("Name must be 40 characters or fewer.");
      L.name=n;
    }
    L.phone=p;L.busy=true;busy(true);
    var req=L.kind==="signup"?Auth.sendSignupOtp(L.name,p):Auth.sendLoginOtp(p);
    req.then(function(){L.busy=false;L.step="otp";L.resendAt=Date.now()+60000;render();},function(e){show(Auth.explain(e));busy(false,L.kind==="signup"?"Continue":"Send SMS code");});
  }
  function finish(){
    var u=Auth.user(),d=Store.db;if(d.account&&d.account.uid&&d.account.uid!==u.id){Store.reset();d=Store.db;}
    d.account={uid:u.id};Store.save(true);
    Sync.account().then(function(me){
      var p=me&&me.profile,n=(p&&p.name)||u.name||L.name,ph=(p&&p.phone)||u.phone||L.phone;
      if(!n||!ph){L.busy=false;L.kind="signup";L.step="form";render();show("Your profile is incomplete. Enter your name and phone number.");return;}
      if(!p||!p.name)return Sync.setProfile(n,ph).then(function(){d.profile={name:n,phone:ph};done();});
      d.profile={name:p.name,phone:p.phone||ph};done();
    }).catch(fail);
  }
  function done(){L.busy=false;L.step="form";L.kind="signup";L.name="";L.phone="";clearInterval(timer);Store.save();A.render();}
  function fail(e){L.busy=false;var m=String(e&&e.message||"");if(/could not find the function|et2_/i.test(m))m="The account database setup is incomplete. Please contact the app administrator.";Auth.logout();L.step="form";render();show(m||"Could not finish login. Please try again.");}
  function verify(){
    var v=($("#lc").value||"").replace(/\D/g,"");if(L.busy)return;if(v.length!==6)return show("Enter the 6-digit code.");
    L.busy=true;busy(true);
    Auth.verify(L.phone,v).then(function(){L.busy=false;finish();},function(e){show(Auth.explain(e));busy(false,"Verify phone");$("#lc").select();});
  }
  document.addEventListener("submit",function(e){var id=e.target.id;if(!["lfotp","lfform"].includes(id))return;e.preventDefault();if(id==="lfotp")verify();else send();});
  document.addEventListener("input",function(e){if(e.target.id==="lc"){e.target.value=e.target.value.replace(/\D/g,"").slice(0,6);if(e.target.value.length===6)verify();}});
  A.act("lregister",function(){L.kind="signup";L.step="form";render();});
  A.act("llogin",function(){L.kind="login";L.step="form";render();});
  A.act("lback",function(){L.step="form";L.busy=false;clearInterval(timer);render();});
  A.act("lresend",function(){if(Date.now()<L.resendAt||L.busy)return;L.busy=true;var req=L.kind==="signup"?Auth.sendSignupOtp(L.name,L.phone):Auth.sendLoginOtp(L.phone);req.then(function(){L.busy=false;L.step="otp";L.resendAt=Date.now()+60000;render();},function(e){show(Auth.explain(e));tick();});});
  w.Login={render:render};
})(window);
