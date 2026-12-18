/* CLEAR app: Assessment Hub (teacher side). Level exams: written part marked automatically, spoken part recorded and marked by the teacher.
   Plugs into app.js through window.CLEAR_AX. Nothing is deleted: questions and tasks are retired, results keep a version log.
   The student side (taking the exam) is in exam.js. */
(function () {
  "use strict";
  var KIND = { image: "Picture", roleplay: "Role-play", presentation: "Talk" };
  var CAT = [["done_well", "Done well"], ["needs_improvement", "Needs improvement"], ["suggestion", "Suggestions"]];
  var CRIT = [["fluency", "Fluency"], ["range_score", "Spoken range"], ["accuracy", "Spoken accuracy"], ["pronunciation", "Pronunciation"], ["clarity", "Clarity"]];
  var FAM = {
    be_forms: "the verb be (am, is, are)", be_questions: "questions with be", this_that: "this, that, these, those", plural_s: "plural nouns", plural_es: "plural nouns (-es)", plural_ies: "plural nouns (-ies)",
    a_an: "a and an", possessive_adj: "my, your, his, her", object_pronoun: "me, him, her, them", have_got: "have got and has got", some_any: "some and any", prep_place: "prepositions of place",
    prep_in_at: "in and at for places", prep_time: "at, on and in for time", question_word: "question words", third_person_s: "the -s ending with he, she and it", third_person_es: "he, she and it endings (-es)",
    verb_form: "the verb form in the present simple", do_negative: "don't and doesn't", verb_after_does: "the verb after does", verb_after_do: "the verb after do", do_questions: "questions with do and does",
    frequency: "adverbs of frequency", frequency_order: "where adverbs of frequency go", wh_questions: "Wh- questions", how_much_many: "how much and how many", there_is_are: "there is and there are",
    greeting_reply: "greetings and replies", time_greeting: "greetings for the time of day", polite_phrase: "polite phrases", nationality_form: "countries and nationalities", word_class: "types of words", teen_ty: "numbers (13 or 30)",
    alphabet: "spelling", objects: "everyday objects", jobs: "jobs", adjectives: "adjectives", family: "family words", time: "telling the time", places: "places in town", daily_verbs: "daily routine verbs",
    collocation: "words that go together", watch_look_see: "watch, look and see", meals: "meals", prep_transport: "travelling by bus, car and train", transport: "transport", play_do_go: "play, do and go with activities",
    clothes: "clothes", shopping: "shopping words", home: "rooms and things at home"
  };
  var X = { loaded: false, loading: false, exams: [], items: [], tasks: [], unlocks: [], attempts: [], reviews: [], comp: [], lvlOf: {}, d: null, uf: {}, bank: { sec: "all", q: "", n: 40, tab: "items" }, tab: "", qs: "", ql: "all", resN: 30 };

  function A() { return window.__clear.api(); }
  function E(s) { return A().esc(s); }
  function byId(l, id) { return l.filter(function (x) { return x.id === id; })[0]; }
  function pill(t, c) { return '<span class="pill' + (c ? " " + c : "") + '">' + E(t) + "</span>"; }
  function dt(i) { return i ? A().fmtDT(i) : "—"; }
  function stu(id) { return byId(A().students(), id); }
  function stuName(id) { var s = stu(id); return s ? s.full_name : "Unknown"; }
  function examOf(id) { return byId(X.exams, id); }
  function revOf(attId) { return X.reviews.filter(function (r) { return r.attempt_id === attId; })[0] || null; }
  function mmss(s) { s = Math.max(0, Math.round(s || 0)); return Math.floor(s / 60) + ":" + ("0" + (s % 60)).slice(-2); }
  function imgUrl(p) { return p ? A().cfgUrl() + "/storage/v1/object/public/exam-images/" + p : ""; }

  /* ------------------------------------------------------------ loading */
  function load() {
    if (X.loading) return; X.loading = true;
    var a = A(), sb = a.sb;
    Promise.all([
      sb.from("ax_exams").select("*").order("level_code"),
      sb.from("ax_items").select("id,exam_id,code,section,lesson_no,stem,options,correct_index,misconceptions,active").order("code"),
      sb.from("ax_tasks").select("*").order("position"),
      sb.from("ax_unlocks").select("*").order("created_at", { ascending: false }),
      sb.from("ax_attempts").select("id,exam_id,student_id,unlock_id,is_test,stage,started_at,written_submitted_at,submitted_at,vocab_score,grammar_score,camera_on").order("started_at", { ascending: false }),
      sb.from("ax_reviews").select("*"),
      sb.from("lessons").select("student_id,cur_lesson_id,package_id").eq("status", "completed"),
      sb.from("cur_lessons").select("id,level_id"),
      sb.from("cur_levels").select("id,code")
    ]).then(function (r) {
      X.exams = a.unwrap(r[0]) || []; X.items = a.unwrap(r[1]) || []; X.tasks = a.unwrap(r[2]) || []; X.unlocks = a.unwrap(r[3]) || [];
      X.attempts = a.unwrap(r[4]) || []; X.reviews = a.unwrap(r[5]) || []; X.comp = a.unwrap(r[6]) || [];
      var lv = {}; (a.unwrap(r[8]) || []).forEach(function (l) { lv[l.id] = l.code; });
      X.lvlOf = {}; (a.unwrap(r[7]) || []).forEach(function (c) { X.lvlOf[c.id] = lv[c.level_id]; });
      X.loaded = true; X.loading = false; X.at = Date.now(); a.render();
    }).catch(function (e) { X.loading = false; a.toast(e.message, true); });
  }
  function reload() { X.loaded = false; X.d = null; load(); }

  /* ------------------------------------------------------------ readiness */
  function sessionsDone(s, ex) {
    var n = 0, linked = 0, pkgN = 0, pkg = A().activePackage(s.id);
    X.comp.forEach(function (l) {
      if (l.student_id !== s.id) return;
      if (l.cur_lesson_id) { linked++; if (X.lvlOf[l.cur_lesson_id] === ex.level_code) n++; }
      if (pkg && l.package_id === pkg.id) pkgN++;
    });
    if (n > 0) return { n: n, how: "lessons linked to this level" };
    if (pkg && pkg.levels === 1 && pkgN > 0) return { n: pkgN, how: "completed lessons in the package" };
    return { n: 0, how: linked || pkgN ? "none counted yet" : "cannot tell: no lessons are linked to a level" };
  }
  function checks(s, ex) {
    var out = [], pkg = A().activePackage(s.id), done = sessionsDone(s, ex);
    var mine = X.attempts.filter(function (t) { return t.student_id === s.id && t.exam_id === ex.id && !t.is_test; });
    var open = X.unlocks.filter(function (u) { return u.student_id === s.id && u.exam_id === ex.id && u.status === "open" && new Date(u.expires_at) > new Date(); })[0];
    out.push({ k: "level", ok: s.level_code === ex.level_code, hard: false, text: s.level_code === ex.level_code ? "Student is at " + ex.level_code : "Student's level is " + (s.level_code || "not set") + ", this exam is " + ex.level_code });
    out.push({ k: "sessions", ok: done.n >= ex.min_sessions, hard: false, text: done.n + " of " + ex.min_sessions + " sessions done (" + done.how + ")" });
    out.push({ k: "paid", ok: !!pkg && A().pkgIsPaid(pkg), hard: false, text: !pkg ? "No active package" : (A().pkgIsPaid(pkg) ? "Package is paid" : "Package is not fully paid") });
    var unfinished = mine.filter(function (t) { return t.stage !== "submitted"; })[0];
    out.push({ k: "open", ok: !open && !unfinished, hard: true, text: open ? "Already unlocked until " + dt(open.expires_at) : (unfinished ? "An attempt is in progress" : "No open unlock or attempt") });
    out.push({ k: "prior", ok: !mine.length, hard: true, retake: mine.length > 0, text: mine.length ? "Already took this exam " + mine.length + (mine.length > 1 ? " times" : " time") + ": a retake needs your authorisation" : "First attempt at this exam" });
    return out;
  }
  function checkList(cs) {
    return '<ul class="axchecks">' + cs.map(function (c) { return '<li class="' + (c.ok ? "ok" : (c.hard && !c.retake ? "bad" : "warn")) + '"><span class="axdot" aria-hidden="true"></span>' + E(c.text) + "</li>"; }).join("") + "</ul>";
  }

  /* ------------------------------------------------------------ shell */
  var TABS = [["", "Overview"], ["review", "To review"], ["results", "Results"], ["bank", "Bank and settings"], ["mock", "IELTS mock test"]];
  function subTabs() { return TABS; }
  function tabsBar(cur, review) {
    return '<div class="tabs noprint" role="group" aria-label="Assessment sections" style="margin:18px 0 6px">' + TABS.map(function (t) {
      return '<button type="button" data-act="axgo" data-v="' + t[0] + '" aria-pressed="' + (cur === t[0]) + '">' + E(t[1]) + (t[0] === "review" && review ? " (" + review + ")" : "") + "</button>";
    }).join("") + "</div>";
  }
  function toReview() { return X.attempts.filter(function (t) { var r = revOf(t.id); return t.stage === "submitted" && (!r || r.status !== "final"); }); }
  function view(r) {
    if (!X.loaded) { load(); return '<p class="hint" style="padding:30px 0">Loading the Assessment Hub…</p>'; }
    var a = r.a || "";
    if (a === "attempt") return viewAttempt(r.b);
    if ((a === "mock" || a === "mockreview") && window.CLEAR_MTA) return tabsBar("mock", toReview().length) + window.CLEAR_MTA.view(a === "mock" ? { a: "" } : { a: "review", b: r.b });
    var rv = toReview().length, body;
    if (a === "review") body = viewReview(); else if (a === "results") body = viewResults(); else if (a === "bank") body = viewBank(); else body = viewOverview();
    return tabsBar(a, rv) + body;
  }

  /* ------------------------------------------------------------ overview and unlock */
  function viewOverview() {
    var live = X.unlocks.filter(function (u) { return u.status === "open" && new Date(u.expires_at) > new Date(); }).length;
    var prog = X.attempts.filter(function (t) { return !t.is_test && t.stage !== "submitted"; }).length;
    var rel = X.reviews.filter(function (r) { return r.status === "final"; }).length;
    var sum = '<div class="sum"><div><span class="label">Waiting for your review</span><b>' + toReview().filter(function (t) { return !t.is_test; }).length + '</b></div><div><span class="label">Unlocked now</span><b>' + live + '</b></div><div><span class="label">Taking it now</span><b>' + prog + '</b></div><div><span class="label">Results released</span><b>' + rel + "</b></div></div>";
    var cards = X.exams.map(function (ex) { return examCard(ex); }).join("");
    return sum + '<div class="list" style="margin-top:14px">' + cards + "</div>";
  }
  function examCard(ex) {
    var a = A(), items = X.items.filter(function (i) { return i.exam_id === ex.id && i.active; });
    var v = items.filter(function (i) { return i.section === "vocab"; }).length, g = items.filter(function (i) { return i.section === "grammar"; }).length;
    var tasks = X.tasks.filter(function (t) { return t.exam_id === ex.id && t.active; });
    var noPic = tasks.filter(function (t) { return t.kind === "image" && !t.image_path; }).length;
    var students = a.students().filter(function (s) { return s.level_code === ex.level_code && s.status !== "archived"; });
    var openU = X.unlocks.filter(function (u) { return u.exam_id === ex.id && u.status === "open" && new Date(u.expires_at) > new Date(); });
    var head = "<b>" + E(ex.title) + '</b> <span class="pills" style="display:inline-flex;margin-left:8px">' + pill(ex.status === "live" ? "Live" : "Draft", ex.status === "live" ? "ok" : "warn") +
      pill(v + " vocabulary, " + g + " grammar") + pill(tasks.length + " speaking tasks") + (openU.length ? pill(openU.length + " unlocked", "ok") : "") + "</span>";
    var body = "";
    if (ex.status !== "live") body += '<p class="hint">This exam is a draft, so it cannot be unlocked yet. Set it live in <button type="button" class="linkbtn" data-act="axgo" data-v="bank">Bank and settings</button>.</p>';
    if (noPic) body += '<p class="hint">' + noPic + " picture task" + (noPic > 1 ? "s have" : " has") + " no picture yet. Generate them from the briefs in the bank and upload them before you go live.</p>";
    body += unlockForm(ex, students);
    if (openU.length) body += "<h4 class=\"subh\">Unlocked now</h4><div class=\"cards\">" + openU.map(function (u) {
      return '<div class="card"><div class="l1"><span class="t">' + E(stuName(u.student_id)) + "</span>" + pill("Until " + dt(u.expires_at), "ok") + (u.is_retake ? pill("Retake") : "") + '</div><span class="hint">Unlocked ' + E(dt(u.created_at)) + (u.reason ? " · " + E(u.reason) : "") + (u.override_note ? " · Override: " + E(u.override_note) : "") +
        '</span><div class="acts"><button type="button" class="btn sec sm" data-act="axlock" data-id="' + u.id + '">Lock again</button></div></div>';
    }).join("") + "</div>";
    var rows = students.map(function (s) {
      var cs = checks(s, ex), blocked = cs.filter(function (c) { return c.hard && !c.ok && !c.retake; }).length, soft = cs.filter(function (c) { return !c.hard && !c.ok; }).length;
      return '<div class="card"><div class="l1"><span class="t">' + E(s.full_name) + "</span>" + pill(blocked ? "Not available" : (soft ? soft + " check" + (soft > 1 ? "s" : "") + " to look at" : "Ready"), blocked ? "" : (soft ? "warn" : "ok")) + "</div>" + checkList(cs) +
        '<div class="acts"><button type="button" class="btn sec sm" data-act="axpick" data-id="' + ex.id + '" data-v="' + s.id + '">Unlock this student</button></div></div>';
    }).join("");
    body += "<h4 class=\"subh\">Students at " + E(ex.level_code) + " (" + students.length + ")</h4>" + (rows ? '<div class="cards">' + rows + "</div>" : '<p class="hint">No student is at this level at the moment.</p>');
    body += '<div class="acts" style="margin-top:12px"><button type="button" class="btn sec sm" data-act="axtest" data-id="' + ex.id + '"' + (v + g ? "" : " disabled") + '>Take this exam yourself (test)</button></div><p class="hint">A test attempt is marked as a test, never counts for a student, and shows up in To review so you can practise the review screen.</p>';
    return a.arrowRow("axe" + ex.id, head, body, { open: ex.status === "live" });
  }
  function unlockForm(ex, students) {
    var a = A(), uf = X.uf[ex.id] || {}, all = a.students().filter(function (s) { return s.status !== "archived"; });
    var opts = '<option value="">Choose a student</option>' + (students.length ? '<optgroup label="At ' + E(ex.level_code) + '">' + students.map(function (s) { return '<option value="' + s.id + '"' + (uf.sid === s.id ? " selected" : "") + ">" + E(s.full_name) + "</option>"; }).join("") + "</optgroup>" : "") +
      '<optgroup label="Other students">' + all.filter(function (s) { return students.indexOf(s) < 0; }).map(function (s) { return '<option value="' + s.id + '"' + (uf.sid === s.id ? " selected" : "") + ">" + E(s.full_name) + (s.level_code ? " (" + E(s.level_code) + ")" : "") + "</option>"; }).join("") + "</optgroup>";
    var s = uf.sid ? stu(uf.sid) : null, cs = s ? checks(s, ex) : null, hardBlock = cs ? cs.filter(function (c) { return c.hard && !c.ok && !c.retake; }).length : 0;
    var soft = cs ? cs.filter(function (c) { return !c.hard && !c.ok; }).length : 0, retake = cs ? cs.some(function (c) { return c.retake; }) : false;
    return '<form data-form="axunlock" data-id="' + ex.id + '" class="panel" style="margin:10px 0"><div class="sec"><h3>Unlock for a student</h3>' +
      '<div class="fields"><div class="f"><label for="axs' + ex.id + '">Student</label><select id="axs' + ex.id + '" name="sid" data-change="axpickf" data-id="' + ex.id + '">' + opts + "</select></div>" +
      '<div class="f"><label for="axd' + ex.id + '">Open for (days)</label><input id="axd' + ex.id + '" name="days" type="number" min="1" max="60" value="' + (uf.days || ex.unlock_days) + '"></div></div>' +
      (cs ? checkList(cs) + (soft ? '<div class="f"><label for="axo' + ex.id + '">Why unlock anyway? (needed because a check above is not met)</label><textarea id="axo' + ex.id + '" name="override" rows="2" required></textarea></div>' : "") +
        (retake ? '<div class="f"><label for="axr' + ex.id + '">Reason for the retake (needed)</label><textarea id="axr' + ex.id + '" name="reason" rows="2" required></textarea></div><input type="hidden" name="retake" value="1">' : "") +
        '<div class="pills"><button class="btn" type="submit"' + (hardBlock || ex.status !== "live" ? " disabled" : "") + ">" + (retake ? "Authorise a retake and unlock" : "Unlock the exam") + "</button></div>" +
        '<p class="hint">The student sees a Start button in their Exams tab until the unlock expires or you lock it again. One unlock is one attempt. Written marking is automatic; the speaking part waits for you.</p>' : '<p class="hint">Pick a student to see the checks.</p>') + "</div></form>";
  }

  /* ------------------------------------------------------------ lists */
  function attRow(t) {
    var ex = examOf(t.exam_id), r = revOf(t.id), who = t.is_test ? "Test attempt" : stuName(t.student_id);
    var st = t.stage === "submitted" ? (r && r.status === "final" ? pill("Released", "ok") : (r ? pill("Draft review", "warn") : pill("Waiting for you", "warn"))) : pill(t.stage === "written" ? "Written part" : "Speaking part", "");
    return '<button type="button" class="row" data-act="axopen" data-id="' + t.id + '"><span class="l1"><span class="nm">' + E(who) + "</span>" + st + (t.is_test ? pill("Test") : "") + "</span>" +
      '<span class="meta">' + E(ex ? ex.title : "") + " · " + E(dt(t.submitted_at || t.started_at)) + (t.vocab_score != null ? " · written " + (t.vocab_score + t.grammar_score) + " correct" : "") + "</span></button>";
  }
  function viewReview() {
    var list = toReview(), prog = X.attempts.filter(function (t) { return t.stage !== "submitted"; });
    return (list.length ? '<div class="list" style="margin-top:12px">' + list.map(attRow).join("") + "</div>" : '<div class="empty"><b>Nothing waiting for review</b>When a student finishes the speaking part it appears here.</div>') +
      (prog.length ? '<h4 class="subh" style="margin-top:18px">Taking the exam now</h4><div class="list">' + prog.map(attRow).join("") + "</div>" : "");
  }
  function viewResults() {
    var q = X.qs.trim().toLowerCase(), done = X.attempts.filter(function (t) { var r = revOf(t.id); return r && r.status === "final" && (X.ql === "all" || (examOf(t.exam_id) || {}).level_code === X.ql) && (!q || stuName(t.student_id).toLowerCase().indexOf(q) >= 0); });
    var rows = done.slice(0, X.resN).map(function (t) {
      var r = revOf(t.id), ex = examOf(t.exam_id), f = figs(t, r);
      return '<button type="button" class="row" data-act="axopen" data-id="' + t.id + '"><span class="l1"><span class="nm">' + E(stuName(t.student_id)) + "</span>" + pill(r.outcome === "pass" ? "Pass" : "Needs practice", r.outcome === "pass" ? "ok" : "warn") + (t.is_test ? pill("Test") : "") + '</span><span class="meta">' + E(ex ? ex.title : "") + " · " + (f.overall == null ? "" : f.overall + " out of 100 · ") + "released " + E(dt(r.finalised_at)) + "</span></button>";
    }).join("");
    return '<div class="tools" style="margin:14px 0"><input type="search" id="axq" placeholder="Search by student" aria-label="Search results" value="' + E(X.qs) + '"><select data-change="axlvl" aria-label="Filter by level"><option value="all">All levels</option>' + X.exams.map(function (e) { return '<option value="' + e.level_code + '"' + (X.ql === e.level_code ? " selected" : "") + ">" + E(e.level_code) + "</option>"; }).join("") + "</select></div>" +
      (rows ? '<div class="list">' + rows + "</div>" + (done.length > X.resN ? '<p><button type="button" class="btn sec sm" data-act="axmore">Show more (' + (done.length - X.resN) + " left)</button></p>" : "") : '<div class="empty"><b>No released results</b>Finalised results appear here and in the student\'s profile history.</div>');
  }

  /* ------------------------------------------------------------ bank and settings */
  function viewBank() {
    var b = X.bank;
    return X.exams.map(function (ex) {
      var tasks = X.tasks.filter(function (t) { return t.exam_id === ex.id; });
      var nitems = X.items.filter(function (i) { return i.exam_id === ex.id && i.active; }).length;
      var settings = '<form data-form="axsettings" data-id="' + ex.id + '" class="panel"><div class="sec"><h3>Settings</h3><div class="fields">' +
        num("vocab_n", "Vocabulary questions", ex.vocab_n, 1, 100) + num("grammar_n", "Grammar questions", ex.grammar_n, 1, 100) + num("secs_per_q", "Seconds per question", ex.secs_per_q, 10, 120) +
        num("pass_mark", "Pass mark (out of 100)", ex.pass_mark, 1, 100) + num("min_sessions", "Sessions needed before unlocking", ex.min_sessions, 1, 8) + num("unlock_days", "Unlock stays open (days)", ex.unlock_days, 1, 60) +
        '</div><div class="pills"><button class="btn sm" type="submit">Save settings</button><button type="button" class="btn sm ' + (ex.status === "live" ? "sec" : "") + '" data-act="axlive" data-id="' + ex.id + '">' + (ex.status === "live" ? "Move back to draft" : "Set live") + "</button></div>" +
        '<p class="hint">Each attempt draws ' + ex.vocab_n + " vocabulary and " + ex.grammar_n + " grammar questions from the " + nitems + " active ones, so a retake gets mostly new questions. The written part is half of the result, the speaking part is the other half.</p></div></form>";
      var tl = tasks.map(function (t) {
        var qs = Array.isArray(t.questions) ? t.questions : [];
        return '<div class="card' + (t.active ? "" : " retired") + '"><div class="l1"><span class="t">' + t.position + ". " + E(t.title) + "</span><span class=\"pills\">" + pill(KIND[t.kind]) + pill(t.prep_sec + " s to prepare") + pill(t.max_sec + " s" + (qs.length ? " per question" : "")) + (t.active ? "" : pill("Retired", "warn")) + "</span></div>" +
          "<p style=\"margin:4px 0\">" + E(t.brief) + "</p>" + (t.context ? '<p class="hint">Context shown first: ' + E(t.context) + "</p>" : "") + (qs.length ? '<ol class="hint">' + qs.map(function (x) { return "<li>" + E(x) + "</li>"; }).join("") + "</ol>" : "") +
          (t.kind === "image" ? '<div class="axpic">' + (t.image_path ? '<img src="' + E(imgUrl(t.image_path)) + '" alt="Picture for task ' + t.position + '">' : '<span class="pill warn">No picture yet</span>') +
            '<div><label class="btn sec sm" for="axi' + t.id + '">' + (t.image_path ? "Replace the picture" : "Upload the picture") + '</label><input class="axfile" id="axi' + t.id + '" type="file" accept="image/png,image/jpeg,image/webp" data-change="axtaskimg" data-id="' + t.id + '">' +
            ' <button type="button" class="btn sec sm" data-act="axcopy" data-id="' + t.id + '">Copy the picture brief</button></div></div>' : "") +
          '<div class="acts"><button type="button" class="btn sec sm" data-act="axtask" data-id="' + t.id + '">' + (t.active ? "Retire this task" : "Bring it back") + "</button></div></div>";
      }).join("");
      var f = b.q.trim().toLowerCase(), its = X.items.filter(function (i) { return i.exam_id === ex.id && (b.sec === "all" || i.section === b.sec) && (!f || (i.code + " " + i.stem + " " + i.options.join(" ")).toLowerCase().indexOf(f) >= 0); });
      var il = its.slice(0, b.n).map(function (i) {
        return '<div class="card' + (i.active ? "" : " retired") + '"><div class="l1"><span class="t">' + E(i.stem) + '</span><span class="pills">' + pill(i.code) + pill(i.section === "vocab" ? "Vocabulary" : "Grammar") + pill("Lesson " + i.lesson_no) + (i.active ? "" : pill("Retired", "warn")) + "</span></div>" +
          '<span class="hint">' + i.options.map(function (o, k) { return k === i.correct_index ? "<b>" + E(o) + " (correct)</b>" : E(o); }).join(" · ") + (i.misconceptions && i.misconceptions.family ? " · pattern: " + E(FAM[i.misconceptions.family] || i.misconceptions.family) : "") + '</span><div class="acts"><button type="button" class="btn sec sm" data-act="axitem" data-id="' + i.id + '">' + (i.active ? "Retire" : "Bring back") + "</button></div></div>";
      }).join("");
      var body = settings + "<h4 class=\"subh\">Speaking tasks (" + tasks.length + ")</h4><div class=\"cards\">" + tl + "</div>" +
        "<h4 class=\"subh\">Written questions (" + its.length + ")</h4>" + '<div class="tools" style="margin-bottom:10px"><input type="search" id="axbq" placeholder="Search the questions" aria-label="Search questions" value="' + E(b.q) + '"><select data-change="axbsec" aria-label="Section"><option value="all">Both sections</option><option value="vocab"' + (b.sec === "vocab" ? " selected" : "") + '>Vocabulary</option><option value="grammar"' + (b.sec === "grammar" ? " selected" : "") + ">Grammar</option></select></div>" +
        '<div class="cards">' + il + "</div>" + (its.length > b.n ? '<p><button type="button" class="btn sec sm" data-act="axbmore">Show more (' + (its.length - b.n) + " left)</button></p>" : "") +
        '<p class="hint">Questions are original CLEAR items tagged by lesson. Retiring one removes it from future papers; answers already given stay as they were.</p>';
      return A().arrowRow("axb" + ex.id, "<b>" + E(ex.title) + "</b> " + pill(ex.status === "live" ? "Live" : "Draft", ex.status === "live" ? "ok" : "warn"), body, { open: X.exams.length === 1 });
    }).join("");
  }
  function num(name, label, v, min, max) { return '<div class="f"><label>' + E(label) + '</label><input name="' + name + '" type="number" min="' + min + '" max="' + max + '" value="' + v + '" required></div>'; }

  /* ------------------------------------------------------------ one attempt: review */
  function figs(t, r) {
    var ex = examOf(t.exam_id) || {}, vn = ex.vocab_n || 25, gn = ex.grammar_n || 25, w = t.vocab_score == null ? null : Math.round(((t.vocab_score + t.grammar_score) / (vn + gn)) * 500) / 10;
    var sp = null; if (r && CRIT.every(function (c) { return r[c[0]] != null; })) sp = CRIT.reduce(function (a, c) { return a + r[c[0]]; }, 0);
    var ov = w != null && sp != null ? Math.round((w + sp) * 10) / 10 : null;
    return { written: w, spoken: sp, overall: ov, auto: ov == null ? null : (ov >= (ex.pass_mark || 65) ? "pass" : "needs_practice"), pass: ex.pass_mark || 65 };
  }
  async function loadDetail(att) {
    var a = A(), sb = a.sb; X.d = { id: att.id, loading: true };
    try {
      var r = await Promise.all([
        sb.from("ax_responses").select("*").eq("attempt_id", att.id),
        sb.from("ax_recordings").select("*").eq("attempt_id", att.id).order("created_at"),
        sb.from("ax_notes").select("*").eq("attempt_id", att.id).order("created_at"),
        sb.from("ax_events").select("*").eq("attempt_id", att.id).order("at")
      ]);
      var recs = a.unwrap(r[1]) || [];
      await Promise.all(recs.map(function (x) { return sb.storage.from("exam-recordings").createSignedUrl(x.storage_path, 3600).then(function (u) { x.url = u && u.data ? u.data.signedUrl : null; }); }));
      X.d = { id: att.id, resp: a.unwrap(r[0]) || [], recs: recs, notes: a.unwrap(r[2]) || [], evs: a.unwrap(r[3]) || [], edit: false };
    } catch (e) { X.d = { id: att.id, error: e.message }; a.toast(e.message, true); }
    a.render();
  }
  function delAttempt(id) {
    var t = byId(X.attempts, id); if (!t) return; var api = A(), sb = api.sb, r = revOf(id);
    var who = t.is_test ? "this test attempt" : "the attempt of " + stuName(t.student_id);
    api.ask("Delete " + who + "? " + (r && r.status === "final" ? "Its released result and feedback will be removed as well. " : "") + "The answers, recordings and notes are deleted for good. " + (t.is_test ? "" : "The student can then be unlocked and take the exam again. "), "Yes, delete it").then(function (ok) {
      if (!ok) return;
      sb.rpc("ax_delete_attempt", { p_attempt: id }).then(function (res) {
        if (res.error) throw res.error; var paths = res.data || [];
        return (paths.length ? sb.storage.from("exam-recordings").remove(paths) : Promise.resolve()).then(function () { reload(); });
      }).then(function () { X.d = null; api.toast("Attempt deleted."); location.hash = "#/assessments"; }, function (e) { api.toast(e.message, true); });
    });
  }
  function viewAttempt(id) {
    var t = byId(X.attempts, id); if (!t) return '<div class="empty"><b>Not found</b></div>';
    if (!X.d || X.d.id !== id) loadDetail(t);
    var back = '<button type="button" class="btn sec sm noprint" data-act="axgo" data-v="' + (revOf(id) && revOf(id).status === "final" ? "results" : "review") + '">← Back to the list</button>';
    var d = X.d && X.d.id === id ? X.d : null, ex = examOf(t.exam_id);
    if (!d || d.loading) return back + '<p class="hint" style="padding:20px 0">Loading the attempt…</p>';
    if (d.error) return back + '<p class="err">' + E(d.error) + "</p>";
    var r = revOf(id), f = figs(t, r);
    var head = '<div class="panel" style="margin-top:12px"><div><h2>' + E(t.is_test ? "Test attempt" : stuName(t.student_id)) + '</h2><p class="hint">' + E(ex ? ex.title : "") + " · started " + E(dt(t.started_at)) + (t.submitted_at ? " · finished " + E(dt(t.submitted_at)) : " · not finished") + (t.camera_on ? " · camera on" : " · camera off") + '</p></div></div>';
    var del = '<div class="panel noprint" style="margin-top:14px"><div class="sec"><h3>Delete this attempt</h3><p class="hint">Removes the answers, recordings, notes and review of this attempt so the student can be unlocked and take the exam again. ' + (t.is_test ? "" : "A level result that already moved the student on is kept. ") + 'This cannot be undone.</p><div class="acts"><button type="button" class="btn danger sm" data-act="axdelattempt" data-id="' + t.id + '">Delete this attempt</button></div></div></div>';
    return back + head + writtenPanel(t, d, ex) + integrity(d) + oralPanel(t, d, ex) + finalPanel(t, d, ex, r, f) + del;
  }
  function writtenPanel(t, d, ex) {
    if (t.vocab_score == null) return '<div class="panel" style="margin-top:14px"><div class="sec"><h3>Written part</h3><p class="hint">The student has not finished the written part.</p></div></div>';
    var by = {}; d.resp.forEach(function (x) { by[x.item_id] = x; });
    var wrong = d.resp.filter(function (x) { return !x.correct; }).map(function (x) { return { r: x, i: byId(X.items, x.item_id) }; }).filter(function (x) { return x.i; });
    var fam = {}; wrong.forEach(function (x) { var k = x.i.misconceptions && x.i.misconceptions.family; if (k) fam[k] = (fam[k] || 0) + 1; });
    var top = Object.keys(fam).sort(function (a, b) { return fam[b] - fam[a]; }).slice(0, 6).map(function (k) { return pill((FAM[k] || k) + " ×" + fam[k], fam[k] > 1 ? "warn" : ""); }).join(" ");
    var rows = wrong.map(function (x) { return "<tr><td>" + E(x.i.section === "vocab" ? "Vocabulary" : "Grammar") + "</td><td>" + E(x.i.stem) + "</td><td>" + (x.r.chosen_index == null ? "<i>no answer</i>" : E(x.i.options[x.r.chosen_index])) + "</td><td>" + E(x.i.options[x.i.correct_index]) + "</td></tr>"; }).join("");
    var n = t.vocab_score + t.grammar_score, tot = ex ? ex.vocab_n + ex.grammar_n : 50, unans = Math.max(0, tot - d.resp.length);
    return '<div class="panel" style="margin-top:14px"><div class="sec"><h3>Written part (marked automatically)</h3><p><b style="font:600 24px/1.2 var(--display)">' + n + " of " + tot + '</b> <span class="hint">correct · vocabulary ' + t.vocab_score + " of " + (ex ? ex.vocab_n : 25) + " · grammar " + t.grammar_score + " of " + (ex ? ex.grammar_n : 25) + "</span></p>" +
      (unans ? '<p class="hint">' + unans + " question" + (unans > 1 ? "s were" : " was") + " skipped. The student left the written part early, so these count as wrong.</p>" : "") +
      (top ? '<p class="pills">' + top + '</p><p class="hint">The patterns above feed the written paragraph of the draft feedback.</p>' : "") +
      (rows ? '<details><summary class="hint">The ' + wrong.length + " wrong or missed answers</summary><div style=\"overflow-x:auto\"><table class=\"pltbl\"><thead><tr><th>Section</th><th>Question</th><th>Answered</th><th>Correct</th></tr></thead><tbody>" + rows + "</tbody></table></div></details>" : '<p class="hint">Every answer was correct.</p>') + "</div></div>";
  }
  function integrity(d) {
    var c = function (k) { return d.evs.filter(function (e) { return e.kind === k; }).length; };
    var chips = []; if (c("tab_hidden")) chips.push(pill("Left the page " + c("tab_hidden") + "×", "warn")); if (c("copy") + c("paste")) chips.push(pill("Copy or paste tried " + (c("copy") + c("paste")) + "×", "warn"));
    d.evs.forEach(function (e) { if (e.kind === "skip_written") chips.push(pill("Skipped the rest of the written part (" + e.detail + ")", "warn")); if (e.kind === "skip_oral") chips.push(pill("Skipped the rest of the speaking part (" + e.detail + ")", "warn")); });
    return '<div class="panel" style="margin-top:14px"><div class="sec"><h3>Integrity signals</h3>' + (chips.length ? '<p class="pills">' + chips.join(" ") + "</p>" : '<p class="hint">Nothing unusual was recorded.</p>') + '<p class="hint">These are signals, not proof. Use them together with how the speaking sounds.</p></div></div>';
  }
  function promptOf(task, q) {
    if (task.kind === "roleplay" && Array.isArray(task.questions)) return task.questions[q] || "";
    return task.brief;
  }
  function oralPanel(t, d, ex) {
    var tasks = X.tasks.filter(function (k) { return k.exam_id === t.exam_id; });
    var blocks = tasks.map(function (task) {
      var recs = d.recs.filter(function (x) { return x.task_id === task.id; }).sort(function (a, b) { return a.q_index - b.q_index; });
      if (!recs.length) return "";
      return '<div class="card axtask"><div class="l1"><span class="t">Task ' + task.position + ": " + E(task.title) + "</span>" + pill(KIND[task.kind]) + "</div>" + (task.context ? '<p class="hint">' + E(task.context) + "</p>" : "") +
        (task.kind === "image" && task.image_path ? '<img class="axthumb" src="' + E(imgUrl(task.image_path)) + '" alt="The picture the student described">' : "") +
        recs.map(function (rc) { return recBlock(rc, task); }).join("") + "</div>";
    }).join("");
    var missing = tasks.filter(function (k) { return k.active && !d.recs.some(function (x) { return x.task_id === k.id; }); }).length;
    var skipped = tasks.filter(function (k) { return k.active && !d.recs.some(function (x) { return x.task_id === k.id; }); }).map(function (k) { return "Task " + k.position; }).join(", ");
    return '<div class="panel" style="margin-top:14px"><div class="sec"><h3>Speaking recordings</h3><p class="hint">Listen, then write notes in the three boxes under each recording. The notes become the draft of the final feedback. The time on a note is where the recording was when you added it; tap it to jump back.</p>' +
      (blocks || '<p class="hint">No recordings yet.</p>') + (missing && blocks ? '<p class="hint">' + missing + " task" + (missing > 1 ? "s have" : " has") + " no recording (" + E(skipped) + "). Only what was recorded is reviewed.</p>" : "") + "</div></div>";
  }
  function recBlock(rc, task) {
    var media = !rc.url ? '<p class="hint">The file could not be opened.</p>' : (rc.has_video ? '<video id="axp' + rc.id + '" controls preload="metadata" src="' + E(rc.url) + '" class="axplayer"></video>' : '<audio id="axp' + rc.id + '" controls preload="metadata" src="' + E(rc.url) + '" class="axplayer"></audio>');
    var cols = CAT.map(function (c) {
      return '<div class="axcol ' + c[0] + '"><h5>' + c[1] + '</h5><div class="axnotes" id="axn-' + rc.id + "-" + c[0] + '">' + notesHtml(rc.id, c[0]) + '</div>' +
        '<form data-form="axnote" data-id="' + rc.id + '" class="axadd"><input type="hidden" name="cat" value="' + c[0] + '"><label class="sr" for="axt' + rc.id + c[0] + '">Add a note under ' + c[1] + '</label><textarea id="axt' + rc.id + c[0] + '" name="body" rows="2" placeholder="Add a note" required></textarea><button class="btn sec sm" type="submit">Add</button></form></div>';
    }).join("");
    return '<div class="axrec"><p class="axq"><b>' + (task.kind === "roleplay" ? "Question " + (rc.q_index + 1) + ": " : "") + "</b>" + E(promptOf(task, rc.q_index)) + '</p><span class="hint">' + mmss((rc.duration_ms || 0) / 1000) + " recorded</span>" + media + '<div class="axgrid">' + cols + "</div></div>";
  }
  function notesHtml(recId, cat) {
    var l = (X.d && X.d.notes || []).filter(function (n) { return n.recording_id === recId && n.category === cat; });
    return l.map(function (n) {
      return '<div class="axnote"><span>' + (n.at_sec != null ? '<button type="button" class="axtime" data-act="axseek" data-id="' + recId + '" data-v="' + n.at_sec + '">' + mmss(n.at_sec) + "</button> " : "") + E(n.body) + '</span><button type="button" class="axx" data-act="axnotedel" data-id="' + n.id + '" aria-label="Remove this note" title="Remove this note">&times;</button></div>';
    }).join("");
  }
  function paintNotes(recId) { CAT.forEach(function (c) { var el = document.getElementById("axn-" + recId + "-" + c[0]); if (el) el.innerHTML = notesHtml(recId, c[0]); }); }

  function finalPanel(t, d, ex, r, f) {
    var fin = r && r.status === "final", lock = fin && !d.edit, dis = lock ? " disabled" : "";
    if (t.stage !== "submitted") return '<div class="panel" style="margin-top:14px"><div class="sec"><h3>Result and feedback</h3><p class="hint">Available once the student has finished the speaking part.</p></div></div>';
    var sel = CRIT.map(function (c) {
      var v = r && r[c[0]] != null ? r[c[0]] : "";
      return '<div class="f"><label for="axc' + c[0] + '">' + c[1] + '</label><select id="axc' + c[0] + '" name="sc_' + c[0] + '"' + dis + '><option value="">—</option>' + [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(function (n) { return '<option value="' + n + '"' + (String(v) === String(n) ? " selected" : "") + ">" + n + "</option>"; }).join("") + "</select></div>";
    }).join("");
    var outcome = r ? r.outcome : "";
    return '<form data-form="axreview" data-id="' + t.id + '" class="panel" id="axreview" style="margin-top:14px"><div class="sec"><h3>Result and feedback</h3>' +
      (fin ? '<p class="pills">' + pill("Released " + dt(r.finalised_at), "ok") + (lock ? '<button type="button" class="btn sec sm" data-act="axedit">Edit the result</button>' : pill("Editing: every change is logged as a version", "warn")) + "</p>" : "") +
      '<p class="hint">Score the speaking part out of 10 for each of the five areas. The written part is already marked.</p><div class="fields">' + sel + "</div>" +
      '<div class="axtotals" id="axtotals">' + totalsHtml(t, ex, f) + "</div>" +
      '<div class="fields"><div class="f"><label for="axout">Result</label><select id="axout" name="outcome"' + dis + '><option value="">Choose the result</option><option value="pass"' + (outcome === "pass" ? " selected" : "") + '>Pass: moves on to the next level</option><option value="needs_practice"' + (outcome === "needs_practice" ? " selected" : "") + ">Needs practice</option></select></div>" +
      '<div class="f"><label for="axov">Reason, if you change what the points suggest</label><input id="axov" name="override_reason" value="' + E(r ? r.override_reason || "" : "") + '"' + dis + "></div></div>" +
      '<div class="f"><label for="axfb">Feedback for the student (they read this when you release)</label><textarea id="axfb" name="feedback" rows="12"' + dis + ">" + E(r ? r.feedback || "" : "") + "</textarea></div>" +
      '<div class="f"><label for="axcm">Private comments (the student never sees these)</label><textarea id="axcm" name="comments" rows="3"' + dis + ">" + E(r ? r.comments || "" : "") + "</textarea></div>" +
      '<div class="pills noprint"><button type="button" class="btn sec" data-act="axdraft"' + dis + '>Draft the feedback from my notes</button><button type="button" data-act="axsave" data-id="' + t.id + '" data-v="draft" class="btn sec"' + dis + '>Save draft</button><button type="button" data-act="axsave" data-id="' + t.id + '" data-v="final" class="btn"' + dis + ">" + (fin ? "Save and keep released" : "Finalise and release") + "</button></div>" +
      '<p class="hint">Releasing shows the student the speaking points, the total, the result and your feedback. A pass moves a real student to the next level. The student already sees their written score. Nothing is deleted, and later edits keep the earlier version.</p></div></form>';
  }
  function totalsHtml(t, ex, f) {
    return '<span class="pill">Written ' + (f.written == null ? "—" : f.written) + " of 50</span><span class=\"pill\">Speaking <b id=\"axsp\">" + (f.spoken == null ? "—" : f.spoken) + "</b> of 50</span><span class=\"pill ok\">Total <b id=\"axov2\">" + (f.overall == null ? "—" : f.overall) + "</b> of 100</span><span class=\"pill\">Pass mark " + f.pass + "</span><span class=\"pill\" id=\"axauto\">" + (f.auto ? "Points suggest: " + (f.auto === "pass" ? "pass" : "needs practice") : "Points suggest: —") + "</span>";
  }
  function liveTotals(form) {
    var t = byId(X.attempts, form.getAttribute("data-id")), ex = t && examOf(t.exam_id); if (!t) return;
    var r = {}; CRIT.forEach(function (c) { var v = form.elements["sc_" + c[0]].value; r[c[0]] = v === "" ? null : parseInt(v, 10); });
    var el = document.getElementById("axtotals"); if (el) el.innerHTML = totalsHtml(t, ex, figs(t, r));
  }
  function draftFeedback(form) {
    var t = byId(X.attempts, form.getAttribute("data-id")), d = X.d, ex = examOf(t.exam_id), by = {};
    CAT.forEach(function (c) { by[c[0]] = []; });
    X.tasks.filter(function (k) { return k.exam_id === t.exam_id; }).forEach(function (task) {
      d.recs.filter(function (rc) { return rc.task_id === task.id; }).sort(function (a, b) { return a.q_index - b.q_index; }).forEach(function (rc) {
        d.notes.filter(function (n) { return n.recording_id === rc.id; }).forEach(function (n) { if (by[n.category].indexOf(n.body) < 0) by[n.category].push(n.body); });
      });
    });
    var fam = {}; d.resp.filter(function (x) { return !x.correct; }).forEach(function (x) { var i = byId(X.items, x.item_id), k = i && i.misconceptions && i.misconceptions.family; if (k) fam[k] = (fam[k] || 0) + 1; });
    var top = Object.keys(fam).filter(function (k) { return fam[k] > 1; }).sort(function (a, b) { return fam[b] - fam[a]; }).slice(0, 2).map(function (k) { return FAM[k] || k; });
    var n = t.vocab_score + t.grammar_score, tot = ex.vocab_n + ex.grammar_n, out = form.elements.outcome.value, L = [];
    L.push("Written part: you got " + n + " of " + tot + " questions right (vocabulary " + t.vocab_score + " of " + ex.vocab_n + ", grammar " + t.grammar_score + " of " + ex.grammar_n + ")." + (top.length ? " Please practise " + top.join(" and ") + "." : ""));
    L.push("");
    if (by.done_well.length) { L.push("What you did well in the speaking part:"); by.done_well.forEach(function (x) { L.push("- " + x); }); L.push(""); }
    if (by.needs_improvement.length) { L.push("What to improve:"); by.needs_improvement.forEach(function (x) { L.push("- " + x); }); L.push(""); }
    if (by.suggestion.length) { L.push("What to do next:"); by.suggestion.forEach(function (x) { L.push("- " + x); }); L.push(""); }
    if (out === "pass") L.push("Result: Pass. Well done. You are ready for the next level."); else if (out === "needs_practice") L.push("Result: Needs practice. Do the practice above with your teacher and we will plan your next try together.");
    var box = form.elements.feedback;
    function put() { box.value = L.join("\n").replace(/\n+$/, ""); }
    if (box.value.trim()) A().ask("Replace the text in the feedback box with a new draft from your notes?", "Replace").then(function (ok) { if (ok) put(); }); else put();
    if (!by.done_well.length && !by.needs_improvement.length && !by.suggestion.length) A().toast("You have no notes yet, so the draft only has the written part. Add notes under the recordings first.", true);
  }
  async function saveReview(id, d, form, done) {
    var a = A(), sb = a.sb, t = byId(X.attempts, id), mode = d.mode || "draft", row = { attempt_id: id, status: mode === "final" ? "final" : "draft", comments: a.nul(d.comments), feedback: a.nul(d.feedback), outcome: d.outcome || null, override_reason: a.nul(d.override_reason) };
    CRIT.forEach(function (c) { row[c[0]] = d["sc_" + c[0]] === "" || d["sc_" + c[0]] == null ? null : parseInt(d["sc_" + c[0]], 10); });
    var f = figs(t, row);
    if (mode === "final") {
      if (CRIT.some(function (c) { return row[c[0]] == null; })) { a.toast("Give all five speaking scores before you release.", true); return done(); }
      if (!row.outcome) { a.toast("Choose the result (Pass or Needs practice).", true); return done(); }
      if (!row.feedback) { a.toast("Write the feedback for the student first. The draft button builds it from your notes.", true); return done(); }
      if (f.auto && f.auto !== row.outcome && !row.override_reason) { a.toast("The points suggest " + (f.auto === "pass" ? "a pass" : "needs practice") + ". Add a reason if you choose differently.", true); return done(); }
      var real = !t.is_test, msg = "Release this result to " + (real ? stuName(t.student_id) : "yourself (test)") + "? They will see the speaking points, the total, the result and your feedback." + (real && row.outcome === "pass" ? " A pass moves them to the next level." : "");
      var ok = await a.ask(msg, "Release"); if (!ok) return done();
      row.finalised_at = new Date().toISOString();
    }
    try { await a.act(sb.from("ax_reviews").upsert(row, { onConflict: "attempt_id" }), mode === "final" ? "Result released." : "Draft saved."); } catch (e) { return done(); }
    var keep = X.d; X.loaded = false; load(); if (keep) { X.d = null; }
    done();
  }

  /* ------------------------------------------------------------ events from app.js */
  function click(a, id, v) {
    if (a.indexOf("ax") !== 0 || a === "axstart") return false;
    var api = A(), sb = api.sb;
    if (a === "axgo") { X.d = null; X.loaded = false; location.hash = "#/assessments" + (v ? "/" + v : ""); return true; }
    if (a === "axdelattempt") { delAttempt(id); return true; }
    if (a === "axopen") { X.d = null; location.hash = "#/assessments/attempt/" + id; return true; }
    if (a === "axmore") { X.resN += 30; api.render(); return true; }
    if (a === "axbmore") { X.bank.n += 40; api.render(); return true; }
    if (a === "axpick") { X.uf[id] = { sid: v }; api.render(); var sel = document.getElementById("axs" + id); if (sel) sel.scrollIntoView({ block: "center" }); return true; }
    if (a === "axsave") {
      var fm = document.getElementById("axreview"), dd = {}; if (!fm) return true;
      Array.prototype.forEach.call(fm.elements, function (el) { if (el.name) dd[el.name] = el.value; });
      dd.mode = v; var btns = fm.querySelectorAll("button"); Array.prototype.forEach.call(btns, function (x) { x.disabled = true; });
      saveReview(id, dd, fm, function () { Array.prototype.forEach.call(btns, function (x) { x.disabled = false; }); });
      return true;
    }
    if (a === "axlock") { api.ask("Lock this exam again? The student will no longer see the Start button.", "Lock").then(function (ok) { if (ok) api.act(sb.rpc("ax_lock", { p_unlock: id }), "Locked.").then(reload); }); return true; }
    if (a === "axtest") {
      var w = window.open("", "_blank");
      sb.rpc("ax_start_test", { p_exam: id, p_agent: navigator.userAgent }).then(function (r) { var att = api.unwrap(r); var url = location.href.split("#")[0] + "#/exam/" + att; if (w) w.location = url; else location.hash = "#/exam/" + att; }, function (e) { if (w) w.close(); api.toast(e.message, true); });
      return true;
    }
    if (a === "axlive") {
      var ex = examOf(id), go = function () { api.act(sb.from("ax_exams").update({ status: ex.status === "live" ? "draft" : "live" }).eq("id", id), ex.status === "live" ? "Moved back to draft." : "The exam is live.").then(reload); };
      if (ex.status === "live") { go(); return true; }
      var items = X.items.filter(function (i) { return i.exam_id === id && i.active; }), tasks = X.tasks.filter(function (t) { return t.exam_id === id && t.active; }), noPic = tasks.filter(function (t) { return t.kind === "image" && !t.image_path; }).length;
      if (items.filter(function (i) { return i.section === "vocab"; }).length < ex.vocab_n || items.filter(function (i) { return i.section === "grammar"; }).length < ex.grammar_n) { api.toast("Not enough active questions for the numbers in the settings.", true); return true; }
      if (noPic) api.ask(noPic + " picture task" + (noPic > 1 ? "s have" : " has") + " no picture. Students will see only the instruction for those. Set live anyway?", "Set live").then(function (ok) { if (ok) go(); }); else go();
      return true;
    }
    if (a === "axtask") { var tk = byId(X.tasks, id); api.act(sb.from("ax_tasks").update({ active: !tk.active }).eq("id", id), tk.active ? "Retired." : "Back in the exam.").then(reload); return true; }
    if (a === "axitem") { var it = byId(X.items, id); api.act(sb.from("ax_items").update({ active: !it.active }).eq("id", id), it.active ? "Retired." : "Back in the bank.").then(function () { it.active = !it.active; api.render(); }); return true; }
    if (a === "axcopy") { var tk2 = byId(X.tasks, id); if (navigator.clipboard) navigator.clipboard.writeText(tk2.image_brief || "").then(function () { api.toast("Picture brief copied. Paste it into Gemini."); }); return true; }
    if (a === "axseek") { var p = document.getElementById("axp" + id); if (p) { p.currentTime = Number(v) || 0; p.play(); } return true; }
    if (a === "axnotedel") {
      api.ask("Remove this note?", "Remove").then(function (ok) {
        if (!ok) return;
        var n = byId(X.d.notes, id);
        api.act(sb.from("ax_notes").delete().eq("id", id), "Note removed.").then(function () { X.d.notes = X.d.notes.filter(function (x) { return x.id !== id; }); if (n) paintNotes(n.recording_id); });
      }); return true;
    }
    if (a === "axedit") { X.d.edit = true; api.render(); return true; }
    if (a === "axdraft") { draftFeedback(document.getElementById("axreview")); return true; }
    return false;
  }
  function change(t, ch) {
    if (!ch || ch.indexOf("ax") !== 0) return false;
    var api = A(), sb = api.sb, id = t.getAttribute("data-id");
    if (ch === "axpickf") { X.uf[id] = { sid: t.value }; api.render(); return true; }
    if (ch === "axlvl") { X.ql = t.value; X.resN = 30; api.render(); return true; }
    if (ch === "axbsec") { X.bank.sec = t.value; X.bank.n = 40; api.render(); return true; }
    if (ch === "axtaskimg") {
      var file = t.files && t.files[0]; if (!file) return true; var task = byId(X.tasks, id), ex = examOf(task.exam_id);
      var ext = (file.name.split(".").pop() || "png").toLowerCase().replace(/[^a-z0-9]/g, ""), path = ex.level_code.replace(".", "") + "/task" + task.position + "-" + Date.now() + "." + ext;
      sb.storage.from("exam-images").upload(path, file, { contentType: file.type || "image/png", upsert: false }).then(function (r) {
        if (r.error) throw r.error; return api.act(sb.from("ax_tasks").update({ image_path: path }).eq("id", id), "Picture saved.");
      }).then(function () { task.image_path = path; api.render(); }, function (e) { api.toast(e.message, true); });
      return true;
    }
    return false;
  }
  function input(e) {
    var tg = e.target;
    if (tg.id === "axq") { X.qs = tg.value; X.resN = 30; var p = tg.selectionStart; A().render(); var n = document.getElementById("axq"); if (n) { n.focus(); n.setSelectionRange(p, p); } return true; }
    if (tg.id === "axbq") { X.bank.q = tg.value; X.bank.n = 40; var p2 = tg.selectionStart; A().render(); var n2 = document.getElementById("axbq"); if (n2) { n2.focus(); n2.setSelectionRange(p2, p2); } return true; }
    if (tg.name && tg.name.indexOf("sc_") === 0 && tg.form) { liveTotals(tg.form); return true; }
    return false;
  }
  function changeScore(t) { if (t.name && t.name.indexOf("sc_") === 0 && t.form) { liveTotals(t.form); return true; } return false; }
  function submit(kind, id, d, done, form) {
    if (kind.indexOf("ax") !== 0) return false;
    var api = A(), sb = api.sb, fin = function () { done(); };
    if (kind === "axunlock") {
      if (!d.sid) { api.toast("Choose a student first.", true); fin(); return true; }
      api.act(sb.rpc("ax_unlock", { p_student: d.sid, p_exam: id, p_days: parseInt(d.days, 10) || null, p_retake: d.retake === "1", p_reason: api.nul(d.reason), p_override: api.nul(d.override) }), "Unlocked. The student now sees the Start button.").then(function () { X.uf[id] = {}; reload(); }).then(fin, fin);
      return true;
    }
    if (kind === "axsettings") {
      var upd = { vocab_n: +d.vocab_n, grammar_n: +d.grammar_n, secs_per_q: +d.secs_per_q, pass_mark: +d.pass_mark, min_sessions: +d.min_sessions, unlock_days: +d.unlock_days };
      api.act(sb.from("ax_exams").update(upd).eq("id", id), "Settings saved.").then(reload).then(fin, fin); return true;
    }
    if (kind === "axnote") {
      var player = document.getElementById("axp" + id), at = player && player.currentTime > 0.5 ? Math.round(player.currentTime) : null, body = (d.body || "").trim();
      if (!body) { fin(); return true; }
      api.act(sb.from("ax_notes").insert({ attempt_id: X.d.id, recording_id: id, category: d.cat, body: body, at_sec: at }).select().single()).then(function (n) { X.d.notes.push(n); paintNotes(id); form.reset(); }).then(fin, fin);
      return true;
    }
    if (kind === "axreview") { d.mode = "draft"; saveReview(id, d, form, fin); return true; }
    return false;
  }

  /* what the teacher sees in "see what the student sees": the Exams tab as the student would find it */
  function preview(sid) {
    if (A().role() !== "admin") return { html: "", dot: false };
    if (!X.loaded) { load(); return { html: "", dot: false }; }
    if (!X.loading && Date.now() - (X.at || 0) > 30000) { X.at = Date.now(); load(); }
    var now = new Date(), cards = [], dot = false;
    X.unlocks.filter(function (u) { return u.student_id === sid && u.status === "open" && new Date(u.expires_at) > now; }).forEach(function (u) {
      var ex = examOf(u.exam_id); dot = true;
      cards.push('<div class="card"><div class="l1"><span class="t">' + E(ex ? ex.title : "Level exam") + '</span>' + pill("Ready to start", "ok") + '</div><span class="hint">Your teacher has opened this exam for you until ' + E(dt(u.expires_at)) + '. Find a quiet place, use headphones if you can, and allow about 45 minutes.</span><div class="acts"><button type="button" class="btn" disabled>Open the exam</button></div></div>');
    });
    X.attempts.filter(function (t) { return t.student_id === sid && !t.is_test; }).forEach(function (t) {
      var ex = examOf(t.exam_id), r = revOf(t.id), rel = r && r.status === "final";
      if (t.stage !== "submitted") { dot = true; cards.push('<div class="card"><div class="l1"><span class="t">' + E(ex ? ex.title : "Level exam") + '</span>' + pill("Not finished", "warn") + '</div><span class="hint">Started ' + E(dt(t.started_at)) + '.</span><div class="acts"><button type="button" class="btn" disabled>Continue the exam</button></div></div>'); return; }
      var f = figs(t, r);
      cards.push('<div class="card"><div class="l1"><span class="t">' + E(ex ? ex.title : "Level exam") + '</span>' + pill(rel ? (r.outcome === "pass" ? "Pass" : "Needs practice") : "Waiting for your teacher", rel ? (r.outcome === "pass" ? "ok" : "warn") : "") + '</div><span class="hint">Written part: ' + (t.vocab_score + t.grammar_score) + " of " + (ex ? ex.vocab_n + ex.grammar_n : 50) + " questions correct.</span>" + (rel ? '<span class="hint">Speaking ' + (f.spoken == null ? "" : f.spoken + " of 50") + (f.overall == null ? "" : " · Total " + f.overall + " of 100") + "</span>" : '<span class="hint">Your teacher is listening to your speaking. The speaking points, your total and your feedback appear here when they are ready.</span>') + "</div>");
    });
    if (!cards.length) return { html: "", dot: false };
    return { html: '<div class="panel"><div class="sec"><h3>Your level exams</h3><div class="cards">' + cards.join("") + '</div><p class="hint">This is a preview. The buttons work only on the student\'s own screen.</p></div></div>', dot: dot };
  }
  window.CLEAR_AX = { preview: preview, view: view, click: click, change: function (t, ch) { return change(t, ch) || changeScore(t); }, submit: submit, input: input, subTabs: subTabs, reload: reload, res: X };
})();
