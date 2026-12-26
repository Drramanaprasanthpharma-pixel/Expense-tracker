/* Phone OTP authentication for Expense Tracker. Names are profile metadata; phone ownership is verified by SMS. */
(function (root) {
  var KEY = "expense-tracker:phone-auth";
  function create(env) {
    var sess = null, rp = null, cfg = env.cfg || {};
    try { sess = JSON.parse(env.storage.getItem(KEY)); } catch (e) {}
    var ok = function () { return !!(cfg.url && cfg.key); };
    var base = function () { return cfg.url.replace(/\/+$/, "") + "/auth/v1"; };
    var persist = function () { try { if (sess) env.storage.setItem(KEY, JSON.stringify(sess)); else env.storage.removeItem(KEY); } catch (e) {} };
    var headers = function (tok) { var h = { "Content-Type":"application/json", apikey:cfg.key }; if (tok) h.Authorization = "Bearer " + tok; return h; };
    function call(path, body, tok, method) {
      return env.fetch(base()+path,{method:method||"POST",headers:headers(tok),body:JSON.stringify(body||{})}).then(function(r){
        return r.text().then(function(t){ var j={}; try{j=t?JSON.parse(t):{};}catch(e){}
          if(!r.ok){var x=new Error(j.msg||j.message||j.error_description||"HTTP "+r.status);x.status=r.status;x.code=j.error_code||j.code||"";throw x;} return j;
        });
      },function(){var x=new Error("No connection");x.net=true;throw x;});
    }
    function explain(e) {
      var m=String(e&&e.message||""), c=String(e&&e.code||"");
      if(e&&e.net)return "No connection. Check your internet and try again.";
      if(e&&(e.status===429||/rate_limit/.test(c)))return "Please wait before requesting another code.";
      if(/otp_expired|otp_invalid|invalid/i.test(c+" "+m)||(e&&(e.status===400||e.status===403)&&/token|otp|expired/i.test(m)))return "That code is wrong or has expired. Request a new one.";
      if(/already registered|user already exists/i.test(m))return "This phone number is already registered. Please log in instead.";
      if(/not found|no user/i.test(m))return "No account was found for this phone number. Please create an account first.";
      if(/sms|provider|phone.*disabled|not enabled/i.test(m))return "Phone sign-in is not configured yet. Enable Phone in Supabase Auth and configure an SMS provider.";
      return m||"Something went wrong. Please try again.";
    }
    function setSession(j) {
      var u=j.user||{}, md=u.user_metadata||{};
      sess={access_token:j.access_token,refresh_token:j.refresh_token,expires_at:j.expires_at||Math.floor(env.now()/1000)+(j.expires_in||3600),
        user:{id:u.id,email:u.email||"",name:md.full_name||md.name||"",phone:u.phone||md.phone||""}};
      persist(); return sess;
    }
    function clear(){var had=!!sess;sess=null;persist();if(had&&env.onSignOut)env.onSignOut();}
    function refresh(){
      if(rp)return rp;if(!sess)return Promise.resolve();
      rp=call("/token?grant_type=refresh_token",{refresh_token:sess.refresh_token}).then(setSession,function(e){if(e.net)throw e;clear();}).then(function(){rp=null;},function(e){rp=null;throw e;});return rp;
    }
    return {
      explain:explain, required:function(){return ok()&&cfg.phoneLogin!==false;}, ready:function(){return Promise.resolve();},
      signedIn:function(){return !!sess;}, user:function(){return sess&&sess.user;},
      sendSignupOtp:function(name,phone){return call("/otp",{phone:phone,data:{full_name:name,phone:phone},create_user:true}).then(function(){});},
      sendLoginOtp:function(phone){return call("/otp",{phone:phone,create_user:false}).then(function(){});},
      verify:function(phone,code){return call("/verify",{type:"sms",phone:phone,token:code}).then(setSession);},
      getToken:function(){if(!sess)return Promise.resolve(null);if(sess.expires_at-env.now()/1000>60)return Promise.resolve(sess.access_token);return refresh().then(function(){return sess?sess.access_token:null;});},
      refresh:refresh,
      logout:function(){var t=sess&&sess.access_token;sess=null;persist();if(t)call("/logout?scope=local",{},t).then(null,function(){});}
    };
  }
  var api={create:create}; if(typeof module!=="undefined"&&module.exports)module.exports=api;
  else root.Auth=create({cfg:root.ET_CONFIG,fetch:function(u,o){return root.fetch(u,o);},storage:root.localStorage,now:Date.now,onSignOut:function(){if(root.Store&&root.Sync)root.Sync.reset();if(root.App)root.App.render();}});
})(this);
