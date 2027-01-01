p='js/app.js'; s=open(p).read()
def rep(a,b):
    global s; assert s.count(a)==1,a; s=s.replace(a,b)
rep('      field("Your UPI ID (optional)"','      field("Email for expense alerts (optional)", "email", "email", p.email || "", "maxlength=\'254\' autocomplete=\'email\'") +\n      "<p class=\'mu\'>Group members can see this address. Leave it empty to get no mail.</p>" +\n      field("Your UPI ID (optional)"')
rep('upi_id: upi || null }).eq("id", me.id));','upi_id: upi || null, email: (v.email || "").trim() }).eq("id", me.id));')
open(p,'w').write(s)
p='privacy.html'; s=open(p).read()
rep('We do not sell data','If you add an email address, expense alerts are sent to it through Brevo. We do not sell data')
open(p,'w').write(s)
