/* CLEAR app: level exam, student side. The written part is marked on the server (the answer key never reaches the browser),
   the speaking part is recorded and uploaded task by task. The teacher marks it in the Assessment Hub (assess.js).
   Plugs into app.js through window.CLEAR_EX. */
(function () {
  "use strict";
  var E = { my: null, loading: false, res: {}, attId: null, st: null, phase: "load", err: "", queue: [], qi: 0, cur: null, left: 0, timer: 0, pending: [], failed: [], steps: [], si: 0, stream: null, cam: false, rec: null, blob: null, sub: "", fig: null, unlock: null, ev: [] };
  function A() { return window.__clear.api(); }
  function esc(s) { return A().esc(s); }
  function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function ar(t) { return '<span class="exar" dir="rtl" lang="ar">' + esc(t) + "</span>"; }
  function rpc(name, args, tries) {
    tries = tries || 3;
    return A().sb.rpc(name, args).then(function (r) {
      if (r.error) { if (r.error.code === "22023" || tries <= 1) throw r.error; return wait(800).then(function () { return rpc(name, args, tries - 1); }); }
      return r.data;
    }, function (e) { if (tries <= 1) throw e; return wait(800).then(function () { return rpc(name, args, tries - 1); }); });
  }
  function mmss(s) { s = Math.max(0, Math.ceil(s)); return Math.floor(s / 60) + ":" + ("0" + (s % 60)).slice(-2); }
  function dt(i) { return A().fmtDT(i); }

  /* ------------------------------------------------------------ the Exams tab on the student's screen */
  function ensure() {
    if (E.my !== null || E.loading) return; E.loading = true;
    rpc("ax_my_exams", {}).then(function (list) {
      E.my = list || [];
      return Promise.all(E.my.filter(function (x) { return x.kind === "attempt" && x.stage === "submitted"; }).map(function (x) { return rpc("ax_result", { p_attempt: x.attempt_id }).then(function (r) { E.res[x.attempt_id] = r; }, function () {}); }));
    }).then(function () { E.loading = false; A().render(); }, function () { E.loading = false; E.my = []; });
  }
  function reset() { E.my = null; E.res = {}; E.loading = false; }
  function count() { return E.my ? E.my.length : 0; }
  function attention() { return !!(E.my && E.my.some(function (x) { return x.kind === "unlock" || (x.kind === "attempt" && x.stage !== "submitted"); })); }
  function studentTab() {
    if (!E.my || !E.my.length) return "";
    var cards = E.my.map(function (x) {
      if (x.kind === "unlock") {
        return '<div class="card"><div class="l1"><span class="t">' + esc(x.title) + '</span><span class="pill ok">Ready to start</span></div><span class="hint">Your teacher has opened this exam for you until ' + esc(dt(x.expires_at)) + '. Find a quiet place, use headphones if you can, and allow about 45 minutes.</span>' +
          '<div class="acts"><button type="button" class="btn" data-act="exunlock" data-id="' + x.unlock_id + '">Open the exam</button></div></div>';
      }
      if (x.stage !== "submitted") return '<div class="card"><div class="l1"><span class="t">' + esc(x.title) + '</span><span class="pill warn">Not finished</span></div><span class="hint">You started this exam on ' + esc(dt(x.at)) + '.</span><div class="acts"><button type="button" class="btn" data-act="exopen" data-id="' + x.attempt_id + '">Continue the exam</button></div></div>';
      var r = E.res[x.attempt_id];
      if (!r) return '<div class="card"><div class="l1"><span class="t">' + esc(x.title) + '</span></div><span class="hint">Loading your result…</span></div>';
      var rel = r.released;
      return '<div class="card"><div class="l1"><span class="t">' + esc(x.title) + '</span><span class="pill ' + (rel ? (r.outcome === "pass" ? "ok" : "warn") : "") + '">' + (rel ? (r.outcome === "pass" ? "Pass" : "Needs practice") : "Waiting for your teacher") + "</span></div>" +
        '<span class="hint">Written part: ' + (r.vocab + r.grammar) + " of " + (r.vocab_of + r.grammar_of) + " questions correct (vocabulary " + r.vocab + " of " + r.vocab_of + ", grammar " + r.grammar + " of " + r.grammar_of + ").</span>" +
        (rel ? '<p style="margin:6px 0 0"><b>Speaking: ' + r.spoken + " of 50</b> · <b>Total: " + r.overall + " of 100</b> <span class=\"hint\">(pass mark " + r.pass_mark + ')</span></p><span class="hint">Fluency ' + r.fluency + " · Range " + r.range + " · Accuracy " + r.accuracy + " · Pronunciation " + r.pronunciation + " · Clarity " + r.clarity + "</span>" +
          (r.feedback ? '<p class="exfb">' + esc(r.feedback).replace(/\n/g, "<br>") + "</p>" : "") : '<span class="hint">Your teacher is listening to your speaking. The speaking points, your total and your feedback appear here when they are ready.</span>') + "</div>";
    }).join("");
    return '<div class="panel"><div class="sec"><h3>Your level exams</h3><div class="cards">' + cards + "</div></div></div>";
  }

  /* ------------------------------------------------------------ the exam page */
  function page(r) {
    var key = (r.a || "") + "/" + (r.b || "");
    if (E.key !== key) { stop(); E.key = key; E.phase = "load"; E.err = ""; E.attId = null; E.unlock = null; E.st = null; setTimeout(function () { boot(r); }, 0); }
    setTimeout(paint, 0);
    return '<main class="exwrap" id="axx" aria-live="polite"></main>';
  }
  function boot(r) {
    if (r.a === "unlock") { E.unlock = r.b; E.phase = "intro0"; return paint(); }
    E.attId = r.a;
    rpc("ax_state", { p_attempt: r.a }).then(function (st) { E.st = st; enter(); }, function (e) { E.phase = "error"; E.err = e.message || "This exam cannot be opened."; paint(); });
  }
  function enter() {
    var st = E.st; listen(true);
    if (st.stage === "written") {
      E.queue = st.items.filter(function (i) { return st.answers[i.id] === undefined; }); E.qi = 0;
      if (!E.queue.length) return finishWritten();
      E.phase = Object.keys(st.answers).length ? "wresume" : "wintro"; return paint();
    }
    if (st.stage === "oral") return enterOral();
    rpc("ax_result", { p_attempt: st.attempt_id }).then(function (r) { E.fig = r; E.phase = "done"; paint(); }, function (e) { E.phase = "error"; E.err = e.message; paint(); });
  }
  function startAttempt() {
    E.sub = "starting"; paint();
    rpc("ax_start", { p_unlock: E.unlock, p_agent: navigator.userAgent }).then(function (id) { E.attId = id; location.hash = "#/exam/" + id; }, function (e) { E.sub = ""; E.err = e.message; paint(); });
  }
  function leave() { stop(); listen(false); E.key = null; E.my = null; location.hash = "#/"; }

  /* ------------------------------------------------------------ integrity signals (light) */
  function listen(on) {
    if (E.lst === on) return; E.lst = on;
    var f = E.fn || (E.fn = {
      vis: function () { if (document.hidden && E.attId) rpc("ax_event", { p_attempt: E.attId, p_kind: "tab_hidden", p_detail: E.phase }, 1).catch(function () {}); },
      cp: function (e) { if (E.phase === "written") { e.preventDefault(); if (E.attId) rpc("ax_event", { p_attempt: E.attId, p_kind: e.type, p_detail: "" }, 1).catch(function () {}); } }
    });
    var m = on ? "addEventListener" : "removeEventListener";
    document[m]("visibilitychange", f.vis); document[m]("copy", f.cp); document[m]("paste", f.cp); document[m]("contextmenu", f.cp);
  }

  /* ------------------------------------------------------------ written part */
  function hash(s) { var h = 2166136261; for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  function perm(n, key) {
    var seed = hash(key), r = function () { seed |= 0; seed = seed + 0x6D2B79F5 | 0; var t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
    var a = []; for (var i = 0; i < n; i++) a.push(i); for (var j = n - 1; j > 0; j--) { var k = Math.floor(r() * (j + 1)), t = a[j]; a[j] = a[k]; a[k] = t; } return a;
  }
  function nextQ() {
    clearInterval(E.timer);
    if (E.qi >= E.queue.length) return finishWritten();
    var it = E.queue[E.qi]; E.cur = { it: it, perm: perm(it.options.length, E.attId + it.id), t0: Date.now() }; E.left = E.st.secs_per_q; E.phase = "q"; paint(); armTimer();
  }
  function armTimer() {
    clearInterval(E.timer);
    E.timer = setInterval(function () {
      E.left = E.st.secs_per_q - (Date.now() - E.cur.t0) / 1000;
      var bar = document.getElementById("exbar"), num = document.getElementById("exleft");
      if (bar) bar.style.width = Math.max(0, E.left / E.st.secs_per_q * 100) + "%"; if (num) num.textContent = Math.max(0, Math.ceil(E.left));
      if (E.left <= 0) pick(-1);
    }, 200);
  }
  function pick(k) {
    if (!E.cur || E.cur.done) return; E.cur.done = true; clearInterval(E.timer);
    var it = E.cur.it, orig = k < 0 ? null : E.cur.perm[k], ms = Date.now() - E.cur.t0, args = { p_attempt: E.attId, p_item: it.id, p_choice: orig, p_ms: ms };
    E.pending.push(rpc("ax_answer", args).catch(function (e) { if (!/closed/i.test(e.message || "")) E.failed.push(args); }));
    E.qi++; nextQ();
  }
  function finishWritten() {
    clearInterval(E.timer); E.phase = "wsaving"; paint();
    Promise.all(E.pending).then(function () {
      var again = E.failed.splice(0); return Promise.all(again.map(function (a) { return rpc("ax_answer", a).catch(function () {}); }));
    }).then(function () { return rpc("ax_finish_written", { p_attempt: E.attId }); }).then(function (f) { E.fig = f; E.phase = "wdone"; paint(); },
      function (e) { E.phase = "error"; E.err = e.message || "We could not save your answers. Please tell your teacher."; paint(); });
  }

  function skipWritten() {
    var total = E.st.items.length, left = E.queue.length - (E.phase === "q" ? E.qi : 0), done = total - left, was = E.phase === "q" ? E.left : null;
    if (E.phase === "q") clearInterval(E.timer);
    A().ask("You have answered " + done + " of " + total + " written questions. If you skip, the questions you have not answered count as wrong, and you cannot come back to them. Skip the rest of the written part?", "Yes, skip it").then(function (ok) {
      if (!ok) { if (E.phase === "q" && !E.cur.done) { E.cur.t0 = Date.now() - (E.st.secs_per_q - was) * 1000; armTimer(); } return; }
      if (E.cur) E.cur.done = true; clearInterval(E.timer); E.skW = true;
      rpc("ax_event", { p_attempt: E.attId, p_kind: "skip_written", p_detail: "answered " + done + " of " + total }, 1).catch(function () { }).then(finishWritten);
    });
  }
  function skipOral() {
    var before = E.st.recorded.length, total = before + E.steps.length, done = before + E.si;
    A().ask("You have recorded " + done + " of " + total + " speaking answers. If you skip, the tasks you have not recorded will have no answer, and you cannot come back to them. Skip the rest and submit the exam?", "Yes, submit now").then(function (ok) {
      if (!ok) return; E.skO = true; stop();
      rpc("ax_event", { p_attempt: E.attId, p_kind: "skip_oral", p_detail: "recorded " + done + " of " + total }, 1).catch(function () { }).then(finishAll);
    });
  }

  /* ------------------------------------------------------------ speaking part */
  function enterOral() {
    var st = E.st, done = {}; st.recorded.forEach(function (x) { done[x.task_id + ":" + x.q_index] = 1; });
    E.steps = []; st.tasks.forEach(function (t) {
      var qs = t.kind === "roleplay" && Array.isArray(t.questions) ? t.questions : [null];
      qs.forEach(function (q, i) { if (!done[t.id + ":" + i]) E.steps.push({ t: t, q: i, text: q }); });
    });
    E.si = 0; E.phase = E.steps.length ? "mic" : "ofinish"; paint(); if (!E.steps.length) finishAll();
  }
  function mic(cam) {
    E.cam = !!cam; E.sub = "asking"; paint();
    var want = cam ? { audio: true, video: { facingMode: "user", width: 640 } } : { audio: true };
    if (!navigator.mediaDevices || !window.MediaRecorder) { E.sub = ""; E.err = "This browser cannot record. Please open the exam in Chrome, or tell your teacher."; return paint(); }
    navigator.mediaDevices.getUserMedia(want).then(function (s) { E.stream = s; E.sub = ""; E.err = ""; E.phase = "oready"; paint(); },
      function () { E.sub = ""; E.err = "We could not use your microphone" + (cam ? " or camera" : "") + ". Please allow it in the browser, then try again."; paint(); });
  }
  function step() { return E.steps[E.si]; }
  function startStep() {
    stop(); if (E.si >= E.steps.length) return finishAll();
    var s = step(), prep = s.q === 0 ? s.t.prep_sec : 5; E.blob = null; E.sub = ""; E.err = ""; E.phase = "prep"; E.left = prep; E.t0 = Date.now(); paint();
    E.timer = setInterval(function () {
      E.left = prep - (Date.now() - E.t0) / 1000; var n = document.getElementById("exleft"); if (n) n.textContent = mmss(E.left);
      if (E.left <= 0) record();
    }, 250);
  }
  function pickMime() {
    var c = E.cam ? ["video/webm;codecs=vp8,opus", "video/webm", "video/mp4"] : ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];
    for (var i = 0; i < c.length; i++) if (MediaRecorder.isTypeSupported(c[i])) return c[i]; return "";
  }
  function record() {
    stop(); var s = step(), chunks = [], mime = pickMime();
    try { E.rec = mime ? new MediaRecorder(E.stream, { mimeType: mime }) : new MediaRecorder(E.stream); } catch (e) { E.err = "Recording could not start. Please tell your teacher."; E.phase = "error"; return paint(); }
    E.rec.ondataavailable = function (ev) { if (ev.data && ev.data.size) chunks.push(ev.data); };
    E.rec.onstop = function () { var type = (E.rec.mimeType || mime || "audio/webm").split(";")[0]; E.blob = new Blob(chunks, { type: type }); E.ms = Date.now() - E.t0; upload(); };
    E.rec.start(1000); E.phase = "rec"; E.t0 = Date.now(); E.left = s.t.max_sec; paint();
    E.timer = setInterval(function () {
      var used = (Date.now() - E.t0) / 1000; E.left = s.t.max_sec - used; var n = document.getElementById("exleft"); if (n) n.textContent = mmss(E.left);
      var b = document.getElementById("exstop"); if (b && used >= 3) b.disabled = false;
      if (E.left <= 0) endRec();
    }, 250);
  }
  function endRec() { clearInterval(E.timer); if (E.rec && E.rec.state !== "inactive") { E.phase = "saving"; paint(); E.rec.stop(); } }
  function upload() {
    var s = step(), blob = E.blob; E.phase = "saving"; E.sub = ""; paint();
    var ext = /mp4/.test(blob.type) ? "mp4" : (/ogg/.test(blob.type) ? "ogg" : "webm"), path = E.attId + "/" + s.t.id + "-" + s.q + "-" + Date.now() + "." + ext;
    A().sb.storage.from("exam-recordings").upload(path, blob, { contentType: blob.type, upsert: false }).then(function (r) {
      if (r.error) throw r.error; return rpc("ax_record", { p_attempt: E.attId, p_task: s.t.id, p_q: s.q, p_path: path, p_mime: blob.type, p_video: E.cam, p_ms: E.ms });
    }).then(function () { E.si++; E.blob = null; startStep(); }, function (e) { E.phase = "retry"; E.err = e.message || "The upload did not work."; paint(); });
  }
  function finishAll() {
    stop(); E.phase = "wsaving"; paint();
    rpc("ax_finish", { p_attempt: E.attId }).then(function (f) { releaseStream(); E.fig = f; return rpc("ax_result", { p_attempt: E.attId }); }).then(function (r) { E.fig = r; E.phase = "done"; E.my = null; paint(); },
      function (e) { E.phase = "error"; E.err = e.message || "We could not finish. Please tell your teacher."; paint(); });
  }
  function stop() { clearInterval(E.timer); if (E.rec && E.rec.state === "recording") { E.rec.onstop = null; try { E.rec.stop(); } catch (e) { } } }
  function meter() {
    if (E.mt || !E.stream) return;
    try {
      var AC = window.AudioContext || window.webkitAudioContext; E.ac = new AC(); if (E.ac.resume) E.ac.resume();
      var src = E.ac.createMediaStreamSource(E.stream), an = E.ac.createAnalyser(); an.fftSize = 512; src.connect(an); var buf = new Uint8Array(an.fftSize), heard = 0;
      E.mt = setInterval(function () {
        an.getByteTimeDomainData(buf); var pk = 0; for (var i = 0; i < buf.length; i++) { var d = Math.abs(buf[i] - 128) / 128; if (d > pk) pk = d; }
        var bar = document.getElementById("exlvl"); if (bar) bar.style.width = Math.min(100, Math.round(pk * 220)) + "%";
        if (pk > 0.06) heard++; var h = document.getElementById("exheard"); if (h && heard > 3) h.textContent = "We can hear you. Your microphone is working.";
      }, 80);
    } catch (e) { E.mt = 0; }
  }
  function unmeter() { if (E.mt) { clearInterval(E.mt); E.mt = 0; } if (E.ac) { try { E.ac.close(); } catch (e) { } E.ac = null; } }
  function releaseStream() { unmeter(); if (E.stream) { E.stream.getTracks().forEach(function (t) { t.stop(); }); E.stream = null; } }

  /* ------------------------------------------------------------ painting */
  function paint() {
    var el = document.getElementById("axx"); if (!el) return; var st = E.st, h = "", ph = E.phase;
    var head = '<div class="exhead"><span class="exbrand">CLEAR English Academy</span>' + (st ? '<span class="exttl">' + esc(st.title) + (st.is_test ? " · test attempt" : "") + "</span>" : "") + "</div>";
    if (E.err && ph !== "error" && ph !== "retry") head += '<p class="err" role="alert">' + esc(E.err) + "</p>";
    if (ph === "load") h = "<p class=\"hint\">Loading…</p>";
    else if (ph === "error") h = '<div class="panel"><h2>Something went wrong</h2><p class="err">' + esc(E.err) + '</p><div class="acts"><button type="button" class="btn" data-act="exleave">Back to my page</button></div></div>';
    else if (ph === "intro0") h = '<div class="panel"><h2>Level exam</h2><p>Before you start, please read this.</p>' + intro() + '<div class="acts"><button type="button" class="btn" data-act="exbegin"' + (E.sub === "starting" ? " disabled" : "") + ">" + (E.sub === "starting" ? "Starting…" : "Start the exam now") + '</button><button type="button" class="btn sec" data-act="exleave">Not now</button></div><p class="hint">When you press Start, the exam opens and cannot be started again.</p></div>';
    else if (ph === "wintro") h = '<div class="panel"><h2>Written part</h2>' + intro() + '<div class="acts"><button type="button" class="btn" data-act="exgo">Start the written part</button><button type="button" class="btn sec" data-act="exskipw">Skip the written part</button></div></div>';
    else if (ph === "wresume") h = '<div class="panel"><h2>Welcome back</h2><p>You can continue where you stopped. ' + E.queue.length + ' questions are left.</p><div class="acts"><button type="button" class="btn" data-act="exgo">Continue</button><button type="button" class="btn sec" data-act="exskipw">Skip the rest of the written part</button></div></div>';
    else if (ph === "q") {
      var it = E.cur.it, total = st.items.length, n = total - E.queue.length + E.qi + 1, stem = esc(it.stem).replace(/_{3,}/g, '<span class="exgap">&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;</span>');
      h = '<div class="panel exq"><div class="exmeta"><span>Question ' + n + " of " + total + " · " + (it.section === "vocab" ? "Vocabulary" : "Grammar") + '</span><span class="extime"><b id="exleft">' + Math.max(0, Math.ceil(E.left)) + '</b> s</span></div><div class="exbarw"><div class="exbar" id="exbar" style="width:' + Math.max(0, E.left / st.secs_per_q * 100) + '%"></div></div>' +
        '<p class="exstem">' + stem + '</p><div class="exopts">' + E.cur.perm.map(function (o, k) { return '<button type="button" class="exopt" data-act="expick" data-v="' + k + '">' + esc(it.options[o]) + "</button>"; }).join("") + '</div><div class="acts"><button type="button" class="linkbtn" data-act="exskipw">Skip the rest of the written part</button></div></div>';
    }
    else if (ph === "wsaving") h = '<div class="panel"><h2>Saving…</h2><p class="hint">Please wait. Do not close this page.</p></div>';
    else if (ph === "wdone") h = '<div class="panel"><h2>Written part finished</h2><p>Well done. Next is the speaking part. You will record your voice. ' + ar("التالي هو جزء التحدث. سوف تسجّل صوتك.") + '</p><div class="acts"><button type="button" class="btn" data-act="exoral">Go to the speaking part</button></div></div>';
    else if (ph === "mic") h = '<div class="panel"><h2>Speaking part</h2><p>You will see ' + E.steps.length + ' short tasks. You get a little time to think, then the recording starts. Speak clearly. Do not read from a script.</p>' + ar("سترى مهام قصيرة. لديك وقت قصير للتفكير ثم يبدأ التسجيل. تحدّث بوضوح.") +
      '<p>First, we need your microphone. You can also turn the camera on. The camera is optional.</p>' + ar("نحتاج الآن إلى الميكروفون. الكاميرا اختيارية.") +
      '<div class="acts"><button type="button" class="btn" data-act="exmic" data-v="0"' + (E.sub === "asking" ? " disabled" : "") + '>Use my microphone</button><button type="button" class="btn sec" data-act="exmic" data-v="1"' + (E.sub === "asking" ? " disabled" : "") + ">Microphone and camera</button><button type=\"button\" class=\"btn sec\" data-act=\"exskipo\">Skip the speaking part and submit</button></div></div>";
    else if (ph === "oready") h = '<div class="panel"><h2>Your microphone is ready</h2><p>Quick check: say your name now. The bar below moves when the microphone hears you.</p><div class="exmeter" aria-hidden="true"><i id="exlvl"></i></div><p class="hint" id="exheard">Waiting for your voice…</p><p class="hint">Your browser shows a small red dot on the tab while the microphone is on. That is normal.</p><div class="acts"><button type="button" class="btn" data-act="exnext">Start the first task</button><button type="button" class="btn sec" data-act="exskipo">Skip the speaking part and submit</button></div></div>';
    else if (ph === "prep" || ph === "rec" || ph === "saving" || ph === "retry") h = taskHtml(ph);
    else if (ph === "done") h = doneHtml();
    el.innerHTML = head + h;
    if ((ph === "oready" || ph === "rec") && E.stream) meter(); else unmeter();
    if (ph === "rec" && E.cam && E.stream) { var v = document.getElementById("exprev"); if (v) { v.srcObject = E.stream; v.play().catch(function () { }); } }
  }
  function intro() {
    var s = E.st;
    return '<ul class="exlist"><li>Written part: ' + (s ? s.items.length : 50) + ' questions, one at a time. You have ' + (s ? s.secs_per_q : 30) + ' seconds for each. You cannot go back.</li><li>Then the speaking part: you record your voice for several short tasks.</li><li>Your teacher marks the speaking part. You see your written result at the end, and the rest when your teacher is ready.</li><li>Do not leave this page, and do not use a dictionary or a translator. This is the only way to see what you really know.</li></ul>' +
      ar("الجزء المكتوب: أسئلة واحدًا تلو الآخر، ولكل سؤال وقت محدد، ولا يمكن الرجوع. بعده جزء التحدث بالتسجيل الصوتي. لا تغادر الصفحة ولا تستخدم قاموسًا.");
  }
  function taskHtml(ph) {
    var s = step(), t = s.t, n = E.si + 1, tot = E.steps.length;
    var pic = t.kind === "image" ? (t.image_path ? '<img class="eximg" src="' + esc(A().cfgUrl() + "/storage/v1/object/public/exam-images/" + t.image_path) + '" alt="The picture for this task">' : '<p class="exctx">' + (E.st && E.st.is_test ? "Test attempt: the picture for this task has not been uploaded yet." : "The picture is not available. Please tell your teacher.") + "</p>") : "";
    var ctx = t.kind === "roleplay" && s.q === 0 && t.context ? '<p class="exctx">' + esc(t.context) + "</p>" : "";
    var prompt = t.kind === "roleplay" ? '<p class="exstem">' + esc(s.text) + "</p>" : "<p>" + esc(t.brief) + "</p>";
    var top = '<div class="exmeta"><span>Task ' + n + " of " + tot + " · " + esc(t.title) + "</span></div>";
    if (ph === "prep") return '<div class="panel">' + top + ctx + pic + prompt + '<p class="exgetready">' + (s.q === 0 ? "Get ready. Think about what you will say." : "Get ready.") + ' Recording starts in <b id="exleft">' + mmss(E.left) + '</b></p><div class="acts"><button type="button" class="btn" data-act="exrec">I am ready, start now</button><button type="button" class="btn sec" data-act="exskipo">Skip the rest and submit</button></div></div>';
    if (ph === "rec") return '<div class="panel">' + top + pic + prompt + '<p class="exrecline"><span class="exdot" aria-hidden="true"></span><b>Recording.</b> Speak now. ' + ar("جارٍ التسجيل… تحدّث الآن.") + ' Time left: <b id="exleft">' + mmss(E.left) + '</b></p><div class="exmeter" aria-hidden="true"><i id="exlvl"></i></div>' + (E.cam ? '<video id="exprev" class="exprev" muted playsinline></video>' : "") + '<div class="acts"><button type="button" class="btn" id="exstop" data-act="exstop" disabled>I have finished</button></div></div>';
    if (ph === "saving") return '<div class="panel">' + top + '<h2>Saving your answer…</h2><p class="hint">Please wait. Do not close this page.</p></div>';
    return '<div class="panel">' + top + '<h2>The upload did not work</h2><p class="err">' + esc(E.err) + '</p><p>Your recording is still here. Check your internet, then try again.</p><div class="acts"><button type="button" class="btn" data-act="exretry">Try again</button><button type="button" class="btn sec" data-act="exskipo">Skip the rest and submit</button></div></div>';
  }
  function doneHtml() {
    var f = E.fig || {}, isTest = E.st && E.st.is_test;
    return '<div class="panel"><h2>You finished the exam</h2><p>Written part: <b>' + ((f.vocab || 0) + (f.grammar || 0)) + " of " + ((f.vocab_of || 25) + (f.grammar_of || 25)) + ' questions correct</b> (vocabulary ' + (f.vocab || 0) + " of " + (f.vocab_of || 25) + ", grammar " + (f.grammar || 0) + " of " + (f.grammar_of || 25) + ").</p>" +
      (E.skW ? "<p class=\"hint\">You skipped part of the written part. The questions you did not answer count as wrong.</p>" : "") + (E.skO ? "<p class=\"hint\">You skipped part of the speaking part. Your teacher will review what you recorded.</p>" : "") + "<p>Your teacher is now listening to your speaking. The speaking points, your total and your feedback will appear in your Exams tab when they are ready.</p>" + ar("المعلم يستمع الآن إلى تحدثك. ستظهر النتيجة والملاحظات في صفحة الامتحانات عندما تكون جاهزة.") +
      (isTest ? '<p class="hint">This was a test attempt. Find it in the Assessment Hub under To review.</p>' : "") + '<div class="acts"><button type="button" class="btn" data-act="exleave">' + (isTest ? "Back to the Hub" : "Back to my page") + "</button></div></div>";
  }

  /* ------------------------------------------------------------ events */
  function click(a, id, v) {
    if (a.indexOf("ex") !== 0 || a === "exar") return false;
    if (a === "exunlock") { location.hash = "#/exam/unlock/" + id; return true; }
    if (a === "exopen") { location.hash = "#/exam/" + id; return true; }
    if (a === "exbegin") { startAttempt(); return true; }
    if (a === "exleave") { var test = E.st && E.st.is_test; stop(); listen(false); E.key = null; E.my = null; E.phase = "load"; location.hash = test ? "#/assessments/review" : (A().role() === "admin" ? "#/assessments" : "#/me"); return true; }
    if (a === "exgo") { nextQ(); return true; }
    if (a === "exskipw") { skipWritten(); return true; }
    if (a === "exskipo") { skipOral(); return true; }
    if (a === "expick") { pick(Number(v)); return true; }
    if (a === "exoral") { rpc("ax_state", { p_attempt: E.attId }).then(function (st) { E.st = st; enterOral(); }); return true; }
    if (a === "exmic") { mic(v === "1"); return true; }
    if (a === "exnext") { startStep(); return true; }
    if (a === "exrec") { record(); return true; }
    if (a === "exstop") { endRec(); return true; }
    if (a === "exretry") { upload(); return true; }
    return false;
  }
  window.addEventListener("hashchange", function () { if (E.key && !/^#\/exam\//.test(location.hash)) { stop(); releaseStream(); listen(false); E.key = null; } });
  window.CLEAR_EX = { page: page, click: click, ensure: ensure, reset: reset, studentTab: studentTab, count: count, attention: attention };
})();
