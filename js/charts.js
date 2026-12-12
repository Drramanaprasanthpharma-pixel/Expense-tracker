/* Tiny dependency-free SVG/CSS charts. */
(function (w) {
  var COL = ["#10b981", "#3b82f6", "#f59e0b", "#ef4444", "#8b5cf6", "#ec4899", "#14b8a6", "#f97316"];
  var esc = function (s) { return String(s).replace(/[&<>"']/g, function (c) { return "&#" + c.charCodeAt(0) + ";"; }); };
  var inr = function (n) { return "₹" + Number(n || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 }); };
  function donut(data) {
    data = data.filter(function (d) { return d.value > 0; }).sort(function (a, b) { return b.value - a.value; });
    if (!data.length) return '<div class="empty">No data yet.</div>';
    var total = data.reduce(function (s, d) { return s + d.value; }, 0), R = 44, C = 2 * Math.PI * R, off = 0, arcs = "";
    data.forEach(function (d, i) {
      var len = d.value / total * C;
      arcs += '<circle cx="60" cy="60" r="' + R + '" fill="none" stroke="' + COL[i % COL.length] + '" stroke-width="22" stroke-dasharray="' + len + " " + (C - len) + '" stroke-dashoffset="' + (-off) + '" transform="rotate(-90 60 60)"/>';
      off += len;
    });
    var leg = data.slice(0, 8).map(function (d, i) { return '<div><span><i class="dot" style="background:' + COL[i % COL.length] + '"></i>' + esc(d.label) + "</span><b>" + inr(d.value) + "</b></div>"; }).join("");
    return '<div class="flex"><svg viewBox="0 0 120 120" role="img" aria-label="Breakdown chart">' + arcs + '</svg><div class="leg">' + leg + "</div></div>";
  }
  function bars(data) {
    var max = Math.max.apply(null, data.map(function (d) { return d.value; }).concat([1]));
    return data.map(function (d) { return '<div class="mu" style="display:flex;justify-content:space-between"><span>' + esc(d.label) + "</span><b>" + inr(d.value) + '</b></div><div class="bar"><i style="width:' + (d.value / max * 100) + '%"></i></div>'; }).join("");
  }
  w.Charts = { donut: donut, bars: bars };
})(window);
