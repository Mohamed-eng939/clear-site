/* CLEAR app: Clients. Academies we do paid work for (curriculum development, training, collaboration). Admin only.
   A client is not a student: no sign-in, no lessons. Each client has deals; a curriculum deal has levels that are tracked
   one by one (delivered, reviewed, paid); every deal has payments and a Drive link. Plugs in through window.CLEAR_CL. */
(function () {
  "use strict";
  var SERVICES = { curriculum: "Curriculum development", training: "Training", collaboration: "Collaboration" };
  var CSTATUS = { lead: "Lead", active: "Active", paused: "Paused", completed: "Completed", ended: "Ended" };
  var DSTATUS = { draft: "Draft", agreed: "Agreed", in_progress: "In progress", completed: "Completed", cancelled: "Cancelled" };
  var LSTATUS = { planned: "Planned", in_progress: "In progress", delivered: "Delivered", reviewed: "Reviewed" };
  var PRICE = {
    curriculum: { fixed: "Fixed total", per_level: "Per level" },
    training: { fixed: "Fixed total", per_session: "Per session", per_participant: "Per participant", hourly: "Per hour" },
    collaboration: { fixed: "Fixed total", monthly_retainer: "Monthly retainer", hourly: "Per hour", revenue_share: "Revenue share" }
  };
  var CURR = ["USD", "EGP", "EUR", "GBP", "SAR", "AED", "KWD", "BHD", "QAR", "CAD"];
  var COMPONENTS = { ppt: "PPT slides", lesson_plan: "Lesson plan", worksheet: "Worksheet / assignment", level_exam: "Level exam" };
  var AUDIENCE = { teachers: "Teachers", managers: "Managers", staff: "Staff", students: "Students", mixed: "Mixed group" };
  var FORMAT = { online: "Online", in_person: "In person", hybrid: "Hybrid" };
  var CTYPE = { co_development: "Co-development", consulting: "Consulting", ongoing_support: "Ongoing support", quality_review: "Quality review", other: "Other" };
  var COMMIT = { one_off: "One-off project", monthly_retainer: "Monthly retainer", ad_hoc: "Ad hoc, as needed" };
  var IPO = { client: "The client owns it", mohamed: "I keep ownership (licensed to the client)", shared: "Shared" };
  var METHODS = { bank_transfer: "Bank transfer", instapay: "InstaPay", paypal: "PayPal", cash: "Cash", other: "Other" };
  var DRIVE_HOSTS = /^https:\/\/(drive\.google\.com|docs\.google\.com|[a-z0-9-]+\.sharepoint\.com|onedrive\.live\.com|1drv\.ms|(www\.)?dropbox\.com)\//i;
  var C = { loaded: false, loading: false, clients: [], deals: [], levels: [], pays: [], newDeal: {} };

  function A() { return window.__clear.api(); }
  function E(s) { return A().esc(s); }
  function byId(l, id) { return l.filter(function (x) { return x.id === id; })[0]; }
  function pill(t, c) { return '<span class="pill' + (c ? " " + c : "") + '">' + E(t) + "</span>"; }
  function opts(map, sel, blank) { return (blank ? '<option value="">' + E(blank) + "</option>" : "") + Object.keys(map).map(function (k) { return '<option value="' + E(k) + '"' + (k === sel ? " selected" : "") + ">" + E(map[k]) + "</option>"; }).join(""); }
  function nz(v) { return v === "" || v == null ? null : v; }
  function num(v) { return v === "" || v == null || isNaN(Number(v)) ? null : Number(v); }
  function day(iso) { return iso ? String(iso).slice(0, 10) : ""; }
  function today() { return A().dayKey(new Date().toISOString()); }
  function money(n, cur) { try { return Number(n || 0).toLocaleString("en-US", { style: "currency", currency: cur || "USD", maximumFractionDigits: 2 }); } catch (e) { return (cur || "") + " " + n; } }
  function fld(id, label, input, wide, hint) { return '<div class="f' + (wide ? " wide" : "") + '"><label for="' + id + '">' + E(label) + "</label>" + input + (hint ? '<span class="hint">' + E(hint) + "</span>" : "") + "</div>"; }
  function inp(id, name, val, type, extra) { return '<input id="' + id + '" name="' + name + '" type="' + (type || "text") + '" value="' + E(val == null ? "" : val) + '"' + (extra || "") + ">"; }
  function ta(id, name, val, h) { return '<textarea id="' + id + '" name="' + name + '" style="min-height:' + (h || 70) + 'px">' + E(val || "") + "</textarea>"; }
  function sel(id, name, map, cur, blank, extra) { return '<select id="' + id + '" name="' + name + '"' + (extra || "") + ">" + opts(map, cur, blank) + "</select>"; }
  function chk(name, label, on) { return '<label class="chk"><input type="checkbox" name="' + name + '" value="1"' + (on ? " checked" : "") + "> " + E(label) + "</label>"; }
  function row(h) { return h; }
  function dealsOf(cid) { return C.deals.filter(function (d) { return d.client_id === cid; }); }
  function levelsOf(did) { return C.levels.filter(function (l) { return l.deal_id === did; }).sort(function (a, b) { return a.number - b.number; }); }
  function paysOf(did) { return C.pays.filter(function (p) { return p.deal_id === did; }).sort(function (a, b) { return a.paid_on < b.paid_on ? 1 : -1; }); }
  function sumPays(list) { return list.reduce(function (t, p) { return t + Number(p.amount); }, 0); }
  function allocOf(pid) { return (C.allocs || []).filter(function (a) { return a.payment_id === pid; }); }
  /* what is left of a payment that was not tied to one level and not yet applied to levels */
  function unapplied(p) { return p.level_id ? 0 : Math.max(0, Math.round((Number(p.amount) - sumPays(allocOf(p.id))) * 100) / 100); }
  function levelPaid(l) { var got = sumPays(C.pays.filter(function (p) { return p.level_id === l.id; })) + sumPays((C.allocs || []).filter(function (a) { return a.level_id === l.id; })), price = Number(l.price) || 0; return { got: got, price: price, state: price > 0 && got >= price - 0.005 ? "paid" : got > 0 ? "part" : "none" }; }
  /* money grouped by currency, e.g. "$1,200 · EGP 5,000" */
  function byCur(items, fn) {
    var t = {}; items.forEach(function (d) { var v = fn(d); if (v) t[d.currency] = (t[d.currency] || 0) + v; });
    var k = Object.keys(t); return k.length ? k.map(function (c) { return money(t[c], c); }).join(" · ") : "—";
  }
  function live(deals) { return deals.filter(function (d) { return d.status !== "cancelled"; }); }

  /* ------------------------------------------------------------ loading */
  function load(force) {
    if (C.loading || (C.loaded && !force)) return;
    C.loading = true;
    var sb = A().sb, q = function (p) { return Promise.resolve(p).then(function (r) { return r.error ? [] : (r.data || []); }, function () { return []; }); };
    Promise.all([q(sb.from("clients").select("*").order("created_at", { ascending: false })), q(sb.from("client_deals").select("*").order("created_at", { ascending: true })),
      q(sb.from("client_levels").select("*")), q(sb.from("client_payments").select("*")), q(sb.from("client_payment_levels").select("*"))]).then(function (r) {
      C.clients = r[0]; C.deals = r[1]; C.levels = r[2]; C.pays = r[3]; C.allocs = r[4]; C.loaded = true; C.loading = false; A().render();
    });
  }
  function reload() { C.loaded = false; load(true); }
  function reset() { C.loaded = false; C.loading = false; C.clients = []; C.deals = []; C.levels = []; C.pays = []; C.allocs = []; C.newDeal = {}; }
  function save(p, msg, done) { return A().act(p, msg).then(function () { reload(); return A().refresh ? A().refresh() : null; }).then(done, done); }

  /* ------------------------------------------------------------ list */
  function clientForm(c) {
    var n = c ? "e" + c.id : "n";
    return '<form data-form="' + (c ? "cl_saveclient" : "cl_addclient") + '"' + (c ? ' data-id="' + c.id + '"' : "") + ' class="addbox"><div class="fields">' +
      fld(n + "1", "Academy name", inp(n + "1", "name", c && c.name, "text", ' required minlength="2" maxlength="120" autocomplete="off"')) +
      fld(n + "2", "Status", sel(n + "2", "status", CSTATUS, c ? c.status : "active")) +
      fld(n + "3", "Contact person", inp(n + "3", "contact_name", c && c.contact_name, "text", ' maxlength="120"')) +
      fld(n + "4", "Contact email", inp(n + "4", "contact_email", c && c.contact_email, "email")) +
      fld(n + "5", "Contact phone", inp(n + "5", "contact_phone", c && c.contact_phone, "tel", ' pattern="\\+?[0-9 ()\\-]{6,20}" title="Digits only, with an optional +"'), false, "With the country code, for example +20 100 000 0000") +
      fld(n + "6", "Country", inp(n + "6", "country", c && c.country)) +
      fld(n + "7", "Website", inp(n + "7", "website", c && c.website, "url", ' placeholder="https://"')) +
      fld(n + "8", "Notes (private)", ta(n + "8", "notes", c && c.notes, 60), true) +
      '</div><div class="acts" style="margin-top:10px"><button class="btn" type="submit">' + (c ? "Save client" : "Add client") + "</button></div></form>";
  }
  function listView() {
    var A_ = A(), cards = C.clients.map(function (c) {
      var ds = dealsOf(c.id), lv = live(ds), recv = ds.reduce(function (t, d) { return t.concat(paysOf(d.id)); }, []);
      var got = {}; recv.forEach(function (p) { var d = byId(ds, p.deal_id); got[d.currency] = (got[d.currency] || 0) + Number(p.amount); });
      var gt = Object.keys(got).map(function (k) { return money(got[k], k); }).join(" · ") || "—";
      var svc = {}; lv.forEach(function (d) { svc[d.service] = 1; });
      return '<div class="card"><div class="l1"><span class="t">' + E(c.name) + '</span><span class="pills">' + pill(CSTATUS[c.status], c.status === "active" ? "ok" : c.status === "lead" ? "warn" : "") + Object.keys(svc).map(function (k) { return pill(SERVICES[k]); }).join("") + "</span></div>" +
        '<span class="hint">' + (ds.length ? ds.length + (ds.length === 1 ? " deal" : " deals") : "No deals yet") + " · Agreed " + E(byCur(lv, function (d) { return Number(d.total_price) || 0; })) + " · Received " + E(gt) + "</span>" +
        '<div class="acts"><button type="button" class="btn sm" data-act="cl_open" data-id="' + c.id + '">Open</button></div></div>';
    }).join("");
    return '<div class="panel" style="margin-top:18px"><div class="sec"><h3>Clients</h3><p class="hint">Academies and organisations you do paid work for. They are separate from students.</p>' +
      A_.arrowRow("cl:addclient", "<b>Add a client</b>", clientForm(null), { open: !C.clients.length }) +
      '<div class="cards" style="margin-top:12px">' + (cards || '<p class="hint">No clients yet.</p>') + "</div></div></div>";
  }

  /* ------------------------------------------------------------ deal forms */
  function dealForm(service, deal, clientId) {
    var d = deal || {}, x = d.details || {}, n = deal ? "d" + deal.id : "nd", comp = x.components || ["ppt", "lesson_plan", "worksheet", "level_exam"];
    var h = '<form data-form="' + (deal ? "cl_savedeal" : "cl_adddeal") + '" data-id="' + (deal ? deal.id : clientId) + '" data-service="' + service + '" class="addbox"><input type="hidden" name="service" value="' + service + '"><div class="fields">' +
      fld(n + "t", "Deal title", inp(n + "t", "title", d.title || (SERVICES[service] || ""), "text", ' required minlength="2" maxlength="160"'), true) +
      fld(n + "s", "Status", sel(n + "s", "status", DSTATUS, d.status || "draft"), false, "Agreed needs a start date and a price.") +
      fld(n + "a", "Start date", inp(n + "a", "start_on", d.start_on, "date")) + fld(n + "b", "End date", inp(n + "b", "end_on", d.end_on, "date"));
    if (service === "curriculum") {
      h += fld(n + "l", "Number of levels", inp(n + "l", "levels_count", x.levels_count, "number", ' required min="1" max="60" step="1"')) +
        fld(n + "p", "Sessions in each level", inp(n + "p", "sessions_per_level", x.sessions_per_level, "number", ' required min="1" max="60" step="1"'), false, "You can change one level's count later.") +
        '<div class="f wide"><label>What each session includes</label><div class="chks">' + Object.keys(COMPONENTS).map(function (k) { return chk("comp_" + k, COMPONENTS[k], comp.indexOf(k) >= 0); }).join("") + '</div><span class="hint">Pick at least one. The level exam is one per level, not per session.</span></div>' +
        fld(n + "m", "Based on (book, standard, syllabus)", inp(n + "m", "base_material", x.base_material, "text", ' maxlength="160"'), true);
    } else if (service === "training") {
      h += fld(n + "u", "Who is trained", sel(n + "u", "audience", AUDIENCE, x.audience, "Choose…", " required")) + fld(n + "f", "Format", sel(n + "f", "format", FORMAT, x.format, "Choose…", " required")) +
        fld(n + "o", "Topics", ta(n + "o", "topics", x.topics, 60), true) +
        fld(n + "q", "Participants", inp(n + "q", "participants", x.participants, "number", ' required min="1" max="500" step="1"')) + fld(n + "r", "Number of sessions", inp(n + "r", "sessions_count", x.sessions_count, "number", ' required min="1" max="100" step="1"')) +
        fld(n + "h", "Hours per session", inp(n + "h", "hours_per_session", x.hours_per_session, "number", ' required min="0.5" max="12" step="0.5"')) +
        '<div class="f wide"><label>Also included</label><div class="chks">' + chk("t_materials", "Training materials", x.materials_included) + chk("t_certificate", "Certificate", x.certificate) + chk("t_recorded", "Recordings", x.recorded) + "</div></div>";
    } else {
      h += fld(n + "y", "Type of collaboration", sel(n + "y", "type", CTYPE, x.type, "Choose…", " required")) + fld(n + "c", "Commitment", sel(n + "c", "commitment", COMMIT, x.commitment, "Choose…", " required")) +
        fld(n + "w", "Hours per month", inp(n + "w", "hours_per_month", x.hours_per_month, "number", ' min="1" max="200" step="1"'), false, "Required for a monthly retainer.") +
        fld(n + "z", "Duration (months)", inp(n + "z", "duration_months", x.duration_months, "number", ' required min="1" max="36" step="1"')) +
        fld(n + "e", "What you will deliver", ta(n + "e", "deliverables", x.deliverables, 70), true) +
        fld(n + "i", "Who owns the materials", sel(n + "i", "ip_ownership", IPO, x.ip_ownership, "Choose…", " required")) +
        fld(n + "g", "Revenue share (%)", inp(n + "g", "revenue_share_pct", x.revenue_share_pct, "number", ' min="1" max="100" step="0.5"'), false, "Only for revenue share pricing.");
    }
    h += fld(n + "k", "Currency", sel(n + "k", "currency", CURR.reduce(function (o, c) { o[c] = c; return o; }, {}), d.currency || "USD")) +
      fld(n + "d", "How it is priced", sel(n + "d", "price_model", PRICE[service], d.price_model || "fixed")) +
      fld(n + "n", "Price per unit (if priced per level, session, person, hour or month)", inp(n + "n", "unit_price", d.unit_price, "number", ' min="0" step="0.01"')) +
      fld(n + "x", "Agreed total", inp(n + "x", "total_price", d.total_price, "number", ' min="0" step="0.01"'), false, "Leave empty to work it out from the unit price.") +
      fld(n + "v", "Drive link", inp(n + "v", "drive_url", d.drive_url, "url", ' placeholder="https://drive.google.com/…"'), true, "Google Drive, OneDrive or Dropbox link to the shared folder.") +
      fld(n + "o2", "What was agreed (scope, notes)", ta(n + "o2", "scope", d.scope, 70), true) +
      '</div><div class="acts" style="margin-top:10px"><button class="btn" type="submit">' + (deal ? "Save deal" : "Add deal") + "</button>" +
      (deal ? "" : '<button type="button" class="btn sec" data-act="cl_canceldeal" data-id="' + clientId + '">Cancel</button>') + "</div></form>";
    return h;
  }
  /* turns the form into a row, and says what is wrong in plain words */
  function buildDeal(d) {
    var s = d.service, err = [], x = {}, row = {};
    var ints = function (k, lo, hi, label) { var v = num(d[k]); if (v == null || v % 1 !== 0 || v < lo || v > hi) err.push(label + " must be a whole number from " + lo + " to " + hi + "."); return v; };
    if (!d.title || d.title.length < 2) err.push("Give the deal a title.");
    if (!PRICE[s] || !PRICE[s][d.price_model]) err.push("Pick how it is priced.");
    if (d.start_on && d.end_on && d.end_on < d.start_on) err.push("The end date is before the start date.");
    if (d.drive_url && !DRIVE_HOSTS.test(d.drive_url)) err.push("The Drive link must be a Google Drive, OneDrive or Dropbox link starting with https://");
    var unit = num(d.unit_price), total = num(d.total_price);
    if (unit != null && unit < 0) err.push("The unit price cannot be negative.");
    if (total != null && total < 0) err.push("The total cannot be negative.");
    if (s === "curriculum") {
      x.levels_count = ints("levels_count", 1, 60, "Levels"); x.sessions_per_level = ints("sessions_per_level", 1, 60, "Sessions per level");
      x.components = Object.keys(COMPONENTS).filter(function (k) { return d["comp_" + k]; }); if (!x.components.length) err.push("Choose what each session includes.");
      if (d.base_material) x.base_material = d.base_material;
    } else if (s === "training") {
      if (!AUDIENCE[d.audience]) err.push("Choose who is trained."); if (!FORMAT[d.format]) err.push("Choose the format."); if (!d.topics || d.topics.length < 3) err.push("Write the topics.");
      x.audience = d.audience; x.format = d.format; x.topics = d.topics; x.participants = ints("participants", 1, 500, "Participants"); x.sessions_count = ints("sessions_count", 1, 100, "Sessions");
      x.hours_per_session = num(d.hours_per_session); if (x.hours_per_session == null || x.hours_per_session < 0.5 || x.hours_per_session > 12) err.push("Hours per session must be from 0.5 to 12.");
      x.materials_included = !!d.t_materials; x.certificate = !!d.t_certificate; x.recorded = !!d.t_recorded;
    } else if (s === "collaboration") {
      if (!CTYPE[d.type]) err.push("Choose the type of collaboration."); if (!COMMIT[d.commitment]) err.push("Choose the commitment."); if (!d.deliverables || d.deliverables.length < 5) err.push("Write what you will deliver."); if (!IPO[d.ip_ownership]) err.push("Say who owns the materials.");
      x.type = d.type; x.commitment = d.commitment; x.deliverables = d.deliverables; x.ip_ownership = d.ip_ownership; x.duration_months = ints("duration_months", 1, 36, "Duration");
      if (d.commitment === "monthly_retainer") { x.hours_per_month = num(d.hours_per_month); if (x.hours_per_month == null || x.hours_per_month < 1 || x.hours_per_month > 200) err.push("Hours per month must be from 1 to 200 for a retainer."); } else if (num(d.hours_per_month) != null) x.hours_per_month = num(d.hours_per_month);
      if (d.price_model === "revenue_share") { x.revenue_share_pct = num(d.revenue_share_pct); if (x.revenue_share_pct == null || x.revenue_share_pct < 1 || x.revenue_share_pct > 100) err.push("Revenue share must be from 1 to 100 percent."); }
      if (d.commitment === "monthly_retainer" && d.price_model === "fixed") { /* allowed: a fixed fee for a retainer period */ }
    }
    if (total == null && unit != null) {      // work the total out from the unit price
      var q = { per_level: x.levels_count, per_session: x.sessions_count, per_participant: x.participants, monthly_retainer: x.duration_months }[d.price_model];
      if (d.price_model === "hourly") q = s === "training" ? (x.sessions_count || 0) * (x.hours_per_session || 0) : (x.hours_per_month || 0) * (x.duration_months || 0);
      if (q) total = Math.round(unit * q * 100) / 100; else if (d.price_model !== "fixed") err.push("Enter the agreed total, or the details needed to work it out.");
    }
    if (["agreed", "in_progress", "completed"].indexOf(d.status) >= 0) {
      if (d.price_model !== "revenue_share" && !(total > 0)) err.push("Set the agreed price before marking the deal " + DSTATUS[d.status].toLowerCase() + ".");
      if (!d.start_on) err.push("Set the start date before marking the deal " + DSTATUS[d.status].toLowerCase() + ".");
    }
    row = { service: s, title: d.title, status: d.status || "draft", start_on: nz(d.start_on), end_on: nz(d.end_on), currency: d.currency || "USD", price_model: d.price_model, unit_price: unit, total_price: total, drive_url: nz(d.drive_url), scope: nz(d.scope), details: x };
    return { row: row, err: err };
  }

  /* ------------------------------------------------------------ one deal */
  function detailsList(d) {
    var x = d.details || {}, li = function (k, v) { return v ? "<div><span class=\"label\">" + E(k) + "</span><b>" + E(v) + "</b></div>" : ""; };
    if (d.service === "curriculum") return li("Levels", x.levels_count) + li("Sessions per level", x.sessions_per_level) + li("Each session has", (x.components || []).filter(function (k) { return k !== "level_exam"; }).map(function (k) { return COMPONENTS[k]; }).join(", ")) + li("Level exam", (x.components || []).indexOf("level_exam") >= 0 ? "Yes, one per level" : "No") + li("Based on", x.base_material);
    if (d.service === "training") return li("Who", AUDIENCE[x.audience]) + li("Format", FORMAT[x.format]) + li("Participants", x.participants) + li("Sessions", x.sessions_count + " × " + x.hours_per_session + " h") + li("Included", [x.materials_included && "materials", x.certificate && "certificate", x.recorded && "recordings"].filter(Boolean).join(", ")) + li("Topics", x.topics);
    return li("Type", CTYPE[x.type]) + li("Commitment", COMMIT[x.commitment]) + li("Hours per month", x.hours_per_month) + li("Duration", x.duration_months + " months") + li("Revenue share", x.revenue_share_pct ? x.revenue_share_pct + "%" : "") + li("Materials", IPO[x.ip_ownership]) + li("Deliverables", x.deliverables);
  }
  function levelRow(l, deal) {
    var A_ = A(), p = levelPaid(l), editing = A_.foldOpen("cl:le:" + l.id), cur = deal.currency;
    var paidPill = p.state === "paid" ? pill("Paid", "ok") : p.state === "part" ? pill("Part paid " + money(p.got, cur) + " of " + money(p.price, cur), "warn") : pill(p.price ? "Not paid" : "No price", p.price ? "warn" : "");
    var h = '<div class="clv"><b class="lno">Level ' + l.number + '</b><span class="lnm">' + E(l.name || "") + '<small>' + l.sessions_count + (l.sessions_count === 1 ? " session" : " sessions") + (l.has_exam ? " · exam" : "") + (l.price ? " · " + E(money(l.price, cur)) : "") + "</small></span>" +
      '<select aria-label="Level ' + l.number + ' status" data-change="cl_lvstatus" data-id="' + l.id + '">' + opts(LSTATUS, l.status) + "</select>" + paidPill +
      (p.state !== "paid" && p.price ? '<button type="button" class="btn sm sec" data-act="cl_paylevel" data-id="' + l.id + '">Mark paid</button>' : "") +
      (l.drive_url ? '<a class="btn sm sec" href="' + E(l.drive_url) + '" target="_blank" rel="noopener">Folder</a>' : "") +
      '<button type="button" class="linkbtn" data-act="fold" data-v="cl:le:' + l.id + '" aria-expanded="' + editing + '">' + (editing ? "Close" : "Edit") + "</button></div>";
    if (editing) h += '<form data-form="cl_savelevel" data-id="' + l.id + '" class="addbox clv-edit"><div class="fields">' +
      fld("ln" + l.id, "Level name (optional)", inp("ln" + l.id, "name", l.name, "text", ' maxlength="80"')) + fld("ls" + l.id, "Sessions in this level", inp("ls" + l.id, "sessions_count", l.sessions_count, "number", ' required min="1" max="60" step="1"')) +
      fld("lp" + l.id, "Price of this level (" + cur + ")", inp("lp" + l.id, "price", l.price, "number", ' min="0" step="0.01"')) + fld("lt" + l.id, "Status", sel("lt" + l.id, "status", LSTATUS, l.status)) +
      fld("ld" + l.id, "Delivered on", inp("ld" + l.id, "delivered_on", l.delivered_on, "date")) + fld("lr" + l.id, "Reviewed on", inp("lr" + l.id, "reviewed_on", l.reviewed_on, "date")) +
      fld("lv" + l.id, "Drive link for this level", inp("lv" + l.id, "drive_url", l.drive_url, "url", ' placeholder="https://drive.google.com/…"'), true) +
      fld("ln2" + l.id, "Notes", ta("ln2" + l.id, "notes", l.notes, 50), true) + '<div class="f wide">' + chk("has_exam", "This level has an exam", l.has_exam) + "</div></div>" +
      '<div class="acts" style="margin-top:10px"><button class="btn" type="submit">Save level</button><button type="button" class="btn danger" data-act="cl_dellevel" data-id="' + l.id + '">Delete level</button></div></form>';
    return h;
  }
  function levelsBlock(d) {
    var ls = levelsOf(d.id), want = (d.details || {}).levels_count || 0;
    var rev = ls.filter(function (l) { return l.status === "reviewed"; }).length, del = ls.filter(function (l) { return l.status === "delivered" || l.status === "reviewed"; }).length, paid = ls.filter(function (l) { return levelPaid(l).state === "paid"; }).length;
    var priced = ls.reduce(function (t, l) { return t + (Number(l.price) || 0); }, 0), mismatch = ls.length && d.total_price && Math.abs(priced - Number(d.total_price)) > 0.5;
    return '<div class="sec"><h3>Levels</h3>' + (ls.length ? '<div class="sum" style="margin:0 0 10px"><div><span class="label">Delivered</span><b>' + del + " of " + want + '</b></div><div><span class="label">Reviewed</span><b>' + rev + " of " + want + '</b></div><div><span class="label">Paid</span><b>' + paid + " of " + want + "</b></div></div>" : "") +
      (mismatch ? '<p class="hint" style="color:var(--warn)">The level prices add up to ' + E(money(priced, d.currency)) + ", but the agreed total is " + E(money(d.total_price, d.currency)) + ". Edit a level price if that is not intended.</p>" : "") +
      (ls.length ? '<div class="clvs">' + ls.map(function (l) { return levelRow(l, d); }).join("") + "</div>" : '<p class="hint">No levels yet. Create them from the numbers you set (' + want + ' levels, ' + ((d.details || {}).sessions_per_level || "?") + " sessions each).</p>") +
      '<div class="acts">' + (ls.length < want ? '<button type="button" class="btn" data-act="cl_genlevels" data-id="' + d.id + '">Create ' + (ls.length ? "the missing levels" : "levels 1 to " + want) + "</button>" : "") +
      '<button type="button" class="btn sec" data-act="cl_addlevel" data-id="' + d.id + '">Add one more level</button></div></div>';
  }
  /* tick the levels this payment paid for; each ticked level gets what it still owes, up to the payment */
  function applyForm(p, ls, cur) {
    var mine = {}; allocOf(p.id).forEach(function (a) { mine[a.level_id] = true; }); if (p.level_id) mine[p.level_id] = true;
    var boxes = ls.map(function (l) {
      var others = sumPays(C.pays.filter(function (x) { return x.level_id === l.id && x.id !== p.id; })) + sumPays((C.allocs || []).filter(function (a) { return a.level_id === l.id && a.payment_id !== p.id; })), price = Number(l.price) || 0, owes = Math.max(0, Math.round((price - others) * 100) / 100);
      if (!price || owes <= 0) return "";
      return '<label class="chk"><input type="checkbox" name="lv_' + l.id + '" value="1"' + (mine[l.id] ? " checked" : "") + "> Level " + l.number + " (" + E(LSTATUS[l.status] || l.status) + ") · owes " + E(money(owes, cur)) + "</label>";
    }).join("");
    return '<form data-form="cl_applypay" data-id="' + p.id + '" class="addbox"><p class="hint">Receipt ' + E(p.receipt_no || "") + " · " + E(money(p.amount, cur)) + ". Tick the levels this payment paid for. The receipt stays as it is; no new one is issued.</p>" + (boxes || '<p class="hint">Every priced level is already paid.</p>') +
      '<div class="acts" style="margin-top:10px"><button class="btn" type="submit">Apply</button><button type="button" class="btn sec" data-act="fold" data-v="cl:ap:' + p.id + '">Close</button></div></form>';
  }
  function paymentsBlock(d) {
    var ps = paysOf(d.id), ls = levelsOf(d.id), got = sumPays(ps), tot = Number(d.total_price) || 0, loose = ps.reduce(function (t, p) { return t + unapplied(p); }, 0), cur = d.currency;
    var lvName = function (id) { var l = byId(ls, id); return l ? "Level " + l.number : "Whole deal"; };
    return '<div class="sec"><h3>Payments</h3><div class="sum" style="margin:0 0 10px"><div><span class="label">Agreed</span><b>' + (tot ? E(money(tot, cur)) : "—") + '</b></div><div><span class="label">Received</span><b>' + E(money(got, cur)) + '</b></div><div><span class="label">Still to pay</span><b>' + (tot ? E(money(Math.max(tot - got, 0), cur)) : "—") + "</b></div></div>" +
      (got > tot && tot ? '<p class="hint" style="color:var(--warn)">More has been received than the agreed total. Check the payments below.</p>' : "") +
      (ls.length && loose > 0 ? '<p class="hint">' + E(money(loose, cur)) + " has been received but is not applied to a level yet (an advance). Use Apply to levels on the payment below, or press Mark paid on a level, to count it. No new receipt is needed.</p>" : "") +
      (ps.length ? '<div class="frows">' + ps.map(function (p) {
        return '<div class="frow"><span class="fn"><b>' + E(money(p.amount, cur)) + "</b><small>" + E(p.receipt_no || "") + " · " + E(day(p.paid_on)) + (p.method ? " · " + E(METHODS[p.method] || p.method) : "") + (p.reference ? " · " + E(p.reference) : "") + (p.note ? " · " + E(p.note) : "") + "</small></span>" +
          (allocOf(p.id).length ? pill("Applied to " + allocOf(p.id).map(function (a) { var l = byId(ls, a.level_id); return l ? "Level " + l.number : "a level"; }).sort().join(", "), "ok") + (unapplied(p) > 0 ? pill(money(unapplied(p), cur) + " not applied", "warn") : "") : (ls.length ? '<select aria-label="Counts toward" data-change="cl_paylvl" data-id="' + p.id + '"><option value="">Whole deal</option>' + ls.map(function (l) { return '<option value="' + l.id + '"' + (p.level_id === l.id ? " selected" : "") + ">Level " + l.number + "</option>"; }).join("") + "</select>" : pill(lvName(p.level_id)))) +
          (ls.length ? '<button type="button" class="btn sec sm" data-act="fold" data-v="cl:ap:' + p.id + '" aria-expanded="' + A().foldOpen("cl:ap:" + p.id) + '">Apply to levels</button>' : "") +
          '<button type="button" class="btn sec sm" data-act="openreceipt" data-id="' + p.id + '">Receipt</button><button type="button" class="btn danger sm" data-act="cl_delpay" data-id="' + p.id + '">Delete</button></div>' + (ls.length && A().foldOpen("cl:ap:" + p.id) ? applyForm(p, ls, cur) : "");
      }).join("") + "</div>" : '<p class="hint">No payments recorded yet.</p>') +
      A().arrowRow("cl:pay:" + d.id, "<b>Record a payment</b>", '<form data-form="cl_addpay" data-id="' + d.id + '" class="addbox"><div class="fields">' +
        fld("pa" + d.id, "Amount (" + cur + ")", inp("pa" + d.id, "amount", "", "number", ' required min="0.01" step="0.01"')) + fld("pd" + d.id, "Paid on", inp("pd" + d.id, "paid_on", today(), "date", " required")) +
        fld("pm" + d.id, "Method", sel("pm" + d.id, "method", METHODS, "", "Not stated")) +
        (ls.length ? fld("pl" + d.id, "Counts toward", '<select id="pl' + d.id + '" name="level_id"><option value="">Whole deal (advance)</option>' + ls.map(function (l) { return '<option value="' + l.id + '">Level ' + l.number + "</option>"; }).join("") + "</select>") : "") +
        fld("pr" + d.id, "Reference (transfer number)", inp("pr" + d.id, "reference", "")) + fld("pn" + d.id, "Note", inp("pn" + d.id, "note", "")) +
        '</div><div class="acts" style="margin-top:10px"><button class="btn" type="submit">Save payment</button></div></form>') + "</div>";
  }
  function dealBlock(d, only) {
    var A_ = A(), ls = levelsOf(d.id), got = sumPays(paysOf(d.id)), tot = Number(d.total_price) || 0, cur = d.currency;
    var prog = d.service === "curriculum" && ls.length ? " · " + ls.filter(function (l) { return l.status === "reviewed"; }).length + "/" + ls.length + " reviewed" : "";
    var head = '<span class="t">' + E(d.title) + "</span>" + pill(SERVICES[d.service]) + pill(DSTATUS[d.status], d.status === "completed" ? "ok" : d.status === "draft" || d.status === "cancelled" ? "" : "warn") +
      '<span class="hint">' + (tot ? E(money(tot, cur)) + " · received " + E(money(got, cur)) : d.price_model === "revenue_share" ? "Revenue share" : "No price yet") + E(prog) + "</span>";
    var body = '<div class="dgrid">' + detailsList(d) + "</div>" +
      (d.start_on || d.end_on ? '<p class="hint">' + (d.start_on ? "Starts " + E(day(d.start_on)) : "") + (d.end_on ? " · ends " + E(day(d.end_on)) : "") + " · " + E(PRICE[d.service][d.price_model] || d.price_model) + (d.unit_price ? " (" + E(money(d.unit_price, cur)) + " each)" : "") + "</p>" : "") +
      (d.scope ? "<p>" + A_.clampText("cs" + d.id, d.scope, 240) + "</p>" : "") +
      '<div class="driverow">' + (d.drive_url ? '<a class="btn" href="' + E(d.drive_url) + '" target="_blank" rel="noopener">Open Drive folder</a>' : '<span class="hint">No Drive link yet.</span>') +
      '<form data-form="cl_drive" data-id="' + d.id + '" class="inl"><input name="drive_url" type="url" value="' + E(d.drive_url || "") + '" placeholder="Paste the Drive link" aria-label="Drive link"><button class="btn sm sec" type="submit">' + (d.drive_url ? "Update link" : "Save link") + "</button></form></div>" +
      '<div class="f" style="max-width:240px"><label for="ds' + d.id + '">Deal status</label><select id="ds' + d.id + '" data-change="cl_dstatus" data-id="' + d.id + '">' + opts(DSTATUS, d.status) + "</select></div>" +
      (d.service === "curriculum" ? levelsBlock(d) : "") + paymentsBlock(d) +
      A_.arrowRow("cl:de:" + d.id, "<b>Edit this deal</b>", dealForm(d.service, d, d.client_id) + '<div class="acts"><button type="button" class="btn danger sm" data-act="cl_deldeal" data-id="' + d.id + '">Delete this deal</button></div>');
    return A_.arrowRow("cl:deal:" + d.id, head, body, { cls: "fld", open: only });
  }

  /* ------------------------------------------------------------ one client */
  function clientView(id) {
    var c = byId(C.clients, id), A_ = A();
    if (!c) return '<div class="empty" style="margin-top:24px"><b>Client not found</b><button type="button" class="linkbtn" data-act="go" data-v="clients">Back to all clients</button></div>';
    var ds = dealsOf(id), lv = live(ds), recv = ds.reduce(function (t, d) { return t.concat(paysOf(d.id).map(function (p) { return { currency: d.currency, amount: Number(p.amount) }; })); }, []);
    var left = {}; lv.forEach(function (d) { var r = sumPays(paysOf(d.id)), t = Number(d.total_price) || 0; if (t > r) left[d.currency] = (left[d.currency] || 0) + t - r; });
    var nd = C.newDeal[id];
    return '<div style="margin-top:18px;display:grid;gap:18px"><div><button type="button" class="linkbtn" data-act="go" data-v="clients">&larr; All clients</button></div>' +
      '<div><h2 style="margin:0 0 4px">' + E(c.name) + " " + pill(CSTATUS[c.status], c.status === "active" ? "ok" : "") + '</h2><p class="hint">' + [c.contact_name, c.contact_email, c.contact_phone, c.country].filter(Boolean).map(E).join(" · ") + (c.website ? ' · <a href="' + E(c.website) + '" target="_blank" rel="noopener">Website</a>' : "") + "</p>" + (c.notes ? "<p>" + A_.clampText("cn" + c.id, c.notes, 240) + "</p>" : "") + "</div>" +
      '<div class="sum" style="margin:0"><div><span class="label">Deals</span><b>' + ds.length + '</b></div><div><span class="label">Agreed</span><b style="font-size:17px">' + E(byCur(lv, function (d) { return Number(d.total_price) || 0; })) + '</b></div><div><span class="label">Received</span><b style="font-size:17px">' + E((function () { var t = {}; recv.forEach(function (p) { t[p.currency] = (t[p.currency] || 0) + p.amount; }); var k = Object.keys(t); return k.length ? k.map(function (q) { return money(t[q], q); }).join(" · ") : "—"; })()) + '</b></div><div><span class="label">Still to pay</span><b style="font-size:17px">' + E((function () { var k = Object.keys(left); return k.length ? k.map(function (q) { return money(left[q], q); }).join(" · ") : "—"; })()) + "</b></div></div>" +
      '<div class="panel"><div class="sec"><h3>Deals</h3>' + (ds.length ? '<div class="arows">' + ds.map(function (d) { return dealBlock(d, ds.length === 1); }).join("") + "</div>" : '<p class="hint">No deals yet. Add the first one below.</p>') +
      '<div style="margin-top:12px">' + (nd ? '<h4 class="subh">New ' + E(SERVICES[nd].toLowerCase()) + " deal</h4>" + dealForm(nd, null, id) :
        '<h4 class="subh">Add a deal</h4><div class="acts">' + Object.keys(SERVICES).map(function (k) { return '<button type="button" class="btn sec" data-act="cl_newdeal" data-id="' + id + '" data-v="' + k + '">' + E(SERVICES[k]) + "</button>"; }).join("") + "</div>") + "</div></div></div>" +
      '<div class="panel">' + A_.arrowRow("cl:editclient:" + id, "<b>Edit client details</b>", clientForm(c) + '<div class="acts"><button type="button" class="btn danger sm" data-act="cl_delclient" data-id="' + id + '">Delete this client and all its deals</button></div>') + "</div></div>";
  }

  /* ------------------------------------------------------------ plug-in points */
  function view(r) {
    if (!C.loaded) { load(); return '<p class="hint" style="padding:40px 0">Loading…</p>'; }
    return r.a ? clientView(r.a) : listView();
  }
  function confirmThen(msg, label, fn) { A().ask(msg, label).then(function (ok) { if (ok) fn(); }); }
  function click(a, id, v) {
    if (a.indexOf("cl_") !== 0) return false;
    var sb = A().sb;
    if (a === "cl_open") { location.hash = "#/clients/" + id; return true; }
    if (a === "cl_newdeal") { C.newDeal[id] = v; A().render(); return true; }
    if (a === "cl_canceldeal") { delete C.newDeal[id]; A().render(); return true; }
    if (a === "cl_delclient") { var c = byId(C.clients, id); confirmThen("Delete " + (c ? c.name : "this client") + " with all its deals, levels and payments? This cannot be undone.", "Delete", function () { A().act(sb.from("clients").delete().eq("id", id), "Client deleted.").then(function () { location.hash = "#/clients"; reload(); }); }); return true; }
    if (a === "cl_deldeal") { confirmThen("Delete this deal with its levels and payments? This cannot be undone.", "Delete", function () { save(sb.from("client_deals").delete().eq("id", id), "Deal deleted."); }); return true; }
    if (a === "cl_dellevel") { confirmThen("Delete this level? Payments recorded for it stay, but no longer count toward a level.", "Delete", function () { save(sb.from("client_levels").delete().eq("id", id), "Level deleted."); }); return true; }
    if (a === "cl_delpay") { confirmThen("Delete this payment record?", "Delete", function () { save(sb.from("client_payments").delete().eq("id", id), "Payment deleted."); }); return true; }
    if (a === "cl_genlevels") {
      var d = byId(C.deals, id), x = d.details || {}, have = levelsOf(id).map(function (l) { return l.number; }), n = x.levels_count || 0, rows = [];
      var price = d.price_model === "per_level" && d.unit_price ? Number(d.unit_price) : d.total_price ? Math.round(Number(d.total_price) / n * 100) / 100 : null;
      for (var i = 1; i <= n; i++) if (have.indexOf(i) < 0) rows.push({ deal_id: id, number: i, sessions_count: x.sessions_per_level, has_exam: (x.components || []).indexOf("level_exam") >= 0, price: price });
      if (rows.length) save(sb.from("client_levels").insert(rows), rows.length + " levels created.");
      return true;
    }
    if (a === "cl_addlevel") {
      var d2 = byId(C.deals, id), ls = levelsOf(id), next = ls.length ? ls[ls.length - 1].number + 1 : 1, x2 = d2.details || {};
      if (next > 60) { A().toast("A deal can have up to 60 levels.", true); return true; }
      save(sb.from("client_levels").insert({ deal_id: id, number: next, sessions_count: x2.sessions_per_level || 10, has_exam: (x2.components || []).indexOf("level_exam") >= 0, price: null }), "Level " + next + " added.");
      return true;
    }
    if (a === "cl_paylevel") {
      var l = byId(C.levels, id), dl = byId(C.deals, l.deal_id), p = levelPaid(l), left = Math.round((p.price - p.got) * 100) / 100;
      if (left <= 0) { A().toast("This level is already paid.", true); return true; }
      var adv = C.pays.filter(function (x) { return x.deal_id === dl.id && unapplied(x) >= left - 0.005; }).sort(function (a, b) { return a.paid_on < b.paid_on ? -1 : 1; })[0];
      if (adv) { confirmThen("Apply " + money(left, dl.currency) + " of the payment received on " + day(adv.paid_on) + " (receipt " + adv.receipt_no + ") to Level " + l.number + "? No new receipt is issued.", "Apply", function () { save(sb.from("client_payment_levels").insert({ payment_id: adv.id, level_id: l.id, amount: left }), "Level " + l.number + " marked paid."); }); return true; }
      confirmThen("Record a payment of " + money(left, dl.currency) + " for Level " + l.number + " today?", "Record payment", function () { save(sb.from("client_payments").insert({ deal_id: dl.id, level_id: l.id, amount: left, paid_on: today() }), "Level " + l.number + " marked paid."); });
      return true;
    }
    return false;
  }
  function change(t, ch) {
    if (!ch || ch.indexOf("cl_") !== 0) return false;
    var sb = A().sb, id = t.getAttribute("data-id");
    if (ch === "cl_lvstatus") { save(sb.from("client_levels").update({ status: t.value }).eq("id", id), "Level updated."); return true; }
    if (ch === "cl_dstatus") { A().act(sb.from("client_deals").update({ status: t.value }).eq("id", id), "Deal updated.").then(reload, reload); return true; }
    if (ch === "cl_paylvl") { save(sb.from("client_payments").update({ level_id: t.value || null }).eq("id", id), "Payment updated."); return true; }
    return false;
  }
  function submit(kind, id, d, done) {
    if (kind.indexOf("cl_") !== 0) return false;
    var sb = A().sb, fail = function (list) { A().toast(list[0] + (list.length > 1 ? " (" + (list.length - 1) + " more to fix)" : ""), true); done(); };
    if (kind === "cl_addclient" || kind === "cl_saveclient") {
      var row = { name: d.name, status: d.status, contact_name: nz(d.contact_name), contact_email: nz(d.contact_email), contact_phone: nz(d.contact_phone), country: nz(d.country), website: nz(d.website), notes: nz(d.notes) };
      if (!row.name || row.name.length < 2) return fail(["Enter the academy name."]), true;
      if (kind === "cl_addclient") A().act(sb.from("clients").insert(row).select().single(), "Client added.").then(function (r) { reload(); if (r && r.id) location.hash = "#/clients/" + r.id; }).then(done, done);
      else save(sb.from("clients").update(row).eq("id", id), "Client saved.", done);
      return true;
    }
    if (kind === "cl_adddeal" || kind === "cl_savedeal") {
      var b = buildDeal(d); if (b.err.length) return fail(b.err), true;
      if (kind === "cl_adddeal") { b.row.client_id = id; A().act(sb.from("client_deals").insert(b.row), "Deal added.").then(function () { delete C.newDeal[id]; reload(); }).then(done, done); }
      else save(sb.from("client_deals").update(b.row).eq("id", id), "Deal saved.", done);
      return true;
    }
    if (kind === "cl_drive") {
      if (d.drive_url && !DRIVE_HOSTS.test(d.drive_url)) return fail(["The Drive link must be a Google Drive, OneDrive or Dropbox link starting with https://"]), true;
      save(sb.from("client_deals").update({ drive_url: nz(d.drive_url) }).eq("id", id), d.drive_url ? "Drive link saved." : "Drive link removed.", done); return true;
    }
    if (kind === "cl_savelevel") {
      var n = num(d.sessions_count), err = [];
      if (n == null || n % 1 !== 0 || n < 1 || n > 60) err.push("Sessions must be a whole number from 1 to 60.");
      if (num(d.price) != null && num(d.price) < 0) err.push("The price cannot be negative.");
      if (d.drive_url && !DRIVE_HOSTS.test(d.drive_url)) err.push("The Drive link must be a Google Drive, OneDrive or Dropbox link starting with https://");
      if (d.delivered_on && d.reviewed_on && d.reviewed_on < d.delivered_on) err.push("Reviewed cannot be before delivered.");
      if (d.status === "reviewed" && !d.delivered_on && !d.reviewed_on) { /* the database fills today's date */ }
      if (err.length) return fail(err), true;
      save(sb.from("client_levels").update({ name: nz(d.name), sessions_count: n, price: num(d.price), status: d.status, delivered_on: nz(d.delivered_on), reviewed_on: nz(d.reviewed_on), drive_url: nz(d.drive_url), notes: nz(d.notes), has_exam: !!d.has_exam }).eq("id", id), "Level saved.", done);
      return true;
    }
    if (kind === "cl_applypay") {
      var pay = byId(C.pays, id), levels = levelsOf(pay.deal_id), chosen = levels.filter(function (l) { return d["lv_" + l.id]; }), left2 = Number(pay.amount), rows = [];
      chosen.forEach(function (l) {
        var others = sumPays(C.pays.filter(function (x) { return x.level_id === l.id && x.id !== pay.id; })) + sumPays((C.allocs || []).filter(function (a) { return a.level_id === l.id && a.payment_id !== pay.id; })), owes = Math.max(0, Math.round(((Number(l.price) || 0) - others) * 100) / 100), amt2 = Math.min(owes, left2);
        if (amt2 > 0) { rows.push({ payment_id: pay.id, level_id: l.id, amount: amt2 }); left2 = Math.round((left2 - amt2) * 100) / 100; }
      });
      var chain = sb.from("client_payment_levels").delete().eq("payment_id", pay.id).then(function (r) { if (r.error) return r; return pay.level_id ? sb.from("client_payments").update({ level_id: null }).eq("id", pay.id) : r; })
        .then(function (r) { if (r.error || !rows.length) return r; return sb.from("client_payment_levels").insert(rows); });
      save(chain, rows.length ? "Payment applied to " + rows.length + " level" + (rows.length > 1 ? "s" : "") + "." : "Payment not applied to any level.", done);
      return true;
    }
    if (kind === "cl_addpay") {
      var amt = num(d.amount); if (amt == null || amt <= 0) return fail(["Enter an amount above zero."]), true;
      if (!d.paid_on) return fail(["Choose the date it was paid."]), true;
      if (d.paid_on > today()) return fail(["The payment date is in the future."]), true;
      save(sb.from("client_payments").insert({ deal_id: id, level_id: nz(d.level_id), amount: amt, paid_on: d.paid_on, method: nz(d.method), reference: nz(d.reference), note: nz(d.note) }), "Payment saved.", done);
      return true;
    }
    return false;
  }
  window.CLEAR_CL = { view: view, click: click, change: change, submit: submit, reset: reset, load: function () { load(); } };
})();
