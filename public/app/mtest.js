/* CLEAR app: full mock test (IELTS General Training), student side.
   One timed sitting: Listening, Reading, Writing (typed), Speaking (recorded). Clocks are kept by the server (migration 039);
   a break is possible only between sections; the answer key never reaches the browser. Route: #/mt/<attempt> or #/mt/open/<access>.
   Plugs into app.js through window.CLEAR_MT. */
(function () {
  "use strict";
  var M = { my: null, loading: false, key: null, attId: null, access: null, st: null, phase: "load", err: "", skew: 0, u: 0, ans: {}, wr: {}, dirty: {}, wdirty: {}, audio: null, audioUrl: "", ap: -1, fired: {}, tick: 0, saveT: 0, wsaveT: 0, task: 1, sp: null, ev: false };
  function A() { return window.__clear.api(); }
  function esc(s) { return A().esc(s); }
  function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function rpc(name, args, tries) {
    tries = tries || 3;
    return A().sb.rpc(name, args).then(function (r) {
      if (r.error) { if (r.error.code === "22023" || tries <= 1) throw r.error; return wait(800).then(function () { return rpc(name, args, tries - 1); }); }
      return r.data;
    }, function (e) { if (tries <= 1) throw e; return wait(800).then(function () { return rpc(name, args, tries - 1); }); });
  }
  function mmss(s) { s = Math.max(0, Math.ceil(s)); var h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60); return (h ? h + ":" + ("0" + m).slice(-2) : m) + ":" + ("0" + (s % 60)).slice(-2); }
  function nowMs() { return Date.now() + M.skew; }
  function words(t) { return ((t || "").trim().match(/\S+/g) || []).length; }
  var NAMES = { listening: "Listening", reading: "Reading", writing: "Writing", speaking: "Speaking" };
  var ORDER = ["listening", "reading", "writing", "speaking"];

  /* ------------------------------------------------------------ the card on the student's page */
  function ensure() {
    if (M.my !== null || M.loading) return; M.loading = true;
    rpc("mt_my", {}).then(function (l) { M.my = l || []; M.loading = false; A().render(); }, function () { M.loading = false; M.my = []; });
  }
  function reset() { M.my = null; M.loading = false; }
  function attention() { return !!(M.my && M.my.some(function (x) { return x.kind === "access" || (x.kind === "attempt" && x.stage !== "done"); })); }
  function studentTab() {
    if (!M.my || !M.my.length) return "";
    var cards = M.my.map(function (x) {
      if (x.kind === "access") {
        if (x.attempt_id) return "";
        return '<div class="card"><div class="l1"><span class="t">' + esc(x.title) + '</span><span class="pill ok">Ready to start</span></div><span class="hint">Your teacher has opened this full mock test for you until ' + esc(A().fmtDT(x.expires_at)) + '. It takes about 3 hours. Use a laptop or computer with headphones, a quiet room, and pen and paper for notes.</span><div class="acts"><button type="button" class="btn" data-act="mtopen" data-id="' + x.access_id + '">Open the test</button></div></div>';
      }
      if (x.stage !== "done") return '<div class="card"><div class="l1"><span class="t">' + esc(x.title) + '</span><span class="pill warn">In progress</span></div><span class="hint">You started this test on ' + esc(A().fmtDT(x.at)) + '.</span><div class="acts"><button type="button" class="btn" data-act="mtcont" data-id="' + x.attempt_id + '">Continue the test</button></div></div>';
      return '<div class="card"><div class="l1"><span class="t">' + esc(x.title) + '</span><span class="pill">Submitted</span></div><span class="hint">You finished this test. Your teacher will go through the results with you.</span></div>';
    }).join("");
    if (!cards) return "";
    return '<div class="panel"><div class="sec"><h3>Your mock tests</h3><div class="cards">' + cards + "</div></div></div>";
  }

  /* ------------------------------------------------------------ page */
  function page(r) {
    var key = (r.a || "") + "/" + (r.b || "");
    if (M.key !== key) { teardown(); M.key = key; M.phase = "load"; M.err = ""; M.attId = null; M.access = null; M.st = null; setTimeout(function () { boot(r); }, 0); }
    setTimeout(paint, 0);
    return '<div class="mtx" id="mtx" aria-live="off"></div>';
  }
  function boot(r) {
    if (r.a === "open") { M.access = r.b; M.phase = "intro0"; return paint(); }
    M.attId = r.a; listen(true);
    reload().then(null, function (e) { M.phase = "error"; M.err = e.message || "This test cannot be opened."; paint(); });
  }
  function reload() {
    return rpc("mt_state", { p_attempt: M.attId }).then(function (st) { adopt(st); });
  }
  function adopt(st) {
    M.st = st; M.skew = new Date(st.now).getTime() - Date.now();
    if (M.curSec !== st.stage) { M.curSec = st.stage; M.ans = {}; M.dirty = {}; M.wr = {}; M.wdirty = {}; M.u = 0; M.task = 1; M.fired = {}; M.ap = -1; }
    if (st.stage === "done") { M.phase = "done"; stopClock(); return paint(); }
    if (st.answers) { Object.keys(st.answers).forEach(function (k) { if (M.dirty[k] === undefined) M.ans[k] = st.answers[k]; }); }
    if (st.writing) { Object.keys(st.writing).forEach(function (k) { if (M.wdirty[k] === undefined) M.wr[k] = st.writing[k]; }); }
    if (!st.started) { M.phase = "wait"; stopClock(); M.ans = M.ans; return paint(); }
    if (st.stage === "speaking") { M.phase = "speak"; return startSpeaking(); }
    if (st.stage === "listening") {
      var el = (nowMs() - new Date(st.started_at).getTime()) / 1000;
      if (!M.audio || !M.audioOn) { M.phase = el < st.audio_secs ? "resume" : "run"; if (M.phase === "run") { M.u = 3; } }
      else M.phase = "run";
    } else M.phase = "run";
    if (M.phase === "run") { M.u = M.u || 0; startClock(); }
    paint();
  }
  function startAttempt() {
    M.sub = "starting"; paint();
    rpc("mt_begin", { p_access: M.access, p_agent: navigator.userAgent }).then(function (id) { M.attId = id; location.hash = "#/mt/" + id; }, function (e) { M.sub = ""; M.err = e.message; paint(); });
  }
  function leave() { var test = M.st && M.st.is_test; teardown(); M.key = null; M.my = null; location.hash = test ? "#/assessments/mock" : (A().role() === "admin" ? "#/assessments/mock" : "#/me"); }
  function teardown() {
    stopClock(); stopAudio(); releaseStream(); listen(false);
    M.ans = {}; M.wr = {}; M.dirty = {}; M.wdirty = {}; M.fired = {}; M.ap = -1; M.u = 0; M.task = 1; M.sp = null; M.audioOn = false; M.audioUrl = ""; M.curSec = null; M.audio = null;
  }
  function listen(on) {
    if (M.ev === on) return; M.ev = on;
    var f = M.fn || (M.fn = {
      vis: function () { if (document.hidden && M.attId) rpc("mt_event", { p_attempt: M.attId, p_kind: "tab_hidden", p_detail: M.st ? M.st.stage : "" }, 1).catch(function () { }); },
      unload: function (e) { if (M.phase === "run" || M.phase === "speak") { flush(); e.preventDefault(); e.returnValue = ""; return ""; } }
    });
    var m = on ? "addEventListener" : "removeEventListener";
    document[m]("visibilitychange", f.vis); window[m]("beforeunload", f.unload);
    document[m]("input", onInput); document[m]("change", onChange);
  }

  /* ------------------------------------------------------------ content helpers */
  function content() { return M.st && M.st.content; }
  function units() { var c = content(); return c ? (c.parts || c.sections || []) : []; }
  function qnums(g) {
    if (g.kind === "gaps") { var out = [], re = /\{(\d+)\}/g, m; while ((m = re.exec(g.html))) out.push(Number(m[1])); return out; }
    return (g.items || []).map(function (i) { return i.n; });
  }
  function unitQs(u) { var o = []; (u.groups || []).forEach(function (g) { o = o.concat(qnums(g)); }); return o; }
  function inputHtml(g, n) {
    var v = M.ans[n] == null ? "" : M.ans[n];
    return '<span class="mtgapw"><span class="mtqn">' + n + '</span><input class="mtgap" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" data-q="' + n + '" value="' + esc(v) + '" aria-label="Answer ' + n + '"></span>';
  }
  function groupHtml(g) {
    var h = '<section class="mtg" id="g-' + esc(g.id || "x") + '"><p class="mtinstr"><b>' + esc(g.instr) + "</b></p>";
    if (g.title) h += '<p class="mtgt">' + esc(g.title) + "</p>";
    if (g.kind === "gaps") {
      h += g.html.replace(/\{(\d+)\}/g, function (m0, n) { return inputHtml(g, Number(n)); });
    } else if (g.kind === "mcq") {
      if (g.html) h += g.html;
      h += g.items.map(function (it) {
        return '<div class="mtq" id="q-' + it.n + '"><p><span class="mtqn">' + it.n + "</span> " + esc(it.q) + "</p>" + it.opts.map(function (o, i) {
          var L = String.fromCharCode(65 + i), on = M.ans[it.n] === L;
          return '<label class="mtopt' + (on ? " on" : "") + '"><input type="radio" name="q' + it.n + '" data-q="' + it.n + '" value="' + L + '"' + (on ? " checked" : "") + "> <b>" + L + "</b> " + esc(o) + "</label>";
        }).join("") + "</div>";
      }).join("");
    } else {
      var hasT = (g.options || []).some(function (o) { return o.t; });
      if (g.html) h += '<div class="mtfig">' + g.html + "</div>";
      if (hasT) h += '<div class="mtbox"><ul>' + g.options.map(function (o) { return "<li><b>" + esc(o.k) + "</b> " + esc(o.t) + "</li>"; }).join("") + "</ul></div>";
      h += g.items.map(function (it) {
        var v = M.ans[it.n] == null ? "" : M.ans[it.n];
        return '<div class="mtq mtsel" id="q-' + it.n + '"><span class="mtqn">' + it.n + '</span><span class="mtqt">' + esc(it.q) + '</span><select data-q="' + it.n + '" aria-label="Answer ' + it.n + '"><option value="">Choose</option>' + g.options.map(function (o) { return '<option value="' + esc(o.k) + '"' + (v === o.k ? " selected" : "") + ">" + esc(o.k) + "</option>"; }).join("") + "</select></div>";
      }).join("");
    }
    return h + "</section>";
  }

  /* ------------------------------------------------------------ answers */
  function onInput(e) {
    var t = e.target; if (!t || !t.closest || !t.closest("#mtx")) return;
    if (t.classList.contains("mtgap")) return setAns(t.getAttribute("data-q"), t.value);
    if (t.classList.contains("mtwr")) return setWriting(Number(t.getAttribute("data-t")), t.value);
  }
  function onChange(e) {
    var t = e.target; if (!t || !t.closest || !t.closest("#mtx")) return;
    var q = t.getAttribute("data-q"); if (!q || t.classList.contains("mtgap")) return;
    setAns(q, t.value);
    if (t.type === "radio") { var box = t.closest(".mtq"); if (box) [].forEach.call(box.querySelectorAll(".mtopt"), function (l) { l.classList.toggle("on", l.querySelector("input").checked); }); }
  }
  function setAns(q, v) { M.ans[q] = v; M.dirty[q] = v; refreshNav(); clearTimeout(M.saveT); M.saveT = setTimeout(flush, 1500); }
  function setWriting(t, v) {
    M.wr[t] = v; M.wdirty[t] = v; var n = document.getElementById("mtwc" + t); if (n) { var c = words(v); n.textContent = c + (c === 1 ? " word" : " words"); n.className = "mtwc" + (c >= (t === 1 ? 150 : 250) ? " ok" : ""); }
    clearTimeout(M.wsaveT); M.wsaveT = setTimeout(flush, 2000);
  }
  function flush() {
    var jobs = [], st = M.st; if (!st) return Promise.resolve();
    var keys = Object.keys(M.dirty);
    if (keys.length && (st.stage === "listening" || st.stage === "reading")) {
      var snap = {}; keys.forEach(function (k) { snap[k] = M.dirty[k]; }); M.sav = true; setStatus("Saving…");
      jobs.push(rpc("mt_save", { p_attempt: M.attId, p_section: st.stage, p_answers: snap }).then(function () { keys.forEach(function (k) { if (M.dirty[k] === snap[k]) delete M.dirty[k]; }); setStatus("Saved"); }, function (e) { setStatus(/closed/i.test(e.message || "") ? "" : "Not saved yet. Check your internet."); }));
    }
    Object.keys(M.wdirty).forEach(function (t) {
      if (st.stage !== "writing") return; var val = M.wdirty[t]; setStatus("Saving…");
      jobs.push(rpc("mt_save_writing", { p_attempt: M.attId, p_task: Number(t), p_text: val }).then(function () { if (M.wdirty[t] === val) delete M.wdirty[t]; setStatus("Saved"); }, function (e) { setStatus(/closed/i.test(e.message || "") ? "" : "Not saved yet. Check your internet."); }));
    });
    return Promise.all(jobs);
  }
  function setStatus(s) { var n = document.getElementById("mtsave"); if (n) n.textContent = s; }
  function answered(n) { var v = M.ans[n]; return v != null && String(v).trim() !== ""; }
  function refreshNav() {
    var us = units(); if (!us.length) return;
    [].forEach.call(document.querySelectorAll(".mtqb"), function (b) { b.classList.toggle("done", answered(b.getAttribute("data-v"))); });
    us.forEach(function (u, i) { var n = document.getElementById("mtuc" + i); if (n) n.textContent = unitQs(u).filter(answered).length + " of " + unitQs(u).length; });
  }

  /* ------------------------------------------------------------ the clock */
  function startClock() {
    stopClock(); if (!M.st || !M.st.deadline) return;
    var dl = new Date(M.st.deadline).getTime();
    M.tick = setInterval(function () {
      var left = (dl - nowMs()) / 1000, n = document.getElementById("mtt");
      if (n) { n.textContent = mmss(left); n.className = "mttimer" + (left <= 60 ? " red" : left <= 300 ? " amber" : ""); }
      if (left <= 0) { stopClock(); timeUp(); }
    }, 500);
  }
  function stopClock() { clearInterval(M.tick); M.tick = 0; }
  function timeUp() {
    M.phase = "closing"; stopAudio(); paint();
    flush().then(function () { return wait(1200); }).then(reload).then(null, function (e) { M.phase = "error"; M.err = e.message; paint(); });
  }

  /* ------------------------------------------------------------ listening audio */
  function stopAudio() { if (M.audio) { try { M.audio.pause(); } catch (e) { } M.audio.ontimeupdate = null; M.audio.onended = null; } M.audioOn = false; }
  function prepAudio() {
    if (M.audio && M.audioUrl) return Promise.resolve();
    return A().sb.storage.from("mock-audio").createSignedUrl(M.st.audio_path, 10800).then(function (r) {
      if (r.error) throw r.error; M.audioUrl = r.data.signedUrl; M.audio = new Audio(); M.audio.preload = "auto"; M.audio.src = M.audioUrl;
    });
  }
  function playFrom(sec) {
    return prepAudio().then(function () {
      var a = M.audio, st = M.st, cues = st.cues || { parts: [], focus: {} };
      M.fired = {}; M.ap = -1;
      Object.keys(cues.focus || {}).forEach(function (k) { if (cues.focus[k] <= sec) M.fired[k] = 1; });
      var ap = 0; (cues.parts || []).forEach(function (t, i) { if (t <= sec) ap = i; }); M.ap = ap; M.u = ap;
      a.volume = M.vol == null ? 0.8 : M.vol;
      a.ontimeupdate = onAudioTime; a.onended = function () { setMsg("The recording has finished. Check your answers. You can finish when you are ready."); fin(true); };
      var go = function () { if (sec > 1) { try { a.currentTime = sec; } catch (e) { } } return a.play(); };
      return (a.readyState >= 1 ? Promise.resolve() : new Promise(function (res) { a.onloadedmetadata = res; a.load(); })).then(go);
    }).then(function () { M.audioOn = true; });
  }
  function onAudioTime() {
    var a = M.audio, t = a.currentTime, cues = M.st.cues || { parts: [], focus: {} }, ap = 0;
    cues.parts.forEach(function (x, i) { if (x <= t + 0.2) ap = i; });
    if (ap !== M.ap) { M.ap = ap; M.u = ap; paintRun(); }
    Object.keys(cues.focus || {}).forEach(function (k) {
      if (!M.fired[k] && cues.focus[k] <= t) { M.fired[k] = 1; var el = document.getElementById("g-" + k); if (el) { el.scrollIntoView({ behavior: "smooth", block: "start" }); el.classList.add("mtfocus"); setTimeout(function () { el.classList.remove("mtfocus"); }, 4000); } }
    });
  }
  function setMsg(s) { var n = document.getElementById("mtmsg"); if (n) { n.textContent = s; n.style.display = s ? "" : "none"; } }
  function fin(on) { var b = document.getElementById("mtfinish"); if (b) b.disabled = !on; }
  function beep() {
    try {
      var AC = window.AudioContext || window.webkitAudioContext, c = new AC(), o = c.createOscillator(), g = c.createGain();
      o.frequency.value = 440; g.gain.value = 0.15 * (M.vol == null ? 0.8 : M.vol) / 0.8; o.connect(g); g.connect(c.destination); o.start(); setTimeout(function () { o.frequency.value = 660; }, 600); setTimeout(function () { o.stop(); c.close(); }, 1300);
    } catch (e) { }
  }

  /* ------------------------------------------------------------ painting */
  function paint() {
    var el = document.getElementById("mtx"); if (!el) return; var st = M.st, ph = M.phase, h = "";
    var head = function (mid, right) { return '<header class="mtbar"><span class="mtbrand">CLEAR English Academy</span><span class="mtsec">' + (mid || "") + '</span><span class="mtright">' + (right || "") + "</span></header>"; };
    var wrap = function (inner) { return head(st ? esc(st.title) + (st.is_test ? " · test attempt" : "") : "") + '<main class="mtpage">' + inner + "</main>"; };
    if (ph === "load") return void (el.innerHTML = wrap('<p class="hint">Loading…</p>'));
    if (ph === "error") return void (el.innerHTML = wrap('<div class="panel"><h2>Something went wrong</h2><p class="err">' + esc(M.err) + '</p><div class="acts"><button type="button" class="btn" data-act="mtleave">Back</button></div></div>'));
    if (ph === "intro0") return void (el.innerHTML = wrap('<div class="panel"><h2>Full mock test</h2><p>This is the whole test in one sitting: <b>Listening, Reading, Writing and Speaking</b>. Please read this before you start.</p>' + rules() + (M.err ? '<p class="err">' + esc(M.err) + "</p>" : "") + '<div class="acts"><button type="button" class="btn" data-act="mtbegin"' + (M.sub === "starting" ? " disabled" : "") + ">" + (M.sub === "starting" ? "Opening…" : "I understand, open the test") + '</button><button type="button" class="btn sec" data-act="mtleave">Not now</button></div><p class="hint">Opening the test does not start any clock. Each section starts only when you press its Start button.</p></div>'));
    if (ph === "closing") return void (el.innerHTML = wrap('<div class="panel"><h2>Time is up</h2><p class="hint">Saving your answers…</p></div>'));
    if (ph === "done") return void (el.innerHTML = wrap(doneHtml()));
    if (ph === "wait") return void (el.innerHTML = wrap(waitHtml()), startBreak());
    if (ph === "resume") return void (el.innerHTML = wrap('<div class="panel"><h2>Listening in progress</h2><p>Your Listening section is still running. Press Continue to hear the recording from the point it has reached now. The recording cannot be paused or replayed.</p><div class="acts"><button type="button" class="btn" data-act="mtresume">Continue</button></div></div>'));
    if (ph === "run") { var sec = st.stage; el.innerHTML = head(NAMES[sec], runRight()) + '<div class="mtbodyw"><div class="mtmsg" id="mtmsg" style="display:none"></div><div class="mtbody" id="mtbody"></div></div><footer class="mtfoot" id="mtfoot"></footer>'; paintRun(); startClock(); return; }
    if (ph === "speak") return void spPaint(el, head);
  }
  function runRight() {
    var vol = M.st.stage === "listening" ? '<label class="mtvol">Volume <input type="range" min="0" max="100" value="' + Math.round((M.vol == null ? 0.8 : M.vol) * 100) + '" data-act-vol="1" id="mtvol"></label>' : "";
    return vol + '<span class="mtsave" id="mtsave"></span><span class="mttlab">Time left</span><span class="mttimer" id="mtt">' + mmss((new Date(M.st.deadline).getTime() - nowMs()) / 1000) + "</span>";
  }
  function paintRun() {
    var body = document.getElementById("mtbody"), foot = document.getElementById("mtfoot"); if (!body || !foot) return;
    var st = M.st, us = units(), u = us[M.u] || us[0], sec = st.stage, h = "";
    if (sec === "writing") { return paintWriting(body, foot); }
    if (sec === "reading") {
      h = '<div class="mtsplit"><div class="mtpass" id="mtpass"><h3>' + esc(u.title) + " · " + esc(u.sub || "") + "</h3><p class=\"hint\">" + esc(u.note || "") + "</p>" + u.passage + '</div><div class="mtqs">' + u.groups.map(groupHtml).join("") + "</div></div>";
    } else {
      h = '<div class="mtlist"><h2>' + esc(u.title) + "</h2>" + u.groups.map(groupHtml).join("") + "</div>";
    }
    var keepTop = body.scrollTop; body.innerHTML = h; body.scrollTop = M.keepScroll === M.u ? keepTop : 0; M.keepScroll = M.u;
    var f = "";
    us.forEach(function (x, i) {
      var qs = unitQs(x);
      if (i === M.u) f += '<div class="mtfu cur"><b>' + esc(x.title) + "</b>" + qs.map(function (n) { return '<button type="button" class="mtqb' + (answered(n) ? " done" : "") + '" data-act="mtgo" data-v="' + n + '">' + n + "</button>"; }).join("") + "</div>";
      else f += '<button type="button" class="mtfu" data-act="mtunit" data-v="' + i + '"><b>' + esc(x.title) + '</b> <span id="mtuc' + i + '">' + qs.filter(answered).length + " of " + qs.length + "</span></button>";
    });
    f += '<span class="mtnavs"><button type="button" class="btn sec" data-act="mtprev"' + (M.u === 0 ? " disabled" : "") + '>Back</button><button type="button" class="btn sec" data-act="mtnext"' + (M.u >= us.length - 1 ? " disabled" : "") + '>Next</button><button type="button" class="btn" id="mtfinish" data-act="mtfinish"' + (sec === "listening" && !M.audioDone() ? " disabled" : "") + ">Finish " + NAMES[sec] + "</button></span>";
    foot.innerHTML = f;
  }
  M.audioDone = function () { if (!M.st || M.st.stage !== "listening") return true; var el = (nowMs() - new Date(M.st.started_at).getTime()) / 1000; return el >= (M.st.audio_secs || 0) - 1 || (M.audio && M.audio.ended); };
  function paintWriting(body, foot) {
    var c = content(), t = M.task, tk = c.tasks[t - 1], txt = M.wr[t] || "", min = t === 1 ? 150 : 250, n = words(txt);
    body.innerHTML = '<div class="mtsplit"><div class="mtpass"><h3>' + esc(tk.title) + '</h3><p class="hint">' + esc(tk.note) + "</p>" + tk.prompt + '</div><div class="mtqs mtwrw"><textarea class="mtwr" data-t="' + t + '" spellcheck="true" autocomplete="off" placeholder="Type your answer here.">' + esc(txt) + '</textarea><div class="mtwcr"><span id="mtwc' + t + '" class="mtwc' + (n >= min ? " ok" : "") + '">' + n + (n === 1 ? " word" : " words") + '</span><span class="hint">Write at least ' + min + " words.</span></div></div></div>";
    foot.innerHTML = c.tasks.map(function (x, i) { var k = i + 1, wc = words(M.wr[k] || ""); return '<button type="button" class="mtfu' + (k === t ? " cur" : "") + '" data-act="mtwtask" data-v="' + k + '"><b>' + esc(x.title) + "</b> <span>" + wc + " words</span></button>"; }).join("") + '<span class="mtnavs"><button type="button" class="btn" id="mtfinish" data-act="mtfinish">Finish Writing</button></span>';
  }
  function rules() {
    return '<ul class="exlist"><li><b>Listening:</b> about 30 minutes of recording plus 2 minutes to check your answers. You hear it once. The recording cannot be paused. The questions of each part appear while you listen, and you can move between questions freely.</li>' +
      '<li><b>Reading:</b> 60 minutes, 3 sections, 40 questions. You can go back and forth.</li><li><b>Writing:</b> 60 minutes, typed here. Task 1 (at least 150 words) and Task 2 (at least 250 words). A word counter is shown. Spell check and tools such as Grammarly are allowed.</li><li><b>Speaking:</b> 11 to 14 minutes, recorded with your microphone in three parts.</li>' +
      '<li><b>Breaks:</b> you can take a break <b>only between sections</b>, for example after Listening and before Reading. The next section starts only when you press its Start button. Once a section has started, its clock cannot be stopped.</li><li>Have pen and paper ready for notes. Do not use a dictionary or a translator.</li></ul>';
  }
  function waitHtml() {
    var st = M.st, s = st.stage, first = s === "listening", brk = !first;
    var lim = st.limit_secs, mins = s === "listening" ? "about 32 minutes (the recording and 2 minutes to check)" : s === "speaking" ? "11 to 14 minutes" : Math.round(lim / 60) + " minutes";
    var info = {
      listening: "You will hear four recordings once only. Questions appear on the screen as each part starts. There is no pause button.",
      reading: "Three sections, 40 questions. The passage is on the left and the questions are on the right.",
      writing: "Task 1 is a letter (at least 150 words) and Task 2 is an essay (at least 250 words). You type your answers here.",
      speaking: "Three parts. You will hear the examiner's questions and record your answers with your microphone."
    }[s];
    var h = '<div class="panel"><h2>' + (first ? "Before you start: Listening" : "Next: " + NAMES[s]) + "</h2>";
    if (brk) {
      h += '<div class="mtbreak"><p><b>' + NAMES[ORDER[ORDER.indexOf(s) - 1]] + ' is finished and saved.</b></p><p>You can take a break now: coffee, water, stretch. <b>The ' + NAMES[s] + ' clock does not run until you press Start.</b></p><p class="mtbt">Break time so far: <b id="mtbk">0:00</b></p></div>';
    }
    h += "<p>" + info + "</p><p>Time for this section: <b>" + mins + "</b>.</p>";
    if (first) h += rules() + '<p>Put on your headphones. Press the button to hear a short sound, and set the volume. Then press Start.</p><div class="acts"><button type="button" class="btn sec" data-act="mtbeep">Play a test sound</button><label class="mtvol">Volume <input type="range" min="0" max="100" value="' + Math.round((M.vol == null ? 0.8 : M.vol) * 100) + '" id="mtvol"></label></div>';
    h += (M.err ? '<p class="err">' + esc(M.err) + "</p>" : "") + '<div class="acts"><button type="button" class="btn" data-act="mtstart"' + (M.sub === "starting" ? " disabled" : "") + ">" + (M.sub === "starting" ? "Starting…" : "Start " + NAMES[s]) + "</button></div>";
    if (!first) h += '<p class="hint">After you press Start the clock begins and cannot be paused.</p>';
    return h + "</div>";
  }
  function startBreak() {
    clearInterval(M.bk); var st = M.st; if (!st || !st.prev_end) return;
    var pe = new Date(st.prev_end).getTime();
    var f = function () { var n = document.getElementById("mtbk"); if (n) n.textContent = mmss((nowMs() - pe) / 1000); else clearInterval(M.bk); };
    f(); M.bk = setInterval(f, 1000);
  }
  function doneHtml() {
    return '<div class="panel"><h2>You finished the test</h2><p>Well done. Everything has been saved. Listening and Reading are marked from the answer key. Your teacher will go through your Writing and Speaking with you.</p><div class="acts"><button type="button" class="btn" data-act="mtleave">' + (M.st && M.st.is_test ? "Back" : "Back to my page") + "</button></div></div>";
  }

  /* ------------------------------------------------------------ section buttons */
  function start() {
    M.sub = "starting"; M.err = ""; paint();
    var unlock = null;
    if (M.st.stage === "listening") { prepAudio().catch(function () { }); try { var a = M.audio || (M.audio = new Audio()); } catch (e) { } }
    rpc("mt_start_section", { p_attempt: M.attId }).then(function (st) {
      M.sub = ""; adopt0(st);
    }, function (e) { M.sub = ""; M.err = e.message || "Could not start."; paint(); });
  }
  function adopt0(st) {
    M.st = st; M.skew = new Date(st.now).getTime() - Date.now(); M.u = 0; M.task = 1;
    if (st.stage === "listening") {
      M.phase = "run"; paint();
      playFrom(0).catch(function (e) { M.phase = "resume"; M.err = "The recording could not start. Press Continue."; paint(); });
      fin(false);
    } else adopt(st);
  }
  function finish() {
    var st = M.st, sec = st.stage, us = units(), total = 0, done = 0;
    if (sec === "listening" || sec === "reading") { us.forEach(function (u) { unitQs(u).forEach(function (n) { total++; if (answered(n)) done++; }); }); }
    var msg = sec === "writing" ? "Finish the Writing section? You cannot come back to it." : "You have answered " + done + " of " + total + " questions. Finish " + NAMES[sec] + "? You cannot come back to it.";
    A().ask(msg, "Yes, finish").then(function (ok) {
      if (!ok) return; M.phase = "closing"; stopClock(); stopAudio(); paint();
      flush().then(function () { return rpc("mt_finish_section", { p_attempt: M.attId }); }).then(function (s2) { M.dirty = {}; M.wdirty = {}; M.ans = {}; M.wr = {}; adopt(s2); },
        function (e) { M.phase = "run"; M.err = e.message; paint(); alertMsg(e.message); });
    });
  }
  function alertMsg(s) { setMsg(s); }

  /* ------------------------------------------------------------ speaking */
  function startSpeaking() {
    var c = content(), done = {}; (M.st.recorded || []).forEach(function (x) { done[x.part + ":" + x.q] = 1; });
    var steps = [];
    c.p1.qs.forEach(function (q, i) { steps.push({ part: 1, q: i, text: q.text, clip: q.clip, max: c.p1.secs || 45, first: i === 0 }); });
    steps.push({ part: 2, q: 0, text: "", clip: c.p2.clip, max: c.p2.max || 120, prep: c.p2.prep || 60, first: true });
    c.p3.qs.forEach(function (q, i) { steps.push({ part: 3, q: i, text: q.text, clip: q.clip, max: c.p3.secs || 90, first: i === 0 }); });
    M.sp = { steps: steps.filter(function (s) { return !done[s.part + ":" + s.q]; }), i: 0, ph: "mic", err: "", left: 0 };
    if (!M.sp.steps.length) return finishSpeaking();
    paint();
  }
  function spPaint(el, head) {
    var sp = M.sp, st = M.st, c = content(), s = sp.steps[sp.i], h = "";
    var box = function (inner) { return head(esc(st.title) + (st.is_test ? " · test attempt" : ""), "Speaking") + '<main class="mtpage">' + inner + "</main>"; };
    if (sp.ph === "mic") h = '<div class="panel"><h2>Speaking</h2><p>First, we need your microphone. Quick check: say your name. The bar moves when the microphone hears you.</p><div class="exmeter" aria-hidden="true"><i id="exlvl"></i></div><p class="hint" id="exheard">' + (M.stream ? "Waiting for your voice…" : "") + "</p>" + (sp.err ? '<p class="err">' + esc(sp.err) + "</p>" : "") + '<div class="acts">' + (M.stream ? '<button type="button" class="btn" data-act="mtspgo">Continue</button>' : '<button type="button" class="btn" data-act="mtspmic">Use my microphone</button>') + "</div></div>";
    else if (sp.ph === "intro") h = '<div class="panel"><h2>Part ' + s.part + "</h2><p>" + esc(s.part === 1 ? c.p1.intro : s.part === 2 ? c.p2.intro : c.p3.intro) + '</p><div class="acts"><button type="button" class="btn" data-act="mtspgo">Start Part ' + s.part + "</button></div></div>";
    else if (sp.ph === "prep") h = '<div class="panel"><h2>Part 2</h2><div class="mtcard"><h3>' + esc(c.p2.card.title) + "</h3><ul>" + c.p2.card.lines.map(function (l) { return "<li>" + esc(l) + "</li>"; }).join("") + "</ul><p>" + esc(c.p2.card.end) + '</p></div><p class="exgetready">You have <b id="exleft">' + mmss(sp.left) + '</b> to prepare. Use your pen and paper to make notes. Recording starts automatically.</p><div class="acts"><button type="button" class="btn sec" data-act="mtspgo">I am ready, start speaking</button></div></div>';
    else if (sp.ph === "ask" || sp.ph === "rec") {
      h = '<div class="panel"><div class="exmeta"><span>Part ' + s.part + "</span></div>" + (s.part === 2 ? '<div class="mtcard"><h3>' + esc(c.p2.card.title) + "</h3><ul>" + c.p2.card.lines.map(function (l) { return "<li>" + esc(l) + "</li>"; }).join("") + "</ul><p>" + esc(c.p2.card.end) + "</p></div>" : '<p class="exstem">' + esc(s.text) + "</p>") +
        (sp.ph === "ask" ? '<p class="exgetready">The examiner is asking the question…</p><div class="acts"><button type="button" class="btn sec" data-act="mtspgo">Skip the audio and answer</button></div>' :
          '<p class="exrecline"><span class="exdot" aria-hidden="true"></span><b>Recording.</b> Speak now. Time left: <b id="exleft">' + mmss(sp.left) + '</b></p><div class="exmeter" aria-hidden="true"><i id="exlvl"></i></div><div class="acts"><button type="button" class="btn" id="exstop" data-act="mtspstop" disabled>' + (s.part === 2 ? "I have finished" : "Next question") + "</button></div>") + "</div>";
    }
    else if (sp.ph === "saving") h = '<div class="panel"><h2>Saving your answer…</h2><p class="hint">Please wait. Do not close this page.</p></div>';
    else if (sp.ph === "retry") h = '<div class="panel"><h2>The upload did not work</h2><p class="err">' + esc(sp.err) + '</p><p>Your recording is still here. Check your internet, then try again.</p><div class="acts"><button type="button" class="btn" data-act="mtspretry">Try again</button></div></div>';
    el.innerHTML = box(h);
    if ((sp.ph === "mic" || sp.ph === "rec") && M.stream) meter(); else unmeter();
  }
  function spGo() {
    var sp = M.sp; sp.err = "";
    if (sp.ph === "mic") { sp.i = 0; sp.ph = "intro"; return spPaint2(); }
    var s = sp.steps[sp.i];
    if (sp.ph === "intro") return s.part === 2 ? spPrep() : spAsk();
    if (sp.ph === "prep") { clearInterval(M.spt); return spRecord(); }
    if (sp.ph === "ask") { stopClip(); return spRecord(); }
  }
  function spPaint2() { paint(); }
  function spNext() {
    var sp = M.sp; sp.i++;
    if (sp.i >= sp.steps.length) return finishSpeaking();
    var s = sp.steps[sp.i], prev = sp.steps[sp.i - 1];
    if (s.part !== prev.part) { sp.ph = "intro"; return paint(); }
    if (s.part === 2) return spPrep(); spAsk();
  }
  function spAsk() {
    var sp = M.sp, s = sp.steps[sp.i]; sp.ph = "ask"; paint();
    if (!s.clip) return spRecord();
    A().sb.storage.from("mock-audio").createSignedUrl(s.clip, 3600).then(function (r) {
      if (r.error || sp.ph !== "ask") throw r.error || 0;
      var a = M.clip = new Audio(r.data.signedUrl); a.onended = function () { if (sp.ph === "ask") spRecord(); }; a.onerror = function () { if (sp.ph === "ask") spRecord(); }; return a.play();
    }).catch(function () { if (sp.ph === "ask") spRecord(); });
  }
  function stopClip() { if (M.clip) { M.clip.onended = null; M.clip.onerror = null; try { M.clip.pause(); } catch (e) { } M.clip = null; } }
  function spPrep() {
    var sp = M.sp, s = sp.steps[sp.i]; sp.ph = "prep"; sp.left = s.prep; sp.t0 = Date.now(); paint(); stopClip();
    clearInterval(M.spt);
    M.spt = setInterval(function () {
      sp.left = s.prep - (Date.now() - sp.t0) / 1000; var n = document.getElementById("exleft"); if (n) n.textContent = mmss(sp.left);
      if (sp.left <= 0) { clearInterval(M.spt); spRecord(); }
    }, 250);
  }
  function mimeType() { var c = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"]; for (var i = 0; i < c.length; i++) if (MediaRecorder.isTypeSupported(c[i])) return c[i]; return ""; }
  function spRecord() {
    var sp = M.sp, s = sp.steps[sp.i], chunks = [], mime = mimeType(); stopClip(); clearInterval(M.spt);
    try { M.rec = mime ? new MediaRecorder(M.stream, { mimeType: mime }) : new MediaRecorder(M.stream); } catch (e) { sp.err = "Recording could not start. Please tell your teacher."; sp.ph = "retry"; return paint(); }
    M.rec.ondataavailable = function (ev) { if (ev.data && ev.data.size) chunks.push(ev.data); };
    M.rec.onstop = function () { var type = (M.rec.mimeType || mime || "audio/webm").split(";")[0]; sp.blob = new Blob(chunks, { type: type }); sp.ms = Date.now() - sp.t1; spUpload(); };
    M.rec.start(1000); sp.ph = "rec"; sp.t1 = Date.now(); sp.left = s.max; paint();
    M.spt = setInterval(function () {
      var used = (Date.now() - sp.t1) / 1000; sp.left = s.max - used; var n = document.getElementById("exleft"); if (n) n.textContent = mmss(sp.left);
      var b = document.getElementById("exstop"); if (b && used >= 2) b.disabled = false;
      if (sp.left <= 0) spStop();
    }, 250);
  }
  function spStop() { clearInterval(M.spt); if (M.rec && M.rec.state !== "inactive") { M.sp.ph = "saving"; paint(); M.rec.stop(); } }
  function spUpload() {
    var sp = M.sp, s = sp.steps[sp.i], blob = sp.blob; sp.ph = "saving"; paint();
    var ext = /mp4/.test(blob.type) ? "mp4" : (/ogg/.test(blob.type) ? "ogg" : "webm"), path = M.attId + "/" + s.part + "-" + s.q + "-" + Date.now() + "." + ext;
    A().sb.storage.from("mock-recordings").upload(path, blob, { contentType: blob.type, upsert: false }).then(function (r) {
      if (r.error) throw r.error; return rpc("mt_record", { p_attempt: M.attId, p_part: s.part, p_q: s.q, p_path: path, p_mime: blob.type, p_ms: sp.ms });
    }).then(function () { sp.blob = null; spNext(); }, function (e) { sp.ph = "retry"; sp.err = e.message || "The upload did not work."; paint(); });
  }
  function finishSpeaking() {
    clearInterval(M.spt); releaseStream(); M.phase = "closing"; paint();
    rpc("mt_finish_section", { p_attempt: M.attId }).then(function (s2) { M.my = null; adopt(s2); }, function (e) { M.phase = "error"; M.err = e.message; paint(); });
  }
  function getMic() {
    var sp = M.sp; if (!navigator.mediaDevices || !window.MediaRecorder) { sp.err = "This browser cannot record. Please use Chrome."; return paint(); }
    navigator.mediaDevices.getUserMedia({ audio: true }).then(function (s) { M.stream = s; sp.err = ""; paint(); }, function () { sp.err = "We could not use your microphone. Please allow it in the browser, then try again."; paint(); });
  }
  function meter() {
    if (M.mt || !M.stream) return;
    try {
      var AC = window.AudioContext || window.webkitAudioContext; M.ac = new AC(); if (M.ac.resume) M.ac.resume();
      var src = M.ac.createMediaStreamSource(M.stream), an = M.ac.createAnalyser(); an.fftSize = 512; src.connect(an); var buf = new Uint8Array(an.fftSize), heard = 0;
      M.mt = setInterval(function () {
        an.getByteTimeDomainData(buf); var pk = 0; for (var i = 0; i < buf.length; i++) { var d = Math.abs(buf[i] - 128) / 128; if (d > pk) pk = d; }
        var bar = document.getElementById("exlvl"); if (bar) bar.style.width = Math.min(100, Math.round(pk * 220)) + "%";
        if (pk > 0.06) heard++; var h = document.getElementById("exheard"); if (h && heard > 3) h.textContent = "We can hear you. Your microphone is working.";
      }, 80);
    } catch (e) { M.mt = 0; }
  }
  function unmeter() { if (M.mt) { clearInterval(M.mt); M.mt = 0; } if (M.ac) { try { M.ac.close(); } catch (e) { } M.ac = null; } }
  function releaseStream() { unmeter(); stopClip(); clearInterval(M.spt); if (M.rec && M.rec.state === "recording") { M.rec.onstop = null; try { M.rec.stop(); } catch (e) { } } if (M.stream) { M.stream.getTracks().forEach(function (t) { t.stop(); }); M.stream = null; } }

  /* ------------------------------------------------------------ clicks */
  function click(a, id, v) {
    if (a.indexOf("mt") !== 0 || a.indexOf("mtad") === 0) return false;
    if (a === "mtopen") { location.hash = "#/mt/open/" + id; return true; }
    if (a === "mtcont") { location.hash = "#/mt/" + id; return true; }
    if (a === "mtbegin") { startAttempt(); return true; }
    if (a === "mtleave") { leave(); return true; }
    if (a === "mtbeep") { beep(); return true; }
    if (a === "mtstart") { start(); return true; }
    if (a === "mtresume") { var s0 = (nowMs() - new Date(M.st.started_at).getTime()) / 1000; M.phase = "run"; M.err = ""; paint(); playFrom(s0).catch(function () { M.phase = "resume"; M.err = "The recording could not start."; paint(); }); return true; }
    if (a === "mtunit") { M.u = Number(v); paintRun(); return true; }
    if (a === "mtprev") { if (M.u > 0) { M.u--; paintRun(); } return true; }
    if (a === "mtnext") { if (M.u < units().length - 1) { M.u++; paintRun(); } return true; }
    if (a === "mtgo") { var el = document.getElementById("q-" + v) || document.querySelector('[data-q="' + v + '"]'); if (el) { el.scrollIntoView({ behavior: "smooth", block: "center" }); var inp = el.querySelector ? (el.querySelector("input,select") || el) : el; if (inp && inp.focus) inp.focus({ preventScroll: true }); } return true; }
    if (a === "mtwtask") { M.task = Number(v); paintRun(); return true; }
    if (a === "mtfinish") { finish(); return true; }
    if (a === "mtspmic") { getMic(); return true; }
    if (a === "mtspgo") { spGo(); return true; }
    if (a === "mtspstop") { spStop(); return true; }
    if (a === "mtspretry") { spUpload(); return true; }
    return false;
  }
  document.addEventListener("input", function (e) { if (e.target && e.target.id === "mtvol") { M.vol = Number(e.target.value) / 100; if (M.audio) M.audio.volume = M.vol; } });
  window.addEventListener("hashchange", function () { if (M.key && !/^#\/mt\//.test(location.hash)) { teardown(); M.key = null; } });
  window.CLEAR_MT = { page: page, click: click, ensure: ensure, reset: reset, studentTab: studentTab, attention: attention };
})();
