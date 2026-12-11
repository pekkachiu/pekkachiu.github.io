/**
 * Almanac 主題的小功能：手機選單、閱讀進度條、回到頂部、目錄目前段落、頁首像素電鼠。
 * 日夜切換與歸檔篩選在 /js/blog-ui.js。
 */
(function () {
  "use strict";

  var doc = document;
  var reduceMotion = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;

  function setupNavToggle() {
    var header = doc.querySelector(".header");
    var button = doc.querySelector(".site-nav-toggle");
    if (!header || !button) return;
    button.addEventListener("click", function () {
      var open = !header.classList.contains("nav-open");
      header.classList.toggle("nav-open", open);
      button.setAttribute("aria-expanded", String(open));
    });
  }

  function setupScrollUi() {
    var bar = doc.querySelector(".reading-progress");
    var top = doc.querySelector(".back-to-top");
    var body = doc.querySelector(".post-body");
    var ticking = false;

    function update() {
      ticking = false;
      var y = window.scrollY;
      if (top) top.hidden = y < 600;
      if (bar && body && doc.body.classList.contains("is-post")) {
        var start = body.getBoundingClientRect().top + y;
        var span = body.offsetHeight - window.innerHeight;
        var progress = span > 0 ? (y - start + window.innerHeight * 0.2) / span : 1;
        bar.style.setProperty("--progress", String(Math.min(1, Math.max(0, progress))));
      }
    }

    window.addEventListener("scroll", function () {
      if (!ticking) {
        ticking = true;
        window.requestAnimationFrame(update);
      }
    }, { passive: true });
    update();

    if (top) {
      top.addEventListener("click", function () {
        window.scrollTo({ top: 0, behavior: reduceMotion ? "auto" : "smooth" });
        var title = doc.querySelector(".site-title");
        if (title) title.focus({ preventScroll: true });
      });
    }
  }

  function setupToc() {
    var toc = doc.querySelector(".post-toc");
    if (!toc) return;
    // 窄螢幕預設收起目錄，免得擋在正文前面
    if (window.matchMedia("(max-width: 960px)").matches) toc.removeAttribute("open");
    if (!("IntersectionObserver" in window)) return;

    var links = Array.prototype.slice.call(toc.querySelectorAll(".nav-link"));
    var byId = {};
    links.forEach(function (link) {
      var id = decodeURIComponent((link.getAttribute("href") || "").slice(1));
      if (id) byId[id] = link;
    });
    var headings = Object.keys(byId)
      .map(function (id) { return doc.getElementById(id); })
      .filter(Boolean);

    var observer = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        links.forEach(function (l) { l.classList.remove("is-active"); });
        var link = byId[entry.target.id];
        if (link) link.classList.add("is-active");
      });
    }, { rootMargin: "0px 0px -70% 0px" });
    headings.forEach(function (h) { observer.observe(h); });
  }


  // ---------- 像素電鼠 ----------
  // 直立的灰色小老鼠（大圓耳、尖鼻、粉紅小手與彎尾巴），停下時尾巴尖冒洋紅火花。
  // 預設臉朝左；每個字元一格（2px）：K 外框、G 毛、D 陰影、L 肚子、P 粉紅、W 眼睛反光；腳有兩格動畫
  var MOUSE_BODY = [
    "..KK...KK.......",
    ".KPPK.KPPK......",
    ".KPPK.KPPK......",
    ".KPKKKKKPK......",
    "..KGGGGGGK......",
    ".KGKKGGGGGK.....",
    "KGGKWGGGGGK.....",
    "KPGGGGGGGK......",
    ".KKGGGGGGK......",
    "..KPPGGGDK......",
    "..KLPPGGDK...P..",
    "..KLLLGGDK..P...",
    "..KLLLGGDK...P..",
    "..KGGGGGDK..P...",
    "..KGGGGDDKPP...."
  ];
  var MOUSE_LEGS_A = "..KPPKKPPK......";
  var MOUSE_LEGS_B = ".KPPK..KPPK.....";
  var MOUSE_SPARKS = [[14, 9], [15, 11], [12, 8], [15, 7]];
  var MOUSE_CLASS = { K: "px-line", G: "px-fur", D: "px-shade", L: "px-belly", P: "px-pink", W: "px-eye" };
  var MOUSE_W = 16;
  var MOUSE_H = MOUSE_BODY.length + 1;
  var PX = 2;

  function rect(x, y, cls) {
    return '<rect x="' + x * PX + '" y="' + y * PX + '" width="' + PX + '" height="' + PX + '" class="' + cls + '"/>';
  }

  function rowRects(row, y) {
    var out = "";
    for (var x = 0; x < row.length; x++) {
      var cls = MOUSE_CLASS[row[x]];
      if (cls) out += rect(x, y, cls);
    }
    return out;
  }

  function mouseSvg() {
    var body = MOUSE_BODY.map(rowRects).join("");
    var legY = MOUSE_BODY.length;
    var sparks = MOUSE_SPARKS.map(function (p) { return rect(p[0], p[1], "px-spark"); }).join("");
    return '<svg viewBox="0 0 ' + MOUSE_W * PX + ' ' + MOUSE_H * PX + '" width="' + MOUSE_W * PX + '" height="' + MOUSE_H * PX + '" aria-hidden="true" focusable="false">' + body +
      '<g class="legs-a">' + rowRects(MOUSE_LEGS_A, legY) + "</g>" +
      '<g class="legs-b">' + rowRects(MOUSE_LEGS_B, legY) + "</g>" +
      '<g class="sparks">' + sparks + "</g></svg>";
  }

  function rand(min, max) { return min + Math.random() * (max - min); }

  function setupMouse() {
    var header = doc.querySelector(".header");
    if (!header) return;
    var el = doc.createElement("div");
    el.className = "pixel-mouse";
    el.setAttribute("aria-hidden", "true");
    el.innerHTML = mouseSvg();
    header.appendChild(el);

    var width = el.offsetWidth || MOUSE_W * PX;
    function maxX() { return Math.max(0, header.clientWidth - width); }
    function place(x) { el.style.transform = "translateX(" + Math.round(x) + "px)"; }

    if (reduceMotion) {
      // 減少動態：坐在右側不動
      place(maxX() * 0.85);
      window.addEventListener("resize", function () { place(maxX() * 0.85); });
      return;
    }

    var x = rand(0, maxX());
    var target = x;
    var speed = 0;
    var pauseUntil = 0;
    var stepAt = 0;
    var last = 0;
    var sparky = false;

    function pickRun(now) {
      var limit = maxX();
      var next = rand(0, limit);
      // 至少跑一小段，不要原地抖
      if (Math.abs(next - x) < 80) next = x + (next < x ? -1 : 1) * 80;
      target = Math.min(limit, Math.max(0, next));
      speed = Math.random() < 0.2 ? rand(220, 300) : rand(60, 150);
      // 圖預設臉朝左，往右跑時翻面
      el.classList.toggle("is-right", target > x);
      el.classList.remove("sparking");
      stepAt = now;
    }

    function pause(now) {
      pauseUntil = now + rand(600, 2600);
      el.classList.remove("step");
      sparky = Math.random() < 0.4;
    }

    function tick(now) {
      var dt = last ? Math.min(50, now - last) : 16;
      last = now;
      if (now < pauseUntil) {
        // 停下來時有四成機會冒火花，火花一閃一閃
        el.classList.toggle("sparking", sparky && Math.floor(now / 140) % 2 === 0);
      } else if (pauseUntil && Math.abs(target - x) < 1) {
        pauseUntil = 0;
        pickRun(now);
      } else {
        var dir = target > x ? 1 : -1;
        x += dir * speed * dt / 1000;
        if ((dir > 0 && x >= target) || (dir < 0 && x <= target)) {
          x = target;
          pause(now);
        }
        if (now - stepAt > 9000 / speed) {
          el.classList.toggle("step");
          stepAt = now;
        }
        place(x);
      }
      window.requestAnimationFrame(tick);
    }

    window.addEventListener("resize", function () {
      x = Math.min(x, maxX());
      target = Math.min(target, maxX());
      place(x);
    });
    place(x);
    pickRun(performance.now());
    window.requestAnimationFrame(tick);
  }

  function init() {
    setupNavToggle();
    setupMouse();
    setupScrollUi();
    setupToc();
  }

  if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", init);
  else init();
})();
