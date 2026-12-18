/* CLEAR app: full mock tests, teacher side. Open a test for a student, try it yourself, read the results.
   Listening and Reading are marked here from the key (the key is readable only by the teacher); Writing and Speaking are marked together
   with the student, so this screen shows the texts and the recordings and keeps notes. Lives inside the Assessment Hub (tab "IELTS mock test"): #/assessments/mock and #/assessments/mockreview/<id>. Plugs in through window.CLEAR_MTA. */
(function () {
  "use strict";
  var T = { loaded: false, loading: false, tests: [], access: [], atts: [], revs: [], d: null, dl: false, n: {} };
  function A() { return window.__clear.api(); }
  function E(s) { return A().esc(s); }
  function dt(i) { return i ? A().fmtDT(i) : ""; }
  function mmss(s) { s = Math.max(0, Math.round(s)); var h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60); return (h ? h + ":" + ("0" + m).slice(-2) : m) + ":" + ("0" + (s % 60)).slice(-2); }
  function words(t) { return ((t || "").trim().match(/\S+/g) || []).length; }
  function name(id) { var s = A().students().filter(function (x) { return x.id === id; })[0]; return s ? s.full_name : (id ? "Unknown" : "Test attempt (you)"); }
  var LBAND = [[39, 9], [37, 8.5], [35, 8], [32, 7.5], [30, 7], [26, 6.5], [23, 6], [18, 5.5], [16, 5], [13, 4.5], [11, 4]];
  var RBAND = [[40, 9], [39, 8.5], [37, 8], [36, 7.5], [34, 7], [32, 6.5], [30, 6], [27, 5.5], [23, 5], [19, 4.5], [15, 4], [12, 3.5], [9, 3]];
  function band(raw, tb) { for (var i = 0; i < tb.length; i++) if (raw >= tb[i][0]) return tb[i][1]; return "below 3"; }
  function norm(s) { return String(s == null ? "" : s).toLowerCase().replace(/[\u00a3,]/g, "").replace(/\s+/g, " ").trim().replace(/\.$/, "").trim(); }
  function isOk(given, keyStr) { var g = norm(given); if (!g) return false; return String(keyStr).split("/").some(function (k) { return norm(k) === g; }); }

  function load() {
    if (T.loading) return; T.loading = true; var a = A(), sb = a.sb;
    Promise.all([
      sb.from("mt_tests").select("id,code,title,status,audio_secs,created_at").order("created_at", { ascending: false }),
      sb.from("mt_access").select("*").order("created_at", { ascending: false }),
      sb.from("mt_attempts").select("id,test_id,student_id,is_test,stage,clock,breaks,created_at").order("created_at", { ascending: false }),
      sb.from("mt_reviews").select("attempt_id,updated_at")
    ]).then(function (r) {
      T.tests = a.unwrap(r[0]) || []; T.access = a.unwrap(r[1]) || []; T.atts = a.unwrap(r[2]) || []; T.revs = a.unwrap(r[3]) || [];
      T.loaded = true; T.loading = false; a.render();
    }).catch(function (e) { T.loading = false; a.toast(e.message, true); });
  }
  function reload() { T.loaded = false; T.d = null; load(); }

  function view(r) {
    if (!T.loaded) { load(); return '<p class="hint" style="padding:30px 0">Loading the mock tests…</p>'; }
    if (r.a === "review") return review(r.b);
    return overview();
  }
  function overview() {
    if (!T.tests.length) return '<div class="panel"><h2>No mock test yet</h2><p class="hint">The test content is loaded by the import. Nothing to show until then.</p></div>';
    return T.tests.map(function (t) {
      var acc = T.access.filter(function (x) { return x.test_id === t.id && x.status === "open" && new Date(x.expires_at) > new Date(); });
      var atts = T.atts.filter(function (x) { return x.test_id === t.id; });
      var stu = A().students().filter(function (s) { return s.status === "active" || !s.status; });
      var opts = '<option value="">Choose a student</option>' + stu.map(function (s) { return '<option value="' + s.id + '">' + E(s.full_name) + "</option>"; }).join("");
      return '<div class="panel"><div class="l1"><h2 style="margin:0">' + E(t.title) + '</h2><span class="pill ' + (t.status === "live" ? "ok" : "warn") + '">' + (t.status === "live" ? "Live" : "Draft") + "</span></div>" +
        '<p class="hint">Listening recording: ' + (t.audio_secs ? mmss(t.audio_secs) : "not loaded") + " + 2 minutes to check. Reading 60 minutes. Writing 60 minutes. Speaking about 14 minutes.</p>" +
        '<div class="acts">' + (t.status !== "live" ? '<button type="button" class="btn" data-act="mtadlive" data-id="' + t.id + '">Set live</button>' : '<button type="button" class="btn sec" data-act="mtadtry" data-id="' + t.id + '">Take it yourself (test attempt)</button>') + "</div>" +
        (t.status === "live" ? '<h3 style="margin:18px 0 6px">Unlock for a student</h3><div class="acts" style="align-items:flex-end"><div class="f"><label for="mtas' + t.id + '">Student</label><select id="mtas' + t.id + '">' + opts + '</select></div><div class="f"><label for="mtad' + t.id + '">Open for (days)</label><input id="mtad' + t.id + '" type="number" min="1" max="60" value="7" style="width:90px"></div><button type="button" class="btn" data-act="mtadopen" data-id="' + t.id + '">Unlock the exam</button></div><p class="hint">The student sees a Start button in her Exams tab until the unlock expires or you lock it again. Listening and Reading are marked automatically; Writing and Speaking wait for you.</p>' : "") +
        (acc.length ? '<h3 style="margin:18px 0 6px">Unlocked now</h3><div class="cards">' + acc.map(function (x) { return '<div class="card"><div class="l1"><span class="t">' + E(name(x.student_id)) + '</span><span class="pill ok">' + (x.attempt_id ? "Started" : "Not started") + '</span></div><span class="hint">Until ' + E(dt(x.expires_at)) + '</span><div class="acts"><button type="button" class="btn sec sm" data-act="mtadclose" data-id="' + x.id + '">Lock again</button></div></div>'; }).join("") + "</div>" : "") +
        (atts.length ? '<h3 style="margin:18px 0 6px">Attempts</h3><div class="cards">' + atts.map(function (x) {
          var rv = T.revs.some(function (y) { return y.attempt_id === x.id; });
          return '<div class="card"><div class="l1"><span class="t">' + E(name(x.student_id)) + '</span><span class="pill ' + (x.stage === "done" ? "ok" : "warn") + '">' + (x.stage === "done" ? "Finished" : "In progress: " + x.stage) + '</span></div><span class="hint">' + E(dt(x.created_at)) + (rv ? " · notes saved" : "") + '</span><div class="acts"><button type="button" class="btn sm" data-act="mtadview" data-id="' + x.id + '">' + (x.stage === "done" ? "Review" : "Look") + "</button>" + (x.stage !== "done" && x.is_test ? '<button type="button" class="btn sec sm" data-act="mtadcont" data-id="' + x.id + '">Continue</button>' : "") + "</div></div>";
        }).join("") + "</div>" : "") + "</div>";
    }).join("");
  }

  /* ------------------------------------------------------------ review */
  function review(id) {
    var d = T.d;
    if (!d || d.id !== id) { if (!T.dl) loadDetail(id); return '<p class="hint" style="padding:30px 0">Loading the attempt…</p>'; }
    var at = d.att, t = d.test, key = d.key || {}, rv = d.rev || { overrides: {}, writing: {}, speaking: {}, comments: "" };
    var h = '<div class="panel"><div class="acts noprint"><button type="button" class="btn sec sm back" data-act="mtadback">&larr; Back to the IELTS mock test</button></div><h2 style="margin:6px 0">' + E(name(at.student_id)) + " · " + E(t.title) + "</h2>";
    h += '<p class="hint">Started ' + E(dt(at.created_at)) + " · " + (at.stage === "done" ? "Finished" : "Still in progress (" + at.stage + ")") + (d.hidden ? " · left the page " + d.hidden + " time" + (d.hidden > 1 ? "s" : "") : "") + "</p>";
    // clocks
    var lim = { listening: (t.audio_secs ? Math.ceil(t.audio_secs) : 0) + 120, reading: 3600, writing: 3600 };
    h += '<div class="sum">' + ["listening", "reading", "writing", "speaking"].map(function (s) {
      var c = at.clock && at.clock[s]; if (!c || !c.start) return '<div><span class="label">' + s + "</span><b>not started</b></div>";
      var used = c.end ? (new Date(c.end) - new Date(c.start)) / 1000 : null;
      return '<div><span class="label">' + s + "</span><b>" + (used == null ? "running" : mmss(used)) + '</b><span class="hint">' + (lim[s] ? "of " + mmss(lim[s]) : "") + "</span></div>";
    }).join("") + "</div>";
    if ((at.breaks || []).length) h += '<p class="hint">Breaks between sections: ' + at.breaks.map(function (b) { return "after " + b.after + " " + mmss(b.secs); }).join(" · ") + "</p>";
    h += "</div>";
    // L and R
    ["listening", "reading"].forEach(function (sec) {
      var k = key[sec] || {}, ans = (at.answers && at.answers[sec]) || {}, ov = (rv.overrides && rv.overrides[sec]) || {}, raw = 0, rows = "";
      for (var n = 1; n <= 40; n++) {
        var g = ans[n] == null ? "" : ans[n], auto = isOk(g, k[n] || ""), o = ov[n], fin = o === true || o === "true" ? true : (o === false || o === "false" ? false : auto);
        if (fin) raw++;
        rows += "<tr" + (fin ? "" : ' class="mtwrong"') + "><td>" + n + "</td><td>" + (g ? E(g) : '<span class="hint">no answer</span>') + "</td><td>" + E(k[n] || "") + "</td><td>" + (fin ? "Correct" : "Wrong") + '</td><td class="noprint"><select data-mtov="' + sec + ":" + n + '"><option value=""' + (o == null ? " selected" : "") + ">Automatic</option><option value=\"true\"" + (o === true ? " selected" : "") + ">Count as correct</option><option value=\"false\"" + (o === false ? " selected" : "") + ">Count as wrong</option></select></td></tr>";
      }
      var b = band(raw, sec === "listening" ? LBAND : RBAND);
      h += '<div class="panel"><h2 style="margin:0 0 4px">' + (sec === "listening" ? "Listening" : "Reading") + ': <b>' + raw + " of 40</b></h2><p class=\"hint\">Indicative band " + b + " (" + (sec === "listening" ? "Listening" : "Reading, General Training") + " table). This is a guide from one practice test, not an official score. A wrong answer that is only a spelling slip can be changed in the last column.</p>" +
        '<details><summary>Show the 40 answers</summary><div class="tblw"><table class="mttbl"><thead><tr><th>No.</th><th>Her answer</th><th>Accepted</th><th>Mark</th><th class="noprint">Your decision</th></tr></thead><tbody>' + rows + "</tbody></table></div></details></div>";
    });
    // Writing
    h += '<div class="panel"><h2 style="margin:0 0 6px">Writing</h2><p class="hint">Mark this together with her. Look for features, not a band guess.</p>';
    [1, 2].forEach(function (n) {
      var tx = (at.writing && at.writing[n]) || "";
      h += '<h3 style="margin:14px 0 4px">Task ' + n + ' · <span class="' + (words(tx) >= (n === 1 ? 150 : 250) ? "okc" : "") + '">' + words(tx) + " words</span></h3><div class=\"mtessay\">" + (tx ? E(tx).replace(/\n/g, "<br>") : '<span class="hint">Nothing written.</span>') + '</div><div class="f"><label for="mtwn' + n + '">Your notes on Task ' + n + '</label><textarea id="mtwn' + n + '" rows="3">' + E((rv.writing || {})[n] || "") + "</textarea></div>";
    });
    h += "</div>";
    // Speaking
    h += '<div class="panel"><h2 style="margin:0 0 6px">Speaking</h2>';
    if (!d.recs.length) h += '<p class="hint">No recordings.</p>';
    ["1", "2", "3"].forEach(function (p) {
      var rs = d.recs.filter(function (x) { return String(x.part) === p; }).sort(function (a, b) { return a.q_index - b.q_index; });
      if (!rs.length) return;
      h += '<h3 style="margin:14px 0 4px">Part ' + p + "</h3>" + rs.map(function (x) { return '<div class="mtrec"><span class="hint">Answer ' + (x.q_index + 1) + (x.duration_ms ? " · " + mmss(x.duration_ms / 1000) : "") + "</span>" + (x.url ? '<audio controls preload="none" src="' + E(x.url) + '"></audio>' : '<span class="hint">loading…</span>') + "</div>"; }).join("") +
        '<div class="f"><label for="mtsn' + p + '">Your notes on Part ' + p + '</label><textarea id="mtsn' + p + '" rows="3">' + E((rv.speaking || {})[p] || "") + "</textarea></div>";
    });
    h += "</div>";
    h += '<div class="panel"><div class="f"><label for="mtcom">Notes for the feedback session</label><textarea id="mtcom" rows="4">' + E(rv.comments || "") + '</textarea></div><div class="acts noprint"><button type="button" class="btn" data-act="mtadsave" data-id="' + at.id + '">Save notes and decisions</button><button type="button" class="btn sec" data-act="print">Print</button></div></div>';
    return h;
  }
  function loadDetail(id) {
    T.dl = true; var a = A(), sb = a.sb;
    Promise.all([
      sb.from("mt_attempts").select("*").eq("id", id).maybeSingle(),
      sb.from("mt_recordings").select("*").eq("attempt_id", id),
      sb.from("mt_reviews").select("*").eq("attempt_id", id).maybeSingle(),
      sb.from("mt_events").select("kind").eq("attempt_id", id)
    ]).then(function (r) {
      var att = a.unwrap(r[0]); if (!att) throw new Error("Attempt not found");
      var recs = a.unwrap(r[1]) || [], rev = a.unwrap(r[2]), ev = a.unwrap(r[3]) || [];
      return Promise.all([sb.from("mt_tests").select("id,title,audio_secs").eq("id", att.test_id).maybeSingle(), sb.from("mt_keys").select("key").eq("test_id", att.test_id).maybeSingle(),
        Promise.all(recs.map(function (x) { return sb.storage.from("mock-recordings").createSignedUrl(x.storage_path, 7200).then(function (u) { x.url = u.data ? u.data.signedUrl : ""; }); }))]).then(function (q) {
        T.d = { id: id, att: att, recs: recs, rev: rev, hidden: ev.filter(function (e) { return e.kind === "tab_hidden"; }).length, test: a.unwrap(q[0]) || { title: "" }, key: (a.unwrap(q[1]) || {}).key };
        T.dl = false; a.render();
      });
    }).catch(function (e) { T.dl = false; a.toast(e.message, true); });
  }
  function save(id) {
    var rv = { attempt_id: id, overrides: {}, writing: {}, speaking: {}, comments: (document.getElementById("mtcom") || {}).value || "", updated_at: new Date().toISOString() };
    [].forEach.call(document.querySelectorAll("[data-mtov]"), function (s) { if (s.value === "") return; var p = s.getAttribute("data-mtov").split(":"); (rv.overrides[p[0]] = rv.overrides[p[0]] || {})[p[1]] = s.value === "true"; });
    [1, 2].forEach(function (n) { var e = document.getElementById("mtwn" + n); if (e && e.value.trim()) rv.writing[n] = e.value; });
    [1, 2, 3].forEach(function (n) { var e = document.getElementById("mtsn" + n); if (e && e.value.trim()) rv.speaking[n] = e.value; });
    var a = A(); a.act(a.sb.from("mt_reviews").upsert(rv, { onConflict: "attempt_id" }), "Saved.").then(function () { if (T.d) T.d.rev = rv; a.render(); });
  }

  function click(a, id, v) {
    if (a.indexOf("mtad") !== 0) return false;
    var api = A(), sb = api.sb;
    if (a === "mtadback") { T.d = null; location.hash = "#/assessments/mock"; return true; }
    if (a === "mtadview") { T.d = null; location.hash = "#/assessments/mockreview/" + id; return true; }
    if (a === "mtadlive") { api.ask("Set this test live? Students can be given access once it is live.", "Set live").then(function (ok) { if (ok) api.act(sb.from("mt_tests").update({ status: "live" }).eq("id", id), "It is live.").then(reload); }); return true; }
    if (a === "mtadtry") { api.act(sb.rpc("mt_start_test", { p_test: id, p_agent: navigator.userAgent }), "").then(function (aid) { if (aid) location.hash = "#/mt/" + aid; }); return true; }
    if (a === "mtadcont") { location.hash = "#/mt/" + id; return true; }
    if (a === "mtadopen") {
      var sid = (document.getElementById("mtas" + id) || {}).value, days = Number((document.getElementById("mtad" + id) || {}).value) || 7;
      if (!sid) { api.toast("Choose a student first.", true); return true; }
      api.ask("Unlock the IELTS mock test for " + name(sid) + " for " + days + (days === 1 ? " day" : " days") + "? The student will see it in the Exams tab.", "Unlock it").then(function (ok) { if (ok) api.act(sb.rpc("mt_open", { p_test: id, p_student: sid, p_days: days, p_note: null }), "Unlocked for " + name(sid) + ".").then(reload); });
      return true;
    }
    if (a === "mtadclose") { api.ask("Lock this exam again? The student will no longer see it.", "Lock it").then(function (ok) { if (ok) api.act(sb.rpc("mt_close", { p_access: id }), "Locked again.").then(reload); }); return true; }
    if (a === "mtadsave") { save(id); return true; }
    return false;
  }
  document.addEventListener("change", function (e) { var s = e.target; if (s && s.getAttribute && s.getAttribute("data-mtov") != null && T.d) { var p = s.getAttribute("data-mtov").split(":"), rv = T.d.rev || (T.d.rev = { overrides: {}, writing: {}, speaking: {} }); rv.overrides = rv.overrides || {}; var o = rv.overrides[p[0]] = rv.overrides[p[0]] || {}; if (s.value === "") delete o[p[1]]; else o[p[1]] = s.value === "true"; } });
  window.CLEAR_MTA = { view: view, click: click, reload: reload };
})();
