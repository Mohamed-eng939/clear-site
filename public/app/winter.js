/* CLEAR winter theme: falling snow, a Santa hat on the logo, snowy edges on boxes.
   One file for the website, the app and the placement test. It starts by itself from 28 Nov to 10 Jan,
   and anyone can switch it off or on with the snowflake button (remembered on that device). Off for print,
   for the slide show and for people who asked their device for less motion (they still get the hat and snow edges). */
(function () {
  "use strict";
  if (window.__clearWinter) return; window.__clearWinter = true;
  var KEY = "clear-winter", doc = document, root = doc.documentElement;

  function pref() { try { return localStorage.getItem(KEY); } catch (e) { return null; } }
  function inSeason() { var d = new Date(), m = d.getMonth(), n = d.getDate(); return m === 11 || (m === 0 && n <= 10) || (m === 10 && n >= 28); }
  function isOn() { if (typeof window.__wForce === "boolean") return window.__wForce; var p = pref(); return p === "on" || (p !== "off" && inSeason()); }
  function calm() { try { return window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (e) { return false; } }

  /* ------------------------------------------------------------ styles */
  var CAP = "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 46 12'%3E%3Cpath d='M0 12V8Q4 1 11 4Q15 -1 22 3Q28 -1 34 4Q41 1 46 8V12Z' fill='%23fff' stroke='%23b9d3ee' stroke-width='1.2'/%3E%3C/svg%3E\")";
  var DRIFT = "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 60 12'%3E%3Cpath d='M0 0H60V3Q54 10 46 5Q40 1 33 6Q27 11 20 5Q14 0 8 5Q3 9 0 4Z' fill='%23fff' stroke='%23b9d3ee' stroke-width='1.2'/%3E%3C/svg%3E\")";
  var CSS = [
    "#wsnow{position:fixed;left:0;top:0;width:100%;height:100%;pointer-events:none;z-index:40}",
    ".wtoggle{position:fixed;right:14px;bottom:14px;z-index:41;min-height:34px;padding:0 14px;border-radius:999px;border:1.5px solid #8fb4dc;background:#fff;color:#2b6cb0;font:600 13px/1 system-ui,sans-serif;display:inline-flex;align-items:center;cursor:pointer;box-shadow:0 2px 8px rgba(30,60,100,.22)}",
    ".wtoggle[aria-pressed=false]{background:#eef3f9;color:#7b8798;border-color:#c5ced9}",
    ".wtoggle:focus-visible{outline:3px solid #2b6cb0;outline-offset:2px}",
    "html.winter .santa{display:inline}",
    "html.winter svg{overflow:visible}",
    /* snow drift under the page header */
    "html.winter .top,html.winter header.nav{position:relative}",
    "html.winter .top::after,html.winter header.nav::after{content:'';position:absolute;left:0;right:0;bottom:-11px;height:12px;background:" + DRIFT + " repeat-x left top/60px 12px;pointer-events:none;z-index:2}",
    /* snow caps on summary boxes and panels */
    "html.winter .sum>div,html.winter .panel{position:relative}",
    "html.winter .sum>div::before,html.winter .panel::before{content:'';position:absolute;left:14px;right:14px;top:-7px;height:11px;background:" + CAP + " repeat-x left top/46px 11px;pointer-events:none}",
    "body:has(#slShow) .wtoggle,body:has(#slShow) #wsnow{display:none}",
    "@media print{#wsnow,.wtoggle,.santa{display:none!important}html.winter .top::after,html.winter header.nav::after,html.winter .sum>div::before,html.winter .panel::before{display:none!important}}"
  ].join("\n");
  var st = doc.createElement("style"); st.textContent = CSS; (doc.head || root).appendChild(st);

  /* ------------------------------------------------------------ Santa hat on the logo */
  var NS = "http://www.w3.org/2000/svg";
  var HAT = "<path d='M-11 -3C-11 -14 -3 -22 8 -20C15 -18 18 -14 17.5 -9L10 -3Z' fill='#d62839' stroke='#a61c2b' stroke-width='.8' stroke-linejoin='round'/>" +
    "<circle cx='17.5' cy='-9' r='3.6' fill='#fff' stroke='#c9d6e6' stroke-width='.8'/>" +
    "<rect x='-13' y='-4.6' width='26' height='7' rx='3.5' fill='#fff' stroke='#c9d6e6' stroke-width='.8'/>";
  var SPOTS = [
    { sel: 'svg[viewBox="0 0 206 52"]', at: "translate(26 6) rotate(-14) scale(.85)" },
    { sel: 'svg[viewBox="13 4 48 55"]', at: "translate(31 12) rotate(-14) scale(1)" }
  ];
  function decorate() {
    if (!root.classList.contains("winter")) return;
    SPOTS.forEach(function (sp) {
      var list = doc.querySelectorAll(sp.sel);
      for (var i = 0; i < list.length; i++) {
        var s = list[i]; if (s.querySelector(".santa") || s.closest("template")) continue;
        var g = doc.createElementNS(NS, "g"); g.setAttribute("class", "santa"); g.setAttribute("transform", sp.at); g.setAttribute("aria-hidden", "true"); g.innerHTML = HAT; s.appendChild(g);
      }
    });
  }
  var queued = false, mo = null;
  function schedule() { if (queued) return; queued = true; (window.requestAnimationFrame || setTimeout)(function () { queued = false; decorate(); }); }
  function watch() { if (mo || !window.MutationObserver) return; mo = new MutationObserver(schedule); mo.observe(doc.body, { childList: true, subtree: true }); }
  function undress() { var g = doc.querySelectorAll(".santa"); for (var i = 0; i < g.length; i++) g[i].parentNode.removeChild(g[i]); }

  /* ------------------------------------------------------------ falling snow */
  var cv = null, cx = null, flakes = [], raf = 0, last = 0, W = 0, H = 0, dark = false, lastTone = 0;
  function tone() {
    var c = window.getComputedStyle(doc.body).backgroundColor, m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(c || "");
    dark = m ? (0.299 * m[1] + 0.587 * m[2] + 0.114 * m[3]) < 110 : false;
  }
  function size() { if (!cv) return; W = cv.width = window.innerWidth; H = cv.height = window.innerHeight; }
  function seed() {
    var n = Math.round(Math.min(70, Math.max(26, (window.innerWidth * window.innerHeight) / 20000))); flakes = [];
    for (var i = 0; i < n; i++) flakes.push({ x: Math.random() * W, y: Math.random() * H, r: 1.2 + Math.random() * 2.8, v: 18 + Math.random() * 34, s: Math.random() * 6.28, w: 0.6 + Math.random() * 1.2 });
  }
  function frame(t) {
    raf = window.requestAnimationFrame(frame);
    if (doc.hidden || t - last < 33) return;
    var dt = Math.min(0.1, (t - last) / 1000); last = t;
    if (t - lastTone > 2000) { lastTone = t; tone(); }
    cx.clearRect(0, 0, W, H);
    cx.fillStyle = dark ? "rgba(255,255,255,.9)" : "rgba(95,140,200,.62)";
    if (!dark) { cx.shadowColor = "rgba(255,255,255,.9)"; cx.shadowBlur = 2; } else cx.shadowBlur = 0;
    for (var i = 0; i < flakes.length; i++) {
      var f = flakes[i]; f.y += f.v * dt; f.s += dt * f.w; f.x += Math.sin(f.s) * 18 * dt;
      if (f.y > H + 6) { f.y = -6; f.x = Math.random() * W; }
      if (f.x > W + 6) f.x = -6; else if (f.x < -6) f.x = W + 6;
      cx.beginPath(); cx.arc(f.x, f.y, f.r, 0, 6.2832); cx.fill();
    }
  }
  function snowOn() {
    if (calm() || cv) return;
    cv = doc.createElement("canvas"); cv.id = "wsnow"; cv.setAttribute("aria-hidden", "true"); doc.body.appendChild(cv); cx = cv.getContext("2d");
    size(); seed(); tone(); last = 0; raf = window.requestAnimationFrame(frame);
  }
  function snowOff() { if (raf) window.cancelAnimationFrame(raf); raf = 0; if (cv && cv.parentNode) cv.parentNode.removeChild(cv); cv = cx = null; }
  window.addEventListener("resize", function () { if (cv) { size(); seed(); } });

  /* ------------------------------------------------------------ switch */
  var btn = null;
  function apply() {
    var on = isOn();
    root.classList.toggle("winter", on);
    if (on) { snowOn(); decorate(); watch(); } else { snowOff(); undress(); }
    if (btn) { btn.textContent = on ? "Snow: on" : "Snow: off"; btn.setAttribute("aria-pressed", on ? "true" : "false"); btn.setAttribute("aria-label", on ? "Winter theme is on. Press to turn it off." : "Winter theme is off. Press to turn it on."); btn.title = on ? "Turn winter off" : "Turn winter on"; }
  }
  function init() {
    btn = doc.createElement("button"); btn.type = "button"; btn.className = "wtoggle"; btn.textContent = "Snow";
    btn.addEventListener("click", function () { try { localStorage.setItem(KEY, isOn() ? "off" : "on"); } catch (e) { /* storage blocked: still switch for this visit */ window.__wForce = !isOn(); } apply(); });
    doc.body.appendChild(btn); apply();
  }
  if (doc.body) init(); else doc.addEventListener("DOMContentLoaded", init);
})();
