// In-memory Supabase Auth and sync RPC mock. Phone OTP only.
module.exports = function mockSupabase(opts) {
  opts=opts||{};
  const users=new Map(), otps=new Map(), access=new Map(), refresh=new Map(), profiles=new Map(), members=new Set(), rows=new Map(), personal=new Map();
  let seq=0,n=0;const calls=[];
  const res=(status,j)=>({ok:status<400,status,text:async()=>(j===undefined?"":JSON.stringify(j)),json:async()=>j});
  const err=m=>res(400,{message:m});
  const session=(u)=>{const a="at-"+(++n),r="rt-"+n;access.set(a,u.id);refresh.set(r,u.id);return{access_token:a,refresh_token:r,expires_in:3600,expires_at:Math.floor(Date.now()/1000)+3600,user:u};};
  const hasGroup=c=>rows.has(c+"|group|group");
  async function fetch(url,o){
    o=o||{};const path=url.split(".supabase.co")[1]||url,b=o.body?JSON.parse(o.body):{},h=o.headers||{};calls.push(path.split("?")[0]);
    if(path==="/auth/v1/otp"){
      if(opts.rateLimit)return res(429,{error_code:"over_sms_send_rate_limit",msg:"rate limit"});
      if(!b.phone)return err("phone_required");
      if(b.create_user===false&&!users.has(b.phone))return err("User not found");
      if(b.create_user===true&&users.has(b.phone))return err("User already registered");
      otps.set(b.phone,{token:"123456",data:b.data||{}});return res(200,{});
    }
    if(path==="/auth/v1/verify"){
      const o=otps.get(b.phone);if(!o||o.token!==b.token||b.type!=="sms")return res(403,{error_code:"otp_expired",msg:"Token is invalid"});
      otps.delete(b.phone);let u=users.get(b.phone);
      if(!u){u={id:"u-"+(users.size+1),phone:b.phone,user_metadata:o.data};users.set(b.phone,u);}
      else if(Object.keys(o.data).length)u.user_metadata=o.data;
      return res(200,session(u));
    }
    if(path.startsWith("/auth/v1/token?grant_type=refresh_token")){const uid=refresh.get(b.refresh_token);if(!uid)return err("Invalid Refresh Token");return res(200,session([...users.values()].find(u=>u.id===uid)));}
    if(path.startsWith("/auth/v1/logout"))return res(204);
    const token=(h.Authorization||"").replace("Bearer ",""),uid=access.get(token),fn=path.split("/rpc/")[1];
    if(/^et2_/.test(fn||"")){
      if(!uid)return err("not_signed_in");
      if(fn==="et2_me")return res(200,{profile:profiles.get(uid)||null,codes:[...members].filter(x=>x.startsWith(uid+"|")).map(x=>x.split("|")[1])});
      if(fn==="et2_set_profile"){if(String(b.p_name).trim().length<2||!/^[+][1-9][0-9]{7,14}$/.test(b.p_phone))return err("bad_profile");profiles.set(uid,{name:b.p_name.trim(),phone:b.p_phone});return res(200);}
      const member=c=>members.has(uid+"|"+c);
      if(fn==="et2_create"){if(hasGroup(b.p_code))return err("code_taken");rows.set(b.p_code+"|group|group",{kind:"group",id:"group",data:b.p_data,del:false,seq:++seq});members.add(uid+"|"+b.p_code);return res(200);}
      if(fn==="et2_join"){if(!hasGroup(b.p_code))return err("no_group");members.add(uid+"|"+b.p_code);return res(200);}
      if(fn==="et2_leave"){members.delete(uid+"|"+b.p_code);return res(200);}
      if(fn==="et2_push"||fn==="et2_pull"){if(!member(b.p_code))return err("not_member");if(!hasGroup(b.p_code))return err("no_group");if(fn==="et2_push"){for(const r of b.p_rows)rows.set(b.p_code+"|"+r.kind+"|"+r.id,{...r,seq:++seq});return res(200);}return res(200,[...rows.entries()].filter(([k,r])=>k.startsWith(b.p_code+"|")&&r.seq>b.p_since).map(([,r])=>r));}
      if(fn==="et2_p_push"){for(const r of b.p_rows)personal.set(uid+"|"+r.kind+"|"+r.id,{...r,seq:++seq});return res(200);}
      if(fn==="et2_p_pull")return res(200,[...personal.entries()].filter(([k,r])=>k.startsWith(uid+"|")&&r.seq>b.p_since).map(([,r])=>r));
    }
    if(fn==="et_create"){if(hasGroup(b.p_code))return err("code_taken");rows.set(b.p_code+"|group|group",{kind:"group",id:"group",data:b.p_data,del:false,seq:++seq});return res(200);}
    if(!hasGroup(b.p_code))return err("no_group");
    if(fn==="et_push"){for(const r of b.p_rows)rows.set(b.p_code+"|"+r.kind+"|"+r.id,{...r,seq:++seq});return res(200);}
    if(fn==="et_pull")return res(200,[...rows.entries()].filter(([k,r])=>k.startsWith(b.p_code+"|")&&r.seq>b.p_since).map(([,r])=>r));
    return err("unknown_function "+fn);
  }
  return{fetch,calls,users,otps,profiles,members,personal};
};
