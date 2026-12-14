/* Individual mode: add / edit / delete, search, filters, summaries. */
(function (w) {
  var A = App, esc = A.esc, inr = A.inr, fdate = A.fdate, S = A.S;
  var CATS = ["Food", "Transport", "Shopping", "Entertainment", "Bills", "Healthcare", "Education", "Other"];
  var METH = ["Cash", "UPI", "Credit Card", "Debit Card", "Bank Transfer", "Other"];
  var opts = function (l, sel) { return l.map(function (x) { return "<option" + (x === sel ? " selected" : "") + ">" + esc(x) + "</option>"; }).join(""); };
  var ICATS = ["Salary", "Business", "Freelance", "Interest", "Gift", "Other"];
  var isInc = function (x) { return x.type === "income"; };
  var ALLC = CATS.concat(ICATS.filter(function (c) { return CATS.indexOf(c) < 0; }));
  var byDate = function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : 0; };

  function form(e) {
    e = e || { date: A.today(), category: "Food", method: "UPI", type: "expense" };
    A.modal(e.id ? "Edit transaction" : "Add transaction",
      '<label>Title<input name="title" maxlength="80" value="' + esc(e.title || "") + '"></label>' +
      '<label>Amount (₹)<input name="amount" type="number" step="0.01" inputmode="decimal" value="' + (e.amount || "") + '"></label>' +
      '<label>Type<select name="type" data-in="itype"><option value="expense"' + (isInc(e) ? "" : " selected") + '>Expense</option><option value="income"' + (isInc(e) ? " selected" : "") + '>Income</option></select></label><div class="two"><label>Category<select name="category">' + opts(isInc(e) ? ICATS : CATS, e.category) + '</select></label><label>Date<input name="date" type="date" value="' + e.date + '"></label></div>' +
      '<label>Payment method<select name="method">' + opts(METH, e.method) + '</select></label>' +
      '<label>Notes (optional)<input name="notes" maxlength="200" value="' + esc(e.notes || "") + '"></label>',
      function (fd) {
        var title = fd.get("title").trim(), amount = Math.round(parseFloat(fd.get("amount")) * 100) / 100;
        if (!title) return "Title is required.";
        if (!(amount > 0)) return "Amount must be greater than zero.";
        if (!fd.get("date")) return "Choose a date.";
        var type = fd.get("type"), cat = fd.get("category");
        if ((type === "income" ? ICATS : CATS).indexOf(cat) < 0) return "Choose a category that matches the type.";
        var rec = { id: e.id || Store.uid(), title: title, amount: amount, type: type, category: cat, date: fd.get("date"), method: fd.get("method"), notes: fd.get("notes").trim() };
        var L = Store.db.expenses, i = L.findIndex(function (x) { return x.id === rec.id; });
        if (i >= 0) L[i] = rec; else L.unshift(rec);
        A.commit(e.id ? "Transaction updated" : (type === "income" ? "Income added" : "Expense added"));
      });
  }
  function filtered() {
    return Store.db.expenses.filter(function (x) {
      return (!S.q || (x.title + " " + x.notes + " " + x.method).toLowerCase().indexOf(S.q.toLowerCase()) > -1) &&
        (!S.fc || x.category === S.fc) && (!S.fm || x.date.indexOf(S.fm) === 0) && (!S.fd || x.date === S.fd);
    }).sort(byDate);
  }
  function list() {
    var r = filtered();
    return '<p class="mu">' + r.length + " result(s)</p>" + (r.length ? r.map(function (x) {
      return '<div class="card tx"><div><b>' + esc(x.title) + '</b><p class="mu">' + fdate(x.date) + " · " + esc(x.category) + " · " + esc(x.method) + (x.notes ? " · " + esc(x.notes) : "") + '</p></div><div class="amt' + (isInc(x) ? " pos" : "") + '">' + (isInc(x) ? "+" : "") + inr(x.amount) +
        '<button class="ic" data-act="iedit" data-id="' + x.id + '" aria-label="Edit">✏️</button><button class="ic" data-act="idel" data-id="' + x.id + '" aria-label="Delete">🗑</button></div></div>';
    }).join("") : '<div class="empty">No transactions found. Tap “Add transaction” to create one.</div>');
  }
  A.page("ind", function () {
    var db = Store.db, td = A.today(), mo = td.slice(0, 7), cats = {}, ex = db.expenses.filter(function (x) { return !isInc(x); }), inc = db.expenses.filter(isInc);
    var sum = function (l, f) { return l.filter(f).reduce(function (s, x) { return s + x.amount; }, 0); };
    var isT = function (x) { return x.date === td; }, isM = function (x) { return x.date.indexOf(mo) === 0; }, mExp = sum(ex, isM), mInc = sum(inc, isM);
    ex.filter(isM).forEach(function (x) { cats[x.category] = (cats[x.category] || 0) + x.amount; });
    A.view('<div class="grid2"><div class="card"><span class="mu">Today’s expenses</span><b>' + inr(sum(ex, isT)) + '</b></div><div class="card"><span class="mu">Today’s income</span><b class="pos">' + inr(sum(inc, isT)) + '</b></div>' +
      '<div class="card"><span class="mu">Month expenses</span><b class="neg">' + inr(mExp) + '</b></div><div class="card"><span class="mu">Month balance</span><b class="' + (mInc - mExp < 0 ? "neg" : "pos") + '">' + inr(mInc - mExp) + "</b></div></div>" +
      '<div class="card"><p class="mu">This month by category</p>' + Charts.donut(Object.keys(cats).map(function (k) { return { label: k, value: cats[k] }; })) + "</div>" +
      '<button class="btn full" data-act="iadd">+ Add transaction</button>' +
      '<div class="filters"><input placeholder="Search…" value="' + esc(S.q) + '" data-in="fq" aria-label="Search"><select data-in="fc" aria-label="Category"><option value="">All categories</option>' + opts(ALLC, S.fc) +
      '</select><input type="month" value="' + S.fm + '" data-in="fm" aria-label="Month"><input type="date" value="' + S.fd + '" data-in="fd" aria-label="Day"></div><div id="ilist">' + list() + "</div>");
  });
  var refresh = function () { var l = A.$("#ilist"); if (l) l.innerHTML = list(); };
  A.act("fq", function (el) { S.q = el.value; refresh(); });
  A.act("fc", function (el) { S.fc = el.value; refresh(); });
  A.act("fm", function (el) { S.fm = el.value; refresh(); });
  A.act("fd", function (el) { S.fd = el.value; refresh(); });
  A.act("itype", function (el) { var c = A.$('#mf [name="category"]'); if (c) c.innerHTML = opts(el.value === "income" ? ICATS : CATS); });
  A.act("iadd", function () { form(); });
  A.act("iedit", function (el) { form(Store.db.expenses.find(function (x) { return x.id === el.dataset.id; })); });
  A.act("idel", function (el) {
    A.confirmBox("Delete this transaction?", function () { Store.db.expenses = Store.db.expenses.filter(function (x) { return x.id !== el.dataset.id; }); A.commit("Transaction deleted"); });
  });
  w.Ind = { form: form, CATS: CATS };
})(window);
