(function () {
  'use strict';

  var G = window.Grades;
  var S = window.Store;
  // The App Store version, the one place it's written for the website: bump it with every
  // release (ace-it-ios tests check it matches the app). The app shows its own real version.
  var APP_VERSION = '1.1.5';

  var data = S.load();
  G.setSystem(data.grading);

  // ---------- language ----------
  // English is written here; i18n.js turns what reaches the screen into the chosen language.
  var I = window.I18N;
  function langPref() { var l = S.getPref('lang'); return l === 'es' || l === 'en' ? l : null; }
  function dateLocale() { return I.getLang() === 'es' ? 'es-MX' : 'en-US'; }
  I.setLang(langPref() || 'en');
  document.documentElement.setAttribute('lang', I.getLang());
  // Anything the person typed is never translated.
  function refreshUserText() {
    var list = [];
    data.terms.forEach(function (t) { list.push(t.label, t.dates); });
    data.courses.forEach(function (c) {
      list.push(c.name, c.professor);
      (c.adjustments || []).forEach(function (a) { list.push(a.label); });
      if (c.altGrading) c.altGrading.categories.forEach(function (g) { list.push(g.name); });
      if (c.note) list.push(c.note.text);
      (c.categories || []).forEach(function (g) {
        list.push(g.name);
        g.items.forEach(function (it) { list.push(it.name); (it.adjustments || []).forEach(function (a) { list.push(a.label); }); });
      });
    });
    (data.reminders || []).forEach(function (r) { list.push(r.text); });
    I.setUserText(list);
  }
  refreshUserText();
  var SPANISH_TIER_NAMES = { 'Required': 'Requerido', 'Goal': 'Meta', 'Ideal': 'Ideal', 'Honorable mention': 'Mención honorífica' };

  // ---------- small helpers ----------

  function $(id) { return document.getElementById(id); }
  function isNum(x) { return typeof x === 'number' && isFinite(x); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  // An app word in the app's language, also when somebody has typed that same word.
  function inLang(s) { return I.getLang() === 'es' && I.ES[s] || s; }
  function plural(n, word, many) { return n + ' ' + (n === 1 ? word : (many || word + 's')); }
  function icon(id, cls) { return '<svg class="icon ' + (cls || '') + '" aria-hidden="true"><use href="#sym-' + id + '"/></svg>'; }
  function num(text) {
    if (text == null) return null;
    var s = String(text).trim().replace(',', '.');
    if (!s) return null;
    var v = Number(s);
    return isFinite(v) ? v : NaN;
  }
  function fmtW(w) { return G.fmtNum(w, 2) + '%'; }
  function ceil2(x) { return (Math.ceil(x * 100 - 1e-7) / 100).toFixed(2); }

  // When a save doesn't work (the phone is full), the change's own popup (Undo, "Moved", the
  // Expected card) stays away, so it can't cover that message.
  var saveFailedAt = 0;
  function saveFailed() { return Date.now() - saveFailedAt < 1000; }
  function persist() {
    var ok = S.save(data);
    if (!ok) saveFailedAt = Date.now();
    if (!ok) showError('Free up space to save', "Couldn't save. Your phone may be out of storage.");
    if (data.onboarded && !persistAsked) {
      persistAsked = true;
      S.requestPersistence();
    }
  }
  var persistAsked = false;

  // label: what just changed ("Exam 3", or ["Exam 3", "9.2"]: a name and a value), for the moment that shows its effect.
  // kind: 'grade' (a grade during the term) or 'final' (an official final), for goodNews().
  function commit(label, kind) {
    persist();
    var before = lastSnap;
    renderAll();
    if (before) showImpact(before, lastSnap, label);
    if (kind && isGoodNews(kind, before, lastSnap)) tellGoodNews(kind);
  }

  // ================================================================
  // Numbers that react
  // ================================================================
  // Every average on screen remembers the value it last showed there. When a grade, a final
  // or a weight changes it, the number counts from the old value to the new one. Numbers on
  // a screen you weren't looking at count when you come back to it.

  var seen = {};        // screen -> { number -> the value last shown there }
  var lastSnap = null;  // every course's grade and the averages, as of the last redraw

  function countAttr(key, v, fmt, t) {
    return isNum(v) ? ' data-count="' + key + '" data-v="' + v + '"' + (fmt ? ' data-fmt="' + fmt + '"' : '') + (isNum(t) ? ' data-t="' + t + '"' : '') : '';
  }
  function cut2(v) { return Math.floor(v * 100 + 1e-7) / 100; }

  function react(screen) {
    if (!screen) return;
    layoutGauges(screen);
    var ctx = screen.id || screen.dataset.key || 'screen';
    var memo = seen[ctx] || (seen[ctx] = {});
    var prev = {}, k;
    for (k in memo) prev[k] = memo[k];
    var still = reducedMotion();
    var rose = false;
    screen.querySelectorAll('[data-count]').forEach(function (el) {
      if (el.closest('.morph-clone')) return;
      var key = el.dataset.count, v = parseFloat(el.dataset.v), old = prev[key];
      memo[key] = v;
      if (old == null || Math.abs(old - v) < 1e-9 || still) return;
      if ((key === 'cum' || key === 'proj') && v > old) rose = true;
      countTo(el, old, v);
    });
    // Gauge markers slide to their new spot; a goal that changes state gives a small pop.
    screen.querySelectorAll('[data-slide]').forEach(function (el) {
      var key = 'slide:' + el.dataset.slide, now = el.dataset.l + '|' + (el.dataset.w || ''), old = prev[key];
      memo[key] = now;
      if (old == null || old === now || still) return;
      var o = old.split('|');
      el.style.transition = 'none';
      el.style.left = o[0] + '%';
      if (o[1]) el.style.width = o[1] + '%';
      void el.offsetWidth;
      el.style.transition = '';
      el.style.left = el.dataset.l + '%';
      if (el.dataset.w) el.style.width = el.dataset.w + '%';
    });
    screen.querySelectorAll('[data-state]').forEach(function (el) {
      var key = 'state:' + el.dataset.state, old = prev[key];
      memo[key] = el.dataset.s;
      if (old == null || old === el.dataset.s || still) return;
      el.classList.add('is-changed');
    });
    if (rose) twinkleMark(screen);
  }

  // Counts a number from one value to another. Every frame follows the display rules:
  // averages are cut to two decimals, and a raw grade always sits beside its own rounding.
  function countTo(el, from, to) {
    var fmt = el.dataset.fmt || 'avg';
    var t = el.dataset.t ? +el.dataset.t : 5;
    var rawEl = fmt === 'pair' ? el.querySelector('.raw') : el;
    var finEl = fmt === 'pair' ? el.querySelector('.fin') : null;
    if (!rawEl) {
      // A whole grade shows only its tile: nothing to count, the tile just lands.
      if (finEl && G.roundFinal(from, t) !== G.roundFinal(to, t)) finEl.classList.add('num-pop');
      return;
    }
    var endRaw = rawEl.textContent, endFin = finEl ? finEl.textContent : '';
    var startFin = finEl ? finTxt(G.roundFinal(from, t)) : '';
    function show(v, exact) {
      if (fmt === 'avg') { rawEl.textContent = G.fmtAvg(v); return; }
      var q = exact ? v : cut2(v);
      rawEl.textContent = rawTxt(q, t);
      if (finEl) finEl.textContent = finTxt(G.roundFinal(q, t));
    }
    show(from, true);
    var t0 = 0, dur = 700;
    function frame(now) {
      if (!el.isConnected) return;
      if (!t0) t0 = now;
      var k = Math.min(1, (now - t0) / dur);
      if (k < 1) {
        show(from + (to - from) * (1 - Math.pow(1 - k, 3)));
        requestAnimationFrame(frame);
        return;
      }
      rawEl.textContent = endRaw;
      if (finEl) {
        finEl.textContent = endFin;
        if (endFin !== startFin) { finEl.classList.remove('num-pop'); void finEl.offsetWidth; finEl.classList.add('num-pop'); }
      }
    }
    requestAnimationFrame(frame);
  }

  function snapshot() {
    var s = G.summarize(data), per = {};
    data.courses.forEach(function (c) {
      var r = result(c), fin = isFinal(c);
      per[c.id] = { name: c.name, raw: r.raw, fin: fin ? r.final : r.expectedFinal, done: fin, counts: c.counts,
        risk: !fin && G.atRisk(c, r, data.settings.passingGrade) };
    });
    return { official: s.official, projected: s.projected, per: per,
      tiers: s.tiers.map(function (t) { return { id: t.id, status: t.status }; }) };
  }
  function differs(a, b) { return isNum(a) !== isNum(b) || (isNum(a) && Math.abs(a - b) > 1e-9); }

  // The moment after a change: what it did to the course's final and to your average.
  var impactTimer = null;
  function impactCell(label, was, now, fmt) {
    var a = isNum(was) ? fmt(was) : null, b = fmt(now);
    var dir = isNum(was) && now > was + 1e-9 ? 'up' : isNum(was) && now < was - 1e-9 ? 'down' : '';
    var glyph = dir ? '<svg class="im-dir is-' + dir + '" viewBox="0 0 12 12" aria-hidden="true"><path d="' + (dir === 'up' ? 'M6 10V2M2.5 5.5L6 2l3.5 3.5' : 'M6 2v8M2.5 6.5L6 10l3.5-3.5') + '"/></svg>' : '';
    var same = a === b;
    return '<div class="im-cell"><span class="im-label">' + label + (a !== null && same && !dir ? ' stays' : '') + '</span><span class="im-val num">' +
      (a !== null && !same ? '<span class="im-was">' + a + '</span>' + ARROW : '') + '<b>' + b + '</b>' + glyph + '</span></div>';
  }
  function showImpact(a, b, label) {
    var changed = [], id;
    for (id in b.per) {
      var x = a.per[id], y = b.per[id];
      if (!x || differs(x.raw, y.raw) || differs(x.fin, y.fin) || x.done !== y.done || x.counts !== y.counts) changed.push({ was: x || null, now: y });
    }
    for (id in a.per) if (!b.per[id]) changed.push({ was: a.per[id], now: null });
    if (!changed.length || saveFailed()) return;
    var one = changed.length === 1 ? changed[0] : null;
    var cells = '';
    if (one && one.now && isNum(one.now.fin)) {
      var wasFin = one.was && isNum(one.was.fin) ? one.was.fin : null;
      cells += impactCell(one.now.done ? 'Final' : 'Expected', wasFin, one.now.fin, SY().isMx ? G.fmtFinal : finTxt);   // "A−" with letters
    }
    if (differs(a.official, b.official) && isNum(b.official)) cells += impactCell('Cumulative', a.official, b.official, G.fmtAvg);
    else if (isNum(b.projected)) cells += impactCell('Projected', a.projected, b.projected, G.fmtAvg);
    if (!cells) return;
    var title = label || (one ? (one.now || one.was).name : 'Updated');
    var tag = '';
    if (Array.isArray(title)) { tag = title[1] == null ? '' : '<span class="im-tag num">' + esc(title[1]) + '</span>'; title = title[0]; }
    var box = $('impact');
    box.innerHTML = '<div class="im-title"><span>' + esc(title) + '</span>' + tag + '</div><div class="im-cells">' + cells + '</div>';
    hideToast();
    box.classList.remove('hidden', 'is-open');
    void box.offsetWidth;
    box.classList.add('is-open');
    clearTimeout(impactTimer);
    impactTimer = setTimeout(hideImpact, 4600);
  }
  function hideImpact() {
    var box = $('impact');
    clearTimeout(impactTimer);
    box.classList.remove('is-open');
    setTimeout(function () { if (!box.classList.contains('is-open')) box.classList.add('hidden'); }, 320);
  }
  $('impact').addEventListener('click', hideImpact);

  // ---------- good news ----------
  // Only right after real good news, the iPhone app may ask for an App Store rating
  // (native/review.js decides if and when; the website ignores this). Good news is:
  // a goal moves up to On track or Secured, or new finals raise your average. Never when
  // anything went down, a new final is below passing, or a course is at risk.
  var TIER_RANK = { none: -1, out: 0, reachable: 1, track: 2, secured: 3 };
  function isGoodNews(kind, a, b) {
    if (!a || !b || saveFailed()) return false;
    var pass = data.settings.passingGrade, was = {}, up = false, id, i;
    if (a.tiers.length !== b.tiers.length) return false;
    a.tiers.forEach(function (t) { was[t.id] = t.status; });
    for (i = 0; i < b.tiers.length; i++) {
      var r0 = TIER_RANK[was[b.tiers[i].id]], r1 = TIER_RANK[b.tiers[i].status];
      if (r0 == null || r1 == null) return false;
      if (r1 < r0) return false;
      if (r1 > r0 && r1 >= TIER_RANK.track) up = true;
    }
    for (id in b.per) {
      var x = a.per[id], y = b.per[id];
      if (y.risk) return false;
      if (!x) return false;
      if (isNum(x.fin) && isNum(y.fin) && y.fin < x.fin - 1e-9) return false;
      if (isNum(x.raw) && isNum(y.raw) && y.raw < x.raw - 1e-9) return false;
      if (y.done && !x.done && isNum(y.fin) && isNum(pass) && y.fin < pass - 1e-9) return false;
    }
    for (id in a.per) if (!b.per[id]) return false;
    if (isNum(a.official) && isNum(b.official) && b.official < a.official - 1e-9) return false;
    if (isNum(a.projected) && isNum(b.projected) && b.projected < a.projected - 1e-9) return false;
    // Finals: the average you see goes up (a change hidden by the two decimals doesn't count).
    var avgUp = kind !== 'grade' && isNum(a.official) && isNum(b.official) &&
      b.official > a.official + 1e-9 && G.fmtAvg(b.official) !== G.fmtAvg(a.official);
    return up || avgUp;
  }
  function tellGoodNews(kind) {
    try { document.dispatchEvent(new CustomEvent('aceit:goodnews', { detail: { kind: kind } })); } catch (e) {}
  }

  // ---------- data access ----------

  function sortedTerms() { return data.terms.slice().sort(function (a, b) { return a.order - b.order; }); }
  function termById(id) { return data.terms.filter(function (t) { return t.id === id; })[0] || null; }
  function courseById(id) { return data.courses.filter(function (c) { return c.id === id; })[0] || null; }
  function coursesOf(termId) { return data.courses.filter(function (c) { return c.termId === termId; }); }
  function termLabel(t) {
    if (!t) return '';
    if (t.label) return t.label;
    if (t.kind === 'summer') return 'Summer' + (t.year ? ' ' + t.year : '');
    return 'Semester' + (t.number ? ' ' + t.number : '');
  }
  // The grade a course with nothing yet is assumed to get (inside units, like every saved grade).
  function assumed() { return G.assumedGrade(data.settings); }
  function result(c, weights) { return G.computeCourse(c, { assumed: assumed(), weights: weights }); }

  // ---------- grading system (Mexico 0-10 unless picked otherwise) ----------
  // Grades are saved 0-10 inside; these show them in the system's own numbers. In Mexico each one
  // is exactly what the app always showed.
  function SY() { return G.system(); }
  function useGrading() { G.setSystem(data.grading); }
  function finTxt(f) { return G.finalLabel(f); }                    // "9", "92", "A−", "2.3"
  function rawTxt(raw, t) { return G.fmtRaw(raw, t) + G.unitOf(); } // "9.62", "92.4%"
  function sc(x, d) { return G.fmtScore(x, d); }                    // a grade typed or shown, no rounding
  // Average units: goals, the assumed grade for future courses, What if's slider.
  function ptsTxt(p, d) { return SY().gpa ? G.fmtNum(p, d == null ? 2 : d) : sc(p, d); }
  function ptsFromText(text) {
    var v = num(text);
    if (!isNum(v)) return v;
    if (SY().gpa) return v >= 0 && v <= SY().maxPoints ? v : NaN;
    var x = G.fromScale(v);
    return isNum(x) ? x : NaN;
  }
  // A grade typed in a number box (passing grade...): the system's own numbers.
  function gradeFromText(text) {
    var v = num(text);
    if (!isNum(v)) return v;
    var x = G.fromScale(v);
    return isNum(x) ? x : NaN;
  }
  // "0 to 10", "0 to 100", "6 to 1": the scale in words, best last.
  function scaleText() { var s = SY(); return s.isMx ? '0 to 10' : G.fmtNum(s.worst, 2) + ' to ' + G.fmtNum(s.best, 2); }
  function outOfText() { var s = SY(); return s.isMx ? 'out of 10' : s.high ? 'out of ' + G.fmtNum(s.best, 2) : 'on the ' + scaleText() + ' scale'; }
  function avgWord() { return SY().gpa ? 'GPA' : 'average'; }
  // Try grades slides in steps of 0.1 in Mexico, 1 in percent, 0.1 in 0-20 and Germany.
  function tryStep() { var s = SY(); return s.isMx ? 0.1 : (s.span > 20 ? 1 : 0.1) * 10 / s.span; }
  function tryRound(x) {
    if (SY().isMx) return Math.round(x * 10) / 10;
    var st = tryStep();
    return Math.round(Math.round(x / st) * st * 1e9) / 1e9;
  }
  // Bonus points as shown and typed: in the system's own numbers (always toward the better grade).
  function adjTxt(p) { return SY().isMx ? G.fmtNum(p) : G.fmtNum(G.deltaToScale(p), 2); }
  function postedTxt(c) {
    if (SY().isMx) return G.fmtNum(c.posted, 4);
    var t = sc(c.posted, 4) + G.unitOf();
    return SY().letters ? t + ' (' + finTxt(G.roundFinal(c.posted, thr(c))) + ')' : t;
  }
  function postedExamples() {
    var s = SY();
    if (s.isMx) return '9 or 9.47';
    if (s.letters) return '92, 92.4 or ' + s.letters[1].l;
    return finTxt(G.roundFinal(9, 5)) + ' or ' + G.fmtNum(s.toD(9.47), Math.max(1, s.stepDec + 1));
  }
  // How to type a grade, in the system's terms.
  function ptsExample() { return SY().best === 100 && SY().worst === 0 ? '46/50' : '17/20'; }
  function gradePH() { return SY().isMx ? '8.9 or 17/20' : G.fmtNum(SY().toD(8.9), 1) + ' or ' + ptsExample(); }
  function gradeHint() {
    var s = SY();
    if (s.isMx) return 'Out of 10, or as points like 17/20.';
    if (s.letters) return 'Out of ' + G.fmtNum(s.best, 2) + ', as points like ' + ptsExample() + ', or a letter.';
    if (s.high) return 'Out of ' + G.fmtNum(s.best, 2) + ', or as points like ' + ptsExample() + '.';
    return G.fmtNum(s.best, 2) + ' is the best grade, ' + G.fmtNum(s.worst, 2) + ' the lowest. Or points like ' + ptsExample() + '.';
  }
  function gradeBad() {
    return SY().isMx ? 'Use 0 to 10, or points like 17/20.' : 'Use ' + scaleText() + ', or points like ' + ptsExample() + (SY().letters ? ', or a letter.' : '.');
  }
  function gradeRangeErr() { return SY().isMx ? 'Enter a grade from 0 to 10' : 'Enter a grade from ' + scaleText(); }
  function thatIs(p) { return 'That’s ' + sc(p.score, 4) + G.unitOf() + ' ' + (SY().isMx ? 'out of 10' : outOfText()) + '.'; }
  // A typed grade as a short label: "17/20", "A−", "8.9", "89".
  function scoreLabel(p) { return isNum(p.max) ? G.fmtNum(p.points, 4) + '/' + G.fmtNum(p.max, 4) : p.letter ? p.letter : sc(p.score, 4); }
  // A grade still needed, never short: "9.44", "85.1".
  function needTxt(x) { return SY().isMx ? ceil2(x) : G.fmtNeed(x) + G.unitOf(); }
  // A goal's needed average (average units).
  function needPtsTxt(x) { return SY().isMx || SY().gpa ? ceil2(x) : G.fmtNeed(x); }
  // "a 9", "an 8", "an A", "an 80", "a B+".
  function aFin(f) { var t = finTxt(f); return (/^(8|11|18|A|E|F)/.test(t) ? 'an ' : 'a ') + t; }
  // The next target above a final (a whole grade up in Mexico, the next letter...), or null.
  function nextUp(f) {
    if (SY().isMx) return f < 10 ? f + 1 : null;
    var L = SY().ladder;
    for (var i = 0; i < L.length; i++) if (L[i] > f + 1e-9) return L[i];
    return null;
  }
  function thr(c) { return G.courseThreshold(c); }
  function cssEsc(v) { return window.CSS && CSS.escape ? CSS.escape(v) : String(v).replace(/["\\]/g, '\\$&'); }
  function isFinal(c) { return c.done || isNum(c.posted); }
  function reminders() { return data.reminders || (data.reminders = []); }
  function findCategory(c, catId) { return (c.categories || []).filter(function (g) { return g.id === catId; })[0] || null; }
  function findItem(c, itemId) {
    var hit = null;
    (c.categories || []).forEach(function (g) { g.items.forEach(function (it) { if (it.id === itemId) hit = { cat: g, item: it }; }); });
    return hit;
  }
  // "9.62 → 10", or with no rounding just "9.62".
  function expText(raw, t) {
    if (!isNum(raw)) return '–';
    return t === 0 && !SY().letters ? finTxt(G.roundFinal(raw, 0)) : rawTxt(raw, t) + ' → ' + finTxt(G.roundFinal(raw, t));
  }
  // Where a rule starts rounding, as typed after "from": ".5" in Mexico, ".05" with steps of 0.1.
  function ruleAt(t) { var x = G.fmtNum(SY().isMx ? t / 10 : SY().step * t / 10, 3); return x.replace(/^0\./, '.'); }
  // "Up" is toward the better grade; where the best grade is the lowest number, it says so.
  function ruleText(t) {
    if (t === 0) return 'No rounding';
    return (SY().isMx || SY().high ? 'Rounds up from ' : 'Rounds to the better grade from ') + ruleAt(t);
  }
  function ruleTitle(t) {
    if (t === 0) return 'No rounding';
    return (SY().isMx || SY().high ? 'Round up from ' : 'Round to the better grade from ') + ruleAt(t);
  }
  function ruleSeg(short) {
    return [{ val: 5, label: (short ? '' : 'From ') + ruleAt(5) }, { val: 6, label: (short ? '' : 'From ') + ruleAt(6) },
      { val: 0, label: short ? 'Off' : 'None', aria: 'No rounding' }];
  }
  // Examples of a rule in the system's own numbers: "89.5% becomes 90% (A−)".
  function ruleExample(t, sentence) {
    var s = SY();
    if (s.isMx) {
      if (sentence) return t === 6 ? '8.6 becomes 9, and 8.5 stays 8.' : t === 0 ? '8.76 stays 8.76. Nothing is rounded.' : '8.5 becomes 9, and 9.49 stays 9.';
      return t === 6 ? '8.6 becomes 9, 8.5 stays 8' : t === 0 ? '8.76 stays 8.76' : '8.5 becomes 9, 9.49 stays 9, 9.5 becomes 10';
    }
    var d = s.step * (s.high ? 1 : -1), u = G.unitOf();
    // A final near the top: the second letter's cutoff (A−), else about 88% of the way up.
    var B = s.letters ? s.worst + Math.ceil((s.letters[1].min - s.worst) / d - 1e-9) * d : s.worst + Math.round((s.toD(8.8) - s.worst) / d) * d;
    var dd = Math.max(2, s.stepDec + 1);
    var raw = function (x) { return G.fmtNum(x, dd) + u; };
    var fin = function (x) {
      var f = G.roundFinal(s.fromD(x), t);
      return G.fmtNum(s.toD(f), t === 0 ? dd : s.stepDec) + u + (s.letters ? ' (' + finTxt(f) + ')' : '');
    };
    var out;
    if (t === 0) { var x0 = B - d * 0.12; out = raw(x0) + ' stays ' + fin(x0); }
    else {
      var up = B - d + d * t / 10, below = up - d / 100 * (s.span > 20 ? 1 : 1);
      if (s.stepDec >= 1) below = up - d / 10;
      out = raw(up) + ' becomes ' + fin(up) + '; ' + raw(below) + ' becomes ' + fin(below);
    }
    return out + (sentence ? '.' : '');
  }
  // ---------- picking a grading system ----------
  var GRADING_NAMES = { mx: 'Mexico 0–10', us: 'United States', pct: 'Percent 0–100', g20: '0–20', de: 'Germany 1–6', custom: 'Custom' };
  var GRADING_SUBS = {
    mx: '10 is the best grade. Finals are whole numbers.',
    us: 'Percent, letters A to F, and a GPA by credits.',
    pct: '100 is the best grade.',
    g20: 'France, Peru and more. 20 is the best grade.',
    de: '1 is the best grade, 4 passes.',
    custom: 'Your own lowest and highest grade, rounding and letters.'
  };
  function gradingName(g) {
    var n = G.normGrading(g);
    return n.preset === 'custom' ? 'Custom ' + G.fmtNum(n.worst, 2) + '–' + G.fmtNum(n.best, 2) : GRADING_NAMES[n.preset];
  }
  // Moves everything to another system. Grades are saved the same in every system, so they
  // just show in the new one (a 9 out of 10 is 90%). Goals start fresh at the new system's
  // usual ones: carried over, two of them could land on the same number. Changing only the
  // passing grade, the rounding or the letter cutoffs leaves them alone.
  function switchGrading(g, passing, threshold) {
    var to = G.normGrading(g);
    if (!G.sameSystem(data.grading, to)) {
      data.settings.tiers = freshTiers(to);
      data.settings.futureAssumed = null;   // back to the Goal
    }
    data.grading = to;
    capGoals(data.settings, to);
    // Mexico has no credits; dropping them keeps the data readable by version 1.0.1.
    if (to.preset === 'mx') data.courses.forEach(function (c) { delete c.credits; });
    if (isNum(passing)) data.settings.passingGrade = passing;
    if (threshold === 0 || threshold === 5 || threshold === 6) data.settings.defaultThreshold = threshold;
    useGrading();
  }
  // The A+ switch never moves a goal, except one above the top GPA: when an A+ goes back from
  // 4.3 to 4.0, a 4.2 comes down to 4.0.
  function capGoals(st, g) {
    var top = withSystem(g, function () { return SY().gpa ? SY().maxPoints : null; });
    if (top === null) return;
    st.tiers.forEach(function (t) { if (t.target > top) t.target = top; });
    if (isNum(st.futureAssumed) && st.futureAssumed > top) st.futureAssumed = top;
  }
  // A system's usual goals, named in the app's language.
  function freshTiers(g) {
    var dt = defaultTargets(g);
    return S.defaultTiers().map(function (t) {
      return { id: t.id, name: I.getLang() === 'es' && SPANISH_TIER_NAMES[t.name] || t.name, target: dt[t.id] };
    });
  }
  // Whether the goals are the person's own: anything other than the system's usual ones.
  function goalsAreCustom() {
    var usual = freshTiers(data.grading), mine = data.settings.tiers;
    return mine.length !== usual.length || mine.some(function (t) {
      var u = usual.filter(function (x) { return x.id === t.id; })[0];
      var en = u && S.defaultTiers().filter(function (x) { return x.id === t.id; })[0].name;
      return !u || Math.abs(u.target - t.target) > 1e-9 || (t.name !== en && t.name !== SPANISH_TIER_NAMES[en]);
    });
  }
  // Letters typed one per line, "A 93 4.0" (points optional): [{l, min, gpa}] or an error.
  function parseLetters(text, lo, hi) {
    var out = [], err = null;
    String(text || '').split(/\n/).forEach(function (line, i) {
      line = line.trim();
      if (!line || err) return;
      var m = /^(\S{1,4})[\s,;]+(-?[\d.]+)(?:[\s,;]+([\d.]+))?$/.exec(line.replace(/\u2212/g, '−'));
      if (!m || !isNum(+m[2]) || (m[3] && !isNum(+m[3]))) { err = 'Line ' + (i + 1) + ': write a letter, its lowest grade, and its points if any.'; return; }
      var min = +m[2];
      if (min < lo || min > hi) { err = 'Line ' + (i + 1) + ': the lowest grade must be from ' + G.fmtNum(lo, 2) + ' to ' + G.fmtNum(hi, 2) + '.'; return; }
      out.push({ l: m[1], min: min, gpa: m[3] ? +m[3] : null });
    });
    if (!err && out.length === 1) err = 'Add at least two letters, or none.';
    return err ? { error: err } : { letters: out };
  }
  // A grading system being picked, in setup or Settings:
  // { preset, worst, best, step, dec, letters (as typed), credits, aPlus (on/off), aPlusGpa }.
  function gradingDraft(g) {
    var n = G.normGrading(g);
    return { preset: n.preset, worst: n.worst, best: n.best, step: n.step, dec: n.dec, letters: lettersText(n), credits: n.credits,
      aPlus: G.aPlusOf(n) !== null, aPlusGpa: G.aPlusOf(n) || 4 };
  }
  function segVal(root, name) { var o = root.querySelector('[data-seg="' + name + '"] .seg-opt.is-on'); return o ? o.dataset.val : null; }
  // Copies what was typed in the Custom fields into the draft.
  function readCustom(root, d) {
    var lo = root.querySelector('#gsLo');
    if (!lo) return;
    d.worst = num(lo.value);
    d.best = num(root.querySelector('#gsHi').value);
    d.step = +segVal(root, 'gs-step') || 1;
    d.dec = +segVal(root, 'gs-dec');
    d.letters = root.querySelector('#gsLetters').value;
    d.credits = root.querySelector('[data-sw="gs-credits"]').checked;
  }
  // The draft as a grading system: { grading } or { error }.
  function draftGrading(d) {
    if (d.preset !== 'custom') return { grading: G.presetGrading(d.preset, d.aPlus ? d.aPlusGpa : null) };
    var lo = d.worst, hi = d.best;
    if (!isNum(lo) || !isNum(hi)) return { error: 'Enter the lowest and the best grade.' };
    if (Math.abs(hi - lo) < 1) return { error: 'The lowest and the best grade must be at least 1 apart.' };
    if (Math.abs(hi - lo) > 1000) return { error: 'Use a scale of up to 1000.' };
    var L = parseLetters(d.letters, Math.min(lo, hi), Math.max(lo, hi));
    if (L.error) return { error: L.error };
    var letters = L.letters.length ? L.letters : null;
    var g = G.normGrading({
      preset: 'custom', worst: lo, best: hi, step: d.step, dec: d.dec, credits: !!d.credits, defCredits: 3,
      letters: letters, gpa: !!letters && letters.every(function (x) { return isNum(x.gpa); })
    });
    // A custom 0 to 10 with steps of 1 and nothing else is just Mexico's.
    if (g.worst === 0 && g.best === 10 && g.step === 1 && !g.letters && !g.credits && g.dec === 2) g = G.presetGrading('mx');
    return { grading: g };
  }
  // Runs fn with another system in place, then puts back the one that was in place.
  function withSystem(g, fn) {
    var prev = G.system().grading;
    G.setSystem(g);
    try { return fn(); } finally { G.setSystem(prev); }
  }
  // The usual passing grade of a system (inside units): its own, or 60% of the way up.
  function usualPass(g) {
    var n = G.normGrading(g), p = G.PRESETS[n.preset];
    var d = p ? p.pass : n.worst + (n.best - n.worst) * 0.6;
    if (!p) d = n.worst + Math.round((d - n.worst) / n.step) * n.step;
    return withSystem(n, function () { return Math.round(G.system().fromD(d) * 1e6) / 1e6; });
  }
  // Default goals in a system's average units, by goal id.
  function defaultTargets(g) {
    return withSystem(g, function () {
      // United States goals stay on the usual 4.0 scale, whatever an A+ is worth.
      var out = {}, dp = 1, gpa = SY().gpa, max = SY().preset === 'us' ? 4 : SY().maxPoints;
      var at = function (k) { return +(max * k).toFixed(dp); }, part = [0.75, 0.875, 0.925, 0.975];
      // One decimal (3.5), or more on a tiny GPA scale so no two goals share a number.
      while (gpa && dp < 4 && part.some(function (k, i) { return i && at(k) === at(part[i - 1]); })) dp++;
      S.defaultTiers().forEach(function (t, i) { out[t.id] = gpa ? at(part[i]) : t.target; });
      return out;
    });
  }
  function gradingChoicesHTML(d, act) {
    return G.PRESET_IDS.concat('custom').map(function (id) {
      return '<button class="choice' + (d.preset === id ? ' is-on' : '') + '" data-act="' + act + '" data-val="' + id + '" aria-pressed="' + (d.preset === id) + '">' +
        '<b>' + esc(GRADING_NAMES[id]) + '</b><small>' + esc(GRADING_SUBS[id]) + '</small></button>' +
        (id === 'us' && d.preset === 'us' ? aPlusHTML(d) : '');
    }).join('') + (d.preset === 'custom' ? customGradingHTML(d) : '');
  }
  // Under United States: an A+ on or off, and what it's worth.
  function aPlusHTML(d) {
    return '<div class="gs-plus' + (d.aPlus ? ' is-on' : '') + '"><div class="gs-plus-row"><span><b>A+</b><small>From 97%</small></span>' +
      '<label class="switch"><input type="checkbox" data-sw="gs-aplus" aria-label="A+"' + (d.aPlus ? ' checked' : '') + '><i></i></label></div>' +
      '<div class="gs-plus-more"><div class="gs-plus-row"><span>Worth</span>' + segHTML('gs-aplus-gpa', [{ val: 4, label: '4.0' }, { val: 4.3, label: '4.3' }], d.aPlusGpa) + '</div></div></div>';
  }
  // The switch or its worth changed: the draft follows, and so do Custom's letters when they
  // are the United States ones.
  function setAPlus(root, d, on, gpa) {
    var was = lettersText(draftGrading(Object.assign({}, d, { preset: 'us' })).grading);
    if (on != null) d.aPlus = on;
    if (gpa != null) d.aPlusGpa = gpa;
    if (d.letters === was) d.letters = lettersText(draftGrading(Object.assign({}, d, { preset: 'us' })).grading);
    root.querySelector('.gs-plus').classList.toggle('is-on', d.aPlus);
  }
  function customGradingHTML(d) {
    var n = function (x) { return isNum(x) ? G.fmtNum(x, 3) : ''; };
    return '<div class="gs-custom">' +
      '<div class="field-pair"><div class="field"><label for="gsLo">Lowest grade</label><input type="text" inputmode="decimal" id="gsLo" value="' + n(d.worst) + '"></div>' +
      '<div class="field"><label for="gsHi">Best grade</label><input type="text" inputmode="decimal" id="gsHi" value="' + n(d.best) + '"></div></div>' +
      '<p class="field-hint" style="margin:-0.5rem 0.9rem 1rem">The best grade can be the smaller number, like 1 in Germany.</p>' +
      '<div class="field"><span class="field-label">Finals round to steps of</span>' + segHTML('gs-step', [{ val: 1, label: '1' }, { val: 0.5, label: '0.5' }, { val: 0.1, label: '0.1' }], d.step) + '</div>' +
      '<div class="field"><span class="field-label">Decimals shown for grades</span>' + segHTML('gs-dec', [{ val: 0, label: '0' }, { val: 1, label: '1' }, { val: 2, label: '2' }], d.dec) + '</div>' +
      '<div class="field"><label for="gsLetters">Letters <span class="opt">optional</span></label>' +
      '<textarea id="gsLetters" rows="4" autocapitalize="characters" autocomplete="off" spellcheck="false" placeholder="A 90 4.0&#10;B 80 3.0&#10;C 70 2.0&#10;F 0 0">' + esc(d.letters || '') + '</textarea>' +
      '<p class="field-hint">One per line: the letter, its lowest grade, and its grade points if your school has a GPA.</p></div>' +
      '<div class="field-inline"><span>Credits for each course</span>' + switchHTML('gs-credits', d.credits) + '</div></div>';
  }
  // A passing grade in a system's own terms: "6", "60% (D−)", "4".
  function passTxt(p) {
    if (SY().isMx) return G.fmtNum(p);
    var L = G.letterOf(p);
    return sc(p, 4) + G.unitOf() + (L ? '\u00a0(' + L.l + ')' : '');   // kept on one line
  }
  // Reads a passing grade typed in a system: inside units, or null.
  function readPass(text) {
    if (SY().isMx) { var v = num(text); return v === null || isNaN(v) || v < 0 || v > 10 ? null : v; }
    var p = G.parseScore(text);
    return p && !isNum(p.max) ? p.score : null;
  }
  // The rounding choice that fits a system: setup's big buttons.
  function ruleChoicesHTML(cur, act) {
    return [5, 6, 0].map(function (t) {
      return '<button class="choice' + (cur === t ? ' is-on' : '') + '" data-act="' + act + '" data-val="' + t + '"><b>' + esc(ruleTitle(t)) + '</b><small>' + esc(ruleExample(t)) + '</small></button>';
    }).join('');
  }

  function goalsText() {
    var s = SY();
    if (s.isMx) return 'Each goal is checked against your unrounded cumulative average. 9.47 doesn’t reach 9.5.';
    if (s.gpa) return 'Each goal is a GPA, checked against your cumulative GPA, unrounded. 3.49 doesn’t reach 3.5.';
    var a = s.high ? 9.47 : 9.53, b = 9.5;
    return 'Each goal is checked against your unrounded cumulative average. ' + G.fmtNum(s.toD(a), 3) + ' doesn’t reach ' + G.fmtNum(s.toD(b), 3) + '.';
  }
  function targetsErr() {
    var s = SY();
    return s.isMx ? 'Targets go from 0 to 10.' : s.gpa ? 'Targets go from 0 to ' + G.fmtNum(s.maxPoints, 2) + '.' : 'Targets go from ' + scaleText() + '.';
  }

  function gradingSheet() {
    var cur = G.normGrading(data.grading), d = gradingDraft(cur);
    var passing = data.settings.passingGrade, threshold = data.settings.defaultThreshold, passTouched = false;
    var native = !!(window.Capacitor && Capacitor.isNativePlatform && Capacitor.isNativePlatform());
    openSheet('<h2>Grading system</h2><p class="sheet-text">Your grades stay the same and show in the new system: a 9 out of 10 becomes 90%.</p>' +
      '<div id="gsChoices"></div>' +
      '<div class="field"><label for="gsPass">Passing grade</label><input type="text" id="gsPass" autocorrect="off" autocapitalize="characters" spellcheck="false"><p class="field-hint">Courses heading below it get flagged.</p></div>' +
      '<div class="field"><span class="field-label">Default rounding</span><div id="gsRule"></div></div>' +
      (native ? '<p class="field-hint">Another iPhone or iPad on version 1.0.1 pauses iCloud sync until it updates.</p>' : '') +
      '<div class="field-error" data-main></div>' +
      '<div class="sheet-actions"><button class="btn" data-act="cancel">Cancel</button><button class="btn btn-primary" data-act="save">Save</button></div>', function (bd) {
      var sys = cur;
      // Redraws what depends on the system: the passing grade (until typed in) and the rounding.
      function deps() {
        readCustom(bd, d);
        var r = draftGrading(d);
        // Letters half typed: still show the numbers for the scale itself.
        if (r.error && d.preset === 'custom') r = draftGrading(Object.assign({}, d, { letters: '' }));
        if (r.grading) sys = r.grading;
        goalsNote();
        withSystem(sys, function () {
          var inp = q(bd, '#gsPass');
          if (!passTouched) inp.value = SY().isMx ? G.fmtNum(passing) : sc(passing, 4);
          inp.setAttribute('inputmode', SY().letters ? 'text' : 'decimal');
          q(bd, '#gsRule').innerHTML = segHTML('gs-rule', ruleSeg(false), threshold) + '<p class="field-hint">' + esc(ruleExample(threshold, true)) + '</p>';
        });
      }
      function drawChoices() { q(bd, '#gsChoices').innerHTML = gradingChoicesHTML(d, 'gs-pick'); }
      // Goals of their own, about to go back to the usual ones: said right under the system picked.
      var mine = goalsAreCustom();
      function goalsNote() {
        var old = q(bd, '.gs-note'), on = mine && !G.sameSystem(cur, sys);
        if (!on) { if (old) old.remove(); return; }
        if (old) return;
        q(bd, '#gsChoices .choice.is-on').insertAdjacentHTML('afterend', '<p class="gs-note" role="status">' + icon('target') + '<span>Your goals will reset</span></p>');
      }
      bd._acts['gs-pick'] = function (el) {
        readCustom(bd, d);
        if (d.preset === el.dataset.val) return;
        d.preset = el.dataset.val;
        drawChoices();
        var r = draftGrading(d);
        if (r.grading) { passing = usualPass(r.grading); passTouched = false; }
        deps();
      };
      bd._sws['gs-aplus'] = function (on) { setAPlus(bd, d, on); deps(); };
      bd._segs['gs-aplus-gpa'] = function (v) { setAPlus(bd, d, null, +v); deps(); };
      bd._segs['gs-rule'] = function (v) { threshold = +v; deps(); };
      bd._segs['gs-step'] = function () { if (!passTouched) passing = usualPass(draftGrading((readCustom(bd, d), d)).grading || sys); deps(); };
      bd._segs['gs-dec'] = function () { deps(); };
      bd.addEventListener('input', function (e) {
        if (e.target.id === 'gsPass') { passTouched = true; return; }
        if (e.target.id === 'gsLo' || e.target.id === 'gsHi' || e.target.id === 'gsLetters') {
          readCustom(bd, d);
          var r = draftGrading(d);
          if (r.error) r = draftGrading(Object.assign({}, d, { letters: '' }));
          if (r.grading && !passTouched) passing = usualPass(r.grading);
          deps();
        }
      });
      bd._acts.save = function () {
        readCustom(bd, d);
        var r = draftGrading(d);
        if (r.error) { setErr(bd, r.error); return; }
        var pass = withSystem(r.grading, function () { return readPass(val(bd, '#gsPass')); });
        if (pass === null) { setErr(bd, withSystem(r.grading, function () { return 'Enter a passing grade from ' + scaleText() + '.'; })); return; }
        closeSheet(bd);
        if (JSON.stringify(r.grading) === JSON.stringify(cur) && pass === data.settings.passingGrade && threshold === data.settings.defaultThreshold) return;
        switchGrading(r.grading, pass, threshold);
        ui.whatIf = null;
        seen = {};
        lastSnap = null;
        commit();
      };
      drawChoices();
      deps();
    });
  }
  function lettersText(g) {
    return (g && g.letters || []).map(function (x) { return x.l + ' ' + G.fmtNum(x.min, 2) + (isNum(x.gpa) ? ' ' + x.gpa.toFixed(1) : ''); }).join('\n');
  }

  // ---------- HTML pieces ----------

  // "9.47 → 10": the raw grade, and the rounded final it becomes in its own tile.
  var ARROW = '<svg class="pair-arrow" viewBox="0 0 16 10" aria-hidden="true"><path d="M1 5h13M10 1l4 4-4 4"/></svg>';
  function pairHTML(raw, t, cls, key, always) {
    if (!isNum(raw)) return '<span class="pair is-muted"><span class="raw">–</span></span>';
    var fin = G.roundFinal(raw, t);
    // A whole projection is its own final: just the tile. (A course's grade passes
    // `always`: when it has a raw grade, the raw always shows, "10.00 → 10".)
    // With letters both always show, "89.0% → B+": the percent is never the letter itself.
    var whole = !SY().letters && (t === 0 || (!always && Math.abs(raw - fin) < 1e-9));
    return '<span class="pair ' + (cls || '') + '"' + (key ? countAttr(key, raw, 'pair', t) : '') + '>' +
      (whole ? '' : '<span class="raw">' + rawTxt(raw, t) + '</span>' + ARROW + '<span class="sr-only"> rounds to </span>') + '<b class="fin">' + finTxt(fin) + '</b></span>';
  }
  // A course's grade, shown one way everywhere: raw → rounded ("9.62 → 10"), or just
  // the final when there's no raw grade (an official final typed in, nothing to add up).
  function gradeHTML(c, r, cls, key) {
    var g = G.shownGrade(c, r);
    if (!isNum(g.final)) return pairHTML(null);
    if (isNum(g.raw)) return pairHTML(g.raw, thr(c), cls, key, true);
    return '<span class="pair ' + (cls || '') + '"' + (key ? countAttr(key, g.final, 'pair', thr(c)) : '') + '><b class="fin">' + finTxt(g.final) + '</b></span>';
  }
  function avgHTML(key, v) { return '<span' + countAttr(key, v) + '>' + G.fmtAvg(v) + '</span>'; }

  // The app's own icon, for the welcome screens and the About block in Settings.
  var APP_ICON = '<img class="app-icon" src="icons/icon-192.png" alt="" width="60" height="60">';

  // The check mark beside the Overview title draws itself when the app opens: the check
  // first, then the star lands. The star turns again when your average rises.
  var bootAt = Date.now();
  var MARK_PATHS = '<path class="bm-check" d="M9 26l8.5 8.5L33.5 18"/><path class="bm-star" d="M38.5 2l1.85 6.15L46.5 10l-6.15 1.85L38.5 18l-1.85-6.15L30.5 10l6.15-1.85z"/>';
  function brandMarkHTML() {
    var since = Date.now() - bootAt;
    var intro = since < 1400 && !reducedMotion();
    return '<svg class="brand-mark brand-draw' + (intro ? ' is-intro' : '') + '" viewBox="0 0 48 48" aria-hidden="true"' + (intro ? ' style="--since:' + since + 'ms"' : '') + '>' + MARK_PATHS + '</svg>';
  }
  // It draws itself again each time you come back to the app (and, in the iPhone app, the
  // moment Face ID lets you in: the native side calls AceMark.replay()).
  var replayedAt = 0;
  var markLocked = false;   // the iPhone app's lock screen is up: nobody would see it
  function replayMark() {
    // Once per return, even if both the page and the iPhone app say "you're back".
    if (markLocked || reducedMotion() || Date.now() - replayedAt < 1500) return;
    replayedAt = Date.now();
    bootAt = Date.now();
    var mark = document.querySelector('.large-title .brand-mark');
    if (!mark) return;
    mark.classList.remove('is-intro', 'is-twinkle');
    mark.style.setProperty('--since', '0ms');
    void mark.getBoundingClientRect();
    mark.classList.add('is-intro');
  }
  window.AceMark = { replay: replayMark, setLocked: function (on) { markLocked = !!on; } };
  var hiddenAt = 0;
  document.addEventListener('visibilitychange', function () {
    // The iPhone app replays it itself, and with Face ID on only once you've unlocked.
    if (window.Capacitor && Capacitor.isNativePlatform && Capacitor.isNativePlatform()) return;
    if (document.hidden) { hiddenAt = Date.now(); return; }
    // A quick glance away (pulling down Notification Center) doesn't count as opening it.
    if (hiddenAt && Date.now() - hiddenAt > 1500) replayMark();
  });
  function twinkleMark(screen) {
    var mark = screen.querySelector('.large-title .brand-mark');
    if (!mark) return;
    mark.classList.remove('is-intro', 'is-twinkle');
    void mark.getBoundingClientRect();
    mark.classList.add('is-twinkle');
  }
  // An icon and a number; VoiceOver hears the words instead ("5 courses").
  function statHTML(ico, shown, said) {
    return '<span class="stat">' + icon(ico) + '<span aria-hidden="true">' + esc(shown) + '</span><span class="sr-only">' + esc(said) + ', </span></span>';
  }
  function chip(text, kind) { return '<span class="chip ' + (kind ? 'chip-' + kind : '') + '">' + esc(text) + '</span>'; }

  function segHTML(name, options, current) {
    var idx = Math.max(0, options.map(function (o) { return String(o.val); }).indexOf(String(current)));
    var n = options.length;
    return '<div class="seg" data-seg="' + name + '" role="radiogroup">' + options.map(function (o, i) {
      return '<button type="button" class="seg-opt' + (i === idx ? ' is-on' : '') + '" data-val="' + esc(o.val) + '" role="radio" aria-checked="' + (i === idx) + '"' + (o.aria ? ' aria-label="' + esc(o.aria) + '"' : '') + '>' + o.label + '</button>';
    }).join('') + '<span class="seg-thumb" aria-hidden="true" style="width:calc((100% - 6px) / ' + n + ');transform:translateX(' + (idx * 100) + '%)"></span></div>';
  }
  function setSeg(seg, val) {
    var opts = Array.prototype.slice.call(seg.querySelectorAll('.seg-opt'));
    var idx = Math.max(0, opts.map(function (o) { return o.dataset.val; }).indexOf(String(val)));
    opts.forEach(function (o, i) { o.classList.toggle('is-on', i === idx); o.setAttribute('aria-checked', String(i === idx)); });
    var thumb = seg.querySelector('.seg-thumb');
    if (!thumb) return;
    var to = 'translateX(' + (idx * 100) + '%)';
    if (thumb.style.transform === to) return;
    thumb.style.transform = to;
    seg.classList.remove('is-moving');
    void seg.offsetWidth;
    seg.classList.add('is-moving');
    clearTimeout(seg._moveTimer);
    seg._moveTimer = setTimeout(function () { seg.classList.remove('is-moving'); }, 380);
  }
  function switchHTML(name, on, extra) {
    return '<label class="switch"><input type="checkbox" data-sw="' + name + '"' + (on ? ' checked' : '') + (extra || '') + '><i></i></label>';
  }

  // Explanations show for the first few app sessions they appear in, then go away for good.
  // Within a session a tip stays put. `tab` keeps a tip on an unopened tab from using one up.
  var TIP_SESSIONS = 3;
  var tipsThisSession = {};
  function tipHTML(key, text, tab) {
    if (!tipsThisSession[key]) {
      var counts = S.getPref('tips') || {};
      if ((counts[key] || 0) >= TIP_SESSIONS) return '';
      if (!tab || ui.tab === tab) {
        tipsThisSession[key] = true;
        counts[key] = (counts[key] || 0) + 1;
        S.setPref('tips', counts);
      }
    }
    return '<p class="hint">' + text + '</p>';
  }

  function courseChips(c, r) {
    var out = [];
    if (isFinal(c)) out.push(chip('Final', 'good'));
    if (r.estimate) out.push(chip('Estimate', 'warn'));
    if (G.hasAltGrading(c)) out.push(chip('Grading unconfirmed', 'warn'));
    if (thr(c) === 6) out.push(chip('.6 rule', 'line'));
    if (thr(c) === 0) out.push(chip('No rounding', 'line'));
    if (c.rounding.unconfirmed) out.push(chip('Rule unconfirmed', 'warn'));
    if (!c.counts) out.push(chip('Not counted'));
    if (G.atRisk(c, r, data.settings.passingGrade)) out.push(chip('At risk', 'risk'));
    var ab = !isFinal(c) && G.absenceStatus(c.absences);
    if (ab && ab.level === 'close') out.push(chip('1 absence left', 'warn'));
    else if (ab && ab.level === 'limit') out.push(chip('No absences left', 'risk'));
    else if (ab && ab.level === 'over') out.push(chip('Over the absence limit', 'risk'));
    return out.join('');
  }

  // A course name that may wrap onto more lines: the note icon stays with the last word.
  function nameWithNoteHTML(c) {
    if (!c.note) return esc(c.name);
    var name = String(c.name), cut = name.lastIndexOf(' ') + 1;
    return esc(name.slice(0, cut)) + '<span class="nowrap">' + esc(name.slice(cut)) + icon('note', 'row-note') + '</span>';
  }
  function courseRowHTML(c, sub) {
    var r = result(c);
    var t = thr(c);
    var right = isNum(r.raw) ? gradeHTML(c, r, (r.estimate ? 'is-est' : '') + (isFinal(c) ? ' is-final' : ''), 'c:' + c.id) : '<span class="row-value">No grades yet</span>';
    var subParts = [];
    if (sub) subParts.push('<span>' + esc(sub) + '</span>');
    var chips = courseChips(c, r);
    return '<button class="row row-course" data-hold="course" data-act="open-course" data-id="' + c.id + '" data-morph-id="c:' + c.id + '">' +
      '<span class="row-main"><span class="row-title" translate="no">' + nameWithNoteHTML(c) + '</span>' +
      ((subParts.length || chips) ? '<span class="row-sub">' + subParts.join('') + chips + '</span>' : '') + '</span>' +
      '<span class="row-end">' + right + icon('chev', 'row-chev') + '</span></button>';
  }

  // "Ana López" -> "AL", for the professor's round avatar.
  function initials(name) {
    var w = String(name).replace(/^(dr|dra|mtro|mtra|lic|ing|prof)\.?\s+/i, '').split(/\s+/).filter(Boolean);
    return ((w[0] || '').charAt(0) + (w.length > 1 ? w[w.length - 1].charAt(0) : '')).toUpperCase();
  }

  function emptyHTML(glyph, title, text, btnLabel, act) {
    return '<div class="empty"><div class="empty-glyph">' + icon(glyph) + '</div><p class="empty-title">' + esc(title) + '</p>' +
      '<p class="empty-text">' + esc(text) + '</p>' + (btnLabel ? '<button class="btn btn-primary" data-act="' + act + '">' + esc(btnLabel) + '</button>' : '') + '</div>';
  }

  function topbarHTML(title, actions, mark) {
    return '<header class="topbar topbar-sub topbar-root"><span></span><div class="topbar-title">' + esc(title) + '</div><div class="topbar-actions">' + (actions || '') + '</div></header>' +
      '<div class="large-title' + (mark ? ' brand' : '') + '">' + (mark || '') + '<h1>' + esc(title) + '</h1></div>';
  }
  function subbarHTML(backLabel, title, rightHTML, titleHTML) {
    return '<header class="topbar topbar-sub"><button class="back-btn" data-act="back" aria-label="Back to ' + esc(backLabel) + '"><svg><use href="#sym-back"/></svg><span>' + esc(backLabel) + '</span></button>' +
      '<div class="topbar-title">' + (titleHTML || esc(title)) + '</div>' + (rightHTML || '<span></span>') + '</header>';
  }

  // ================================================================
  // Navigation: three tabs, and a stack of pushed screens on top
  // ================================================================

  var TABS = ['overview', 'terms', 'settings'];
  var TAB_TITLES = { overview: 'Overview', terms: 'Terms', settings: 'Settings' };
  var ui = { tab: 'overview', stack: [] };
  var appEl = $('app');
  var motionQuery = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  function reducedMotion() { return !!motionQuery && motionQuery.matches; }
  function clamp01(n) { return n < 0 ? 0 : n > 1 ? 1 : n; }

  function tabEl(name) { return $('screen-' + name); }
  function topScreen() { return ui.stack.length ? ui.stack[ui.stack.length - 1].el : tabEl(ui.tab); }

  function setActive(el) {
    Array.prototype.forEach.call(appEl.querySelectorAll('.screen'), function (s) { s.classList.toggle('is-active', s === el); });
  }
  // Tab bar and toast position for whatever is on top.
  function setChrome() {
    var pushed = ui.stack.length > 0;
    $('tabbar').classList.toggle('is-hidden', pushed);
    appEl.classList.toggle('no-tabbar', pushed);
    $('toast').classList.toggle('no-tabbar', pushed);
    $('undo').classList.toggle('no-tabbar', pushed);
    $('impact').classList.toggle('no-tabbar', pushed);
  }

  // A plain switch between tabs: the new one slides in from the side you're heading to.
  // (.entering is what turns that on, so nothing replays behind a screen opening or closing.)
  function goTab(name) {
    if (ui.stack.length) return;
    endMorph();
    var dir = TABS.indexOf(name) - TABS.indexOf(ui.tab);
    ui.tab = name;
    renderTab(name);
    document.querySelectorAll('.tab').forEach(function (t) { t.classList.toggle('is-active', t.dataset.tab === name); });
    moveTabLens();
    var el = tabEl(name);
    setActive(null);
    appEl.classList.remove('entering');
    void el.offsetWidth;
    appEl.style.setProperty('--dir', dir > 0 ? '1' : dir < 0 ? '-1' : '0');
    appEl.classList.add('entering');
    el.classList.add('is-active');
    setChrome();
    window.scrollTo(0, 0);
    updateCompact();
    react(el);
  }

  function backLabelFor(index) {
    if (index === 0) return TAB_TITLES[ui.tab];
    var prev = ui.stack[index - 1];
    if (prev.type === 'term') return termLabel(termById(prev.id)) || 'Back';
    if (prev.type === 'course') { var c = courseById(prev.id); return c ? c.name : 'Back'; }
    if (prev.type === 'whatif') return 'What if';
    return 'Back';
  }

  // src: the row that was tapped. The new screen grows out of it.
  function push(type, id, src) {
    endMorph();
    var under = topScreen();
    var el = document.createElement('section');
    el.className = 'screen';
    el.dataset.type = type;
    el.dataset.key = type + ':' + id;
    appEl.appendChild(el);
    var entry = { type: type, id: id, el: el, scroll: window.scrollY, morphId: src && src.dataset ? src.dataset.morphId || null : null };
    ui.stack.push(entry);
    delete seen[el.dataset.key];
    renderEntry(entry, ui.stack.length - 1);
    history.pushState({ ace: ui.stack.length }, '');
    appEl.classList.remove('entering');
    setChrome();
    if (reducedMotion()) {
      setActive(el);
      window.scrollTo(0, 0);
      updateCompact();
      react(el);
      return;
    }
    startMorph({ entry: entry, under: under, from: 0, to: 1, detailScroll: 0, src: src });
  }

  function detachTop() {
    var entry = ui.stack.pop();
    if (entry && entry.type === 'whatif') ui.whatIf = null;  // leaving throws the sandbox away
    return entry;
  }
  function renderUnder() {
    if (ui.stack.length) renderEntry(ui.stack[ui.stack.length - 1], ui.stack.length - 1);
    else renderTab(ui.tab);
  }
  // Take the top screen away with no animation.
  function dropTop() {
    endMorph();
    var entry = detachTop();
    if (!entry) return;
    entry.el.remove();
    renderUnder();
    setActive(topScreen());
    setChrome();
    window.scrollTo(0, entry.scroll || 0);
    updateCompact();
  }

  // Going back: the screen shrinks into the row it came from.
  // fromHistory: the browser's own back already popped the entry. viaDrag: an edge swipe is holding the screen.
  var ignorePops = 0;
  function closeTop(o) {
    o = o || {};
    var entry = ui.stack[ui.stack.length - 1];
    if (!entry) return;
    if (!o.fromHistory && history.state && history.state.ace) { ignorePops++; history.back(); }
    var m = morph;
    if (m && m.entry === entry && (o.viaDrag || (m.to === 1 && !m.dragging))) {
      // Already in motion (a swipe let go, or a change of mind while it was opening): the same spring heads back.
      detachTop();
      setChrome();
      m.to = 0;
      m.dragging = false;
      runMorph();
      return;
    }
    endMorph();
    var detailScroll = window.scrollY;
    detachTop();
    var under = topScreen();
    renderUnder();
    setChrome();
    appEl.classList.remove('entering');
    if (reducedMotion()) {
      entry.el.remove();
      setActive(under);
      window.scrollTo(0, entry.scroll || 0);
      updateCompact();
      react(under);
      return;
    }
    startMorph({ entry: entry, under: under, from: 1, to: 0, detailScroll: detailScroll });
  }
  function popToRoot() {
    var n = ui.stack.length;
    if (!n) return;
    var depth = history.state && history.state.ace ? history.state.ace : 0;
    while (ui.stack.length) dropTop();
    if (depth) { ignorePops++; history.go(-depth); }
  }

  window.addEventListener('popstate', function () {
    if (ignorePops > 0) { ignorePops--; return; }
    var depth = history.state && history.state.ace ? history.state.ace : 0;
    if (ui.stack.length === depth + 1) { closeTop({ fromHistory: true }); return; }
    while (ui.stack.length > depth) dropTop();
  });

  // ---------- row ⇄ screen ----------
  // Opening a course or a term grows its row into the screen; going back shrinks the screen
  // into that same row, like opening and closing an app on the iPhone home screen. One spring
  // drives it, so an edge swipe can hold it and a change of mind can turn it around.

  var morph = null;
  var MORPH_DEFAULT = { course: 'c:', term: 't:', whatif: 'whatif' };

  function morphSource(under, entry) {
    var ids = [entry.morphId, entry.type === 'whatif' ? 'whatif' : MORPH_DEFAULT[entry.type] + entry.id];
    var nodes = under.querySelectorAll('[data-morph-id]');
    for (var k = 0; k < ids.length; k++) {
      if (!ids[k]) continue;
      for (var i = 0; i < nodes.length; i++) if (nodes[i].dataset.morphId === ids[k]) return nodes[i];
    }
    return null;
  }

  function startMorph(o) {
    var el = o.entry.el, under = o.under;
    var H = window.innerHeight;
    appEl.classList.add('is-morphing');
    // The screen underneath stays in the page at the spot you left it; the new one floats above.
    setActive(under);
    layoutGauges(under);
    el.classList.add('is-morph');
    el.style.height = H + 'px';
    if (o.from === 1) window.scrollTo(0, o.entry.scroll || 0);
    el.scrollTop = o.detailScroll || 0;
    var box = el.getBoundingClientRect();
    var m = morph = { entry: o.entry, el: el, under: under, W: box.width, L: box.left, H: H, p: o.from, v: 0, to: o.to, ox: 0, oy: 0, detailScroll: o.detailScroll || 0, dragging: !!o.dragging, raf: 0, last: 0 };

    var src = o.src && under.contains(o.src) ? o.src : morphSource(under, o.entry);
    var r = src ? src.getBoundingClientRect() : null;
    if (r && o.from === 1 && (r.top < 64 || r.bottom > H - 40)) {
      // Heading back to a row that has slipped out of view: bring it back first.
      window.scrollTo(0, Math.max(0, window.scrollY + r.top - Math.max(96, (H - r.height) / 2)));
      r = src.getBoundingClientRect();
    }
    if (r && r.width > 0 && r.bottom > 0 && r.top < H) {
      var radius = Math.max(14, parseFloat(getComputedStyle(src).borderTopLeftRadius) || 0);
      m.rect = { left: r.left, top: r.top, width: r.width, height: r.height, radius: radius };
      var clone = document.createElement('div');
      clone.className = 'morph-clone';
      var copy = src.cloneNode(true);
      copy.removeAttribute('data-morph-id');
      copy.removeAttribute('data-act');
      clone.appendChild(copy);
      clone.style.width = r.width + 'px';
      clone.style.height = r.height + 'px';
      clone.style.top = m.detailScroll + 'px';
      clone.style.borderRadius = radius + 'px';
      clone.style.transform = 'scale(' + (m.W / r.width) + ')';
      el.appendChild(clone);
      m.clone = clone;
      m.src = src;
      src.style.visibility = 'hidden';
    } else {
      // Nothing to grow from or land on (a brand-new course, say): a soft zoom and fade.
      m.rect = { left: m.L + m.W * 0.05, top: H * 0.06, width: m.W * 0.9, height: H * 0.9, radius: 28 };
      m.fade = true;
    }
    m.scrim = document.createElement('div');
    m.scrim.className = 'morph-scrim';
    document.body.appendChild(m.scrim);
    under.style.transformOrigin = '50% ' + (window.scrollY + H / 2 - under.offsetTop) + 'px';
    paintMorph(m);
    if (!m.dragging) runMorph();
  }

  // p runs from 0 (the row) to 1 (the full screen). The screen keeps its proportions:
  // it scales with the width and is cropped to the height, so nothing ever looks squashed.
  function paintMorph(m) {
    var p = m.p, pc = clamp01(p), r = m.rect;
    var w = Math.max(40, r.width + (m.W - r.width) * p);
    var h = Math.max(40, r.height + (m.H - r.height) * p);
    var x = (r.left - m.L) * (1 - p) + m.ox;
    var y = r.top * (1 - p) + m.oy;
    var s = w / m.W;
    var radius = (r.radius * (1 - pc) + 130 * pc * (1 - pc)) / s;
    var cut = Math.max(0, m.H - h / s);
    var clip = 'inset(0px 0px ' + cut.toFixed(2) + 'px 0px round ' + radius.toFixed(2) + 'px)';
    m.el.style.transform = 'translate3d(' + x.toFixed(2) + 'px,' + y.toFixed(2) + 'px,0) scale(' + s.toFixed(5) + ')';
    m.el.style.webkitClipPath = clip;
    m.el.style.clipPath = clip;
    // The row's face fades out before the screen fades in, so the two never ghost over each other.
    if (m.clone) {
      m.clone.style.opacity = clamp01(1 - p / 0.26).toFixed(3);
      m.el.style.setProperty('--mo', clamp01((p - 0.12) / 0.34).toFixed(3));
    }
    m.el.classList.toggle('is-landing', !!m.clone && p < 0.3);
    if (m.fade) m.el.style.opacity = clamp01(p * 1.5).toFixed(3);
    m.scrim.style.opacity = (0.3 * pc).toFixed(3);
    m.under.style.transform = 'scale(' + (1 - 0.055 * pc).toFixed(5) + ')';
  }

  function runMorph() {
    if (!morph || morph.raf) return;
    morph.last = 0;
    morph.raf = requestAnimationFrame(stepMorph);
  }

  function stepMorph(now) {
    var m = morph;
    if (!m) return;
    m.raf = 0;
    var dt = m.last ? Math.min(0.034, (now - m.last) / 1000) : 1 / 60;
    m.last = now;
    // Opening settles without overshoot; closing is a touch looser so the row lands with a small give.
    var k = m.to === 1 ? 300 : 250;
    var c = m.to === 1 ? 31 : 26;
    for (var t = 0; t < dt; t += 0.004) {
      var step = Math.min(0.004, dt - t);
      m.v += (-k * (m.p - m.to) - c * m.v) * step;
      m.p += m.v * step;
    }
    var ease = Math.pow(0.002, dt / 0.32);
    m.ox *= ease;
    m.oy *= ease;
    if (Math.abs(m.p - m.to) < 0.0015 && Math.abs(m.v) < 0.04) { endMorph(); return; }
    paintMorph(m);
    m.raf = requestAnimationFrame(stepMorph);
  }

  // Settle wherever the spring was heading and put the page back to normal.
  function endMorph() {
    var m = morph;
    if (!m) return;
    morph = null;
    if (m.raf) cancelAnimationFrame(m.raf);
    var opened = m.to === 1;
    m.el.classList.remove('is-morph', 'is-landing');
    m.el.style.transform = m.el.style.webkitClipPath = m.el.style.clipPath = m.el.style.height = m.el.style.opacity = '';
    m.el.style.removeProperty('--mo');
    m.under.style.transform = m.under.style.transformOrigin = '';
    if (m.clone) m.clone.remove();
    if (m.src) m.src.style.visibility = '';
    m.scrim.remove();
    appEl.classList.remove('is-morphing');
    if (opened) {
      setActive(m.el);
      window.scrollTo(0, m.detailScroll);
    } else {
      m.el.remove();
      setActive(m.under);
    }
    updateCompact();
    react(opened ? m.el : m.under);
  }
  window.addEventListener('resize', endMorph);
  document.addEventListener('visibilitychange', function () { if (document.hidden) endMorph(); });

  function renderEntry(entry, index) {
    if (entry.type === 'term') {
      var t = termById(entry.id);
      if (!t) return false;
      renderTerm(entry.el, t, backLabelFor(index));
    } else if (entry.type === 'course') {
      var c = courseById(entry.id);
      if (!c) return false;
      renderCourse(entry.el, c, backLabelFor(index));
    } else if (entry.type === 'whatif') {
      renderWhatIf(entry.el, backLabelFor(index));
    }
    return true;
  }

  function renderTab(name) {
    if (name === 'overview') renderOverview(tabEl('overview'));
    else if (name === 'terms') renderTerms(tabEl('terms'));
    else if (name === 'settings') renderSettings(tabEl('settings'));
  }

  function renderAll() {
    useGrading();
    projMemo = null;
    endMorph();
    refreshUserText();
    // The entrance fade is for switching tabs only: a redraw after a change must not replay it.
    appEl.classList.remove('entering');
    TABS.forEach(renderTab);
    // A screen whose term or course was deleted closes itself.
    for (var i = 0; i < ui.stack.length; i++) {
      if (!renderEntry(ui.stack[i], i)) {
        var drop = ui.stack.length - i;
        while (ui.stack.length > i) dropTop();
        ignorePops++;
        history.go(-drop);
        break;
      }
    }
    updateCompact();
    lastSnap = snapshot();
    react(topScreen());
  }

  function updateCompact() {
    if (morph) return;
    var y = window.scrollY;
    var bar = topScreen().querySelector('.topbar');
    if (!bar) return;
    bar.classList.toggle('is-compact', bar.classList.contains('topbar-root') ? y > 38 : bar.classList.contains('topbar-sub') ? y > 56 : y > 8);
    fitBack(bar);
    if (!bar._fitLater) { bar._fitLater = true; requestAnimationFrame(function () { fitBack(bar); }); }
  }
  // Like iOS: the back button shows the previous screen's whole name if it fits beside the
  // centered title, and just the arrow if it doesn't (never a name cut to "Semest...").
  function fitBack(bar) {
    var btn = bar.querySelector('.back-btn'), title = bar.querySelector('.topbar-title');
    if (!btn || !title) return;
    var label = btn.querySelector('span');
    var key = bar.clientWidth + '|' + label.textContent + '|' + title.textContent;
    if (bar._fitKey === key) return;
    bar._fitKey = key;
    btn.classList.remove('is-bare');
    btn.style.maxWidth = 'none';
    var b = bar.getBoundingClientRect(), r = btn.getBoundingClientRect();
    var titleW = Math.min(title.scrollWidth, b.width * 0.38);
    var room = b.left + b.width / 2 - titleW / 2 - 10 - r.left;
    if (r.width > room) btn.classList.add('is-bare');
    btn.style.maxWidth = Math.max(0, room) + 'px';
  }
  window.addEventListener('scroll', updateCompact, { passive: true });
  // iPad and Mac windows change size while the app is open: fit the back button again.
  window.addEventListener('resize', updateCompact);

  // ---------- tab bar: tap, or press and slide ----------

  function moveTabLens() {
    var active = document.querySelector('.tab.is-active');
    if (!active) return;
    var lens = $('tabLens');
    lens.style.width = active.offsetWidth + 'px';
    lens.style.transform = 'translateX(' + active.offsetLeft + 'px)';
  }

  var tabDraggedAt = 0;
  function wireTabBar() {
    var bar = $('tabbar');
    var lens = $('tabLens');
    var tabs = Array.prototype.slice.call(bar.querySelectorAll('.tab'));
    var drag = null;
    function tabAt(x) {
      var hit = null;
      tabs.forEach(function (t) { var r = t.getBoundingClientRect(); if (x >= r.left && x <= r.right) hit = t; });
      if (hit) return hit;
      return x < tabs[0].getBoundingClientRect().left ? tabs[0] : tabs[tabs.length - 1];
    }
    tabs.forEach(function (tab) {
      tab.addEventListener('click', function () {
        if (Date.now() - tabDraggedAt < 400) return;
        goTab(tab.dataset.tab);
      });
    });
    bar.addEventListener('pointerdown', function (e) { if (e.button === 0) drag = { id: e.pointerId, x: e.clientX, moved: false }; });
    bar.addEventListener('pointermove', function (e) {
      if (!drag || e.pointerId !== drag.id) return;
      if (!drag.moved) {
        if (Math.abs(e.clientX - drag.x) < 6) return;
        drag.moved = true;
        try { bar.setPointerCapture(e.pointerId); } catch (err) {}
        bar.classList.add('is-dragging');
      }
      var left = bar.getBoundingClientRect().left;
      var w = lens.offsetWidth;
      var min = tabs[0].offsetLeft, max = tabs[tabs.length - 1].offsetLeft + tabs[tabs.length - 1].offsetWidth - w;
      lens.style.transform = 'translateX(' + Math.max(min, Math.min(max, e.clientX - left - w / 2)) + 'px)';
      var over = tabAt(e.clientX);
      tabs.forEach(function (t) { t.classList.toggle('is-hover', t === over); });
    });
    function end(e) {
      if (!drag || e.pointerId !== drag.id) return;
      var moved = drag.moved;
      drag = null;
      bar.classList.remove('is-dragging');
      tabs.forEach(function (t) { t.classList.remove('is-hover'); });
      if (!moved) return;
      tabDraggedAt = Date.now();
      var target = e.type === 'pointerup' ? tabAt(e.clientX) : null;
      if (target && target.dataset.tab !== ui.tab) goTab(target.dataset.tab);
      else moveTabLens();
    }
    bar.addEventListener('pointerup', end);
    bar.addEventListener('pointercancel', end);
    window.addEventListener('resize', moveTabLens);
  }

  // ---------- left-edge swipe back (the home-screen app has no browser swipe) ----------
  // The screen shrinks toward its row under your finger; let go and it lands there or springs back.

  function wireEdgeSwipe() {
    if (!window.navigator.standalone) return;
    var tracking = false, locked = false, startX = 0, startY = 0, lastX = 0, lastT = 0, speed = 0, dx = 0;
    document.addEventListener('touchstart', function (e) {
      if (!ui.stack.length || morph || e.touches.length !== 1 || document.querySelector('.sheet-backdrop') || e.touches[0].clientX > 24) return;
      tracking = true; locked = false; dx = 0; speed = 0;
      startX = lastX = e.touches[0].clientX; startY = e.touches[0].clientY; lastT = e.timeStamp;
    }, { passive: true });
    // Always listening (and able to cancel scrolling), so the phone asks before it scrolls the
    // page: added only once a swipe began, it came too late and the page behind scrolled along
    // with the swipe ("double screen"). It returns at once for every other touch.
    document.addEventListener('touchmove', move, { passive: false });
    function move(e) {
      if (!tracking) return;
      var x = e.touches[0].clientX, mx = x - startX, my = e.touches[0].clientY - startY;
      if (!locked) {
        // A touch that starts at the very left edge belongs to the swipe from its first move,
        // so the page never starts scrolling under it.
        if (e.cancelable) e.preventDefault();
        if (Math.abs(mx) < 6 && Math.abs(my) < 6) return;
        if (Math.abs(my) > Math.abs(mx)) { tracking = false; return; }
        if (reducedMotion()) { tracking = false; closeTop(); return; }
        locked = true;
        var n = ui.stack.length;
        var entry = ui.stack[n - 1];
        var under = n > 1 ? ui.stack[n - 2].el : tabEl(ui.tab);
        appEl.classList.remove('entering');
        if (n > 1) renderEntry(ui.stack[n - 2], n - 2); else renderTab(ui.tab);
        startMorph({ entry: entry, under: under, from: 1, to: 1, detailScroll: window.scrollY, dragging: true });
      }
      if (e.cancelable) e.preventDefault();
      var m = morph;
      if (!m) return;
      if (e.timeStamp > lastT) speed = (x - lastX) / (e.timeStamp - lastT);
      lastX = x; lastT = e.timeStamp;
      dx = Math.max(0, mx);
      m.p = 1 - Math.min(0.74, dx / m.W * 0.92);
      m.ox = dx * 0.2;
      m.oy = my * 0.16;
      paintMorph(m);
    }
    function end(e) {
      if (!tracking) return;
      tracking = false;
      var m = morph;
      if (!locked || !m) return;
      // A finger that stopped before lifting isn't a flick.
      if (e.timeStamp - lastT > 90) speed = 0;
      m.v = -speed * 1000 / m.W * 0.92;
      if (dx > m.W * 0.3 || (speed > 0.45 && dx > 30)) {
        closeTop({ viaDrag: true });
      } else {
        m.dragging = false;
        m.to = 1;
        runMorph();
      }
    }
    document.addEventListener('touchend', end);
    document.addEventListener('touchcancel', end);
  }

  // ================================================================
  // Overview
  // ================================================================

  var TIER_STATUS = {
    secured: { label: 'Secured', kind: 'good' },
    track: { label: 'On track', kind: 'good chip-line' },
    reachable: { label: 'Reachable', kind: 'warn' },
    out: { label: 'Out of reach', kind: '' },
    none: { label: 'No courses yet', kind: '' }
  };

  // The red card's badges: courses finished (check) and in progress (clock), and a thin line
  // under them that fills to the share of the degree already finished.
  function heroBadgesHTML(s) {
    var done = s.officialCount || 0, open = s.inProgress || 0, all = done + open + (s.future || 0);
    var b = (done ? '<span class="hero-badge">' + icon('check') + '<span>' + done + ' finished</span></span>' : '') +
      (open ? '<span class="hero-badge">' + icon('clock') + '<span>' + open + ' in progress</span></span>' : '');
    if (!b) return '';
    var line = done && all ? '<div class="hero-line" aria-hidden="true"><i style="--p:' + (done / all * 100).toFixed(1) + '%"></i></div>' : '';
    return '<div class="hero-badges">' + b + '</div>' + line;
  }

  function renderOverview(el) {
    var s = G.summarize(data);
    var addBtn = '<button class="icon-btn icon-btn-primary" data-act="quick-add" aria-label="Add a course"><svg><use href="#sym-plus"/></svg></button>';
    var h = topbarHTML('Ace Compass', addBtn, brandMarkHTML());

    if (!data.terms.length) {
      h += '<div class="card">' + emptyHTML('terms', 'Add your first term', 'Start with the semester you’re in now, or the first one you finished. Then add its courses.', 'Add a term', 'add-term') + '</div>';
      el.innerHTML = h;
      return;
    }

    // Hero: the cumulative average
    h += '<section class="hero">';
    if (s.official != null) {
      h += '<div class="hero-label">' + (SY().gpa ? 'Cumulative GPA' : 'Cumulative average') + '</div><div class="hero-value">' + avgHTML('cum', s.official) + '</div>' +
        heroBadgesHTML(s);
      if (s.remaining > 0) {
        h += '<div class="hero-split"><div><div class="hero-label">Projected</div><div class="hero-small">' + avgHTML('proj', s.projected) + '</div></div>' +
          '<div><div class="hero-label">Possible range</div><div class="hero-small">' + (SY().isMx || SY().high || SY().gpa ? avgHTML('lo', s.worst) + '–' + avgHTML('hi', s.best) : avgHTML('hi', s.best) + '–' + avgHTML('lo', s.worst)) + '</div></div></div>';
      }
    } else if (s.projected != null) {
      h += '<div class="hero-label">' + (SY().gpa ? 'Projected GPA' : 'Projected average') + '</div><div class="hero-value">' + avgHTML('proj', s.projected) + '</div>' +
        heroBadgesHTML(s);
    } else {
      h += '<div class="hero-label">' + (SY().gpa ? 'Cumulative GPA' : 'Cumulative average') + '</div><div class="hero-empty">No grades yet</div>' +
        '<div class="hero-sub">' + (SY().gpa ? 'Add courses to a term to see your GPA here.' : 'Add courses to a term to see your average here.') + '</div>';
    }
    h += '</section>';

    if (s.denominator > 0) {
      var parts = [];
      if (s.inProgress) parts.push(plural(s.inProgress, 'course') + ' in progress at expected finals');
      if (s.future) parts.push(plural(s.future, 'future course') + ' at ' + ptsTxt(s.assumed) + ' (assumed)');
      if (parts.length) h += tipHTML('projected', 'Projected: ' + esc(parts.join(', ')) + '.', 'overview');
    }
    if (s.inProgress > 0 || s.future > 0) {
      h += '<button class="btn btn-block whatif-open" data-act="open-whatif" data-morph-id="whatif">' + icon('target') + 'What if…<small>' + (SY().gpa ? 'Try grades and see your GPA' : 'Try grades and see your average') + '</small></button>';
    }

    h += comingUpHTML();

    // Goals: one gauge
    if (s.tiers.length) {
      h += '<section class="card goals-card"><div class="card-head"><h3>Goals' + (s.remaining > 0 ? '<span class="cat-weight">' + plural(s.remaining, 'course') + ' left</span>' : '') + '</h3><button class="text-btn text-btn-sm" data-act="edit-tiers">Edit</button></div>' +
        gaugeHTML(s, false);
      var note = s.totalCourses
        ? 'Out of ' + s.totalCourses + ' courses: ' + s.officialCount + ' finished, ' + s.inProgress + ' in progress, ' + s.future + ' still to take.'
        : 'Based on the ' + plural(s.denominator, 'course') + ' you’ve added. Set your degree’s total courses in Settings to plan the whole degree.';
      h += (s.remaining > 0 && s.denominator ? tipHTML('gauge', 'Shaded: where you can still finish. Hollow dot: projected.', 'overview') : '') + tipHTML('goal-basis', esc(note), 'overview') + '</section>';
    }

    // In progress
    var current = data.courses.filter(function (c) { return !isFinal(c); });
    h += '<div class="section-label">In progress</div>';
    if (current.length) {
      var severalTerms = current.some(function (c) { return c.termId !== current[0].termId; });
      h += '<section class="card card-flush" style="margin-top:0">' + current.map(function (c) { return courseRowHTML(c, severalTerms ? termLabel(termById(c.termId)) : ''); }).join('') + '</section>';
    } else {
      h += '<section class="card" style="margin-top:0">' + emptyHTML('book', 'Nothing in progress', 'Courses you’re taking now show up here with their expected final grades.', 'Add a course', 'quick-add') + '</section>';
    }

    el.innerHTML = h;
  }

  // ================================================================
  // Goal gauge: your average as a marker on a track, with a line for every goal
  // ================================================================

  var GOAL_ICON = {
    secured: '<svg viewBox="0 0 14 14"><circle cx="7" cy="7" r="7" class="gg-fill"/><path d="M3.9 7.3l2.1 2.1 4.1-4.4" class="gg-on"/></svg>',
    track: '<svg viewBox="0 0 14 14"><circle cx="7" cy="7" r="6" class="gg-ring"/><path d="M4.2 7.3l1.9 1.9 3.7-4" class="gg-mark"/></svg>',
    reachable: '<svg viewBox="0 0 14 14"><circle cx="7" cy="7" r="6" class="gg-ring"/><path d="M7 9.8V4.4M4.7 6.5L7 4.2l2.3 2.3" class="gg-mark"/></svg>',
    out: '<svg viewBox="0 0 14 14"><circle cx="7" cy="7" r="6" class="gg-ring"/><path d="M4.4 7h5.2" class="gg-mark"/></svg>'
  };
  function goalGlyph(kind, label) {
    return '<span class="goal-glyph is-' + kind + '" role="img" aria-label="' + esc(label) + '">' + (GOAL_ICON[kind] || GOAL_ICON.out) + '</span>';
  }
  function ninesText(tier) {
    if (tier.ninesAffordable == null) return '';
    var t = tier.ninesAffordable === tier.remaining ? 'all 9s ok' : tier.ninesAffordable === 0 ? 'all 10s'
      : tier.ninesAffordable === 1 ? 'one 9 ok' : tier.ninesAffordable + ' nines ok';
    return '<span class="need-pill">' + t + '</span>';
  }

  // whatIf: the sandbox's numbers, where every course in progress already has its tried final.
  function gaugeHTML(s, whatIf) {
    var tiers = s.tiers.slice().sort(function (a, b) { return a.target - b.target; });
    var now = isNum(s.official) ? s.official : null;
    var proj = s.remaining > 0 && isNum(s.projected) ? s.projected : null;
    var vals = tiers.map(function (t) { return t.target; });
    if (now !== null) vals.push(now);
    if (proj !== null) vals.push(proj);
    var hi = SY().gpa ? SY().maxPoints : 10;
    var lo = hi === 10 ? Math.max(0, Math.min(9, Math.min.apply(null, vals) - 0.15)) : Math.max(0, Math.min(hi * 0.9, Math.min.apply(null, vals) - hi * 0.015));
    var x = function (v) { return +(clamp01((v - lo) / (hi - lo)) * 100).toFixed(2); };

    var info = tiers.map(function (tier) {
      var st = TIER_STATUS[tier.status] || TIER_STATUS.out;
      var kind = tier.status === 'none' ? 'out' : tier.status;
      var label = st.label, need = '';
      if (whatIf && tier.remaining === 0 && tier.status !== 'none') {
        var gap = tier.target * s.denominator - s.officialSum;
        var pts = Math.ceil(gap - 1e-9);
        label = gap <= 1e-9 ? 'Reached' : 'Not reached';
        if (gap > 1e-9 && !SY().isMx) kind = 'reachable';
        else if (gap > 1e-9) { kind = 'reachable'; need = 'short by <b class="num">' + pts + '</b> ' + (pts === 1 ? 'point' : 'points'); }
      } else if ((tier.status === 'track' || tier.status === 'reachable') && tier.remaining > 0 && tier.neededAverage > 0 && tier.neededAverage <= hi + 1e-9) {
        need = (whatIf ? 'then needs ' : 'needs ') + '<b class="num">' + needPtsTxt(tier.neededAverage) + '</b>' + ninesText(tier);
      }
      return { tier: tier, kind: kind, label: label, need: need, x: x(tier.target) };
    });

    var tipParts = [];
    if (now !== null) tipParts.push((whatIf ? 'What-if ' : 'Now ') + G.fmtAvg(now));
    if (proj !== null) tipParts.push('Projected ' + G.fmtAvg(proj));
    if (s.remaining > 0 && isNum(s.worst) && isNum(s.best)) tipParts.push('Can finish ' + (SY().isMx || SY().high || SY().gpa ? G.fmtAvg(s.worst) + '–' + G.fmtAvg(s.best) : G.fmtAvg(s.best) + '–' + G.fmtAvg(s.worst)));

    var h = '<div class="gauge chart' + (whatIf ? ' is-whatif' : '') + '"><div class="g-plot"' + (tipParts.length ? ' data-tip="' + esc(tipParts.join('\n')) + '"' : '') + '><div class="g-track"></div>';
    if (s.remaining > 0 && isNum(s.worst) && isNum(s.best)) {
      var bl = x(Math.max(lo, s.worst)), bw = +(x(s.best) - bl).toFixed(2);
      h += '<div class="g-band' + (s.worst < lo - 1e-9 ? ' is-cut' : '') + '" data-slide="band" data-l="' + bl + '" data-w="' + bw + '" style="left:' + bl + '%;width:' + bw + '%"></div>';
    }
    info.forEach(function (g) { h += '<i class="g-tick" style="left:' + g.x + '%"></i>'; });
    if (proj !== null) h += '<div class="g-dot g-proj" data-slide="proj" data-l="' + x(proj) + '" style="left:' + x(proj) + '%">' + (now === null ? '<b class="g-val num"' + countAttr('g-proj', proj) + '>' + G.fmtAvg(proj) + '</b>' : '') + '</div>';
    if (now !== null) h += '<div class="g-dot g-now" data-slide="now" data-l="' + x(now) + '" style="left:' + x(now) + '%"><b class="g-val num"' + countAttr('g-now', now) + '>' + G.fmtAvg(now) + '</b></div>';
    h += '</div><div class="g-axis">';
    info.forEach(function (g) {
      h += '<button type="button" class="g-lab" style="left:' + g.x + '%" data-state="goal:' + esc(g.tier.id) + '" data-s="' + g.kind + '" data-tip="' + esc(g.tier.name + ' ' + ptsTxt(g.tier.target) + '\n' + g.label) + '">' +
        goalGlyph(g.kind, g.label) + '<b class="num">' + ptsTxt(g.tier.target) + '</b><small>' + esc(g.tier.name.split(' ')[0].slice(0, 10)) + '</small></button>';
    });
    if (!tiers.some(function (t) { return t.target > hi - hi * 0.025; })) h += '<span class="g-end num">' + (hi === 10 && SY().isMx ? '10' : ptsTxt(hi, 2)) + '</span>';
    h += '</div>';

    var rows = info.filter(function (g) { return g.need; });
    if (rows.length) {
      h += '<div class="goal-rows">' + rows.map(function (g) {
        return '<div class="goal-row">' + goalGlyph(g.kind, g.label) + '<span class="goal-name">' + esc(g.tier.name) + '</span><span class="goal-target num">' + ptsTxt(g.tier.target) + '</span><span class="goal-need">' + g.need + '</span></div>';
      }).join('') + '</div>';
    }
    if (!s.denominator) h += '<p class="hint">Add courses to see where you stand.</p>';
    h += '<div class="sr-only"><table><caption>Goals</caption><tr><th>Goal</th><th>Target</th><th>Status</th><th>Needs</th></tr>' + info.map(function (g) {
      return '<tr><td>' + esc(g.tier.name) + '</td><td>' + ptsTxt(g.tier.target) + '</td><td>' + g.label + '</td><td>' + (g.need ? g.need.replace(/<span class="need-pill">/, ', ').replace(/<[^>]+>/g, '') : '–') + '</td></tr>';
    }).join('') + '</table></div></div>';
    return h;
  }

  // Goal labels that would run into each other drop to a second line.
  function layoutGauges(root) {
    root.querySelectorAll('.g-axis').forEach(function (axis) {
      var rightEdge = [-1e9, -1e9], anyLow = false;
      Array.prototype.forEach.call(axis.querySelectorAll('.g-lab'), function (lab) {
        lab.classList.remove('is-low');
        var r = lab.getBoundingClientRect();
        if (!r.width) return;
        var low = r.left < rightEdge[0] + 4 && r.left >= rightEdge[1] + 4;
        if (low) { lab.classList.add('is-low'); anyLow = true; }
        rightEdge[low ? 1 : 0] = r.right;
      });
      axis.classList.toggle('has-low', anyLow);
      var end = axis.querySelector('.g-end');
      if (end) end.classList.toggle('hidden', end.getBoundingClientRect().left < Math.max(rightEdge[0], rightEdge[1]) + 4);
    });
  }

  // ================================================================
  // Coming up: dated pending items, with what each one needs
  // ================================================================

  function pad2(n) { return n < 10 ? '0' + n : String(n); }
  function dayDiff(key) {
    var p = key.split('-');
    var d = new Date(+p[0], +p[1] - 1, +p[2]);
    var t = new Date(); t.setHours(0, 0, 0, 0);
    return Math.round((d - t) / 86400000);
  }
  function relDay(key) {
    var d = dayDiff(key);
    if (d === 0) return 'Today';
    if (d === 1) return 'Tomorrow';
    if (d > 1 && d < 7) {
      var p = key.split('-');
      var w = new Date(+p[0], +p[1] - 1, +p[2]).toLocaleDateString(dateLocale(), { weekday: 'long' });
      return w.charAt(0).toUpperCase() + w.slice(1); // Spanish writes "miércoles"; it sits next to "Mañana"
    }
    return formatDate(key);
  }
  // relDay as HTML: a far date gets a small pill with the days left.
  function relDayHTML(key) {
    var d = dayDiff(key);
    return esc(relDay(key)) + (d >= 7 && d <= 45 ? '<span class="days-pill">in ' + d + ' days</span>' : '');
  }

  function pendingItemsIn(filterFn) {
    var out = [];
    data.courses.forEach(function (c) {
      if (c.mode !== 'weighted' || isFinal(c)) return;
      c.categories.forEach(function (g) {
        g.items.forEach(function (it) { if (it.status === 'pending' && filterFn(it)) out.push({ c: c, it: it, dd: it.date ? dayDiff(it.date) : null }); });
      });
    });
    return out;
  }

  function upNeedHTML(c, it) {
    var r = result(c);
    // Mexico and letter systems keep the whole grade or letter; others keep the grade itself (a 1.4 stays a 1.4).
    var F = SY().isMx || SY().letters ? G.wholeOf(r.expectedFinal) : r.expectedFinal;
    if (!isNum(F)) return '';
    var opts = { assumed: assumed() };
    var n = G.neededOnItem(c, it.id, F, opts);
    var h = '';
    if (n.status === 'secured') h += '<small class="up-safe">Your ' + finTxt(F) + ' is safe</small>';
    else if (n.status === 'needed') h += '<b class="num">' + needTxt(n.score) + '</b><small>keeps your ' + finTxt(F) + '</small>';
    var F1 = nextUp(F);
    if (isNum(F1)) {
      var up = G.neededOnItem(c, it.id, F1, opts);
      if (up.status === 'needed') h += '<small>' + needTxt(up.score) + ' for ' + aFin(F1) + '</small>';
    }
    return h ? '<span class="up-need">' + h + '</span>' : '';
  }

  var CHECK_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M7.5 12.4l3.1 3.1 6-6.4"/></svg>';

  // One Coming up row: a circle to check it off, and the rest opens the course.
  // Checked off = done, waiting for its grade: it drops to the bottom and stops nagging.
  function upRowHTML(e) {
    var it = e.it, c = e.c, done = !!it.done;
    var when;
    if (done) when = it.date ? '<span>' + esc(formatDate(it.date)) + '</span>' : '';
    else if (e.dd < 0) when = '<span class="due-late">Was due ' + esc(formatDate(it.date)) + '</span>';
    else when = '<span' + (e.dd <= 1 ? ' class="due-soon"' : '') + '>' + relDayHTML(it.date) + '</span>';
    var end = done ? '<span class="chip chip-pg">Pending grade</span>' : upNeedHTML(c, it);
    return '<div class="row up-row' + (done ? ' is-done' : '') + (ui.justChecked === it.id ? ' is-new' : '') + '" data-hold="task" data-item="' + it.id + '" data-course="' + c.id + '">' +
      '<button class="up-check" data-act="toggle-done" data-course="' + c.id + '" data-item="' + it.id + '" role="checkbox" aria-checked="' + done + '" aria-label="' + (done ? 'Not done yet: ' : 'Done: ') + esc(it.name) + '">' + CHECK_SVG + '</button>' +
      '<button class="up-open" data-act="open-course" data-id="' + c.id + '" data-morph-id="u:' + it.id + '"><span class="row-main"><span class="row-title">' + esc(it.name) + '</span>' +
      '<span class="row-sub up-sub"><span>' + esc(c.name) + '</span>' + when + '</span></span>' +
      '<span class="row-end">' + end + icon('chev', 'row-chev') + '</span></button></div>';
  }

  // A quick reminder: the circle finishes it (it leaves the list), the rest opens it to edit.
  function upRemRowHTML(e) {
    var r = e.r, c = e.c;
    var when = '';
    if (r.date) when = e.dd < 0 ? '<span class="due-late">Was due ' + esc(formatDate(r.date)) + '</span>' : '<span' + (e.dd <= 1 ? ' class="due-soon"' : '') + '>' + relDayHTML(r.date) + '</span>';
    return '<div class="row up-row up-rem" data-hold="rem" data-item="' + r.id + '" data-rem="' + r.id + '">' +
      '<button class="up-check" data-act="rem-done" data-id="' + r.id + '" role="checkbox" aria-checked="false" aria-label="Done: ' + esc(r.text) + '">' + CHECK_SVG + '</button>' +
      '<button class="up-open" data-act="edit-rem" data-id="' + r.id + '"><span class="row-main"><span class="row-title">' + esc(r.text) + '</span>' +
      '<span class="row-sub up-sub">' + (c ? '<span>' + esc(c.name) + '</span>' : '<span class="up-rem-tag">' + icon('bell') + 'Reminder</span>') + when + '</span></span>' +
      '<span class="row-end">' + icon('chev', 'row-chev') + '</span></button></div>';
  }

  // Redraw, then let every Coming up row glide from where it was to where it is now.
  function slideRows(movedId, redraw) {
    var was = {};
    tabEl('overview').querySelectorAll('.up-row[data-item]').forEach(function (r) { was[r.dataset.item] = r.getBoundingClientRect().top; });
    redraw();
    if (reducedMotion()) return;
    tabEl('overview').querySelectorAll('.up-row[data-item]').forEach(function (r) {
      var from = was[r.dataset.item];
      if (from == null) { r.classList.add('is-arriving'); return; }
      var dy = from - r.getBoundingClientRect().top;
      if (Math.abs(dy) < 1) return;
      r.classList.add('is-moving');
      if (r.dataset.item === movedId) r.classList.add('is-lifted');
      r.style.transition = 'none';
      r.style.transform = 'translateY(' + dy + 'px)';
      void r.offsetWidth;
      r.style.transition = 'transform 520ms var(--spring-smooth), box-shadow 520ms ease';
      r.style.transform = '';
      setTimeout(function () { r.classList.remove('is-moving', 'is-lifted'); r.style.transition = ''; }, 560);
    });
  }

  // ---------- press and hold: a small menu for the row ----------
  // Coming up tasks and reminders, courses and terms. Holding a row (or right-clicking it, or the
  // context-menu key / Shift-F10 on a focused row) blurs the rest, lifts the row and opens its
  // menu under it (above it when there's no room). Every choice here also exists elsewhere.

  var HOLD_MS = 450, HOLD_SLOP = 10;
  var hold = null, holdFiredAt = 0, fingerDown = false;
  function holdTarget(el) { return el && el.closest ? el.closest('[data-hold]') : null; }
  function holdBusy() { return !!document.querySelector('.sheet-backdrop, .hold-backdrop'); }
  function cancelHold() {
    if (!hold) return;
    clearTimeout(hold.t);
    hold.row.classList.remove('is-pressing');
    hold = null;
  }
  function wireHold() {
    document.addEventListener('pointerdown', function (e) {
      fingerDown = true;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      var row = holdTarget(e.target);
      if (!row || holdBusy()) return;
      cancelHold();
      row.classList.add('is-pressing');
      hold = { row: row, x: e.clientX, y: e.clientY, t: setTimeout(function () {
        var r = hold && hold.row;
        hold = null;
        if (!r) return;
        r.classList.remove('is-pressing');
        holdFiredAt = Date.now();
        openHoldMenu(r, false);
      }, HOLD_MS) };
    }, { passive: true, capture: true });
    // A small wobble of the finger is still a hold; more than that is a scroll or a drag.
    document.addEventListener('pointermove', function (e) {
      if (hold && Math.hypot(e.clientX - hold.x, e.clientY - hold.y) > HOLD_SLOP) cancelHold();
    }, { passive: true });
    function up() { fingerDown = false; cancelHold(); }
    document.addEventListener('pointerup', up, true);
    document.addEventListener('pointercancel', up, true);
    // Any scroll, the page's or one inside a screen, means the finger is scrolling, not holding.
    document.addEventListener('scroll', cancelHold, { passive: true, capture: true });
    // Right-click (Mac, mouse) opens the same menu. No text selection or system menu on a row.
    document.addEventListener('contextmenu', function (e) {
      var row = holdTarget(e.target);
      if (!row) return;
      e.preventDefault();
      if (holdBusy()) return;
      var touch = !!hold || fingerDown;
      cancelHold();
      if (touch) holdFiredAt = Date.now();
      openHoldMenu(row, !touch);
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && document.querySelector('.hold-backdrop')) { closeHoldMenu(); return; }
      if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
        var row = holdTarget(document.activeElement);
        if (row && !holdBusy()) { e.preventDefault(); openHoldMenu(row, true); }
      }
    });
  }

  function closeHoldMenu(noFocus) {
    var bd = document.querySelector('.hold-backdrop');
    if (!bd || bd._closing) return;
    bd._closing = true;
    // Gone for touches at once: nothing invisible stays on top of the rows while it fades.
    bd.style.pointerEvents = 'none';
    bd.classList.remove('is-open');
    var back = bd._back;
    if (!noFocus && back && document.contains(back) && bd.contains(document.activeElement)) back.focus({ preventScroll: true });
    setTimeout(function () { bd.remove(); }, 280);
  }

  // What the menu offers for a row. Only what can be done right now is listed.
  function holdMenuFor(row) {
    var kind = row.dataset.hold, acts = [];
    function act(id, label, sym, danger) { acts.push({ id: id, label: label, sym: sym, danger: !!danger }); }
    if (kind === 'task') {
      var c = courseById(row.dataset.course), f = c ? findItem(c, row.dataset.item) : null;
      if (!f || f.item.status === 'graded') return null;
      act('done', f.item.done ? 'Not done yet' : 'Done', f.item.done ? 'undo' : 'check');
      act('grade', 'Enter grade', 'grade');
      act('edit', 'Edit', 'edit');
      act('delete', 'Delete', 'trash', true);
      return { kind: kind, name: f.item.name, acts: acts, c: c, f: f };
    }
    if (kind === 'rem') {
      var rem = reminders().filter(function (r) { return r.id === row.dataset.rem; })[0];
      if (!rem) return null;
      act('done', 'Done', 'check');
      act('edit', 'Edit', 'edit');
      act('delete', 'Delete', 'trash', true);
      return { kind: kind, name: rem.text, acts: acts, rem: rem };
    }
    if (kind === 'course') {
      var co = courseById(row.dataset.id);
      if (!co) return null;
      act('open', 'Open', 'open');
      if (whatIfCourses().indexOf(co) >= 0) act('whatif', 'What if', 'target');
      act('edit', 'Edit', 'edit');
      act('delete', 'Delete', 'trash', true);
      return { kind: kind, name: co.name, acts: acts, c: co };
    }
    if (kind === 'term') {
      var t = termById(row.dataset.id);
      if (!t) return null;
      var list = sortedTerms(), i = list.indexOf(t);
      act('edit', 'Edit', 'edit');
      if (i > 0) act('earlier', 'Move earlier', 'up');
      if (i < list.length - 1) act('later', 'Move later', 'down');
      act('delete', 'Delete', 'trash', true);
      return { kind: kind, name: termLabel(t), acts: acts, t: t };
    }
    return null;
  }

  var safeProbe = null;
  function safeInsets() {
    if (!safeProbe) {
      safeProbe = document.createElement('div');
      safeProbe.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none;padding-top:env(safe-area-inset-top);padding-bottom:env(safe-area-inset-bottom)';
      document.body.appendChild(safeProbe);
    }
    var cs = getComputedStyle(safeProbe);
    return { top: parseFloat(cs.paddingTop) || 0, bottom: parseFloat(cs.paddingBottom) || 0 };
  }

  function openHoldMenu(row, byKey) {
    var m = holdMenuFor(row);
    if (!m) return;
    var rect = row.getBoundingClientRect();
    var bd = document.createElement('div');
    bd.className = 'hold-backdrop';
    bd._back = row.matches('button') ? row : row.querySelector('.up-open') || row;
    // Opened by a finger: the finger lifting must not count as a tap on the menu. A tap counts
    // only once a new touch has started on it. Opened by a key or a right-click: ready at once.
    bd._armed = byKey;
    function actHTML(a) {
      return '<button class="hold-act' + (a.danger ? ' is-danger' : '') + '" role="menuitem" tabindex="-1" data-hold-act="' + a.id + '"><span>' + esc(a.label) + '</span>' + icon(a.sym) + '</button>';
    }
    var main = m.acts.filter(function (a) { return !a.danger; }), red = m.acts.filter(function (a) { return a.danger; });
    // The menu and the grade box live in the same card: Enter grade turns one into the other
    // in place, so there's never a second pop-up taking over.
    bd.innerHTML = '<div class="hold-panel"><div class="hold-row" aria-hidden="true"></div>' +
      '<div class="hold-menu" role="menu" aria-label="' + esc(m.name) + '">' + main.map(actHTML).join('') +
      (red.length ? '<div class="hold-sep" role="separator"></div>' + red.map(actHTML).join('') : '') + '</div>' +
      (m.kind === 'task' ? '<div class="hold-grade"><div class="hg-field"><input class="hg-in" type="text" inputmode="decimal" autocomplete="off" autocorrect="off" spellcheck="false" enterkeyhint="done" placeholder="' + esc(gradePH()) + '" aria-label="Grade for ' + esc(m.name) + '" tabindex="-1">' +
        '<button type="button" class="hg-save">Save</button></div><p class="hg-hint">' + esc(gradeHint()) + '</p></div>' : '') +
      '</div>';
    // The row itself, lifted out of the list: a still copy, not tappable.
    var clone = row.cloneNode(true);
    clone.classList.remove('is-pressing', 'is-new', 'is-moving', 'is-lifted', 'is-arriving');
    clone.style.transform = '';
    [clone].concat([].slice.call(clone.querySelectorAll('*'))).forEach(function (n) {
      ['id', 'data-act', 'data-hold', 'data-morph-id', 'data-count', 'role', 'aria-label', 'aria-checked'].forEach(function (a) { n.removeAttribute(a); });
      if (n.tabIndex >= 0) n.tabIndex = -1;
    });
    var holdRow = bd.querySelector('.hold-row');
    holdRow.className = 'hold-row hold-' + m.kind;
    holdRow.appendChild(clone);
    document.body.appendChild(bd);

    var panel = bd.querySelector('.hold-panel'), menu = bd.querySelector('.hold-menu');
    panel.style.left = rect.left + 'px';
    panel.style.width = rect.width + 'px';
    var gap = 8, edge = 12, ins = safeInsets(), vh = window.innerHeight;
    var rowH = holdRow.offsetHeight, menuH = menu.offsetHeight;
    var minTop = ins.top + edge, maxBottom = vh - ins.bottom - edge;
    var top = rect.top, settle = rect.top;
    if (rect.top + rowH + gap + menuH <= maxBottom) settle = rect.top;                    // menu under the row
    else if (rect.top - gap - menuH >= minTop) { panel.classList.add('is-above'); top = settle = rect.top - gap - menuH; }  // menu above
    else settle = Math.max(minTop, maxBottom - menuH - gap - rowH);                       // no room either way: the row moves up
    panel.style.top = top + 'px';
    void bd.offsetWidth;
    bd.classList.add('is-open');
    if (settle !== top) panel.style.top = settle + 'px';
    // Keys: focus on the first choice. A finger: focus on the menu itself (VoiceOver reads its
    // name), so no choice looks picked before it's touched.
    var first = menu.querySelector('.hold-act');
    if (first) first.tabIndex = 0;
    if (byKey && first) first.focus({ preventScroll: true });
    else { menu.tabIndex = -1; menu.focus({ preventScroll: true }); }

    var inp = bd.querySelector('.hg-in'), hint = bd.querySelector('.hg-hint');
    function startGrading() {
      bd._grading = true;
      // Glide up out of the keyboard's way while the menu turns into the grade box.
      panel.classList.remove('is-above');
      var safeTop = parseFloat(getComputedStyle(document.body).paddingTop) || 0;
      panel.style.top = Math.min(rect.top, safeTop + 56) + 'px';
      panel.classList.add('is-grading');
      inp.removeAttribute('tabindex');
      inp.focus({ preventScroll: true });   // in the tap itself, so the iPhone keyboard opens
    }
    function saveGrade() {
      var it = m.f.item;
      var p = G.parseScore(inp.value);
      if (!p) {
        hint.textContent = inp.value.trim() ? gradeBad() : 'Type the grade first.';
        hint.classList.add('is-bad');
        panel.classList.remove('is-shaking'); void panel.offsetWidth; panel.classList.add('is-shaking');
        inp.focus({ preventScroll: true });
        return;
      }
      it.status = 'graded';
      it.score = p.score;
      it.points = isNum(p.max) ? p.points : null;
      it.max = isNum(p.max) ? p.max : null;
      it.done = false;
      inp.blur();
      closeHoldMenu(true);
      var label = it.name + ', ' + scoreLabel(p);
      slideRows(it.id, function () { commit(label, 'grade'); });
    }
    if (inp) {
      inp.addEventListener('input', function () {
        var p = G.parseScore(inp.value);
        hint.classList.remove('is-bad');
        hint.textContent = p && isNum(p.max) ? thatIs(p) : gradeHint();
      });
      inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); saveGrade(); } });
      bd.querySelector('.hg-save').addEventListener('click', function (e) { e.stopPropagation(); saveGrade(); });
    }
    // Arrow keys move through the menu; Tab stays inside it.
    menu.addEventListener('keydown', function (e) {
      var items = [].slice.call(menu.querySelectorAll('.hold-act'));
      var i = items.indexOf(document.activeElement), j = -1;
      if (i < 0 && (e.key === 'ArrowUp' || (e.key === 'Tab' && e.shiftKey))) i = 0;
      if (e.key === 'ArrowDown') j = (i + 1) % items.length;
      else if (e.key === 'ArrowUp') j = (i - 1 + items.length) % items.length;
      else if (e.key === 'Home') j = 0;
      else if (e.key === 'End') j = items.length - 1;
      else if (e.key === 'Tab') j = (i + (e.shiftKey ? -1 : 1) + items.length) % items.length;
      if (j < 0) return;
      e.preventDefault();
      items.forEach(function (b, k) { b.tabIndex = k === j ? 0 : -1; });
      items[j].focus();
    });
    // Ready for taps a moment after the holding finger lifts (VoiceOver and keys: right away).
    function armSoon() { document.removeEventListener('pointerup', armSoon, true); setTimeout(function () { bd._armed = true; }, 350); }
    if (!byKey) { if (fingerDown) document.addEventListener('pointerup', armSoon, true); else armSoon(); }
    bd.addEventListener('pointerdown', function () { bd._armed = true; });
    // The page under the menu stays still: a drag or a mouse wheel on the blur doesn't scroll it.
    bd.addEventListener('touchmove', function (e) { if (e.cancelable && !bd._grading) e.preventDefault(); }, { passive: false });
    bd.addEventListener('wheel', function (e) { e.preventDefault(); }, { passive: false });
    bd.addEventListener('click', function (e) {
      if (!bd._armed) return;
      if (bd._grading) { if (!e.target.closest('.hold-panel')) { inp.blur(); closeHoldMenu(); } return; }
      var a = e.target.closest('[data-hold-act]');
      if (!a) { closeHoldMenu(); return; }
      if (a.dataset.holdAct === 'grade') { startGrading(); return; }
      closeHoldMenu(true);
      runHoldAction(m, a.dataset.holdAct, row);
    });
  }

  function runHoldAction(m, id, row) {
    if (m.kind === 'task') {
      var c = m.c, f = m.f, it = f.item;
      if (id === 'done') ACTIONS['toggle-done'](row.querySelector('.up-check'));
      else if (id === 'edit') itemSheet(c, it.id);
      else if (id === 'delete') {
        var cat = f.cat, at = cat.items.indexOf(it);
        if (at < 0) return;
        cat.items.splice(at, 1);
        slideRows(it.id, function () { commit(); });
        showUndo(it.name + ' deleted', function () { cat.items.splice(Math.min(at, cat.items.length), 0, it); slideRows(it.id, function () { commit(); }); });
      }
    } else if (m.kind === 'rem') {
      var rem = m.rem;
      if (id === 'done') ACTIONS['rem-done'](row.querySelector('.up-check'));
      else if (id === 'edit') reminderSheet(rem.id);
      else if (id === 'delete') {
        var list = reminders(), ra = list.indexOf(rem);
        if (ra < 0) return;
        list.splice(ra, 1);
        slideRows(rem.id, function () { commit(); });
        showUndo(rem.text + ' deleted', function () { reminders().splice(Math.min(ra, reminders().length), 0, rem); slideRows(rem.id, function () { commit(); }); });
      }
    } else if (m.kind === 'course') {
      var co = m.c;
      if (id === 'open') push('course', co.id, row);
      else if (id === 'whatif') { startWhatIf(); push('whatif', 'sandbox', row); showWhatIfCourse(co.id); }
      else if (id === 'edit') courseSheet(co);
      else if (id === 'delete') {
        var ca = data.courses.indexOf(co);
        if (ca < 0) return;
        data.courses.splice(ca, 1);
        commit();
        showPill('undo', 'Undo', co.name + ' deleted', function () { data.courses.splice(Math.min(ca, data.courses.length), 0, co); commit(); }, 6000);
      }
    } else if (m.kind === 'term') {
      var t = m.t;
      if (id === 'edit') termSheet(t);
      else if (id === 'earlier' || id === 'later') moveTerm(t, id === 'earlier' ? -1 : 1);
      else if (id === 'delete') {
        var ta = data.terms.indexOf(t);
        if (ta < 0) return;
        // Its courses go with it, and come back to the same places with Undo.
        var gone = [];
        data.courses.forEach(function (x, k) { if (x.termId === t.id) gone.push({ at: k, c: x }); });
        data.courses = data.courses.filter(function (x) { return x.termId !== t.id; });
        data.terms.splice(ta, 1);
        commit();
        showPill('undo', 'Undo', termLabel(t) + ' deleted', function () {
          data.terms.splice(Math.min(ta, data.terms.length), 0, t);
          gone.forEach(function (g) { data.courses.splice(Math.min(g.at, data.courses.length), 0, g.c); });
          commit();
        }, 6000);
      }
    }
  }

  // What if, opened from a held course: the screen scrolls to that course and it glows once.
  function showWhatIfCourse(id) {
    var top = ui.stack[ui.stack.length - 1];
    if (!top || top.type !== 'whatif') return;
    setTimeout(function () {
      var card = top.el.querySelector('.wi-course[data-id="' + id + '"]');
      if (!card || ui.stack[ui.stack.length - 1] !== top) return;
      var r = card.getBoundingClientRect();
      var y = window.scrollY + r.top - window.innerHeight * 0.3;
      window.scrollTo({ top: Math.max(0, y), behavior: reducedMotion() ? 'auto' : 'smooth' });
      card.classList.add('is-flash');
      setTimeout(function () { card.classList.remove('is-flash'); }, 1600);
    }, reducedMotion() ? 60 : 560);
  }

  function comingUpHTML() {
    // Upcoming, anything that passed in the last two weeks without a grade, and
    // everything checked off that's still waiting for its grade.
    var list = pendingItemsIn(function (it) { return it.done || (it.date && dayDiff(it.date) >= -14); });
    // Quick reminders sit among them by date; ones without a date go after the dated ones.
    reminders().forEach(function (r) { list.push({ r: r, c: r.courseId ? courseById(r.courseId) : null, dd: r.date ? dayDiff(r.date) : null }); });
    var far = 99999;
    function nm(e) { return e.r ? e.r.text : e.it.name; }
    function isDone(e) { return e.it && e.it.done ? 1 : 0; }
    list.sort(function (a, b) {
      return isDone(a) - isDone(b) || (a.dd == null ? far : a.dd) - (b.dd == null ? far : b.dd) || nm(a).localeCompare(nm(b));
    });
    var waiting = list.filter(isDone).length;
    var h = '<div class="section-label">Coming up' + (waiting ? '<span class="sl-note">' + waiting + ' waiting for ' + (waiting === 1 ? 'a grade' : 'grades') + '</span>' : '') + '</div>' +
      '<section class="card card-flush" style="margin-top:0">';
    if (!list.length) {
      h += '<p class="hint" style="padding:0.9rem 1rem;margin:0">Give your pending exams and projects a date (open the item, then Date) and the next ones show up here, with the grade each one needs.</p>';
    } else {
      var shown = ui.showAllUpcoming ? list : list.slice(0, 5);
      shown.forEach(function (e) { h += e.r ? upRemRowHTML(e) : upRowHTML(e); });
      if (list.length > 5) h += '<button class="add-row" data-act="toggle-upcoming">' + (ui.showAllUpcoming ? 'Show fewer' : 'Show all ' + list.length) + '</button>';
    }
    h += '<button class="add-row up-add" data-act="add-rem"><svg><use href="#sym-plus"/></svg>Add quick reminder</button>';
    h += '</section>';
    if (list.some(function (e) { return e.it; })) h += tipHTML('upcoming-check', 'Tap the circle once you’ve done something. It stays as Pending grade until you enter the grade.', 'overview') ||
      tipHTML('upcoming-hold', 'Hold any row for quick actions.', 'overview');
    return h;
  }

  // ================================================================
  // Progress charts
  // ================================================================

  function shortTermLabel(t) {
    if (t.kind === 'summer') return 'Sum' + (t.year ? " '" + String(t.year).slice(-2) : '');
    if (t.number) return 'S' + t.number;
    return (t.label || 'Term').slice(0, 4);
  }

  // Cumulative average after each term, in term order. Once a term has courses
  // still in progress, that point and every later one are projections.
  function cumulativeSeries() {
    var sum = 0, n = 0, projected = false, pts = [];
    sortedTerms().forEach(function (t) {
      var cs = coursesOf(t.id).filter(function (c) { return c.counts; });
      if (!cs.length) return;
      cs.forEach(function (c) {
        var r = result(c);
        var f = isFinal(c) ? r.final : r.expectedFinal;
        if (!isNum(f)) f = G.roundFinal(assumed(), thr(c));
        if (!isFinal(c) || r.estimate) projected = true;
        var w = G.courseWeight(c);
        sum += G.points(f) * w; n += w;
      });
      var tavg = G.termAverage(data, t.id);
      pts.push({ id: t.id, label: shortTermLabel(t), full: termLabel(t), value: sum / n, projected: projected, termAvg: tavg.average, count: n });
    });
    return pts;
  }

  // The graph's points as last drawn, and the term picked on it (the latest one until you pick).
  var avgPts = [];
  function avgPick() {
    for (var i = 0; i < avgPts.length; i++) if (avgPts[i].id === ui.avgTerm) return i;
    return avgPts.length - 1;
  }

  function lineChartHTML(pts) {
    var W = 340, H = 200, L = 10, R = 84, T = 22, B = 30;
    var tiers = data.settings.tiers.filter(function (t) { return isNum(t.target); });
    var vals = pts.map(function (p) { return p.value; }).concat(tiers.map(function (t) { return t.target; }));
    var P = SY().gpa ? SY().maxPoints : 10;
    var lo = P === 10 ? Math.floor((Math.min.apply(null, vals) - 0.15) * 10) / 10 : Math.min.apply(null, vals) - P * 0.015;
    var hi = P === 10 ? Math.min(10.05, Math.max.apply(null, vals) + 0.12) : Math.min(P * 1.005, Math.max.apply(null, vals) + P * 0.012);
    var y = function (v) { return T + (hi - v) / (hi - lo) * (H - T - B); };
    var x = function (i) { return pts.length === 1 ? L + (W - L - R) / 2 : L + 12 + i * (W - L - R - 24) / (pts.length - 1); };
    avgPts = pts;
    var pick = avgPick(), on = function (i) { return i === pick ? ' is-on' : ''; };
    var title = SY().gpa ? 'Cumulative GPA after each term' : 'Cumulative average after each term';
    var svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" aria-hidden="true">';
    // Goal lines: recessive hairlines, labeled at the right.
    var lastLabelY = -99;
    tiers.slice().sort(function (a, b) { return b.target - a.target; }).forEach(function (t) {
      var yy = y(t.target);
      svg += '<line class="c-goal" x1="' + L + '" x2="' + (W - R + 4) + '" y1="' + yy + '" y2="' + yy + '" vector-effect="non-scaling-stroke"/>';
      var ly = Math.max(yy + 3.5, lastLabelY + 12);
      lastLabelY = ly;
      var name = t.name.split(' ')[0].slice(0, 9);
      svg += '<text class="c-goal-label" x="' + (W - R + 9) + '" y="' + ly + '">' + esc(ptsTxt(t.target)) + ' ' + esc(name) + '</text>';
    });
    // The picked term: a thin line from its point down to its name, and a soft halo.
    pts.forEach(function (p, i) {
      svg += '<line class="c-guide' + on(i) + '" data-i="' + i + '" x1="' + x(i) + '" x2="' + x(i) + '" y1="' + y(p.value) + '" y2="' + (H - 22) + '" vector-effect="non-scaling-stroke"/>';
    });
    pts.forEach(function (p, i) { svg += '<circle class="c-halo' + on(i) + '" data-i="' + i + '" cx="' + x(i) + '" cy="' + y(p.value) + '" r="16"/>'; });
    // The line: solid between finished terms, dashed into projected ones.
    for (var i = 1; i < pts.length; i++) {
      svg += '<line class="c-line' + (pts[i].projected ? ' is-proj' : '') + '" x1="' + x(i - 1) + '" y1="' + y(pts[i - 1].value) + '" x2="' + x(i) + '" y2="' + y(pts[i].value) + '" vector-effect="non-scaling-stroke"/>';
    }
    pts.forEach(function (p, i) {
      p.x = x(i) / W;
      svg += '<text class="c-axis-label' + on(i) + '" data-i="' + i + '" x="' + x(i) + '" y="' + (H - 8) + '" text-anchor="middle">' + esc(p.label) + '</text>';
      svg += '<circle class="c-dot' + (p.projected ? ' is-proj' : '') + on(i) + '" data-i="' + i + '" cx="' + x(i) + '" cy="' + y(p.value) + '" r="5" vector-effect="non-scaling-stroke"/>';
    });
    svg += '</svg>';
    var table = '<div class="sr-only"><table><caption>' + title + '</caption><tr><th>Term</th><th>Cumulative</th><th>' + (SY().gpa ? 'Term GPA' : 'Term average') + '</th></tr>' +
      pts.map(function (p) { return '<tr><td>' + esc(p.full) + '</td><td>' + G.fmtAvg(p.value) + (p.projected ? ' (projected)' : '') + '</td><td>' + (isNum(p.termAvg) ? G.fmtAvg(p.termAvg) : '–') + '</td></tr>'; }).join('') + '</table></div>';
    var p = pts[pick];
    return '<div class="avg-head" aria-hidden="true">' +
        '<div class="avg-now"><b class="num" data-v="' + p.value + '">' + G.fmtAvg(p.value) + '</b><small><span class="avg-term">' + esc(p.full) + '</span><span class="avg-proj' + (p.projected ? '' : ' hidden') + '">projected</span></small></div>' +
        '<div class="avg-own' + (isNum(p.termAvg) ? '' : ' is-none') + '"><b class="num" data-v="' + p.termAvg + '">' + G.fmtAvg(p.termAvg) + '</b><small>this term</small></div></div>' +
      '<div class="chart avg-chart" tabindex="0" role="slider" aria-label="' + title + '" aria-valuemin="1" aria-valuemax="' + pts.length + '" aria-valuenow="' + (pick + 1) + '" aria-valuetext="' + esc(avgSaid(p)) + '">' + svg + '</div>' + table;
  }
  // What VoiceOver says for a point.
  function avgSaid(p) {
    return I.tr(p.full) + ', ' + G.fmtAvg(p.value) + (p.projected ? ' ' + I.tr('projected') : '') + (isNum(p.termAvg) ? ', ' + G.fmtAvg(p.termAvg) + ' ' + I.tr('this term') : '');
  }

  // Picks a term on the graph: its point grows, and the numbers above run to its values.
  function pickAvg(chart, i) {
    var p = avgPts[i], card = chart.closest('.card');
    if (!p || i === avgPick()) return false;
    ui.avgTerm = p.id;
    chart.querySelectorAll('[data-i]').forEach(function (n) { n.classList.toggle('is-on', +n.dataset.i === i); });
    chart.setAttribute('aria-valuenow', i + 1);
    chart.setAttribute('aria-valuetext', avgSaid(p));
    card.querySelector('.avg-term').textContent = p.full;
    card.querySelector('.avg-proj').classList.toggle('hidden', !p.projected);
    runTo(card.querySelector('.avg-now b'), p.value);
    var own = card.querySelector('.avg-own');
    own.classList.toggle('is-none', !isNum(p.termAvg));
    if (isNum(p.termAvg)) runTo(own.querySelector('b'), p.termAvg);
    document.dispatchEvent(new CustomEvent('aceit:tick'));   // a light tap on iPhone
    return true;
  }
  // Runs a number to a new value from whatever it shows right now, so a quick slide
  // across several terms is one smooth movement.
  function runTo(el, to) {
    cancelAnimationFrame(el._run);
    var from = isNum(el._v) ? el._v : parseFloat(el.dataset.v);
    if (reducedMotion() || !isNum(from)) { el._v = to; el.textContent = G.fmtAvg(to); return; }
    var t0 = 0;
    function frame(now) {
      if (!el.isConnected) return;
      if (!t0) t0 = now;
      var k = Math.min(1, (now - t0) / 260);
      el._v = k < 1 ? from + (to - from) * (1 - Math.pow(1 - k, 3)) : to;
      el.textContent = G.fmtAvg(el._v);
      if (k < 1) el._run = requestAnimationFrame(frame);
    }
    el._run = requestAnimationFrame(frame);
  }
  // Tap anywhere on the graph, or slide a finger along it. Moving up or down still scrolls
  // the page (touch-action in style.css leaves that to the phone).
  function wireAvgChart() {
    var down = null;
    function at(x) {
      var r = down.el.querySelector('svg').getBoundingClientRect(), f = (x - r.left) / r.width, best = 0;
      avgPts.forEach(function (p, i) { if (Math.abs(p.x - f) < Math.abs(avgPts[best].x - f)) best = i; });
      pickAvg(down.el, best);
    }
    document.addEventListener('pointerdown', function (e) {
      var el = e.target.closest && e.target.closest('.avg-chart');
      if (!el || down || (e.pointerType === 'mouse' && e.button !== 0)) return;
      down = { el: el, id: e.pointerId, x: e.clientX, y: e.clientY, sliding: false };
    });
    document.addEventListener('pointermove', function (e) {
      if (!down || e.pointerId !== down.id) return;
      if (!document.contains(down.el)) { down = null; return; }
      var dx = Math.abs(e.clientX - down.x), dy = Math.abs(e.clientY - down.y);
      if (!down.sliding && dx > 6 && dx > dy) {
        down.sliding = true;
        try { down.el.setPointerCapture(e.pointerId); } catch (err) { /* old browsers */ }
      }
      if (down.sliding) at(e.clientX);
    });
    document.addEventListener('pointerup', function (e) {
      if (!down || e.pointerId !== down.id) return;
      if (document.contains(down.el) && (down.sliding || (Math.abs(e.clientX - down.x) < 10 && Math.abs(e.clientY - down.y) < 10))) at(e.clientX);
      down = null;
    });
    document.addEventListener('pointercancel', function (e) { if (down && e.pointerId === down.id) down = null; });
    document.addEventListener('keydown', function (e) {
      var el = e.target.closest && e.target.closest('.avg-chart');
      if (!el) return;
      var i = avgPick(), to = { ArrowRight: i + 1, ArrowUp: i + 1, ArrowLeft: i - 1, ArrowDown: i - 1, Home: 0, End: avgPts.length - 1 }[e.key];
      if (to == null) return;
      e.preventDefault();
      pickAvg(el, Math.max(0, Math.min(avgPts.length - 1, to)));
    });
  }

  function gradeColumnsHTML() {
    // Mexico: 10, 9, 8, 7, 6 or less. Letters: A, B, C, D, F. Others: groups from the passing grade up.
    var buckets = G.bands(data.settings.passingGrade).map(function (b) { return { key: b.key, label: b.label, names: [] }; });
    var total = 0;
    data.courses.forEach(function (c) {
      if (!c.counts || !isFinal(c)) return;
      var f = result(c).final;
      if (!isNum(f)) return;
      var key = G.bandOf(f, data.settings.passingGrade).key;
      var b = buckets.filter(function (x) { return x.key === key; })[0];
      b.names.push(c.name); (b.ids || (b.ids = [])).push(c.id); total++;
    });
    if (!total) return '';
    var W = 340, H = 150, T = 24, B = 26, bw = 26;
    var max = Math.max.apply(null, buckets.map(function (b) { return b.names.length; }));
    var slot = W / buckets.length;
    var svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="How many finished courses got each final grade">';
    svg += '<line class="c-base" x1="0" x2="' + W + '" y1="' + (H - B) + '" y2="' + (H - B) + '" vector-effect="non-scaling-stroke"/>';
    buckets.forEach(function (b, i) {
      var cx = slot * i + slot / 2;
      var n = b.names.length;
      var hgt = n ? Math.max(6, n / max * (H - T - B)) : 0;
      var x0 = cx - bw / 2, y0 = H - B - hgt, r = Math.min(4, hgt);
      if (n) {
        svg += '<g class="c-col" data-col="' + b.key + '">';
        svg += '<path class="c-bar" d="M' + x0 + ',' + (H - B) + ' V' + (y0 + r) + ' Q' + x0 + ',' + y0 + ' ' + (x0 + r) + ',' + y0 + ' H' + (x0 + bw - r) + ' Q' + (x0 + bw) + ',' + y0 + ' ' + (x0 + bw) + ',' + (y0 + r) + ' V' + (H - B) + ' Z"/>';
        svg += '<text class="c-val" x="' + cx + '" y="' + (y0 - 7) + '" text-anchor="middle">' + n + '</text>';
        svg += '<rect class="c-hit" x="' + (cx - slot / 2 + 4) + '" y="' + T / 2 + '" width="' + (slot - 8) + '" height="' + (H - B - T / 2) + '" data-act="grade-bar" data-final="' + b.key + '" data-ids="' + esc(b.ids.join(',')) + '" role="button" aria-label="' + esc(gradeBarLabel(b.key)) + '"/>';
        svg += '</g>';
      }
      svg += '<text class="c-axis-label" x="' + cx + '" y="' + (H - 8) + '" text-anchor="middle">' + b.label + '</text>';
    });
    svg += '</svg>';
    var table = '<div class="sr-only"><table><caption>Final grades of finished courses</caption><tr><th>Final</th><th>Courses</th></tr>' +
      buckets.map(function (b) { return '<tr><td>' + b.label + '</td><td>' + b.names.length + (b.names.length ? ': ' + esc(b.names.join(', ')) : '') + '</td></tr>'; }).join('') + '</table></div>';
    return '<section class="card"><div class="card-head"><h3>Your final grades</h3><span class="card-note">' + plural(total, 'finished course') + '</span></div><div class="chart">' + svg + table + '</div>' +
      tipHTML('chart-cols', 'Tap a column to see which courses.', 'terms') + '</section>';
  }

  function gradeBarLabel(key) {
    if (SY().isMx) return +key === 6 ? 'Courses with a final of 6 or less' : 'Courses with a final of ' + key;
    var b = G.bands(data.settings.passingGrade).filter(function (x) { return x.key === String(key); })[0];
    if (!b) return 'Courses';
    return b.low ? 'Courses with a final ' + b.label.replace(/^Below /, 'below ').replace(/^Worse than /, 'worse than ') : 'Courses with a final of ' + b.label;
  }

  // ---------- Tap a final-grades bar: its courses in a card that grows out of the bar ----------

  function closeGradePop(instant) {
    document.querySelectorAll('.gb-pop').forEach(function (pop) {
      var chart = pop.parentNode;
      if (chart) { chart.classList.remove('has-pick'); chart.querySelectorAll('.c-col.is-picked').forEach(function (g) { g.classList.remove('is-picked'); }); }
      if (instant || reducedMotion()) { pop.remove(); return; }
      pop.classList.remove('is-open');
      pop.classList.add('is-leaving');
      setTimeout(function () { pop.remove(); }, 200);
    });
  }

  function openGradePop(hit) {
    var chart = hit.closest('.chart');
    var key = hit.dataset.final;
    var cur = chart.querySelector('.gb-pop:not(.is-leaving)');
    closeGradePop();
    if (cur && cur._key === key) return;
    var courses = hit.dataset.ids.split(',').map(courseById).filter(Boolean);
    var order = {};
    data.terms.forEach(function (t) { order[t.id] = t.order; });
    courses.sort(function (a, b) { return (order[b.termId] || 0) - (order[a.termId] || 0) || (result(b).raw || 0) - (result(a).raw || 0); });
    var pop = document.createElement('div');
    pop.className = 'gb-pop';
    pop._key = key;
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-label', gradeBarLabel(key));
    pop.innerHTML = courses.map(function (c) {
      var r = result(c);
      return '<button class="gb-row" data-act="gb-open" data-id="' + c.id + '" data-morph-id="c:' + c.id + '">' +
        '<span class="gb-name"><span class="row-title">' + esc(c.name) + '</span><small>' + esc(termLabel(termById(c.termId))) + '</small></span>' +
        gradeHTML(c, r, 'is-final') + '</button>';
    }).join('');
    chart.appendChild(pop);
    chart.classList.add('has-pick');
    var col = chart.querySelector('.c-col[data-col="' + key + '"]');
    if (col) col.classList.add('is-picked');

    // Right above the bar when it fits on screen, otherwise below the chart. Over a short bar
    // the card can open under the finger that tapped: gradePopClick and gradePopAt keep that
    // tap's own click from opening a course.
    gradePopAt = Date.now();
    var cr = chart.getBoundingClientRect();
    var bar = (col && col.querySelector('.c-bar') || hit).getBoundingClientRect();
    var w = Math.min(272, cr.width);
    pop.style.width = w + 'px';
    var cx = bar.left + bar.width / 2 - cr.left;
    var left = Math.max(0, Math.min(cr.width - w, cx - w / 2));
    pop.style.left = left + 'px';
    var h = pop.offsetHeight;
    var topSafe = 70;
    var above = bar.top - h - 10 >= topSafe;
    if (above) {
      pop.style.top = (bar.top - cr.top - h - 10) + 'px';
      pop.style.transformOrigin = (cx - left) + 'px calc(100% + 10px)';
    } else {
      pop.style.top = (cr.height + 6) + 'px';
      pop.style.transformOrigin = (cx - left) + 'px -' + (cr.bottom - bar.top + 6) + 'px';
    }
    void pop.offsetWidth;
    pop.classList.add('is-open');
    if (!above) {
      // Keep the whole card on screen.
      var pr = pop.getBoundingClientRect(), room = window.innerHeight - 110;
      if (pr.bottom > room) window.scrollBy({ top: pr.bottom - room, behavior: reducedMotion() ? 'auto' : 'smooth' });
    }
  }

  // On iPhone a press that's held too long never becomes a click, so the bars open when the
  // finger lifts: a quick tap and a press-and-hold both work. A finger that moved (a scroll)
  // doesn't count.
  var gradeBarLiftAt = 0;
  // When the card opened. On iPhone the tap's own click arrives right after the finger lifts,
  // at the same spot; a course row must not take it as a tap of its own.
  var gradePopAt = 0;
  // The click that belongs to the touch that opened the card, however late it comes: it lands
  // on the bar or on the card now under the finger, and must do nothing. The next touch clears
  // it, so a real tap on a course row always works.
  var gradePopClick = false;
  function wireGradeBars() {
    var down = null;
    document.addEventListener('click', function (e) {
      if (!gradePopClick) return;
      gradePopClick = false;
      e.preventDefault(); e.stopPropagation();
    }, true);
    document.addEventListener('pointerdown', function (e) {
      gradePopClick = false;
      var hit = e.target.closest && e.target.closest('[data-act="grade-bar"]');
      down = hit ? { el: hit, id: e.pointerId, x: e.clientX, y: e.clientY } : null;
    }, true);
    document.addEventListener('pointercancel', function () { down = null; }, true);
    document.addEventListener('pointerup', function (e) {
      var d = down; down = null;
      if (!d || e.pointerId !== d.id || e.pointerType === 'mouse') return;
      if (Math.abs(e.clientX - d.x) > 10 || Math.abs(e.clientY - d.y) > 10) return;
      if (!document.contains(d.el)) return;
      gradeBarLiftAt = Date.now();
      openGradePop(d.el);
      gradePopClick = !!document.querySelector('.gb-pop:not(.is-leaving)');
    }, true);
  }

  function progressHTML() {
    var pts = cumulativeSeries();
    if (!pts.length) return '';
    var anyProj = pts.some(function (p) { return p.projected; });
    var h = '<div class="section-label">Progress</div>';
    h += '<section class="card" style="margin-top:0"><div class="card-head"><h3>' + (SY().gpa ? 'Your GPA over time' : 'Your average over time') + '</h3></div>' +
      lineChartHTML(pts) + tipHTML('chart-line', (anyProj ? 'Dashed: still in progress. ' : '') + 'Gray lines: your goals. Slide along the graph.', 'terms') + '</section>';
    h += gradeColumnsHTML();
    return h;
  }

  function showChartTip(target) {
    var chart = target.closest('.chart');
    var old = chart.querySelector('.chart-tip');
    if (old && old._for === target) { old.remove(); return; }
    if (old) old.remove();
    var tip = document.createElement('div');
    tip.className = 'chart-tip';
    tip.textContent = target.getAttribute('data-tip');
    tip._for = target;
    chart.appendChild(tip);
    var cr = chart.getBoundingClientRect(), tr = target.getBoundingClientRect();
    var left = tr.left + tr.width / 2 - cr.left;
    var half = tip.offsetWidth / 2;
    left = Math.max(half, Math.min(cr.width - half, left));
    tip.style.left = left + 'px';
    tip.style.top = (tr.top - cr.top) + 'px';
  }

  // ================================================================
  // Terms
  // ================================================================

  function renderTerms(el) {
    var h = topbarHTML('Terms', '<button class="icon-btn icon-btn-primary" data-act="add-term" aria-label="Add a term"><svg><use href="#sym-plus"/></svg></button>');
    var terms = sortedTerms();
    if (!terms.length) {
      h += '<div class="card">' + emptyHTML('terms', 'No terms yet', 'Terms hold your courses: semesters 1 to 8, plus any summer terms.', 'Add a term', 'add-term') + '</div>';
      el.innerHTML = h;
      return;
    }
    h += '<section class="card card-flush">';
    terms.forEach(function (t) {
      var avg = G.termAverage(data, t.id);
      var cs = coursesOf(t.id);
      var inProg = cs.filter(function (c) { return !isFinal(c); }).length;
      var sub = [];
      if (t.dates) sub.push(statHTML('cal', t.dates, t.dates));
      sub.push(cs.length ? statHTML('book', String(cs.length), plural(cs.length, 'course')) : '<span>No courses yet</span>');
      if (t.planned && t.planned > cs.length) sub.push(statHTML('plus', String(t.planned - cs.length), (t.planned - cs.length) + ' planned'));
      var chips = (t.kind === 'summer' ? chip('Summer', 'accent') : '');
      h += '<button class="row row-term" data-hold="term" data-act="open-term" data-id="' + t.id + '" data-morph-id="t:' + t.id + '"><span class="row-main"><span class="row-title rt-flex"><span class="rt-name">' + esc(termLabel(t)) + '</span>' + (inProg ? '<span class="now-pill">Now</span>' : '') + '</span>' +
        '<span class="row-sub row-stats">' + sub.join('') + chips + '</span></span>' +
        '<span class="row-end"><span class="score num">' + (avg.average != null ? avgHTML('t:' + t.id, avg.average) : '–') + '</span>' + icon('chev', 'row-chev') + '</span></button>';
    });
    h += '</section>' + tipHTML('terms-avg', SY().gpa ? 'Each term’s GPA uses its courses’ letters' + (SY().credits ? ' and credits.' : '.') : SY().credits ? 'Averages weigh each course’s rounded final by its credits.' : 'Averages are the mean of rounded final grades, shown for reference only.', 'terms');
    h += progressHTML();
    el.innerHTML = h;
  }

  function renderTerm(el, t, backLabel) {
    var cs = coursesOf(t.id);
    var avg = G.termAverage(data, t.id);
    var h = subbarHTML(backLabel, termLabel(t), '<button class="text-btn" data-act="edit-term" data-id="' + t.id + '">Edit</button>');
    h += '<div class="page-head"><h2>' + esc(termLabel(t)) + '</h2>' + (t.dates || t.kind === 'summer' ? '<div class="head-chips">' + (t.dates ? '<span class="head-chip"><span class="head-ico">' + icon('cal') + '</span><span>' + esc(t.dates) + '</span></span>' : '') +
      (t.kind === 'summer' ? '<span class="head-chip"><span class="head-ico">' + icon('sun') + '</span><span>Summer term</span></span>' : '') + '</div>' : '') + '</div>';
    var recap = G.termRecap(data, t.id);
    if (recap) h += recapHTML(t, recap);
    else if (avg.average != null) {
      h += '<div class="big-grade"><div class="big-label">' + (SY().gpa ? (avg.official ? 'Term GPA' : 'Projected term GPA') : (avg.official ? 'Term average' : 'Projected term average')) + '</div>' +
        '<div class="pair pair-lg"><span class="raw"' + countAttr('tavg', avg.average) + '>' + G.fmtAvg(avg.average) + '</span></div></div>';
    }
    var stillOpen = cs.filter(function (c) { return !isFinal(c); }).length;
    if (stillOpen) {
      h += '<button class="btn btn-block finals-open" data-act="enter-finals" data-id="' + t.id + '">' + icon('check') + 'Enter final grades<small>' + plural(stillOpen, 'course') + ' in progress</small></button>';
    }
    if (cs.length) {
      h += '<section class="card card-flush">' + cs.map(function (c) { return courseRowHTML(c, c.professor); }).join('') +
        '<button class="add-row" data-act="add-course" data-term="' + t.id + '"><svg><use href="#sym-plus"/></svg>Add a course</button></section>';
    } else {
      h += '<section class="card">' + emptyHTML('book', 'No courses yet', 'Add each course in this term. You can enter what you know now and fill in grades as they come.', 'Add a course', 'add-course') + '</section>';
    }
    if (t.planned && t.planned > cs.length) {
      h += '<p class="hint">' + plural(t.planned - cs.length, 'more planned course') + ', assumed at ' + ptsTxt(G.defaultAssumed(data.settings)) + ' until you add ' + (t.planned - cs.length === 1 ? 'it' : 'them') + '.</p>';
    }
    el.innerHTML = h;
    el.querySelectorAll('[data-act="add-course"]').forEach(function (b) { b.dataset.term = t.id; });
  }

  // ---------- end-of-term recap ----------
  function recapHTML(t, rc) {
    var lines = '';
    lines += '<div class="rc-line"><span>Cumulative</span><b class="num">' + (isNum(rc.before) ? '<span class="rc-was">' + G.fmtAvg(rc.before) + '</span>' + ARROW : '') + G.fmtAvg(rc.after) + '</b></div>';
    var ba = rc.bestAll || [rc.best];
    if (ba.length === 1) lines += '<div class="rc-line"><span>Best class</span><b><span translate="no">' + esc(ba[0].name) + '</span><span class="num rc-grade">' + esc(bestText(ba)).replace(' → ', ARROW) + '</span></b></div>';
    else if (ba.length === 2) lines += '<div class="rc-line"><span>Best classes</span><b><span translate="no">' + esc(ba[0].name + ', ' + ba[1].name) + '</span><span class="num rc-grade">' + esc(bestText(ba)).replace(' → ', ARROW) + '</span></b></div>';
    else {
      // A real tie: say how many, and tap to see which ones.
      lines += '<button class="rc-line rc-tie" data-act="recap-best" aria-expanded="false"><span>Best classes</span><b>' + tieText(ba) + icon('chev', 'rc-chev') + '</b></button>' +
        '<div class="rc-best-list hidden">' + ba.map(function (x) { return '<span translate="no">' + esc(x.name) + '</span>'; }).join('') + '</div>';
    }
    if (rc.roundedUp) lines += '<div class="rc-line"><span>Rounded up</span><b>' + plural(rc.roundedUp, 'final') + '</b></div>';
    var max = Math.max.apply(null, rc.bands.map(function (b) { return b.count; }));
    var bars = rc.bands.map(function (b) {
      var n = b.count;
      return '<div class="rc-col"><span class="rc-n">' + (n || '') + '</span><span class="rc-bar" style="height:' + (n ? Math.max(8, n / max * 100) : 0) + '%"></span><span class="rc-k">' + esc(b.short) + '</span></div>';
    }).join('');
    return '<section class="recap-card"><div class="rc-head"><span class="rc-kicker">' + (t.kind === 'summer' ? 'Summer recap' : 'Semester recap') + '</span>' +
      '<button class="rc-save" data-act="recap-image" data-id="' + t.id + '">' + icon('share') + 'Save image</button></div>' +
      '<div class="rc-avg"><span class="num">' + G.fmtAvg(rc.average) + '</span><small><span>' + (SY().gpa ? 'Term GPA' : 'Term average') + '</span>' + statHTML('book', String(rc.count), plural(rc.count, 'course')) + '</small></div>' +
      '<div class="rc-lines">' + lines + '</div><div class="rc-bars">' + bars + '</div></section>';
  }

  // The best class's grade, raw → rounded like everywhere else. Two tied classes share it
  // only when both show the same; otherwise just the final they share.
  function bestText(list) {
    var same = list.every(function (x) { return x.text === list[0].text; });
    return same && list[0].text ? list[0].text : finTxt(list[0].final);
  }
  function tieText(list) { return list.length + ' with ' + aFin(list[0].final); }

  // The recap as a picture to keep or send: drawn on a canvas in the hero colors.
  function recapImage(t) {
    var rc = G.termRecap(data, t.id);
    if (!rc) return;
    var W = 1080, H = 1350, c = document.createElement('canvas');
    c.width = W; c.height = H;
    var g = c.getContext('2d');
    var T = function (x) { return I.tr(x); };
    var font = function (w, px) { return w + ' ' + px + 'px -apple-system, "SF Pro Display", system-ui, "Helvetica Neue", Arial, sans-serif'; };
    var bg = g.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, '#E4093D'); bg.addColorStop(1, '#8E0024');
    g.fillStyle = bg; g.fillRect(0, 0, W, H);
    // soft glow
    var glow = g.createRadialGradient(W * 0.85, H * 0.1, 0, W * 0.85, H * 0.1, W * 0.7);
    glow.addColorStop(0, 'rgba(255,255,255,0.18)'); glow.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = glow; g.fillRect(0, 0, W, H);
    // brand: the check and star mark + name
    g.save(); g.translate(84, 84); g.scale(2.2, 2.2);
    g.strokeStyle = '#fff'; g.lineWidth = 4.5; g.lineCap = 'round'; g.lineJoin = 'round';
    g.stroke(new Path2D('M9 26l8.5 8.5L33.5 18'));
    g.fillStyle = '#fff'; g.fill(new Path2D('M38.5 2l1.85 6.15L46.5 10l-6.15 1.85L38.5 18l-1.85-6.15L30.5 10l6.15-1.85z'));
    g.restore();
    g.fillStyle = '#fff'; g.font = font('800', 58); g.textBaseline = 'alphabetic';
    g.fillText('Ace Compass', 210, 172);
    // A rounded pill with text in it; returns its width. align 'left' starts at x, 'right' ends at x.
    function pill(text, x, y, f, bgc, fgc, align) {
      g.font = f;
      var w = g.measureText(text).width + 44, h = 64, x0 = align === 'right' ? x - w : x;
      g.fillStyle = bgc; g.beginPath();
      if (g.roundRect) g.roundRect(x0, y - 46, w, h, 32); else g.rect(x0, y - 46, w, h);
      g.fill();
      g.fillStyle = fgc; g.textAlign = 'left'; g.fillText(text, x0 + 22, y);
      return w;
    }
    // kicker, then the term's name
    g.textAlign = 'left';
    g.fillStyle = 'rgba(255,255,255,0.72)'; g.font = font('700', 34);
    g.fillText(T(t.kind === 'summer' ? 'Summer recap' : 'Semester recap').toUpperCase(), 90, 300);
    g.fillStyle = '#fff'; g.font = font('800', 60);
    var tl = T(termLabel(t));
    while (g.measureText(tl).width > W - 180 && tl.length > 4) tl = tl.slice(0, -2) + '…';
    g.fillText(tl, 90, 368);
    // the big average, and under it its name and a pill with the number of courses
    g.fillStyle = '#fff'; g.font = font('800', 230);
    g.fillText(G.fmtAvg(rc.average), 78, 580);
    g.fillStyle = 'rgba(255,255,255,0.78)'; g.font = font('600', 40);
    var avgName = T(SY().gpa ? 'Term GPA' : 'Term average');
    g.fillText(avgName, 90, 650);
    pill(T(plural(rc.count, 'course')), 90 + g.measureText(avgName).width + 24, 650, font('700', 34), 'rgba(255,255,255,0.2)', '#fff');
    // lines
    var ba = rc.bestAll || [rc.best];
    var rows = [[T('Cumulative'), (isNum(rc.before) ? G.fmtAvg(rc.before) + '  →  ' : '') + G.fmtAvg(rc.after)],
      ba.length === 1 ? [T('Best class'), ba[0].name, bestText(ba)]
        : ba.length === 2 ? [T('Best classes'), ba[0].name + ', ' + ba[1].name, bestText(ba)]
          : [T('Best classes'), T(tieText(ba))]];
    if (rc.roundedUp) rows.push([T('Rounded up'), T(plural(rc.roundedUp, 'final'))]);
    var y0 = 770;
    rows.forEach(function (row, i) {
      var y = y0 + i * 92;
      g.fillStyle = 'rgba(255,255,255,0.22)'; g.fillRect(90, y - 62, W - 180, 2);
      g.fillStyle = 'rgba(255,255,255,0.78)'; g.font = font('600', 38); g.textAlign = 'left'; g.fillText(row[0], 90, y);
      // The grade sits in a white pill at the end; a long class name gets cut, never the grade.
      var end = W - 90;
      if (row[2] != null) end -= pill(row[2].replace(' → ', '  →  '), W - 90, y, font('800', 38), '#fff', '#C40733', 'right') + 18;
      g.fillStyle = '#fff'; g.font = font('700', 40); g.textAlign = 'right';
      var v = row[1], room = end - 90 - g.measureText(row[0]).width - 40;
      while (g.measureText(v).width > room && v.length > 4) v = v.slice(0, -2) + '…';
      g.fillText(v, end, y);
      g.textAlign = 'left';
    });
    // bars
    var bl = rc.bands, max = Math.max.apply(null, bl.map(function (b) { return b.count; })) || 1;
    var base = H - 130, top = y0 + rows.length * 92 + 10, slot = (W - 180) / bl.length, bw = Math.min(92, slot * 0.66);
    bl.forEach(function (b, i) {
      var n = b.count, cx = 90 + slot * i + slot / 2;
      var hgt = n ? Math.max(18, n / max * (base - top - 70)) : 0;
      g.fillStyle = n ? '#fff' : 'rgba(255,255,255,0.25)';
      if (n) { g.beginPath(); if (g.roundRect) g.roundRect(cx - bw / 2, base - hgt, bw, hgt, [14, 14, 0, 0]); else g.rect(cx - bw / 2, base - hgt, bw, hgt); g.fill(); }
      g.textAlign = 'center';
      if (n) { g.fillStyle = '#fff'; g.font = font('800', 44); g.fillText(String(n), cx, base - hgt - 18); }
      g.fillStyle = 'rgba(255,255,255,0.78)'; g.font = font('700', b.short.length > 4 ? 30 : 38); g.fillText(b.short, cx, base + 52);
      g.textAlign = 'left';
    });
    g.fillStyle = 'rgba(255,255,255,0.22)'; g.fillRect(90, base, W - 180, 3);
    c.toBlob(function (blob) {
      if (!blob) { showError('Try saving again', 'Couldn’t make the image.'); return; }
      var name = 'ace-compass-' + termLabel(t).toLowerCase().replace(/[^a-z0-9]+/g, '-') + '-recap.png';
      // In the iPhone app it goes straight to Photos (native/photos.js sets this up).
      if (window.AceSaveImage) {
        window.AceSaveImage(blob).then(function () { showToast('check', 'Saved', 'Saved to Photos.'); }, function (err) {
          if (err && err.denied) showError('Allow Photos in Settings', 'To save it, allow Ace Compass to add photos in Settings.');
          else showError('Try saving again', 'Couldn’t save the image.');
        });
        return;
      }
      var file = null;
      try { file = new File([blob], name, { type: 'image/png' }); } catch (e) {}
      if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
        navigator.share({ files: [file] }).catch(function () {});
        return;
      }
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url; a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
      showToast('check', 'Saved', 'Image saved.');
    }, 'image/png');
  }

  // ================================================================
  // Course
  // ================================================================

  function renderCourse(el, c, backLabel) {
    var t = thr(c);
    var r = result(c);
    var passing = data.settings.passingGrade;
    var h = subbarHTML(backLabel, c.name, '<button class="text-btn" data-act="edit-course" data-id="' + c.id + '">Edit</button>');
    var term = termById(c.termId);
    var label = isFinal(c) ? 'Final grade' : (r.estimate ? 'Estimate' : 'Expected final');
    var headChips = (c.professor ? '<span class="head-chip"><span class="head-ico head-initials" aria-hidden="true">' + esc(initials(c.professor)) + '</span><span translate="no">' + esc(c.professor) + '</span></span>' : '') +
      (term ? '<span class="head-chip"><span class="head-ico">' + icon('cal') + '</span><span>' + esc(termLabel(term)) + '</span></span>' : '');
    // Name, then who and when, then the grade on its own line (the 1.1.3 big pill).
    h += '<div class="page-head course-head"><h2>' + esc(c.name) + '</h2>' +
      (headChips ? '<div class="head-chips">' + headChips + '</div>' : '') + '</div>';
    h += '<div class="big-grade"><div class="big-label">' + label + '</div>' +
      (isNum(r.raw) ? gradeHTML(c, r, 'pair-lg' + (r.estimate ? ' is-est' : '') + (isFinal(c) ? ' is-final' : ''), 'raw') : '<div class="hero-empty" style="color:var(--ink-soft)">No grades yet</div>') + '</div>';
    h += '<div class="chips">' + (c.rounding.unconfirmed ? '<span class="chip chip-warn">' + icon('alert') + esc(ruleText(t)) + '<span class="sr-only">, unconfirmed</span></span>' : chip(ruleText(t), 'line')) +
      (G.hasAltGrading(c) ? chip('Grading unconfirmed', 'warn') : '') +
      (r.estimate ? chip('Estimate', 'warn') : '') + (isFinal(c) ? chip('Final', 'good') : '') + (!c.counts ? chip(SY().gpa ? 'Not counted in GPA' : 'Not counted in average') : '') + '</div>';
    h += noteHTML(c);
    h += absencesHTML(c);

    if (G.atRisk(c, r, passing)) {
      h += '<div class="alert alert-risk">' + icon('alert') + '<div><b>At risk.</b> ' + (isNum(r.expectedFinal) && r.expectedFinal < passing ? 'The expected final is below' : 'Your grade so far is below') + ' the passing grade of ' + sc(passing) + G.unitOf() + '.</div></div>';
    }
    r.warnings.forEach(function (w) {
      if (w.type === 'weight-sum') h += '<div class="alert">' + icon('alert') + '<div>Category weights add up to <b>' + fmtW(w.total) + '</b>, not 100%. Grades are scaled to what’s there.</div></div>';
      if (w.type === 'custom-weights') h += '<div class="alert">' + icon('alert') + '<div>Item weights in <b>' + esc(w.category) + '</b> don’t match the category’s weight, so they were scaled to fit.</div></div>';
    });
    if (c.done && !isNum(c.posted) && r.pendingWeight > 0) {
      h += '<div class="alert">' + icon('alert') + '<div>This course is marked finished, but ' + fmtW(r.pendingWeight) + ' is still pending and counts as 0.</div></div>';
    }

    if (c.mode === 'single') h += singleCardHTML(c, r, t);
    else h += weightedHTML(c, r, t, el._courseTab || 'grades', el._trial || (el._trial = {}));

    // Adjustments on the whole course
    if (c.adjustments.length) {
      h += '<section class="card card-flush"><div class="card-head"><h3>Course adjustments</h3><button class="text-btn text-btn-sm" data-act="edit-adjustments" data-id="' + c.id + '">Edit</button></div>' +
        c.adjustments.map(function (a) {
          return '<div class="row"><span class="row-main"><span class="row-title">' + esc(a.label || 'Adjustment') + '</span></span><span class="row-end"><span class="score num">' + (a.points > 0 ? '+' : '') + adjTxt(a.points) + '</span>' + chip(a.confirmed ? 'Applied' : 'Pending', a.confirmed ? 'good' : 'warn') + '</span></div>';
        }).join('') + '</section>';
    }

    // Course options
    h += '<div class="section-label">Course</div><section class="card card-flush" style="margin-top:0">' +
      '<div class="toggle-row"><span class="row-main">Finished</span>' + switchHTML('course-done', c.done) + '</div>' +
      '<button class="settings-row" data-act="edit-posted"><span class="row-main"><b>Official final grade</b><small>' + (isNum(c.posted) ? 'Posted: ' + postedTxt(c) + ' (overrides the calculation)' : 'Optional. Enter it once the school posts it.') + '</small></span>' + icon('chev', 'row-chev') + '</button>' +
      (SY().credits ? '<button class="settings-row" data-act="edit-credits"><span class="row-main"><b>Credits</b><small>' + (isNum(c.credits) ? plural(c.credits, 'credit') : plural(SY().defCredits, 'credit') + ' (usual)') + '</small></span>' + icon('chev', 'row-chev') + '</button>' : '') +
      (c.adjustments.length ? '' : '<button class="settings-row" data-act="edit-adjustments"><span class="row-main"><b>Add a course adjustment</b><small>Points added to or taken off the whole course</small></span>' + icon('chev', 'row-chev') + '</button>') +
      '<button class="settings-row" data-act="edit-absences"><span class="row-main"><b>Absences</b><small>' + absencesSub(c) + '</small></span>' + icon('chev', 'row-chev') + '</button>' +
      altRowHTML(c) +
      '</section>';
    h += '<div class="danger-zone"><button class="text-btn text-btn-danger" data-act="delete-course">Delete course</button></div>';
    el.innerHTML = h;
    el.dataset.id = c.id;
  }

  // ---------- absences ----------
  function absencesSub(c) {
    var a = c.absences;
    if (!a) return 'Track how many classes you miss';
    return isNum(a.limit) ? a.count + ' of ' + a.limit + ' used' : (a.count === 1 ? '1 so far' : a.count + ' so far');
  }
  function absencesHTML(c) {
    var s = G.absenceStatus(c.absences);
    if (!s) return '';
    var note = '';
    if (isNum(s.limit)) note = s.level === 'over' ? 'Over the limit by ' + (-s.left) : s.level === 'limit' ? 'No absences left' : s.left === 1 ? '1 absence left' : s.left + ' left';
    var segs = '';
    var n = isNum(s.limit) ? Math.max(s.limit, s.count) : 0;
    if (n > 0 && n <= 40) {
      for (var i = 0; i < n; i++) segs += '<i class="' + (i < s.count ? (i >= s.limit ? 'is-over' : 'is-used') : '') + '"></i>';
    }
    return '<section class="card abs-card is-' + s.level + '"><div class="abs-top">' +
      '<button class="abs-info" data-act="edit-absences"><span class="abs-label">Absences</span>' +
      '<span class="abs-count"><b class="num">' + s.count + '</b>' + (isNum(s.limit) ? '<span class="abs-of">of ' + s.limit + '</span>' : '') + '</span>' +
      (note ? '<small class="abs-note">' + note + '</small>' : '') + '</button>' +
      '<div class="abs-btns"><button class="abs-btn" data-act="abs-minus" aria-label="One absence less"' + (s.count ? '' : ' disabled') + '><svg viewBox="0 0 24 24"><path d="M6 12h12"/></svg></button>' +
      '<button class="abs-btn abs-plus" data-act="abs-plus" aria-label="Add an absence"><svg viewBox="0 0 24 24"><path d="M12 6v12M6 12h12"/></svg></button></div></div>' +
      (segs ? '<div class="abs-bar" aria-hidden="true">' + segs + '</div>' : '') + '</section>';
  }
  function absencesSheet(c) {
    var a = c.absences;
    var html = '<h2>Absences</h2>' +
      '<p class="sheet-text">Many schools ask for 80% attendance: with 30 classes, you can miss 6.</p>' +
      '<div class="field"><label for="abLimit">Absences allowed <span class="opt">optional</span></label><input type="text" id="abLimit" inputmode="numeric" autocomplete="off" placeholder="6" value="' + (a && isNum(a.limit) ? a.limit : '') + '"><p class="field-hint">Leave it empty to just count them.</p></div>' +
      '<div class="field"><label for="abCount">Absences so far</label><input type="text" id="abCount" inputmode="numeric" autocomplete="off" value="' + (a ? a.count : 0) + '"></div>' +
      '<div class="field-error" data-main></div>' +
      '<div class="sheet-actions"><button class="btn" data-act="cancel">Cancel</button><button class="btn btn-primary" data-act="save">Save</button></div>' +
      (a ? '<div class="danger-zone"><button class="text-btn text-btn-danger" data-act="stop">Stop counting absences</button></div>' : '');
    openSheet(html, function (bd) {
      bd._acts.cancel = function () { closeSheet(bd); };
      bd._acts.save = function () {
        var lim = num(val(bd, '#abLimit')), cnt = num(val(bd, '#abCount'));
        if (cnt === null) cnt = 0;
        if (lim !== null && (isNaN(lim) || lim < 0 || lim > 999 || Math.round(lim) !== lim)) { setErr(bd, 'Absences allowed is a whole number, like 6. Or leave it empty.'); return; }
        if (isNaN(cnt) || cnt < 0 || cnt > 999 || Math.round(cnt) !== cnt) { setErr(bd, 'Absences so far is a whole number, like 2.'); return; }
        c.absences = { limit: lim, count: cnt };
        closeSheet(bd);
        commit();
      };
      bd._acts.stop = function () {
        var was = c.absences;
        c.absences = null;
        closeSheet(bd);
        commit();
        showUndo('Absences removed', function () { c.absences = was; commit(); });
      };
    });
  }

  // ---------- grade trend ----------
  function trendHTML(c) {
    var tr = G.gradeTrend(c);
    if (!tr) return '';
    var pts = tr.points, W = 340, H = 92, L = 10, R = 44, T = 14, B = 12;
    var lo = Math.max(0, Math.floor(Math.min.apply(null, pts.map(function (p) { return p.score; })) - 0.5)), hi = 10;
    var axis = function (v) { return SY().isMx ? String(v) : sc(v, 0); };
    var x = function (i) { return L + i * (W - L - R) / (pts.length - 1); };
    var y = function (v) { return T + (hi - v) / (hi - lo) * (H - T - B); };
    var d = pts.map(function (p, i) { return (i ? 'L' : 'M') + x(i).toFixed(1) + ',' + y(p.score).toFixed(1); }).join(' ');
    var svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Your grades in this course, oldest to newest">' +
      '<line class="c-goal" x1="' + L + '" x2="' + (W - R + 6) + '" y1="' + y(10) + '" y2="' + y(10) + '" vector-effect="non-scaling-stroke"/>' +
      '<text class="c-goal-label" x="' + (W - R + 11) + '" y="' + (y(10) + 3.5) + '">' + axis(10) + '</text>' +
      (lo > 0 ? '<text class="c-goal-label" x="' + (W - R + 11) + '" y="' + (y(lo) + 3.5) + '">' + axis(lo) + '</text>' : '') +
      '<path class="c-line tr-line" d="' + d + '" vector-effect="non-scaling-stroke"/>';
    pts.forEach(function (p, i) {
      var last = i === pts.length - 1;
      svg += '<circle class="c-dot' + (last ? '' : ' tr-dot') + '" cx="' + x(i) + '" cy="' + y(p.score) + '" r="' + (last ? 5 : 3.5) + '" vector-effect="non-scaling-stroke"/>';
      svg += '<circle class="c-hit" cx="' + x(i) + '" cy="' + y(p.score) + '" r="14" data-tip="' + esc(p.name + ': ' + sc(p.score) + G.unitOf()) + '"/>';
    });
    svg += '</svg>';
    var label = tr.dir === 'up' ? chip('Going up', 'good') : tr.dir === 'down' ? chip('Slipping', 'warn') : chip('Steady', 'line');
    return '<section class="card trend-card"><div class="card-head"><h3>Trend</h3>' + label + '</div><div class="chart">' + svg + '</div>' +
      '<p class="trend-note">' + plural(pts.length, 'grade') + ', oldest to newest</p></section>';
  }

  // "Not sure of the weights?": rarely needed, so it waits under More options until it's set up.
  function altRowHTML(c) {
    if (c.mode !== 'weighted') return '';
    var has = G.hasAltGrading(c);
    var row = '<button class="settings-row" data-act="edit-alt"><span class="row-main"><b>Not sure of the weights?</b><small>' +
      (has ? '<span translate="no">' + esc(c.altGrading.categories.map(function (g) { return g.name + ' ' + fmtW(g.weight); }).join(', ')) + '</span>' : 'Compare another way it might be graded') +
      '</small></span>' + icon('chev', 'row-chev') + '</button>';
    if (has) return row;
    return moreToggleHTML('course-more', '', false) + '<div class="hidden">' + row + '</div>';
  }

  // ---------- Try grades ----------

  function trySlots(r) {
    return r.pendingSlots.map(function (sl) {
      return { key: sl.item ? sl.item.id : 'cat:' + sl.cat.id, name: sl.item ? sl.item.name : sl.cat.name, w: sl.w };
    });
  }

  function tryCardHTML(c, r, t, trials) {
    var hold = r.expectedPending;
    var h = '<section class="card try-card"><div class="card-head"><h3>Try grades<span class="cat-weight">not saved</span></h3>' +
      '<button class="text-btn text-btn-sm" data-act="try-reset">Reset</button></div>' +
      '<div class="try-result">' + tryResultHTML(c, r, t, trials) + '</div>';
    trySlots(r).forEach(function (sl) {
      var v = trials[sl.key];
      var start = isNum(v) ? v : (isNum(hold) ? tryRound(hold) : 9);
      h += '<div class="try-row' + (isNum(v) ? ' is-set' : '') + '"><div class="try-top"><span class="try-name"><span class="row-title">' + esc(sl.name) + '</span><small>' + fmtW(sl.w) + '</small></span>' +
        '<input class="try-in" type="text" inputmode="decimal" autocomplete="off" data-try="' + esc(sl.key) + '" value="' + (isNum(v) ? sc(v) : '') + '" placeholder="' + (isNum(hold) ? sc(hold) : '–') + '" aria-label="Try a grade for ' + esc(sl.name) + '"></div>' +
        '<div class="try-track" role="slider" tabindex="0" aria-valuemin="0" aria-valuemax="10" aria-valuenow="' + start + '"' + (SY().isMx ? '' : ' aria-valuetext="' + esc(sc(start)) + '"') + ' data-try-track="' + esc(sl.key) + '" aria-label="Slide a grade for ' + esc(sl.name) + '">' +
        '<div class="tt-inner"><div class="tt-rail"><div class="tt-fill" style="transform:scaleX(' + start / 10 + ')"></div></div>' +
        '<div class="tt-marks">' + tryMarksHTML(c, trials, sl.key, hold, start) + '</div>' +
        '<div class="tt-run" style="transform:translate3d(' + start * 10 + '%,0,0)"><div class="tt-thumb"></div></div></div></div></div>';
    });
    return h + '</section>';
  }

  // Small marks on the track where the course final goes up, labeled with that final.
  // Only passing finals are marked, so the track never fills up with numbers.
  function tryMarksHTML(c, trials, key, hold, value) {
    var pass = data.settings.passingGrade;
    return G.trialMarks(c, trials, key, hold, { assumed: assumed() }).filter(function (m) { return m.final >= pass; }).map(function (m) {
      return '<span class="tt-mark' + (value >= m.at - 1e-9 ? ' is-hit' : '') + '" style="left:' + m.at * 10 + '%" data-at="' + m.at + '"><b>' + finTxt(m.final) + '</b></span>';
    }).join('');
  }

  // Moves one track's thumb and fill (GPU transforms only, no layout) and lights the marks
  // already reached. `pos` is where to draw it (the finger's exact spot while dragging),
  // `v` the grade it stands for.
  function paintTrack(tk, v, pos) {
    var p = Math.min(10, Math.max(0, pos != null ? pos : v)) / 10;
    tk.querySelector('.tt-run').style.transform = 'translate3d(' + p * 100 + '%,0,0)';
    tk.querySelector('.tt-fill').style.transform = 'scaleX(' + p + ')';
    // The value is on the 0-10 the grades are kept on (the arrow keys read it back);
    // the system's own number is what's said.
    tk.setAttribute('aria-valuenow', SY().isMx ? G.fmtNum(v, 2) : v);
    if (!SY().isMx) tk.setAttribute('aria-valuetext', sc(v));
    var ms = tk.querySelectorAll('.tt-mark');
    for (var i = 0; i < ms.length; i++) ms[i].classList.toggle('is-hit', v >= +ms[i].dataset.at - 1e-9);
  }

  // Sets one made-up grade (or clears it when v is undefined). The track and the box move
  // now; the result follows right after the frame is drawn, and the other tracks' marks
  // only when asked (on letting go), so the finger never waits on the math.
  function setTrial(screen, key, v, opts) {
    opts = opts || {};
    var trials = screen._trial || (screen._trial = {});
    var tk = screen.querySelector('.try-track[data-try-track="' + cssEsc(key) + '"]');
    var row = tk && tk.closest('.try-row');
    if (!row) return;
    if (isNum(v)) trials[key] = v; else delete trials[key];
    var shown = v;
    if (!isNum(v)) {
      var c = courseById(screen.dataset.id), hold = c ? result(c).expectedPending : null;
      shown = isNum(hold) ? tryRound(hold) : 9;
    }
    paintTrack(tk, shown, opts.pos);
    row.querySelector('.try-in').value = isNum(v) ? sc(v) : '';
    row.classList.remove('is-bad');
    row.classList.toggle('is-set', isNum(v));
    refreshTrySoon(screen, key, !opts.live);
  }

  var tryTimer = 0, tryPending = null;
  function refreshTrySoon(screen, key, marks) {
    var keepMarks = tryPending && tryPending.marks;
    tryPending = { screen: screen, key: key, marks: marks || keepMarks };
    if (tryTimer) return;
    // After the next frame is painted: the thumb shows first, then the numbers.
    tryTimer = requestAnimationFrame(function () {
      setTimeout(function () {
        tryTimer = 0;
        var p = tryPending; tryPending = null;
        if (p) refreshTry(p.screen, p.key, p.marks);
      }, 0);
    });
  }
  function refreshTry(screen, changedKey, marks) {
    var c = courseById(screen.dataset.id);
    if (!c || !document.contains(screen)) return;
    var trials = screen._trial || {}, r = result(c), hold = r.expectedPending;
    var box = screen.querySelector('.try-result');
    if (box) box.innerHTML = tryResultHTML(c, r, thr(c), trials);
    if (!marks) return;
    // A track's own marks don't move with its own grade, only with the others'.
    screen.querySelectorAll('.try-track').forEach(function (tk) {
      var key = tk.dataset.tryTrack;
      if (key === changedKey) return;
      var v = isNum(trials[key]) ? trials[key] : (isNum(hold) ? tryRound(hold) : 9);
      tk.querySelector('.tt-marks').innerHTML = tryMarksHTML(c, trials, key, hold, v);
    });
  }

  // The track keeps the finger from touch to lift (touch-action: none, like iPhone's own
  // sliders), so a slide that drifts up or down never turns into a scroll and never jumps
  // back. The thumb sits exactly under the finger; the grade is that spot to 0.1. Marks only
  // catch it when you let go near one (a tap on a mark lands on it), never mid-slide.
  function wireTryTracks() {
    var drag = null, SNAP_PX = 9;
    function posAt(x) { return Math.min(Math.max((x - drag.left) / drag.width, 0), 1) * 10; }
    function round1(pos) { return tryRound(pos); }
    function move(x) {
      var pos = posAt(x), v = round1(pos);
      drag.moved = true;
      setTrial(drag.screen, drag.key, v, { pos: pos, live: true });
    }
    function finish(x) {
      if (!drag) return;
      var d = drag; drag = null;
      d.tk.classList.remove('is-active');
      if (!document.contains(d.tk)) return;
      var pos = x != null ? Math.min(Math.max((x - d.left) / d.width, 0), 1) * 10 : d.screen._trial[d.key];
      var v = tryRound(pos);
      var marks = d.tk.querySelectorAll('.tt-mark'), bestD = SNAP_PX;
      for (var i = 0; i < marks.length; i++) {
        var at = +marks[i].dataset.at, dist = Math.abs(pos - at) / 10 * d.width;
        if (dist < bestD) { bestD = dist; v = at; }
      }
      // Settles from the finger's spot onto the grade (a hair, or onto a mark) with a short glide.
      d.tk.classList.add('is-settling');
      setTrial(d.screen, d.key, v);
      clearTimeout(d.tk._settle);
      d.tk._settle = setTimeout(function () { d.tk.classList.remove('is-settling'); }, 180);
    }
    document.addEventListener('pointerdown', function (e) {
      var tk = e.target.closest && e.target.closest('.try-track');
      if (!tk || drag || (e.pointerType === 'mouse' && e.button !== 0)) return;
      var screen = tk.closest('.screen');
      if (!screen) return;
      var inner = tk.querySelector('.tt-inner').getBoundingClientRect();
      drag = { tk: tk, id: e.pointerId, key: tk.dataset.tryTrack, screen: screen, left: inner.left, width: inner.width || 1 };
      try { tk.setPointerCapture(e.pointerId); } catch (err) { /* old browsers */ }
      tk.classList.remove('is-settling');
      tk.classList.add('is-active');
      if (document.activeElement && document.activeElement.classList.contains('try-in')) document.activeElement.blur();
      e.preventDefault();
      move(e.clientX);
    });
    document.addEventListener('pointermove', function (e) {
      if (!drag || e.pointerId !== drag.id) return;
      move(e.clientX);
    });
    document.addEventListener('pointerup', function (e) { if (drag && e.pointerId === drag.id) finish(e.clientX); });
    // Kept as it is if the phone takes the touch away (a call, a notification); no jumping back.
    document.addEventListener('pointercancel', function (e) { if (drag && e.pointerId === drag.id) finish(null); });
    document.addEventListener('keydown', function (e) {
      var tk = e.target.closest && e.target.closest('.try-track');
      if (!tk) return;
      var screen = tk.closest('.screen'), key = tk.dataset.tryTrack;
      var cur = +tk.getAttribute('aria-valuenow') || 0;
      var st = tryStep(), step = { ArrowRight: st, ArrowUp: st, ArrowLeft: -st, ArrowDown: -st }[e.key];
      var v = e.key === 'Home' ? 0 : e.key === 'End' ? 10 : step != null ? tryRound(cur + step) : null;
      if (v == null || !screen) return;
      e.preventDefault();
      setTrial(screen, key, Math.min(10, Math.max(0, v)));
    });
  }

  // The real projected average, worked out once per redraw instead of on every move
  // (every save redraws through renderAll, which clears it).
  var projMemo = null;
  function projectedNow() {
    if (!projMemo) projMemo = { val: G.summarize(data).projected };
    return projMemo.val;
  }

  function tryResultHTML(c, r, t, trials) {
    var hold = r.expectedPending;
    var any = Object.keys(trials).some(function (k) { return isNum(trials[k]); });
    var copy = G.withTrialScores(c, trials, hold);
    var tr = G.computeCourse(copy, { assumed: assumed() });
    var full = tr.pendingWeight <= 0;
    var label = !any ? 'Expected now' : full ? 'Final with these grades' : 'Expected with these grades';
    var h = '<div class="big-label">' + label + '</div>' + pairHTML(tr.expected, t, 'pair-lg');
    // The lines below are always laid out (hidden until a grade is tried), so the card never
    // grows under the finger and pushes the slider away mid-touch.
    var was = projectedNow(), now = was;
    if (any) {
      var dcopy = Object.assign({}, data, { courses: data.courses.map(function (x) { return x.id === c.id ? copy : x; }) });
      now = G.summarize(dcopy).projected;
    }
    h += '<div class="try-lines' + (any ? '' : ' is-idle') + '"><span>Now</span><span class="num">' + expText(r.expected, t) + '</span>' +
      (c.counts && isNum(was) && isNum(now) ? '<span>' + (SY().gpa ? 'Your GPA' : 'Your average') + '</span><span class="num">' + G.fmtAvg(was) + ' → <b>' + G.fmtAvg(now) + '</b></span>' : '') + '</div>';
    if (isNum(hold) && r.pendingSlots.length > 1) h += '<p class="hint try-rest' + (any && !full ? '' : ' is-idle') + '" style="margin-top:0.4rem">The rest counts at ' + sc(hold) + ', your expected grade.</p>';
    return h;
  }

  // Typing or sliding redraws only the result, never the field you're using.
  function onTryInput(field) {
    var screen = field.closest('.screen');
    var c = screen ? courseById(screen.dataset.id) : null;
    if (!c) return;
    var trials = screen._trial || (screen._trial = {});
    var row = field.closest('.try-row');
    var key = field.dataset.try;
    var text = field.value.trim();
    var p = text ? G.parseScore(text) : null;
    row.classList.toggle('is-bad', !!text && !p);
    if (!text) delete trials[key];
    else if (p) trials[key] = p.score;
    row.classList.toggle('is-set', isNum(trials[key]));
    var hold = result(c).expectedPending;
    var tk = row.querySelector('.try-track');
    if (tk) paintTrack(tk, isNum(trials[key]) ? Math.min(10, trials[key]) : (isNum(hold) ? tryRound(hold) : 9));
    refreshTrySoon(screen, key, true);
  }

  function projBox(label, raw, t, note, act, cls, gradeEl) {
    var tag = act ? 'button' : 'div';
    return '<' + tag + ' class="proj ' + (cls || '') + '"' + (act ? ' data-act="' + act + '"' : '') + '><div class="proj-label">' + esc(label) + '</div>' +
      '<div class="proj-val">' + (gradeEl || pairHTML(raw, t, '', 'p:' + label)) + '</div>' + (note ? '<div class="proj-note">' + note + '</div>' : '') + '</' + tag + '>';
  }

  function singleCardHTML(c, r, t) {
    var s = c.single || {};
    var h = '<section class="card"><div class="card-head"><h3>' + (isNum(c.posted) ? 'Official grade' : 'Single grade') + '</h3><button class="text-btn text-btn-sm" data-act="edit-course" data-id="' + c.id + '">Edit</button></div><div class="proj-grid">';
    if (isNum(c.posted)) {
      h += projBox('Final', r.raw, t, 'Posted by the school', '', '', gradeHTML(c, r, '', 'p:Final')) + '</div>';
    } else {
      h += projBox('Expected', r.expected, t, r.expectedPendingSource === 'assumed' ? 'Assumed (no estimate set)' : 'Your estimate');
      var range = isNum(s.low) || isNum(s.high)
        ? (SY().letters   // percent and letter: one line each
          ? '<span class="range-lines">' + pairHTML(r.worst, t, 'is-muted') + '<span class="sr-only"> to </span>' + pairHTML(r.best, t, 'is-muted') + '</span>'
          : pairHTML(r.worst, t, 'is-muted') + '<span class="proj-note" style="display:inline"> to </span>' + pairHTML(r.best, t, 'is-muted'))
        : '<span class="row-value">Not set</span>';
      h += '<div class="proj"><div class="proj-label">Range</div><div class="proj-val" style="font-size:1rem">' + range + '</div></div></div>';
      h += tipHTML('single-est', 'This professor grades at the end, so it counts in your cumulative as an estimate until you enter the official grade.');
    }
    return h + '</section>';
  }

  function weightedHTML(c, r, t, tab, trials) {
    var h = '';
    if (!c.categories.length) {
      return '<section class="card">' + emptyHTML('target', 'Set up how this course is graded', 'Add categories and their weights, like “Exams 60 / Homework 40”. Items go under each one.', 'Add categories', 'edit-categories') + '</section>';
    }
    // Try grades: play with made-up scores on what's still pending (never saved)
    if (!isFinal(c) && r.pendingSlots.length) h += tryCardHTML(c, r, t, trials || {});

    // Projections
    var srcNote = r.expectedPendingSource === 'set' ? 'Pending at ' + sc(r.expectedPending) + G.unitOf() + ' (your number)'
      : r.expectedPendingSource === 'average' ? 'Pending at your average (' + rawTxt(r.expectedPending, t) + ')'
        : r.expectedPendingSource === 'assumed' ? 'Pending at ' + sc(r.expectedPending) + G.unitOf() + ' (assumed)' : '';
    h += '<section class="card"><div class="card-head"><h3>Projections</h3><span class="card-note">' + fmtW(r.gradedWeight) + ' graded</span></div><div class="proj-grid">';
    h += projBox('So far', r.soFar, t, r.gradedWeight > 0 ? 'Over the ' + fmtW(r.gradedWeight) + ' graded' : 'No grades yet');
    if (!isFinal(c)) {
      h += projBox('Expected', r.expected, t, esc(srcNote) + icon('edit', 'proj-edit'), 'edit-expected');
      h += projBox('Best case', r.best, t, 'Pending at ' + sc(10, 2) + G.unitOf());
      h += projBox('Worst case', r.worst, t, 'Pending at ' + sc(0, 2) + G.unitOf());
    } else {
      h += projBox('Final', r.raw, t, isNum(c.posted) ? 'Posted by the school' : 'From your items', '', '', gradeHTML(c, r, '', 'p:Final'));
    }
    if (isNum(r.withOwed)) h += projBox('If owed points come through', r.withOwed, t, 'Expected case with every pending bonus applied', '', 'proj-wide');
    h += '</div></section>';

    // Another possible grading: compared side by side, never used for your average
    if (G.hasAltGrading(c)) {
      var ac = G.altCourse(c), alt = result(ac);
      var split = function (cats) {
        return '<span class="split" translate="no">' + cats.map(function (g) { return '<span>' + esc(g.name) + ' ' + fmtW(g.weight) + '</span>'; }).join('') + '</span>';
      };
      h += '<section class="card"><div class="card-head"><h3>Two possible gradings</h3><button class="text-btn text-btn-sm" data-act="edit-alt">Edit</button></div>' +
        '<div class="compare"><span></span><span class="h">Now</span><span class="h">Option B</span>' +
        '<span class="l">Split</span><span class="l">' + split(c.categories) + '</span><span class="l">' + split(ac.categories) + '</span>';
      var rows = isFinal(c) ? [['Final', 'raw']] : [['Expected', 'expected'], ['Best', 'best'], ['Worst', 'worst']];
      rows.forEach(function (row) {
        h += '<span class="l">' + row[0] + '</span><span>' + (row[1] === 'raw' ? gradeHTML(c, r) : pairHTML(r[row[1]], t)) + '</span><span>' + (row[1] === 'raw' ? gradeHTML(ac, alt) : pairHTML(alt[row[1]], t)) + '</span>';
      });
      h += '</div>';
      var fa = isFinal(c) ? r.final : r.expectedFinal, fb = isFinal(c) ? alt.final : alt.expectedFinal;
      if (isNum(fa) && isNum(fb)) {
        var finWord = t === 0 ? 'The final is ' : 'The rounded final is ';
        h += fa === fb ? '<p class="verdict is-same">' + finWord + finTxt(fa) + ' either way.</p>'
          : '<p class="verdict is-change">' + finWord + finTxt(fa) + ' now, ' + finTxt(fb) + ' with option B.</p>';
      }
      h += '</section>';
    }

    // Needed grades
    if (!isFinal(c) && r.pendingWeight > 0) {
      var targets = G.neededTargets(r, data.settings.passingGrade);
      var pendNames = r.pendingSlots.map(function (sl) { return (sl.item ? sl.item.name : sl.cat.name) + ' (' + fmtW(sl.w) + ')'; });
      var onePending = r.pendingSlots.length === 1;
      var onWhat = onePending ? 'on ' + (r.pendingSlots[0].item ? r.pendingSlots[0].item.name : r.pendingSlots[0].cat.name) : 'average on what’s left';
      h += '<section class="card"><div class="card-head"><h3>What you need</h3><span class="card-note">' + fmtW(r.pendingWeight) + ' left</span></div>';
      targets.forEach(function (F) {
        var need = G.neededForFinal(c, F, { assumed: assumed() });
        var val;
        if (need.status === 'secured') val = chip('Already secured', 'good');
        else if (need.status === 'impossible') val = chip('Not possible' + (isNum(need.average) ? ' (needs ' + needTxt(need.average) + ')' : ''));
        else val = '<b>' + needTxt(need.average) + '</b><small>' + esc(onWhat) + '</small>';
        var rawMin = SY().isMx ? G.minRawFor(F, t).toFixed(2) : needTxt(G.minRawFor(F, t));
        h += '<div class="need-row"><span class="need-target">To get ' + aFin(F) + (t === 0 ? '' : '<small>Raw ' + rawMin + ' or more</small>') + '</span><span class="need-val">' + val + '</span></div>';
      });
      h += '<p class="hint">' + (onePending ? 'Left to grade: ' : 'Left to grade (the same average on each): ') + esc(pendNames.join(', ')) + '.' +
        (G.hasPendingAdjustments(c.adjustments) || r.withOwed != null ? ' Owed points aren’t counted until you switch them on.' : '') + '</p></section>';
    }

    var forecast = h;
    h = trendHTML(c);

    // Categories and items
    r.categoryStats.forEach(function (cs) {
      var g = cs.category;
      h += '<section class="card card-flush"><button class="cat-head" data-act="edit-categories"><span><h3 style="display:inline">' + esc(g.name) + '</h3><span class="cat-weight">' + G.fmtNum(g.weight) + '%</span></span>' +
        '<span class="cat-avg">' + (cs.average != null ? 'Avg ' + rawTxt(cs.average, 5) : (g.items.length ? 'Nothing graded' : '')) + '</span></button>';
      if (!g.items.length) {
        h += '<div class="row is-pending"><span class="row-main"><span class="row-sub">No items yet. The whole ' + G.fmtNum(g.weight) + '% counts as pending.</span></span></div>';
      }
      cs.items.forEach(function (entry) {
        var it = entry.item;
        if (!it) return;
        var graded = it.status === 'graded' && isNum(entry.score);
        var wTxt = '<span class="w-txt">' + fmtW(entry.w) + (isNum(it.weight) ? icon('edit', 'w-custom') + '<span class="sr-only"> custom weight</span>' : '') + '</span>';
        var sub = [];
        if (graded || it.done) sub.push(wTxt);
        var adjChips = it.adjustments.map(function (a) { return chip((a.points > 0 ? '+' : '') + adjTxt(a.points) + (a.confirmed ? '' : ' owed'), a.confirmed ? 'good' : 'warn'); }).join('');
        var right;
        if (it.status === 'graded' && isNum(entry.score)) {
          right = (isNum(it.points) && isNum(it.max) ? '<span class="row-value">' + G.fmtNum(it.points) + '/' + G.fmtNum(it.max) + '</span>' : '') +
            '<span class="score">' + (SY().isMx ? entry.score.toFixed(2) : G.fmtNum(SY().toD(entry.score), 2) + G.unitOf()) + '</span>';
        } else right = it.done ? '<span class="chip chip-pg">Pending grade</span>' : '<span class="w-pill">' + wTxt + '</span>';
        h += '<button class="row row-item' + (it.status === 'graded' ? '' : ' is-pending') + '" data-act="edit-item" data-id="' + it.id + '">' + dateTileHTML(it.date) +
          '<span class="row-main"><span class="row-title">' + esc(it.name) + '</span>' +
          ((sub.length || adjChips) ? '<span class="row-sub">' + sub.join('') + adjChips + '</span>' : '') + '</span><span class="row-end">' + right + '</span></button>';
      });
      h += '<button class="add-row" data-act="add-item" data-cat="' + g.id + '"><svg><use href="#sym-plus"/></svg>Add to ' + esc(g.name) + '</button></section>';
    });
    h += '<div class="btn-row"><button class="btn" data-act="edit-categories">Edit categories and weights</button></div>';
    return '<div class="course-tabs">' + segHTML('course-tab', [{ val: 'grades', label: 'Grades' }, { val: 'forecast', label: 'Forecast' }], tab) + '</div>' +
      '<div class="course-pane' + (tab === 'grades' ? '' : ' hidden') + '" data-pane="grades">' + h + '</div>' +
      '<div class="course-pane' + (tab === 'forecast' ? '' : ' hidden') + '" data-pane="forecast">' + forecast + '</div>';
  }

  // A small calendar tile: month on top (red only within the next 7 days), the day big. Nothing when there is no date.
  function dateTileHTML(key) {
    if (!key) return '';  // no date: no tile at all
    var p = key.split('-'), d = new Date(+p[0], +p[1] - 1, +p[2]), dd = dayDiff(key);
    var mon = d.toLocaleDateString(dateLocale(), { month: 'short' }).replace('.', '');
    return '<span class="date-tile' + (dd >= 0 && dd <= 7 ? ' is-soon' : '') + '" translate="no"><b aria-hidden="true">' + esc(mon) + '</b><span aria-hidden="true">' + p[2].replace(/^0/, '') + '</span>' +
      '<span class="sr-only">' + esc(formatDate(key)) + ', </span></span>';
  }
  function formatDate(key) {
    var p = key.split('-');
    var d = new Date(+p[0], +p[1] - 1, +p[2]);
    return d.toLocaleDateString(dateLocale(), { month: 'short', day: 'numeric' });
  }

  // ================================================================
  // What if (a sandbox: nothing here is ever saved)
  // ================================================================

  function whatIfCourses() {
    return data.courses.filter(function (c) { return c.counts && !isFinal(c); });
  }

  // Every in-progress course starts at its expected rounded final; future courses at the assumed grade.
  function startWhatIf() {
    var finals = {};
    whatIfCourses().forEach(function (c) {
      var r = result(c);
      finals[c.id] = wiSnap(isNum(r.expectedFinal) ? r.expectedFinal : G.roundFinal(assumed(), thr(c)));
    });
    ui.whatIf = { finals: finals, future: SY().gpa ? Math.round(G.defaultAssumed(data.settings) * 10) / 10 : tryRound(assumed()) };
  }

  // A throwaway copy of the data with the chosen grades posted as finals.
  function whatIfData() {
    var copy = JSON.parse(JSON.stringify(data));
    copy.courses.forEach(function (c) {
      if (Object.prototype.hasOwnProperty.call(ui.whatIf.finals, c.id)) { c.done = true; c.posted = ui.whatIf.finals[c.id]; }
    });
    copy.settings.futureAssumed = ui.whatIf.future;
    return copy;
  }

  function whatIfSummary() {
    var s = G.summarize(whatIfData());
    return { s: s, value: s.future > 0 ? s.projected : s.official };
  }

  // Live parts: the average card, the goals, and the average in the top bar.
  function refreshWhatIf() {
    var w = whatIfSummary();
    if ($('wiResults')) $('wiResults').innerHTML = whatIfHeroHTML(w);
    if ($('wiGoals')) $('wiGoals').innerHTML = whatIfGoalsHTML(w);
    react(topScreen());
    var title = document.querySelector('.screen.is-active .topbar-title');
    var tv = title && title.querySelector('.tb-val');
    if (tv) tv.textContent = G.fmtAvg(w.value);
  }

  function whatIfHeroHTML(w) {
    var real = G.summarize(data);
    var s = w.s, value = w.value;
    var before = real.projected;
    var badge = '', nowLine = '';
    if (isNum(before) && isNum(value)) {
      // The difference between the two numbers on screen (both already cut), so it always adds up.
      var shown = G.fmtAvg(value), dd = (shown.split('.')[1] || '').length;
      var d = parseFloat(shown) - parseFloat(G.fmtAvg(before));
      if (Math.abs(d) >= 0.5 / Math.pow(10, dd)) {
        badge = '<span class="wi-delta is-' + (d > 0 ? 'up' : 'down') + '"><svg viewBox="0 0 12 12" aria-hidden="true"><path d="' + (d > 0 ? 'M6 10V2M2.5 5.5L6 2l3.5 3.5' : 'M6 2v8M2.5 6.5L6 10l3.5-3.5') + '"/></svg>' +
          '<span class="sr-only">' + (d > 0 ? 'up ' : 'down ') + '</span><span class="num">' + Math.abs(d).toFixed(dd) + '</span></span>';
      }
      nowLine = '<div class="hero-sub wi-now">' + icon('undo') + '<b class="num">' + G.fmtAvg(before) + '</b><span>now</span></div>';
    }
    var h = '<section class="hero hero-whatif"><div class="hero-label">' + (SY().gpa ? (s.future > 0 ? 'What-if GPA, whole degree' : 'What-if cumulative GPA') : (s.future > 0 ? 'What-if average, whole degree' : 'What-if cumulative')) + '</div>' +
      '<div class="hero-value wi-value">' + avgHTML('wi', value) + badge + '</div>' + nowLine;
    if (s.future > 0 && isNum(s.official)) h += '<div class="hero-sub">After these courses: ' + G.fmtAvg(s.official) + '</div>';
    return h + '</section>';
  }

  function whatIfGoalsHTML(w) {
    if (!w.s.tiers.length) return '';
    return '<section class="card goals-card"><div class="card-head"><h3>Goals</h3></div>' + gaugeHTML(w.s, true) + '</section>';
  }

  // With letters a final is tried as its letter (92% and 90% are both an A−).
  function wiSnap(f) { return SY().gpa && isNum(f) ? G.ladderFloor(f) || SY().ladder[0] : f; }
  // The top five targets down to passing, best first (other systems).
  function wiOptions(t) {
    var pass = isNum(data.settings.passingGrade) ? data.settings.passingGrade : 6;
    var lad = SY().ladder.filter(function (x) { return x >= pass - 1e-9; });
    if (!lad.length) lad = SY().ladder.slice();
    return lad.slice(-5).reverse();
  }
  // The future-courses slider: grade points with a GPA, else grades from passing to the best.
  function wiRange() {
    var s = SY();
    if (s.isMx) return { min: 6, max: 10, step: 0.1 };
    if (s.gpa) return { min: 0, max: s.maxPoints, step: 0.1 };
    var pass = isNum(data.settings.passingGrade) ? data.settings.passingGrade : 6;
    return { min: tryRound(Math.min(pass, 10)), max: 10, step: tryStep() };
  }
  function wiFutureText(v) { return SY().isMx ? G.fmtNum(v, 1) : SY().gpa ? v.toFixed(1) : sc(v); }

  function renderWhatIf(el, backLabel) {
    if (!ui.whatIf) startWhatIf();
    var courses = whatIfCourses();
    var real = G.summarize(data);
    var w = whatIfSummary();
    var h = subbarHTML(backLabel, 'What if', '<button class="text-btn" data-act="wi-reset">Reset</button>', '<span>What if</span><span class="tb-val num">' + G.fmtAvg(w.value) + '</span>');
    h += '<div class="page-head"><h2>What if</h2></div>';
    h += '<div class="whatif-banner">' + icon('target') + '<span>Try final grades for your courses. Nothing here is saved, and your real grades don’t change.</span></div>';
    h += '<div id="wiResults">' + whatIfHeroHTML(w) + '</div>';

    if (courses.length) {
      h += '<div class="section-label">Your courses in progress</div><section class="card card-flush" style="margin-top:0">';
      courses.forEach(function (c) {
        var r = result(c);
        var now = isNum(r.expectedFinal) ? wiSnap(r.expectedFinal) : null;
        var pick = ui.whatIf.finals[c.id];
        var options = SY().isMx ? [10, 9, 8, 7, 6] : wiOptions(thr(c));
        [now, pick].forEach(function (v) { if (isNum(v) && options.indexOf(v) < 0) options.push(v); });
        options.sort(function (a, b) { return b - a; });
        // Letters without grade points: a target sharing now's or the pick's letter isn't shown twice.
        if (SY().letters) options = options.filter(function (v) { return v === now || v === pick || [now, pick].every(function (k) { return !isNum(k) || finTxt(k) !== finTxt(v); }); });
        h += '<div class="wi-course" data-id="' + c.id + '"><div class="wi-course-top"><span class="row-title">' + esc(c.name) + '</span>' +
          '<span class="row-sub">' + (isNum(r.raw) ? 'Now ' + gradeHTML(c, r, r.estimate ? 'is-est' : '') : 'No grades yet') + '</span></div>' +
          '<div class="wi-picks" role="radiogroup" aria-label="' + esc(c.name) + ' final grade">' + options.map(function (v) {
            return '<button class="wi-pick' + (v === pick ? ' is-on' : '') + (v === now ? ' is-now' : '') + '" data-act="wi-pick" data-id="' + c.id + '" data-val="' + v + '" role="radio" aria-checked="' + (v === pick) + '">' + finTxt(v) + '</button>';
          }).join('') + '</div></div>';
      });
      h += '</section>' + tipHTML('whatif-dot', 'The dot marks each course’s expected final right now.');
    } else {
      h += '<section class="card">' + emptyHTML('book', 'Nothing in progress', 'Add this semester’s courses first, then come back to try grades.', '', '') + '</section>';
    }

    if (real.future > 0) {
      h += '<div class="section-label">The rest of your degree</div><section class="card" style="margin-top:0">' +
        '<div class="wi-slider-head"><span>' + plural(real.future, 'future course') + ' ' + avgWord() + '</span><b class="num" id="wiFutureVal">' + wiFutureText(ui.whatIf.future) + '</b></div>' +
        '<input type="range" id="wiFuture" min="' + wiRange().min + '" max="' + wiRange().max + '" step="' + wiRange().step + '" value="' + ui.whatIf.future + '" aria-label="Future courses average"></section>';
    }
    h += '<div id="wiGoals">' + whatIfGoalsHTML(w) + '</div>';
    el.innerHTML = h;
  }

  // ================================================================
  // Settings
  // ================================================================

  var THEME_HINTS = { auto: 'Follows your iPhone.', light: 'Always light.', dark: 'Always dark.' };

  function renderSettings(el) {
    var st = data.settings;
    var pref = themePref();
    var h = topbarHTML('Settings');
    h += '<section class="card"><div class="card-head"><h3>Appearance</h3></div>' +
      segHTML('theme', [
        { val: 'auto', label: '<svg aria-hidden="true"><use href="#sym-theme-auto"/></svg>', aria: 'Automatic' },
        { val: 'light', label: '<svg aria-hidden="true"><use href="#sym-sun"/></svg>', aria: 'Light' },
        { val: 'dark', label: '<svg aria-hidden="true"><use href="#sym-moon"/></svg>', aria: 'Dark' }
      ], pref) + '<p class="hint" id="themeHint">' + THEME_HINTS[pref] + '</p></section>';
    h += '<section class="card"><div class="card-head"><h3>Language</h3></div><div translate="no">' +
      segHTML('lang', [{ val: 'en', label: 'English' }, { val: 'es', label: 'Español' }], I.getLang()) + '</div></section>';

    h += '<section class="card card-flush"><div class="card-head"><h3>Degree</h3></div>' +
      valueRow('set-grading', 'Grading system', esc(gradingName(data.grading)), 'grade') +
      valueRow('set-total', 'Total courses in degree', st.totalCourses ? '<span class="num">' + st.totalCourses + '</span>' : 'Not set', 'book') +
      valueRow('set-passing', 'Passing grade', '<span class="num">' + esc(passTxt(st.passingGrade)) + '</span>', 'check') +
      valueRow('set-assumed', 'Future courses assumed at', isNum(st.futureAssumed) ? '<span class="num">' + ptsTxt(st.futureAssumed) + '</span>'
        : icon('target', 'rv-goal') + '<span class="num">' + ptsTxt(G.defaultAssumed({ tiers: st.tiers })) + '</span><span class="sr-only">, your Goal</span>', 'trend') +
      '<div class="toggle-row"><span class="row-main">Default rounding<small style="display:block;color:var(--ink-soft);font-size:.8rem">For new courses</small></span><span style="width:160px">' +
      segHTML('default-rule', ruleSeg(true), st.defaultThreshold) + '</span></div></section>';

    h += '<section class="card card-flush"><div class="card-head"><h3>Goals</h3><button class="text-btn text-btn-sm" data-act="edit-tiers">Edit</button></div>' +
      (st.tiers.length ? st.tiers.map(function (t) { return '<div class="row"><span class="row-main"><span class="row-title">' + esc(t.name) + '</span></span><span class="row-end"><span class="score num">' + ptsTxt(t.target) + '</span></span></div>'; }).join('')
        : '<p class="hint">No goals set. Tap Edit to add one.</p>') + '</section>';

    h += '<section class="card card-flush"><div class="card-head"><h3>Your data</h3></div>' +
      settingsRow('open-backup', 'Backup and restore', backupAgeLabel(), 'share') +
      '<div class="settings-row" style="cursor:default"><span class="row-main"><b>Storage</b><small id="persistStatus">Checking…</small></span></div>' +
      '</section>';
    // The app adds "Rate the app" above it (native/review.js).
    h += '<section class="card card-flush" id="feedbackCard">' + quietRow('send-feedback', 'Send feedback', 'mail') + '</section>';
    h += '<div class="danger-zone"><button class="text-btn text-btn-danger" data-act="erase-all">Erase all data</button></div>';
    h += '<div class="about">' + APP_ICON + '<p><b>Ace Compass</b> keeps your grades on this iPhone only. No account, no cloud.</p>' +
      '<p class="about-version">Version ' + APP_VERSION + '</p></div>';
    el.innerHTML = h;
    S.persistenceStatus().then(function (p) {
      var node = $('persistStatus');
      if (!node) return;
      node.textContent = p === true ? 'Protected: the browser won’t clear it to save space.' : p === false ? 'Not protected yet. Add Ace Compass to your Home Screen to keep it safe.' : 'Saved on this device.';
    });
  }

  // An icon and a few words, nothing under them.
  function quietRow(act, title, ico) {
    return '<button class="settings-row" data-act="' + act + '"><span class="settings-ico">' + icon(ico) + '</span>' +
      '<span class="row-main"><b>' + esc(title) + '</b></span>' + icon('chev', 'row-chev') + '</button>';
  }

  // ---------- send feedback ----------
  // An email to the app's address with only the version and the kind of device: never a grade,
  // a course or a name. The iPhone app opens Mail itself (native/review.js sets AceFeedback) and
  // comes here only when there's no mail app; the website always shows this sheet.
  var FEEDBACK_TO = 'acecompass.app@gmail.com';
  function webDevice() {
    var ua = navigator.userAgent || '';
    if (/iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'iPad';
    if (/iPhone|iPod/.test(ua)) return 'iPhone';
    if (/Android/.test(ua)) return 'Android';
    if (/Macintosh/.test(ua)) return 'Mac';
    if (/Windows/.test(ua)) return 'Windows';
    if (/CrOS/.test(ua)) return 'Chromebook';
    if (/Linux/.test(ua)) return 'Linux';
    return '';
  }
  function feedbackMailto() {
    var body = '\n\n\n—\nAce Compass ' + I.tr('website') + ' ' + APP_VERSION + (webDevice() ? '\n' + webDevice() : '');
    return 'mailto:' + FEEDBACK_TO + '?subject=' + encodeURIComponent(I.tr('Ace Compass feedback')) + '&body=' + encodeURIComponent(body);
  }
  function sendFeedback() {
    if (window.AceFeedback) {
      window.AceFeedback().then(function (opened) { if (!opened) feedbackSheet(false); }, function () { feedbackSheet(false); });
      return;
    }
    feedbackSheet(true);
  }
  function feedbackSheet(canEmail) {
    openSheet('<div class="fb-head"><span class="settings-ico fb-ico">' + icon('mail') + '</span><h2>Send feedback</h2>' +
      '<p class="fb-to" translate="no">' + FEEDBACK_TO + '</p></div>' +
      '<div class="sheet-actions"><button class="btn" data-act="copy">' + icon('copy') + 'Copy</button>' +
      (canEmail ? '<a class="btn btn-primary fb-email" href="' + esc(feedbackMailto()) + '">' + icon('mail') + 'Email</a>' : '') + '</div>', function (bd) {
      bd._acts.copy = function () {
        var done = function () { closeSheet(bd); showToast('copy', 'Copied', 'Email address copied.'); };
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(FEEDBACK_TO).then(done, function () { if (fallbackCopy(FEEDBACK_TO)) done(); });
        else if (fallbackCopy(FEEDBACK_TO)) done();
      };
      // The link opens the mail app by itself; the sheet just steps out of the way.
      var mail = q(bd, '.fb-email');
      if (mail) mail.addEventListener('click', function () { setTimeout(function () { closeSheet(bd); }, 300); });
    });
  }

  // Like iPhone Settings: an icon, the name, the value in gray on the right, a chevron.
  function valueRow(act, title, valueHTML, ico) {
    return '<button class="settings-row" data-act="' + act + '">' + (ico ? '<span class="settings-ico">' + icon(ico) + '</span>' : '') +
      '<span class="row-main"><b>' + esc(title) + '</b></span><span class="row-value-end">' + valueHTML + '</span>' + icon('chev', 'row-chev') + '</button>';
  }
  function settingsRow(act, title, sub, ico) {
    return '<button class="settings-row" data-act="' + act + '">' + (ico ? '<span class="settings-ico">' + icon(ico) + '</span>' : '') +
      '<span class="row-main"><b>' + esc(title) + '</b><small>' + esc(sub) + '</small></span>' + icon('chev', 'row-chev') + '</button>';
  }

  // ================================================================
  // Sheets
  // ================================================================

  // iOS writes a date box's text in the iPhone's language ("7 Dec 2026"), whatever the page's
  // language is. In Spanish the box's own text is hidden and the date is written over it in
  // Spanish ("7 dic 2026"); tapping still opens the iPhone's date picker.
  function dateInLang(inp) {
    var box = document.createElement('span');
    box.className = 'date-box';
    inp.parentNode.insertBefore(box, inp);
    box.appendChild(inp);
    var txt = document.createElement('span');
    txt.className = 'date-text';
    txt.setAttribute('aria-hidden', 'true');
    txt.setAttribute('translate', 'no');
    box.appendChild(txt);
    function show() {
      var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(inp.value);
      txt.textContent = m ? new Date(+m[1], +m[2] - 1, +m[3]).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short', year: 'numeric' }) : '';
      box.classList.toggle('has-date', !!m);
    }
    inp.addEventListener('input', show);
    inp.addEventListener('change', show);
    show();
  }
  function openSheet(html, setup) {
    hideImpact();
    hideUndo();
    var bd = document.createElement('div');
    bd.className = 'sheet-backdrop';
    bd.innerHTML = '<div class="sheet" role="dialog" aria-modal="true"><div class="sheet-handle"></div>' + html + '</div>';
    bd._acts = {}; bd._segs = {}; bd._sws = {};
    sheetNav(bd.firstChild);
    formify(bd.firstChild);
    document.body.appendChild(bd);
    bd.addEventListener('click', function (e) { if (e.target === bd) closeSheet(bd); });
    // A swipe on the dim area above a sheet doesn't scroll the page behind it.
    bd.addEventListener('touchmove', function (e) { if (!e.target.closest('.sheet')) e.preventDefault(); }, { passive: false });
    void bd.offsetWidth;
    bd.classList.add('is-open');
    if (setup) setup(bd);
    if (I.getLang() !== 'en') bd.querySelectorAll('.field input[type="date"]:not(.is-chipped)').forEach(dateInLang);
    // Rows the sheet drew itself, and rows drawn later (a custom grading system), get the same look.
    formify(bd.firstChild);
    if (bd.firstChild.classList.contains('has-nav')) new MutationObserver(function () { formify(bd.firstChild); }).observe(bd.firstChild, { childList: true, subtree: true });
    if (!bd._acts.cancel) bd._acts.cancel = function () { closeSheet(bd); };
    return bd;
  }
  // A sheet you fill in looks like an iPhone form sheet: Cancel on the left, the title in the
  // middle, the main action on the right. Questions (Delete this? Cancel / Delete) keep their
  // two buttons at the bottom, like an iPhone action sheet.
  function sheetNav(sheet) {
    var h2 = sheet.querySelector(':scope > h2');
    var acts = sheet.querySelector(':scope > .sheet-actions');
    var main = acts && acts.querySelector('.btn-primary');
    if (!h2 || !main || !sheet.querySelector('input, select, textarea, .seg, .switch, .edit-rows')) return;
    var cancel = acts.querySelector('[data-act="cancel"]');
    if (!cancel && acts.querySelectorAll('.btn').length > 1) {
      cancel = document.createElement('button');
      cancel.setAttribute('data-act', 'cancel');
      cancel.textContent = 'Cancel';
    }
    // VoiceOver names the sheet by its title.
    h2.id = h2.id || 'sh-' + Math.random().toString(36).slice(2, 8);
    sheet.setAttribute('aria-labelledby', h2.id);
    var nav = document.createElement('div');
    nav.className = 'sheet-nav';
    if (cancel) {
      cancel.className = 'sheet-x';
      cancel.setAttribute('aria-label', 'Cancel');
      cancel.innerHTML = icon('close');
    }
    main.className = 'sheet-save';
    nav.appendChild(cancel || document.createElement('span'));
    nav.appendChild(h2);
    nav.appendChild(main);
    sheet.querySelector('.sheet-handle').replaceWith(nav);
    sheet.classList.add('has-nav');
    if (acts.querySelector('.btn')) acts.classList.add('sheet-extra'); else acts.remove();
  }
  function closeSheet(bd) {
    if (!bd || bd._closing) return;
    bd._closing = true;
    bd.classList.remove('is-open');
    setTimeout(function () { bd.remove(); }, 380);
  }
  // ---------- form sheets in iPhone list style ----------
  // Every labeled box becomes a row in a rounded card: a soft red icon, the name, the value on
  // the right. Menus become one-tap chips; a date becomes Today, Tomorrow, the next days and a
  // calendar chip. The real boxes stay where they are (only hidden when chips stand in for them),
  // so every sheet's own code reads and writes them as before, and a box being typed in is
  // never moved (moving it would drop the keyboard).
  var FIELD_ICON = { iScore: 'grade', iDate: 'cal', iWeight: 'pct', iCat: 'tag', rDate: 'cal', rCourse: 'book', rCat: 'tag', cProf: 'person', cTerm: 'terms',
    cCredits: 'star', cFinal: 'check', sExp: 'target', sLow: 'down', sHigh: 'up', tNum: 'terms', tYear: 'cal', tDates: 'cal', tLabel: 'edit', tPlanned: 'plus',
    abCount: 'clock', abLimit: 'alert', numIn: 'grade', anName: 'edit', anOwn: 'tag', anAlt: 'tag', anScore: 'grade', gsHi: 'up', gsLo: 'down', gsPass: 'check' };
  var SWITCH_ICON = { 'i-done': 'check', 'r-graded': 'grade', 'c-finished': 'check', 'c-rule-unc': 'alert', 'c-counts': 'overview', 'gs-credits': 'book' };
  var TITLE_FIELDS = { iName: 1, rText: 1, cName: 1 };
  var PCT_FIELDS = { iWeight: 1 };
  function formify(sheet) {
    if (!sheet.classList.contains('has-nav')) return;
    var active = document.activeElement;
    sheet.querySelectorAll('.field-pair, .field-trio').forEach(function (p) {
      if (p.contains(active)) return;
      while (p.firstChild) p.parentNode.insertBefore(p.firstChild, p);
      p.remove();
    });
    sheet.querySelectorAll('.field:not(.is-row):not(.is-plain):not(.ftitle)').forEach(function (f) {
      var label = f.querySelector(':scope > label[for]');
      var box = label && f.querySelector('[id="' + label.getAttribute('for') + '"]');
      if (!box || box.tagName === 'TEXTAREA') { f.classList.add('is-plain'); return; }
      var id = box.id, opt = label.querySelector('.opt');
      if (opt) {
        opt.remove();
        if (!box.getAttribute('placeholder') && box.tagName === 'INPUT' && box.type !== 'date') box.setAttribute('placeholder', 'Optional');
      }
      if (TITLE_FIELDS[id]) { titleField(sheet, f, label, box); return; }
      f.classList.add('is-row');
      label.classList.add('frow-label');
      label.insertAdjacentHTML('beforebegin', '<span class="frow-ico">' + icon(FIELD_ICON[id] || 'edit') + '</span>');
      if (PCT_FIELDS[id]) box.insertAdjacentHTML('afterend', '<span class="frow-suffix">%</span>');
      if (box.tagName === 'SELECT') selectChips(f, label, box);
      else if (box.type === 'date') dateChips(f, label, box);
    });
    sheet.querySelectorAll('.field-inline:not(.is-row)').forEach(function (f) {
      var sw = f.querySelector('[data-sw]');
      f.classList.add('is-row', 'frow-switch');
      f.insertAdjacentHTML('afterbegin', '<span class="frow-ico">' + icon(SWITCH_ICON[sw && sw.dataset.sw] || 'check') + '</span>');
      // VoiceOver reads the switch with its row's words ("It's graded, on").
      var words = f.querySelector(':scope > span:not(.frow-ico)');
      if (sw && words && !sw.hasAttribute('aria-label')) {
        var sub = words.querySelector('small');
        sw.setAttribute('aria-label', Array.prototype.filter.call(words.childNodes, function (n) { return n.nodeType === 3; }).map(function (n) { return n.nodeValue; }).join('').trim());
        if (sub) { sub.id = sub.id || 'swd-' + sw.dataset.sw; sw.setAttribute('aria-describedby', sub.id); }
      }
    });
    // Rows next to each other share one card.
    sheet.querySelectorAll('.is-row').forEach(function (r) {
      if (r.parentNode.classList.contains('fgroup') || r.contains(active)) return;
      var g = document.createElement('div');
      g.className = 'fgroup';
      r.parentNode.insertBefore(g, r);
      for (var n = r; n && n.classList && n.classList.contains('is-row') && !n.contains(active);) { var next = n.nextElementSibling; g.appendChild(n); n = next; }
    });
    // Weights in a list of categories get their "%".
    sheet.querySelectorAll('.edit-row [data-f="weight"]:not(.has-pct)').forEach(function (w) {
      w.classList.add('has-pct');
      if (w.getAttribute('placeholder') === '%') w.setAttribute('placeholder', '');
      w.parentNode.classList.add('has-pct');
      w.insertAdjacentHTML('afterend', '<span class="er-pct" aria-hidden="true">%</span>');
    });
    sheet.querySelectorAll('.danger-zone .text-btn-danger:not(.has-ico)').forEach(function (b) {
      b.classList.add('has-ico');
      b.insertAdjacentHTML('afterbegin', icon('trash'));
    });
  }
  // The main name, typed straight into a big title (like Reminders), with the course under it.
  function titleField(sheet, f, label, box) {
    f.classList.add('ftitle');
    box.classList.add('ftitle-in');
    box.setAttribute('aria-label', label.textContent.trim());
    label.classList.add('sr-only');
    var sub = f.getAttribute('data-sub'), from = f.getAttribute('data-sub-from');
    if (sub == null && !from) return;
    // A course name stays as typed; a term's name ("Semester 3") is the app's and gets translated.
    f.insertAdjacentHTML('beforeend', '<div class="ftitle-sub"><i aria-hidden="true"></i><span' + (f.hasAttribute('data-sub-user') ? ' translate="no"' : '') + '></span></div>');
    var line = f.querySelector('.ftitle-sub');
    function show() {
      var t = sub;
      if (from) { var sel = sheet.querySelector('#' + from); t = sel && sel.value ? sel.options[sel.selectedIndex].textContent : ''; }
      line.querySelector('span').textContent = f.hasAttribute('data-sub-user') ? t || '' : I.tr(t || '');
      line.classList.toggle('hidden', !t);
    }
    if (from) sheet.addEventListener('change', function (e) { if (e.target.id === from) show(); });
    show();
  }
  function chipLabel(f, label) {
    var span = document.createElement('span');
    span.className = label.className;
    span.id = 'lb-' + label.getAttribute('for');
    span.textContent = label.textContent;
    label.replaceWith(span);
    f.classList.add('frow-chips');
    var box = document.createElement('div');
    box.className = 'chips-scroll';
    box.setAttribute('role', 'radiogroup');
    box.setAttribute('aria-labelledby', span.id);
    f.appendChild(box);
    return box;
  }
  function markChips(box, v) {
    var on = null;
    box.querySelectorAll('.fchip[data-v]').forEach(function (b) {
      var is = b.dataset.v === v;
      b.classList.toggle('is-on', is);
      b.setAttribute('aria-checked', String(is));
      if (is) on = b;
    });
    return on;
  }
  // A menu as chips. The menu stays (hidden) and gets a change event, so the sheet's code is the same.
  function selectChips(f, label, sel) {
    var box = chipLabel(f, label);
    sel.classList.add('chip-src');
    sel.tabIndex = -1;
    sel.setAttribute('aria-hidden', 'true');
    var keep = sel.getAttribute('translate') === 'no';
    function draw() {
      box.innerHTML = Array.prototype.map.call(sel.options, function (o) {
        var none = o.value === '', m = o.textContent.match(/^(.*) \(([\d.]+%)\)$/);
        var t = none ? icon('none') + '<span translate="no">' + (I.getLang() === 'es' ? 'Ninguna' : 'None') + '</span>' : m ? '<span' + (keep ? ' translate="no"' : '') + '>' + esc(m[1]) + '</span><span class="sr-only">, </span><small>' + m[2] + '</small>'
          : '<span' + (keep || o.getAttribute('translate') === 'no' ? ' translate="no"' : '') + '>' + esc(o.textContent) + '</span>';
        return '<button type="button" class="fchip' + (none ? ' is-none' : '') + '" role="radio" data-v="' + esc(o.value) + '">' + t + '</button>';
      }).join('');
      markChips(box, sel.value);
    }
    box.addEventListener('click', function (e) {
      var b = e.target.closest('.fchip');
      if (!b || sel.value === b.dataset.v) return;
      sel.value = b.dataset.v;
      markChips(box, sel.value);
      chipIntoView(b);
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    });
    new MutationObserver(draw).observe(sel, { childList: true });
    draw();
    setTimeout(function () { var on = box.querySelector('.is-on'); if (on) chipIntoView(on, true); }, 30);
  }
  function chipIntoView(b, now) {
    var box = b.parentNode, l = b.offsetLeft - 16, r = b.offsetLeft + b.offsetWidth + 16 - box.clientWidth;
    var to = box.scrollLeft > l || r > l ? l : box.scrollLeft < r ? r : null;
    if (to !== null) box.scrollTo({ left: Math.max(0, to), behavior: now || reducedMotion() ? 'auto' : 'smooth' });
  }
  function dayKeyIn(n) {
    var d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + n);
    var p = function (x) { return (x < 10 ? '0' : '') + x; };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }
  // A date as chips: No date, Today, Tomorrow, the next days, and a calendar chip for any other day
  // (the real date box sits invisibly over it, so a tap opens the iPhone's own date picker).
  function dateChips(f, label, inp) {
    var box = chipLabel(f, label);
    var days = [{ v: '', t: icon('none') + '<span>No date</span>', none: true }];
    for (var i = 0; i < 7; i++) {
      var k = dayKeyIn(i);
      days.push({ v: k, t: '<span>' + esc(i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : relDay(k)) + '</span>' });
    }
    box.innerHTML = days.map(function (d) {
      return '<button type="button" class="fchip' + (d.none ? ' is-none' : '') + '" role="radio" data-v="' + d.v + '">' + d.t + '</button>';
    }).join('') + '<span class="fchip fchip-cal">' + icon('cal') + '<span class="fchip-cal-t" translate="no"></span></span>';
    var cal = box.querySelector('.fchip-cal');
    inp.classList.add('is-chipped');
    inp.setAttribute('aria-label', 'Choose a date');
    cal.appendChild(inp);
    function mark() {
      var on = markChips(box, inp.value);
      var other = !on && !!inp.value;
      cal.classList.toggle('is-on', other);
      cal.querySelector('.fchip-cal-t').textContent = other ? formatDate(inp.value) : '';
      if (on || other) chipIntoView(on || cal);
    }
    box.addEventListener('click', function (e) {
      var b = e.target.closest('.fchip[data-v]');
      if (!b) {
        if (e.target === inp && inp.showPicker) try { inp.showPicker(); } catch (x) { /* the tap opens it */ }
        return;
      }
      if (inp.value === b.dataset.v) return;
      inp.value = b.dataset.v;
      mark();
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      inp.dispatchEvent(new Event('change', { bubbles: true }));
    });
    inp.addEventListener('input', mark);
    inp.addEventListener('change', mark);
    mark();
    setTimeout(function () { var on = box.querySelector('.is-on'); if (on) chipIntoView(on, true); }, 30);
  }
  // Shows or hides a row with a short slide (a row appearing when a choice makes it matter).
  function slideRow(el, show) {
    if (!el || el.classList.contains('hidden') === !show) return;
    if (reducedMotion()) { el.classList.toggle('hidden', !show); return; }
    clearTimeout(el._slide);
    if (show) {
      el.classList.remove('hidden', 'is-leaving');
      el.classList.add('is-arriving');
      el._slide = setTimeout(function () { el.classList.remove('is-arriving'); }, 420);
    } else {
      el.style.height = el.offsetHeight + 'px';
      void el.offsetHeight;
      el.classList.add('is-leaving');
      el.style.height = '0px';
      el._slide = setTimeout(function () { el.classList.add('hidden'); el.classList.remove('is-leaving'); el.style.height = ''; }, 260);
    }
  }

  // A sheet that opens ready to type. In the iPhone app the box gets focus right away, so the
  // keyboard starts at once and the sheet rises with it in one motion (native/keyboard.js holds
  // the sheet until the keyboard moves). On the website it waits for the sheet to arrive.
  function focusOnOpen(el, after, webDelay) {
    if (window.Capacitor && Capacitor.isNativePlatform && Capacitor.isNativePlatform()) { el.focus({ preventScroll: true }); if (after) after(); }
    else setTimeout(function () { el.focus(); if (after) after(); }, webDelay || 350);
  }
  function q(bd, sel) { return bd.querySelector(sel); }
  function val(bd, sel) { var n = q(bd, sel); return n ? n.value : ''; }
  function setErr(bd, msg) { var n = q(bd, '.field-error[data-main]'); if (n) n.textContent = msg || ''; }

  // Redraws a list of rows without closing the keyboard: the box being typed in is focused
  // again in the same instant, or the first box of the new row at `add`. `gone` is the row
  // that was removed; typing in that one ends.
  function redrawRows(bd, draw, o) {
    var a = document.activeElement, typing = a && bd.contains(a) && a.matches('input, textarea');
    var row = typing && a.dataset.f && a.closest('[data-i]');
    var box = row && row.parentNode, i = row ? +row.dataset.i : -1, f = a && a.dataset.f, from = typing ? a.selectionStart : null, to = typing ? a.selectionEnd : null;
    draw();
    if (!typing) return;
    var next = null;
    if (o.add != null) next = bd.querySelector(o.rows + ' [data-i="' + o.add + '"] [data-f]');
    else if (box && box.matches(o.rows) && i !== o.gone) next = box.querySelector('[data-i="' + (i > o.gone ? i - 1 : i) + '"] [data-f="' + f + '"]');
    if (!next) return;
    next.focus({ preventScroll: true });
    if (o.add == null && from != null) try { next.setSelectionRange(from, to); } catch (e) { /* not a text box */ }
  }

  // "More options" row that reveals the rarely-changed fields of a form.
  function moreToggleHTML(act, noteId, open) {
    return '<button type="button" class="more-toggle' + (open ? ' is-open' : '') + '" data-act="' + act + '"><span>More options</span>' +
      (noteId ? '<small id="' + noteId + '"></small>' : '') + icon('chev', 'row-chev') + '</button>';
  }
  function toggleMore(btn, panel) {
    panel.classList.toggle('hidden');
    btn.classList.toggle('is-open', !panel.classList.contains('hidden'));
  }

  function confirmSheet(title, text, okLabel, onOk, danger) {
    openSheet('<h2>' + esc(title) + '</h2><p class="sheet-text">' + esc(text) + '</p><div class="sheet-actions"><button class="btn" data-act="cancel">Cancel</button><button class="btn ' + (danger === false ? 'btn-primary' : 'btn-danger') + '" data-act="ok">' + esc(okLabel) + '</button></div>', function (bd) {
      bd._acts.cancel = function () { closeSheet(bd); };
      bd._acts.ok = function () { closeSheet(bd); onOk(); };
    });
  }

  // A single number, e.g. passing grade or total courses.
  // o.kind: 'grade' (a grade in the grading system's own numbers, letters too) or 'points'
  // (average units: a GPA, or a grade). Mexico 0-10 reads and shows them as plain numbers.
  function numberSheet(o) {
    var kind = o.kind && !SY().isMx ? o.kind : null;
    var shown = !isNum(o.value) ? '' : kind === 'grade' ? sc(o.value, 4) : kind === 'points' ? ptsTxt(o.value, 4) : G.fmtNum(o.value, 4);
    openSheet('<h2>' + esc(o.title) + '</h2>' + (o.text ? '<p class="sheet-text">' + esc(o.text) + '</p>' : '') +
      '<div class="field"><label for="numIn">' + esc(o.label || o.title) + '</label><input type="text" inputmode="' + (kind === 'grade' && SY().letters ? 'text' : 'decimal') + '" autocorrect="off" autocapitalize="characters" spellcheck="false" id="numIn" value="' + esc(shown) + '" placeholder="' + esc(o.placeholder || '') + '"></div>' +
      '<div class="field-error" data-main></div><div class="sheet-actions">' + (o.allowEmpty && isNum(o.value) ? '<button class="btn" data-act="clear">' + esc(o.clearLabel || 'Clear') + '</button>' : '<button class="btn" data-act="cancel">Cancel</button>') +
      '<button class="btn btn-primary" data-act="save">Save</button></div>', function (bd) {
      bd._acts.cancel = function () { closeSheet(bd); };
      bd._acts.clear = function () { closeSheet(bd); o.onSave(null); };
      bd._acts.save = function () {
        var v = num(val(bd, '#numIn'));
        if (kind && val(bd, '#numIn').trim()) {
          var p = kind === 'grade' ? G.parseScore(val(bd, '#numIn')) : null;
          v = kind === 'grade' ? (p ? p.score : NaN) : ptsFromText(val(bd, '#numIn'));
          if (!isNum(v)) { setErr(bd, kind === 'points' && SY().gpa ? 'Enter a GPA from 0 to ' + G.fmtNum(SY().maxPoints, 2) + '.' : 'Enter a grade from ' + scaleText() + '.'); return; }
          closeSheet(bd);
          o.onSave(v);
          return;
        }
        if (v === null) {
          if (o.allowEmpty) { closeSheet(bd); o.onSave(null); return; }
          setErr(bd, 'Enter a number.'); return;
        }
        if (isNaN(v) || v < o.min || v > o.max) { setErr(bd, 'Enter a number from ' + o.min + ' to ' + o.max + '.'); return; }
        if (o.integer && Math.round(v) !== v) { setErr(bd, 'Enter a whole number.'); return; }
        closeSheet(bd);
        o.onSave(v);
      };
    });
  }

  // ---------- term ----------

  function termSheet(term) {
    var isNew = !term;
    var t = term || { kind: 'semester', number: nextSemesterNumber(), year: upcomingTerm().year, label: '', dates: '', planned: null };
    var html = '<h2>' + (isNew ? 'New term' : 'Edit term') + '</h2>' +
      '<div class="field">' + segHTML('term-kind', [{ val: 'semester', label: 'Semester' }, { val: 'summer', label: 'Summer' }], t.kind) + '</div>' +
      '<div class="field-pair"><div class="field" id="numField"><label for="tNum">Semester</label><select id="tNum">' +
      [1, 2, 3, 4, 5, 6, 7, 8].map(function (n) { return '<option value="' + n + '"' + (t.number === n ? ' selected' : '') + '>' + n + '</option>'; }).join('') + '</select></div>' +
      '<div class="field"><label for="tYear">Year <span class="opt">optional</span></label><input type="text" inputmode="numeric" id="tYear" value="' + (t.year || '') + '"></div></div>' +
      '<div class="field"><label for="tDates">Dates <span class="opt">optional</span></label><input type="text" id="tDates" maxlength="40" placeholder="' + esc(datesExample(t.kind, t.year)) + '" value="' + esc(t.dates) + '"></div>' +
      '<div class="field"><label for="tLabel">Name <span class="opt">optional</span></label><input type="text" id="tLabel" maxlength="40" placeholder="' + esc(termLabel({ kind: t.kind, number: t.number, year: t.year })) + '" value="' + esc(t.label) + '"></div>' +
      '<div class="field"><label for="tPlanned">Planned courses <span class="opt">optional</span></label><input type="text" inputmode="numeric" id="tPlanned" placeholder="Optional" value="' + (t.planned || '') + '">' +
      '<p class="field-hint">For terms you haven’t started: how many courses you expect. They count at ' + sc(assumed()) + ' in projections until you add them.</p></div>' +
      '<div class="field-error" data-main></div>' +
      (isNew ? '' : '<div class="btn-row" style="margin-top:0"><button class="btn btn-sm" data-act="earlier">Move earlier</button><button class="btn btn-sm" data-act="later">Move later</button></div>') +
      '<div class="sheet-actions"><button class="btn" data-act="cancel">Cancel</button><button class="btn btn-primary" data-act="save">' + (isNew ? 'Add term' : 'Save') + '</button></div>' +
      (isNew ? '' : '<div class="danger-zone"><button class="text-btn text-btn-danger" data-act="delete">Delete term</button></div>');
    openSheet(html, function (bd) {
      var kind = t.kind;
      function syncKind() { q(bd, '#numField').classList.toggle('hidden', kind === 'summer'); refreshPlaceholder(); }
      function refreshPlaceholder() {
        q(bd, '#tLabel').placeholder = termLabel({ kind: kind, number: +val(bd, '#tNum'), year: num(val(bd, '#tYear')) || null });
        q(bd, '#tDates').placeholder = datesExample(kind, num(val(bd, '#tYear')));
      }
      bd._segs['term-kind'] = function (v) { kind = v; syncKind(); };
      q(bd, '#tNum').addEventListener('change', refreshPlaceholder);
      q(bd, '#tYear').addEventListener('input', refreshPlaceholder);
      syncKind();
      bd._acts.cancel = function () { closeSheet(bd); };
      bd._acts.earlier = function () { moveTerm(term, -1); };
      bd._acts.later = function () { moveTerm(term, 1); };
      bd._acts['delete'] = function () {
        var n = coursesOf(term.id).length;
        confirmSheet('Delete ' + termLabel(term) + '?', n ? 'Its ' + plural(n, 'course') + ' and all their grades go too. There’s no undo.' : 'There’s no undo.', 'Delete', function () {
          data.courses = data.courses.filter(function (c) { return c.termId !== term.id; });
          data.terms = data.terms.filter(function (x) { return x.id !== term.id; });
          closeSheet(bd);
          commit(termLabel(term) + ' deleted');
        });
      };
      bd._acts.save = function () {
        var year = num(val(bd, '#tYear'));
        var planned = num(val(bd, '#tPlanned'));
        if (year !== null && (isNaN(year) || year < 1990 || year > 2100)) { setErr(bd, 'Enter a year like 2026, or leave it empty.'); return; }
        if (planned !== null && (isNaN(planned) || planned < 0 || planned > 20 || Math.round(planned) !== planned)) { setErr(bd, 'Planned courses should be a whole number from 0 to 20.'); return; }
        var target = term || { id: S.uid('t'), order: nextOrder() };
        target.kind = kind;
        target.number = kind === 'semester' ? +val(bd, '#tNum') : null;
        target.year = year;
        target.dates = val(bd, '#tDates').trim();
        target.label = val(bd, '#tLabel').trim();
        target.planned = planned || null;
        if (isNew) data.terms.push(target);
        closeSheet(bd);
        commit();
        if (isNew) push('term', target.id);
      };
    });
  }
  // The term someone is most likely adding today: the spring term (Jan–May) from November to
  // April, the fall term (Aug–Dec) from May to October. From November it's next year's spring.
  function upcomingTerm(now) {
    now = now || new Date();
    var m = now.getMonth(), y = now.getFullYear();
    if (m >= 10) return { spring: true, year: y + 1 };
    return { spring: m <= 3, year: y };
  }
  // Example for the Dates box: months that fit the term, with the year typed in the Year box.
  function datesExample(kind, year) {
    var up = upcomingTerm();
    var y = isNum(year) && year >= 1990 && year <= 2100 ? year : up.year;
    if (kind === 'summer') return 'Jun–Jul ' + y;
    return (up.spring ? 'Jan–May ' : 'Aug–Dec ') + y;
  }
  function nextOrder() { return data.terms.reduce(function (m, t) { return Math.max(m, t.order + 1); }, 0); }
  function nextSemesterNumber() {
    var max = 0;
    data.terms.forEach(function (t) { if (t.kind === 'semester' && t.number > max) max = t.number; });
    return Math.min(8, max + 1);
  }
  function moveTerm(term, dir) {
    var list = sortedTerms();
    var i = list.indexOf(term), j = i + dir;
    if (j < 0 || j >= list.length) { if (dir < 0) showToast('terms', 'Already first', 'Already the first term.'); else showToast('terms', 'Already last', 'Already the last term.'); return; }
    var o = list[i].order; list[i].order = list[j].order; list[j].order = o;
    if (list[i].order === list[j].order) list[i].order += dir;
    commit();
    showToast(dir < 0 ? 'up' : 'down', 'Moved', 'Moved ' + (dir < 0 ? 'earlier' : 'later') + '.');
  }

  // ---------- course ----------

  function courseSheet(course, termId, opts) {
    opts = opts || {};
    var isNew = !course;
    var terms = sortedTerms();
    var c = course || { name: '', professor: '', termId: termId || (terms.length ? terms[terms.length - 1].id : null), mode: 'weighted', counts: true, done: false, posted: null,
      rounding: { threshold: data.settings.defaultThreshold, unconfirmed: false }, single: { expected: null, low: null, high: null } };
    var mode = c.mode, threshold = c.rounding.threshold;
    var s = c.single || {};
    // Logging a past term: if every course already in it is finished, assume this one is too.
    var termCourses = isNew && c.termId ? coursesOf(c.termId) : [];
    var finished = isNew && (opts.finished != null ? opts.finished : termCourses.length > 0 && termCourses.every(isFinal));
    var html = '<h2>' + (isNew ? 'New course' : 'Edit course') + '</h2>' +
      '<div class="field"' + (terms.length > 1 || !isNew ? ' data-sub-from="cTerm"' : (terms.length ? ' data-sub="' + esc(termLabel(terms[0])) + '"' : '')) + '><label for="cName">Course name</label><input type="text" id="cName" maxlength="60" autocomplete="off" placeholder="Statistics" value="' + esc(c.name) + '"></div>' +
      '<div class="field"><label for="cProf">Professor <span class="opt">optional</span></label><input type="text" id="cProf" maxlength="60" autocomplete="off" value="' + esc(c.professor) + '"></div>' +
      (terms.length > 1 || !isNew ? '<div class="field"><label for="cTerm">Term</label><select id="cTerm">' + terms.map(function (t) { return '<option value="' + t.id + '"' + (t.id === c.termId ? ' selected' : '') + '>' + esc(termLabel(t)) + '</option>'; }).join('') + '</select></div>' : '') +
      (SY().credits ? '<div class="field"><label for="cCredits">Credits <span class="opt">optional</span></label><input type="text" inputmode="decimal" id="cCredits" autocomplete="off" placeholder="' + G.fmtNum(SY().defCredits, 2) + '" value="' + (isNum(c.credits) ? G.fmtNum(c.credits, 2) : '') + '"><p class="field-hint">Empty counts as ' + G.fmtNum(SY().defCredits, 2) + '. Your ' + avgWord() + ' weighs each course by its credits.</p></div>' : '') +
      (isNew ? '<div class="field-inline"><span>Already finished<small style="display:block;color:var(--ink-soft);font-size:.8rem">You have the final grade</small></span>' + switchHTML('c-finished', finished) + '</div>' +
        '<div class="field" id="finishedFields"><label for="cFinal">Final grade</label><input type="text" inputmode="' + (SY().letters ? 'text' : 'decimal') + '" autocorrect="off" autocapitalize="characters" spellcheck="false" id="cFinal" autocomplete="off" placeholder="' + (SY().isMx ? '10, or 9.47 if it has decimals' : esc(postedExamples())) + '">' +
        '<p class="field-hint" id="finalHint">As the school posted it. Counts toward your official ' + avgWord() + '.</p></div>' : '') +
      '<div id="planFields"><div class="field"><span class="field-label">How it’s graded</span>' + segHTML('c-mode', [{ val: 'weighted', label: 'Weighted' }, { val: 'single', label: 'Single grade' }], mode) + '</div>' +
      '<div id="weightedFields">' + (isNew ?
        '<div class="field"><span class="field-label">Categories and weights</span>' + weightsHTML('newWts') + '</div>'
        : '<p class="field-hint" style="margin:-0.4rem 0 1rem">Edit categories from the course screen.</p>') + '</div>' +
      '<div id="singleFields"><p class="field-hint" style="margin:-0.4rem 0 0.8rem">No grades until the end. Enter what you expect; it counts as an estimate.</p>' +
      '<div class="field-trio"><div class="field"><label for="sExp">Expected</label><input type="text" inputmode="' + gradeMode() + '" autocorrect="off" autocapitalize="characters" spellcheck="false" id="sExp" value="' + singleVal(s.expected) + '" placeholder="' + (SY().isMx ? '9' : G.fmtNum(SY().toD(9), SY().stepDec)) + '"></div>' +
      '<div class="field"><label for="sLow">Low <span class="opt">opt.</span></label><input type="text" inputmode="' + gradeMode() + '" autocorrect="off" autocapitalize="characters" spellcheck="false" id="sLow" value="' + singleVal(s.low) + '"></div>' +
      '<div class="field"><label for="sHigh">High <span class="opt">opt.</span></label><input type="text" inputmode="' + gradeMode() + '" autocorrect="off" autocapitalize="characters" spellcheck="false" id="sHigh" value="' + singleVal(s.high) + '"></div></div></div></div>' +
      (isNew ? moreToggleHTML('c-more', 'cMoreNote') : '') +
      '<div id="cMore"' + (isNew ? ' class="hidden"' : '') + '>' +
      '<div class="field"><span class="field-label">Rounding rule</span>' + segHTML('c-rule', ruleSeg(false), threshold) +
      '<p class="field-hint" id="ruleHint"></p></div>' +
      '<div class="field-inline"><span>Rule unconfirmed</span>' + switchHTML('c-rule-unc', c.rounding.unconfirmed) + '</div>' +
      '<div class="field-inline"><span>' + (SY().gpa ? 'Counts toward GPA' : 'Counts toward average') + '</span>' + switchHTML('c-counts', c.counts) + '</div></div>' +
      '<div class="field-error" data-main></div>' +
      '<div class="sheet-actions"><button class="btn" data-act="cancel" id="cCancel">Cancel</button>' + (isNew ? '<button class="btn" data-act="save-another" id="cAnother">Add another</button>' : '') +
      '<button class="btn btn-primary" data-act="save">' + (isNew ? 'Add course' : 'Save') + '</button></div>';
    openSheet(html, function (bd) {
      function finalHint() {
        var node = q(bd, '#finalHint');
        if (!node) return;
        if (!SY().isMx) {
          var p = G.parseScore(val(bd, '#cFinal')), f = p ? G.roundFinal(p.score, threshold) : null;
          node.textContent = !p ? 'As the school posted it. Counts toward your official ' + avgWord() + '.'
            : !G.onStep(p.score) ? rawTxt(p.score, threshold) + ' rounds to ' + finTxt(f) + ' in your official ' + avgWord() + '.'
              : SY().letters ? 'Counts as ' + aFin(f) + ' in your official ' + avgWord() + '.'
                : 'As the school posted it. Counts toward your official average.';
          return;
        }
        var v = num(val(bd, '#cFinal'));
        node.textContent = v !== null && !isNaN(v) && v >= 0 && v <= 10 && Math.round(v) !== v
          ? (threshold === 0 ? 'Counts as ' + finTxt(G.roundFinal(v, 0)) + ' in your official average.'
            : rawTxt(v, threshold) + ' rounds to ' + finTxt(G.roundFinal(v, threshold)) + ' in your official average.')
          : 'As the school posted it. Counts toward your official average.';
      }
      function sync() {
        q(bd, '#planFields').classList.toggle('hidden', finished);
        q(bd, '#weightedFields').classList.toggle('hidden', mode !== 'weighted');
        q(bd, '#singleFields').classList.toggle('hidden', mode !== 'single');
        if (q(bd, '#finishedFields')) q(bd, '#finishedFields').classList.toggle('hidden', !finished);
        if (q(bd, '#cAnother')) q(bd, '#cAnother').classList.toggle('hidden', !finished);
        q(bd, '#ruleHint').textContent = ruleExample(threshold, true);
        if (q(bd, '#cMoreNote')) q(bd, '#cMoreNote').textContent = ruleText(threshold);
        finalHint();
      }
      bd._acts['c-more'] = function (btn) { toggleMore(btn, q(bd, '#cMore')); };
      bd._segs['c-rule'] = function (v) { threshold = +v; sync(); };
      bd._segs['c-mode'] = function (v) { mode = v; sync(); };
      bd._sws['c-finished'] = function (on) { finished = on; sync(); if (on) q(bd, '#cFinal').focus(); };
      if (q(bd, '#cFinal')) q(bd, '#cFinal').addEventListener('input', finalHint);

      var catEd = isNew ? weightsEditor(bd, q(bd, '#newWts'), [], { onChange: function () { setErr(bd, ''); } }) : null;
      sync();
      if (isNew) focusOnOpen(q(bd, '#cName'));
      bd._acts.cancel = function () { closeSheet(bd); };
      bd._acts['save-another'] = function () { save(true); };
      bd._acts.save = function () { save(false); };
      function save(another) {
        var name = val(bd, '#cName').trim();
        if (!name) { setErr(bd, 'Give the course a name.'); return; }
        var termPick = q(bd, '#cTerm') ? val(bd, '#cTerm') : c.termId;
        if (!termPick) { setErr(bd, 'Add a term first.'); return; }
        if (finished) {
          var cr = readCredits(bd);
          if (cr === false) return;
          var fin = num(val(bd, '#cFinal'));
          if (!SY().isMx) { var pf = G.parseScore(val(bd, '#cFinal')); fin = pf ? pf.score : null; if (fin === null) { setErr(bd, 'Enter the final grade, from ' + scaleText() + '.'); return; } }
          if (fin === null || isNaN(fin) || fin < 0 || fin > 10) { setErr(bd, 'Enter the final grade, from 0 to 10.'); return; }
          var done = {
            id: S.uid('c'), termId: termPick, name: name, professor: val(bd, '#cProf').trim(),
            rounding: { threshold: threshold, unconfirmed: q(bd, '[data-sw="c-rule-unc"]').checked },
            mode: 'single', counts: q(bd, '[data-sw="c-counts"]').checked, done: true, posted: fin,
            categories: [], altGrading: null, note: null, expectedPending: null,
            single: { expected: null, low: null, high: null }, adjustments: [], createdAt: Date.now()
          };
          if (isNum(cr)) done.credits = cr;
          data.courses.push(done);
          closeSheet(bd);
          commit([name, (SY().isMx ? Math.round(fin) === fin : G.onStep(fin)) ? null : rawTxt(fin, threshold)]);
          if (another) setTimeout(function () { courseSheet(null, termPick, { finished: true }); }, 250);
          return;
        }
        var credits = readCredits(bd);
        if (credits === false) return;
        var exp = singleRead(val(bd, '#sExp')), low = singleRead(val(bd, '#sLow')), high = singleRead(val(bd, '#sHigh'));
        var bad = [exp, low, high].some(function (v) { return v !== null && (isNaN(v) || v < 0 || v > 10); });
        if (mode === 'single' && bad) { setErr(bd, SY().isMx ? 'Grades go from 0 to 10.' : 'Grades go from ' + scaleText() + '.'); return; }
        if (mode === 'single' && low !== null && high !== null && low > high) { setErr(bd, 'Low should be below high.'); return; }
        var cats = [];
        if (isNew && mode === 'weighted') {
          var parsed = catEd.read();
          if (parsed.error) { setErr(bd, parsed.error); return; }
          cats = parsed.cats;
        }
        var target = course || {
          id: S.uid('c'), categories: [], adjustments: [], altGrading: null, note: null, expectedPending: null, done: false, posted: null, createdAt: Date.now(),
          rounding: {}, single: {}
        };
        target.name = name;
        target.professor = val(bd, '#cProf').trim();
        target.termId = q(bd, '#cTerm') ? val(bd, '#cTerm') : c.termId;
        target.rounding = { threshold: threshold, unconfirmed: q(bd, '[data-sw="c-rule-unc"]').checked };
        target.mode = mode;
        target.counts = q(bd, '[data-sw="c-counts"]').checked;
        if (SY().credits) { if (isNum(credits)) target.credits = credits; else delete target.credits; }
        target.single = { expected: mode === 'single' ? exp : (target.single && target.single.expected), low: mode === 'single' ? low : (target.single && target.single.low), high: mode === 'single' ? high : (target.single && target.single.high) };
        if (isNew) {
          target.categories = cats.map(function (g) { return { id: S.uid('g'), name: g.name, weight: g.weight, items: [] }; });
          data.courses.push(target);
        }
        if (!target.termId) { setErr(bd, 'Add a term first.'); return; }
        closeSheet(bd);
        commit();
        if (isNew) {
          var top = ui.stack.length ? ui.stack[ui.stack.length - 1] : null;
          if (!(top && top.type === 'course' && top.id === target.id)) push('course', target.id);
        }
      }
    });
  }

  // An item's grade as shown in lists: "17/20", "8.9", "89%".
  function itemGradeTxt(x) {
    if (isNum(x.points) && isNum(x.max)) return G.fmtNum(x.points, 4) + '/' + G.fmtNum(x.max, 4);
    return SY().isMx ? G.fmtNum(x.score, 4) : sc(x.score, 4) + G.unitOf();
  }
  function gradeMode() { return SY().letters ? 'text' : 'decimal'; }
  // A single-grade course's grades, shown and typed in the system's own numbers.
  function singleVal(x) { return !isNum(x) ? '' : SY().isMx ? String(x) : sc(x, 4); }
  function singleRead(text) {
    if (SY().isMx) return num(text);
    if (!String(text || '').trim()) return null;
    var p = G.parseScore(text);
    return p ? p.score : NaN;
  }
  // The credits box: a number, null when empty, or false after showing an error.
  function readCredits(bd) {
    var box = q(bd, '#cCredits');
    if (!box) return null;
    var v = num(box.value);
    if (v === null) return null;
    if (isNaN(v) || v <= 0 || v > 99) { setErr(bd, 'Credits go from 0 to 99. Or leave it empty.'); return false; }
    return v;
  }

  // ---------- categories and weights ----------

  // Common categories as chips: a tap adds one as a row and the chip turns red with a check;
  // another tap takes the row away. "Other" adds a row you name yourself. Every row has a clear
  // % box; while one box is left empty it shows what's left in gray, and a tap fills it in.
  // A big total sits underneath. Names stay exactly as typed; a chip is "on" when a row has its
  // name in either language, so existing courses show their own categories as chips too.
  var CAT_CHIPS = [
    { en: 'Exams', es: 'Exámenes' }, { en: 'Tasks', es: 'Actividades' }, { en: 'Homework', es: 'Tareas' },
    { en: 'Participation', es: 'Participación' }, { en: 'Projects', es: 'Proyectos' },
    { en: 'Final project', es: 'Proyecto final' }, { en: 'Final exam', es: 'Examen final' }];
  function catKey(s) { return String(s == null ? '' : s).trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' '); }
  function chipOf(name) {
    var k = catKey(name);
    return k ? CAT_CHIPS.filter(function (ch) { return catKey(ch.en) === k || catKey(ch.es) === k; })[0] || null : null;
  }
  function chipName(ch) { return I.getLang() === 'es' ? ch.es : ch.en; }
  function weightsHTML(id) {
    return '<div class="wts" id="' + id + '">' +
      '<p class="wchips-cap" aria-hidden="true">Tap to add</p><div class="wchips" role="group" aria-label="Tap to add">' + CAT_CHIPS.map(function (ch, i) {
        return '<button type="button" class="wchip" data-act="wchip" data-k="' + i + '" aria-pressed="false">' + icon('plus', 'wchip-ico') + '<span translate="no">' + esc(chipName(ch)) + '</span></button>';
      }).join('') +
      '<button type="button" class="wchip wchip-other" data-act="wchip-other">' + icon('edit', 'wchip-ico') + '<span>Other</span></button></div>' +
      '<div class="edit-rows wrows"></div>' +
      '<div class="wtotal hidden"><div class="wtotal-top"><span class="wtotal-num"><b></b>%</span><span class="wtotal-pill"></span></div>' +
      '<div class="wbar" aria-hidden="true"><i></i></div></div></div>';
  }
  // rows: [{ id, name, weight (text as typed), items }]. o.onChange runs after every change.
  function weightsEditor(bd, root, rows, o) {
    o = o || {};
    var list = q(root, '.wrows'), total = q(root, '.wtotal');
    function rowHTML(r) {
      return '<div class="edit-row wrow">' +
        '<input class="input" data-f="name" value="' + esc(r.name) + '" placeholder="Name" maxlength="40" autocomplete="off" autocapitalize="sentences" enterkeyhint="next" aria-label="Category name">' +
        '<label class="wbox"><input class="input has-pct" data-f="weight" value="' + esc(r.weight) + '" inputmode="decimal" autocomplete="off" enterkeyhint="next"><span class="wbox-pct" aria-hidden="true">%</span></label>' +
        '<button type="button" class="mini-btn" data-act="wrow-remove" aria-label="Remove category">' + icon('close') + '</button></div>';
    }
    function nodeOf(r) { return list.children[rows.indexOf(r)]; }
    function rowOf(el) { var n = el.closest('.wrow'); return n ? rows[+n.dataset.i] : null; }
    function renumber() { Array.prototype.forEach.call(list.children, function (n, i) { n.dataset.i = i; }); }
    function add(r, fresh) {
      rows.push(r);
      var d = document.createElement('div');
      d.innerHTML = rowHTML(r);
      var n = d.firstChild;
      if (fresh) n.classList.add('is-new');
      list.appendChild(n);
      renumber();
      update();
      return n;
    }
    function drop(r) {
      var n = nodeOf(r), a = document.activeElement;
      // Typing in the row that goes: carry on in the box above (or below), so the keyboard stays.
      var keep = a && n.contains(a) ? (n.previousElementSibling || n.nextElementSibling) : null;
      if (keep) (keep.querySelector('[data-f="' + a.dataset.f + '"]') || keep.querySelector('[data-f]')).focus({ preventScroll: true });
      rows.splice(rows.indexOf(r), 1);
      n.remove();
      renumber();
      update();
    }
    function askDrop(r) {
      if (r.items) confirmSheet('Remove ' + (r.name.trim() || 'this category') + '?', 'Its ' + plural(r.items, 'item') + ' will be deleted when you save.', 'Remove', function () { drop(r); });
      else drop(r);
    }
    function left(except) {
      return 100 - rows.reduce(function (s, r) { var v = num(r.weight); return s + (r !== except && isNum(v) ? v : 0); }, 0);
    }
    function suggested() {
      var empty = rows.filter(function (r) { return !String(r.weight).trim(); });
      if (rows.length < 2 || empty.length !== 1) return null;
      var l = +left(empty[0]).toFixed(2);
      return l > 0 && l <= 100 ? { row: empty[0], text: G.fmtNum(l) } : null;
    }
    function update() {
      var sug = suggested();
      rows.forEach(function (r, i) {
        var n = list.children[i], w = n.querySelector('[data-f="weight"]'), nm = r.name.trim();
        var ph = sug && sug.row === r ? sug.text : '';
        if (w.placeholder !== ph) w.placeholder = ph;
        w.setAttribute('aria-label', nm ? 'Weight of ' + nm : 'Weight');
        n.querySelector('[data-act="wrow-remove"]').setAttribute('aria-label', nm ? 'Remove ' + nm : 'Remove category');
      });
      root.querySelectorAll('.wchip[data-k]').forEach(function (b) {
        var ch = CAT_CHIPS[+b.dataset.k], on = rows.some(function (r) { return chipOf(r.name) === ch; });
        if (b.classList.contains('is-on') === on) return;
        b.classList.toggle('is-on', on);
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
        b.querySelector('use').setAttribute('href', on ? '#sym-check' : '#sym-plus');
      });
      var tot = rows.reduce(function (s, r) { var v = num(r.weight); return s + (isNum(v) ? v : 0); }, 0);
      total.classList.toggle('hidden', !rows.length);
      var off = tot - 100, ok = Math.abs(off) < 0.01;
      q(total, 'b').textContent = G.fmtNum(tot);
      q(total, '.wbar i').style.width = Math.max(0, Math.min(100, tot)) + '%';
      total.classList.toggle('is-ok', ok);
      total.classList.toggle('is-over', off >= 0.01);
      var pill = q(total, '.wtotal-pill');
      pill.innerHTML = ok ? icon('check') : esc(off < 0 ? G.fmtNum(-off) + '% left' : 'over 100%');
      if (ok) { pill.setAttribute('role', 'img'); pill.setAttribute('aria-label', 'Adds up to 100%'); }
      else { pill.removeAttribute('role'); pill.removeAttribute('aria-label'); }
      if (o.onChange) o.onChange();
    }
    rows.splice(0).forEach(function (r) { add(r, false); });
    // A chip tap doesn't take the keyboard away from the box being typed in.
    q(root, '.wchips').addEventListener('mousedown', function (e) { e.preventDefault(); });
    // Adding goes straight to the new row's % box, so the number pad comes up with it in view.
    // Taking one away is a "done" moment: the keyboard goes down, and nothing jumps.
    bd._acts.wchip = function (b) {
      var ch = CAT_CHIPS[+b.dataset.k];
      var mine = rows.filter(function (r) { return chipOf(r.name) === ch; });
      if (mine.length) {
        var a = document.activeElement;
        if (a && bd.contains(a) && a.blur && a.matches('input, textarea')) a.blur();
        askDrop(mine[mine.length - 1]);
        return;
      }
      add({ id: null, name: chipName(ch), weight: '', items: 0 }, true).querySelector('[data-f="weight"]').focus();
    };
    bd._acts['wchip-other'] = function () {
      var n = add({ id: null, name: '', weight: '', items: 0 }, true);
      n.querySelector('[data-f="name"]').focus();
    };
    bd._acts['wrow-remove'] = function (b) { var r = rowOf(b); if (r) askDrop(r); };
    list.addEventListener('input', function (e) {
      var r = rowOf(e.target), f = e.target.dataset.f, was = e.target._fresh;
      if (!r || !f) return;
      if (was != null) {
        e.target._fresh = null;
        var v = e.target.value;
        if (v.length > was.length && v.indexOf(was) === 0) e.target.value = v.slice(was.length);
        else if (v.length < was.length && was.indexOf(v) === 0) e.target.value = '';
      }
      r[f] = e.target.value;
      update();
    });
    // A tap on the box with the gray suggestion fills it in, selected, so typing replaces it.
    // Only a tap: a box that gets the cursor some other way keeps the suggestion in gray. On
    // iPhone the touch itself does it (a tap on a box that already has the cursor would open
    // the Paste menu instead of a click).
    // The first key after a fill replaces the number (iPhone doesn't keep a selection made by
    // code, so this doesn't count on it); a delete clears it. Another tap in the box ends that.
    function fillIn(w) {
      if (w.dataset.f !== 'weight') return false;
      if (w.value || !w.placeholder) { w._fresh = null; return false; }
      if (document.activeElement !== w) w.focus();
      w.value = rowOf(w).weight = w._fresh = w.placeholder;
      update();
      try { w.setSelectionRange(0, w.value.length); } catch (x) { /* not a text box */ }
      return true;
    }
    list.addEventListener('focusout', function (e) { e.target._fresh = null; });
    var touchAt = null;   // where the finger went down: a drag that scrolls the sheet isn't a tap
    list.addEventListener('touchstart', function (e) { var t = e.touches[0]; touchAt = e.touches.length === 1 ? { x: t.clientX, y: t.clientY } : null; }, { passive: true });
    list.addEventListener('touchend', function (e) {
      var t = e.changedTouches[0], at = touchAt;
      touchAt = null;
      if (!at || !e.cancelable || Math.abs(t.clientX - at.x) > 10 || Math.abs(t.clientY - at.y) > 10) return;
      if (fillIn(e.target)) e.preventDefault();
    }, { passive: false });
    list.addEventListener('click', function (e) { fillIn(e.target); });
    // Return: name -> its weight -> the next row's weight; after the last one, done.
    list.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter') return;
      var n = e.target.closest('.wrow'); if (!n) return;
      e.preventDefault();
      if (e.target.dataset.f === 'name') { n.querySelector('[data-f="weight"]').focus(); return; }
      var next = n.nextElementSibling;
      if (next) next.querySelector(next.querySelector('[data-f="name"]').value.trim() ? '[data-f="weight"]' : '[data-f="name"]').focus();
      else e.target.blur();
    });
    return {
      count: function () { return rows.length; },
      // { cats: [{ id, name, weight }] } or { error }. Rows left completely empty are skipped.
      read: function () {
        var out = [], seen = {};
        for (var i = 0; i < rows.length; i++) {
          var nm = rows[i].name.trim(), w = num(rows[i].weight);
          if (!nm && w === null) continue;
          if (!nm) return { error: 'Every category needs a name.' };
          if (w === null) return { error: 'Give ' + nm + ' a weight.' };
          if (isNaN(w) || w < 0 || w > 100) return { error: 'Give ' + nm + ' a weight from 0 to 100.' };
          // Two rows with one name: not allowed, unless both were already saved that way.
          var twin = seen[catKey(nm)], kept = function (x) { return x.id && x.name === x.orig; };
          if (twin && !(kept(twin) && kept(rows[i]))) return { error: 'Two categories are called ' + nm + '.' };
          seen[catKey(nm)] = rows[i];
          out.push({ id: rows[i].id, name: nm, weight: w });
        }
        return { cats: out };
      }
    };
  }

  function categoriesSheet(c) {
    var rows = c.categories.map(function (g) { return { id: g.id, name: g.name, orig: g.name, weight: isNum(g.weight) ? String(g.weight) : '', items: g.items.length }; });
    var html = '<h2>Categories and weights</h2>' + weightsHTML('catWts') +
      '<div class="field-error" data-main></div>' +
      '<div class="sheet-actions"><button class="btn" data-act="cancel">Cancel</button><button class="btn btn-primary" data-act="save">Save</button></div>';
    openSheet(html, function (bd) {
      var ed = weightsEditor(bd, q(bd, '#catWts'), rows, { onChange: function () { setErr(bd, ''); } });
      bd._acts.cancel = function () { closeSheet(bd); };
      bd._acts.save = function () {
        var parsed = ed.read();
        if (parsed.error) { setErr(bd, parsed.error); return; }
        c.categories = parsed.cats.map(function (r) {
          var existing = r.id ? findCategory(c, r.id) : null;
          var g = existing || { id: S.uid('g'), items: [] };
          if (!existing || existing.name.trim() !== r.name) g.name = r.name;   // an untouched name stays exactly as it was
          g.weight = r.weight;
          return g;
        });
        closeSheet(bd);
        commit('Weights');
      };
    });
  }

  // ---------- note ----------

  function noteHTML(c) {
    if (!c.note) return '<button class="note-add" data-act="edit-note">' + icon('note') + 'Add note</button>';
    var when = new Date(c.note.at).toLocaleDateString(dateLocale(), { month: 'short', day: 'numeric' });
    return '<button class="note-card" data-act="edit-note">' + icon('note', 'note-icon') +
      '<span class="note-body"><span class="note-text" translate="no">' + esc(c.note.text) + '</span><small>Edited ' + esc(when) + '</small></span></button>';
  }

  function noteSheet(c) {
    var html = '<h2>Note</h2>' +
      '<textarea id="noteText" class="input note-input" rows="6" maxlength="4000" placeholder="Anything to remember about this class"></textarea>' +
      '<div class="sheet-actions">' + (c.note ? '<button class="btn btn-danger" data-act="delete">Delete</button>' : '<button class="btn" data-act="cancel">Cancel</button>') +
      '<button class="btn btn-primary" data-act="save">Save</button></div>';
    openSheet(html, function (bd) {
      var box = q(bd, '#noteText');
      box.value = c.note ? c.note.text : '';
      focusOnOpen(box, function () { if (c.note) box.setSelectionRange(box.value.length, box.value.length); }, 60);
      bd._acts.cancel = function () { closeSheet(bd); };
      bd._acts.save = function () {
        var text = box.value.replace(/\s+$/, '');
        var was = c.note;
        c.note = text.trim() ? { text: text, at: was && was.text === text ? was.at : Date.now() } : null;
        closeSheet(bd);
        commit();
      };
      bd._acts.delete = function () {
        var was = c.note;
        c.note = null;
        closeSheet(bd);
        commit();
        showUndo('Note deleted', function () { c.note = was; commit(); });
      };
    });
  }

  // ---------- another possible grading ----------
  // A second full setup for a course whose grading isn't confirmed: its own categories and
  // which one each item goes in. Shown next to the real one on the Forecast tab; your
  // averages always use the real one.

  function altSheet(c) {
    var had = G.hasAltGrading(c);
    var cats = (had ? c.altGrading.categories : c.categories).map(function (g) { return { id: g.id, name: g.name, weight: g.weight }; });
    var place = had ? JSON.parse(JSON.stringify(c.altGrading.place || {})) : {};
    var items = [];
    c.categories.forEach(function (g) { g.items.forEach(function (it) { items.push({ item: it, own: g }); }); });
    var html = '<h2>Not sure of the weights?</h2>' +
      '<p class="sheet-text">Set up another way the teacher might grade it. It’s only compared on the Forecast tab; your averages keep using the current weights.</p>' +
      '<div class="sheet-section">Categories</div>' +
      '<div id="altRows" class="edit-rows"></div>' +
      '<button class="add-row" data-act="alt-add" style="border-top:none;padding-left:0"><svg><use href="#sym-plus"/></svg>Add a category</button>' +
      '<div class="sum-line" id="altSum"></div>' +
      '<div class="sheet-section">Where each item goes</div>' +
      '<p class="field-hint alt-hint">Uses the grades you already have in this class.</p>' +
      '<div id="altItems"></div>' +
      '<button class="add-row" data-act="alt-new" style="padding-left:0"><svg><use href="#sym-plus"/></svg>Add an item</button>' +
      '<div id="altNew" class="alt-new hidden">' +
        '<div class="field"><label for="anName">Name</label><input type="text" id="anName" maxlength="60" autocomplete="off" placeholder="Final project"></div>' +
        '<div class="field"><label for="anScore">Grade <span class="opt">optional</span></label><input type="text" id="anScore" inputmode="' + gradeMode() + '" autocorrect="off" autocapitalize="characters" spellcheck="false" autocomplete="off" placeholder="' + esc(gradePH()) + '"><p class="field-hint">Leave empty if it’s not graded yet.</p></div>' +
        (c.categories.length > 1 ? '<div class="field"><label for="anOwn">In this class</label><select id="anOwn" translate="no">' + c.categories.map(function (g) { return '<option value="' + esc(g.id) + '">' + esc(g.name) + '</option>'; }).join('') + '</select></div>' : '') +
        '<div class="field"><label for="anAlt">In option B</label><select id="anAlt" translate="no"></select></div>' +
        '<div class="field-error" id="anErr"></div>' +
        '<div class="alt-new-actions"><button class="btn" data-act="alt-new-cancel">Cancel</button><button class="btn btn-primary" data-act="alt-new-add">Add</button></div>' +
      '</div>' +
      '<div class="field-error" data-main></div>' +
      '<div class="sheet-actions">' + (had ? '<button class="btn btn-danger" data-act="remove">Remove</button>' : '<button class="btn" data-act="cancel">Cancel</button>') +
      '<button class="btn btn-primary" data-act="save">Save</button></div>';
    openSheet(html, function (bd) {
      function pickOf(it) {
        return G.altPlace({ altGrading: { categories: cats, place: place } }, it.item, it.own);
      }
      function optionsHTML(sel) {
        return cats.map(function (g) { return '<option value="' + esc(g.id) + '"' + (g.id === sel ? ' selected' : '') + '>' + esc(g.name.trim() || 'New category') + '</option>'; }).join('');
      }
      function drawRows() {
        q(bd, '#altRows').innerHTML = '<div class="edit-row"><span class="edit-row-head">Name</span><span class="edit-row-head">Weight %</span><span></span></div>' + cats.map(function (g, i) {
          return '<div class="edit-row" data-i="' + i + '"><input class="input" data-f="name" value="' + esc(g.name) + '" placeholder="Category" maxlength="40">' +
            '<input class="input" data-f="weight" inputmode="decimal" value="' + (isNum(g.weight) ? g.weight : '') + '" placeholder="%">' +
            '<button class="mini-btn" data-act="alt-remove" data-i="' + i + '" aria-label="Remove ' + esc(g.name || 'category') + '"' + (cats.length < 2 ? ' disabled' : '') + '><svg><use href="#sym-close"/></svg></button></div>';
        }).join('');
        sumLine();
      }
      function drawItems() {
        q(bd, '#altItems').innerHTML = items.length ? items.map(function (it, i) {
          var x = it.item;
          var gradeTxt = it.fresh && x.status !== 'graded' ? 'New' : x.status !== 'graded' ? 'Pending' : itemGradeTxt(x);
          var pend = x.status !== 'graded' && !it.fresh;
          return '<div class="alt-item"><span class="alt-item-name"><span class="row-title">' + esc(x.name) + '</span><small><b class="alt-grade' + (pend ? ' is-pending' : '') + '">' + esc(gradeTxt) + '</b><span>' + (it.fresh ? 'Goes in ' : 'Now in ') + esc(it.own.name) + '</span></small></span>' +
            '<select class="input alt-pick" data-n="' + i + '" translate="no" aria-label="Category for ' + esc(it.item.name) + '">' + optionsHTML(pickOf(it)) + '</select></div>';
        }).join('') : '<p class="field-hint">No items yet. Items you add later go in the category with the same name.</p>';
        var an = q(bd, '#anAlt');
        if (an && an.options.length) { var v = an.value; an.innerHTML = optionsHTML(v); }
      }
      function sumLine() {
        var tot = cats.reduce(function (s, g) { return s + (isNum(g.weight) ? g.weight : 0); }, 0);
        var off = Math.abs(tot - 100) > 0.01;
        q(bd, '#altSum').textContent = 'Total ' + G.fmtNum(tot) + '%' + (off ? ' (should be 100%)' : '');
        q(bd, '#altSum').classList.toggle('is-off', off);
      }
      q(bd, '#altRows').addEventListener('input', function (e) {
        var row = e.target.closest('.edit-row'); if (!row || !e.target.dataset.f) return;
        var g = cats[+row.dataset.i];
        if (e.target.dataset.f === 'name') {
          g.name = e.target.value;
          bd.querySelectorAll('.alt-pick option[value="' + cssEsc(g.id) + '"], #anAlt option[value="' + cssEsc(g.id) + '"]').forEach(function (o) { o.textContent = g.name.trim() || 'New category'; });
        } else { var v = num(e.target.value); g.weight = v === null || isNaN(v) ? null : v; sumLine(); }
      });
      q(bd, '#altItems').addEventListener('change', function (e) {
        var sel = e.target.closest('.alt-pick'); if (!sel) return;
        place[items[+sel.dataset.n].item.id] = sel.value;
      });
      bd._acts['alt-add'] = function () {
        cats.push({ id: S.uid('g'), name: '', weight: null });
        drawRows(); drawItems();
        var ins = bd.querySelectorAll('#altRows [data-f="name"]'); if (ins.length) ins[ins.length - 1].focus();
      };
      bd._acts['alt-remove'] = function (el) {
        if (cats.length < 2) return;
        var i = +el.dataset.i, gone = cats.splice(i, 1)[0];
        Object.keys(place).forEach(function (k) { if (place[k] === gone.id) delete place[k]; });
        redrawRows(bd, function () { drawRows(); drawItems(); }, { rows: '#altRows', gone: i });
      };
      function newFormClose() {
        q(bd, '#altNew').classList.add('hidden');
        q(bd, '[data-act="alt-new"]').classList.remove('hidden');
        q(bd, '#anErr').textContent = '';
      }
      bd._acts['alt-new'] = function (btn) {
        q(bd, '#anName').value = ''; q(bd, '#anScore').value = '';
        q(bd, '#anAlt').innerHTML = optionsHTML(cats.length ? cats[cats.length - 1].id : null);
        btn.classList.add('hidden');
        q(bd, '#altNew').classList.remove('hidden');
        setTimeout(function () { q(bd, '#anName').focus(); }, 50);
      };
      bd._acts['alt-new-cancel'] = newFormClose;
      bd._acts['alt-new-add'] = function () {
        var name = val(bd, '#anName').trim();
        if (!name) { q(bd, '#anErr').textContent = 'Give the item a name.'; return; }
        var txt = val(bd, '#anScore').trim(), parsed = null;
        if (txt) { parsed = G.parseScore(txt); if (!parsed) { q(bd, '#anErr').textContent = SY().isMx ? 'Enter a grade from 0 to 10, or points like 17/20. Or leave it empty.' : gradeBad() + ' Or leave it empty.'; return; } }
        var own = q(bd, '#anOwn') ? findCategory(c, val(bd, '#anOwn')) : c.categories[0];
        var it = { id: S.uid('i'), name: name, status: parsed ? 'graded' : 'pending', done: false,
          score: parsed ? parsed.score : null, points: parsed && isNum(parsed.max) ? parsed.points : null, max: parsed && isNum(parsed.max) ? parsed.max : null,
          date: null, weight: null, adjustments: [] };
        items.push({ item: it, own: own, fresh: true });
        place[it.id] = val(bd, '#anAlt');
        newFormClose();
        drawItems();
      };
      bd._acts.cancel = function () { closeSheet(bd); };
      bd._acts.remove = function () {
        var was = c.altGrading;
        c.altGrading = null;
        closeSheet(bd);
        commit();
        showUndo('Other grading removed', function () { c.altGrading = was; commit(); });
      };
      bd._acts.save = function () {
        for (var i = 0; i < cats.length; i++) {
          if (!cats[i].name.trim()) { setErr(bd, 'Every category needs a name.'); return; }
          if (!isNum(cats[i].weight) || cats[i].weight < 0 || cats[i].weight > 100) { setErr(bd, 'Give ' + cats[i].name.trim() + ' a weight from 0 to 100.'); return; }
        }
        var ids = cats.map(function (g) { return g.id; });
        var keep = {};
        // Only real choices are kept: an item left where it would go anyway follows its category.
        items.forEach(function (it) {
          var p = place[it.item.id];
          if (ids.indexOf(p) < 0) return;
          var dflt = G.altPlace({ altGrading: { categories: cats, place: {} } }, it.item, it.own);
          if (p !== dflt) keep[it.item.id] = p;
        });
        // Items added here go into the class itself, in the category picked under "In this class".
        items.forEach(function (it) { if (it.fresh) it.own.items.push(it.item); });
        c.altGrading = { categories: cats.map(function (g) { return { id: g.id, name: g.name.trim(), weight: g.weight }; }), place: keep };
        closeSheet(bd);
        commit();
      };
      drawRows(); drawItems();
    });
  }

  // ---------- quick reminder (from Coming up) ----------
  // A general reminder, one tied to a course, or (course + "It's graded") a pending item
  // saved straight into that course, the same as adding it inside the course.

  function reminderSheet(remId) {
    var rem = remId ? reminders().filter(function (r) { return r.id === remId; })[0] : null;
    if (remId && !rem) return;
    var isNew = !rem;
    var terms = sortedTerms();
    var order = {}; terms.forEach(function (t, i) { order[t.id] = i; });
    var courses = data.courses.filter(function (c) { return !isFinal(c); }).sort(function (a, b) {
      return (order[b.termId] || 0) - (order[a.termId] || 0) || a.name.localeCompare(b.name);
    });
    var curId = rem && rem.courseId && courseById(rem.courseId) ? rem.courseId : '';
    if (curId && courses.indexOf(courseById(curId)) < 0) courses.push(courseById(curId));
    // "It's graded" only matters with a course: it slides in when one is picked (on, for a new
    // reminder) and slides away, switched off, when the course goes back to None.
    var graded = false;
    var html = '<h2>' + (isNew ? 'Quick reminder' : 'Edit reminder') + '</h2>' +
      '<div class="field" data-sub-user data-sub-from="rCourse"><label for="rText">What</label><input type="text" id="rText" maxlength="200" autocomplete="off" placeholder="Turn in essay" value="' + esc(rem ? rem.text : '') + '" translate="no"></div>' +
      '<div class="field"><label for="rDate">When</label><input type="date" id="rDate" value="' + (rem && rem.date || '') + '"></div>' +
      '<div class="field"><label for="rCourse">Course</label><select id="rCourse">' +
        '<option value="">No course</option>' +
        courses.map(function (c) { return '<option value="' + esc(c.id) + '"' + (c.id === curId ? ' selected' : '') + ' translate="no">' + esc(c.name) + '</option>'; }).join('') +
      '</select></div>' +
      '<div class="field-inline" id="rGradedField"><span>It’s graded<small class="field-sub">Saved as a pending task in the course</small></span>' + switchHTML('r-graded', graded) + '</div>' +
      '<div class="field" id="rCatField"><label for="rCat">Category</label><select id="rCat" translate="no"></select></div>' +
      '<p class="field-hint" id="rDateHint">Without a date it’s saved in the course but doesn’t show in Coming up.</p>' +
      '<div class="field-error" data-main></div>' +
      '<div class="sheet-actions"><button class="btn" data-act="cancel">Cancel</button>' +
      '<button class="btn btn-primary" data-act="save">' + (isNew ? 'Add' : 'Save') + '</button></div>' +
      (isNew ? '' : '<div class="danger-zone"><button class="text-btn text-btn-danger" data-act="delete">Delete reminder</button></div>');
    openSheet(html, function (bd) {
      function course() { var id = val(bd, '#rCourse'); return id ? courseById(id) : null; }
      function canGrade(c) { return c && c.mode === 'weighted' && c.categories.length > 0; }
      var prevC = course(), sw = q(bd, '[data-sw="r-graded"]');
      function sync(first) {
        var c = course(), g = canGrade(c);
        if (!c && graded) graded = false;
        if (c && !prevC && isNew) graded = true;
        prevC = c;
        sw.checked = graded;
        if (first) q(bd, '#rGradedField').classList.toggle('hidden', !g); else slideRow(q(bd, '#rGradedField'), g);
        var cats = g ? c.categories : [];
        var showCat = g && graded && cats.length > 1;
        if (first) q(bd, '#rCatField').classList.toggle('hidden', !showCat); else slideRow(q(bd, '#rCatField'), showCat);
        var sel = q(bd, '#rCat');
        if (sel.dataset.course !== (c ? c.id : '')) {
          sel.dataset.course = c ? c.id : '';
          sel.innerHTML = cats.map(function (k) { return '<option value="' + esc(k.id) + '">' + esc(k.name) + ' (' + G.fmtNum(k.weight) + '%)</option>'; }).join('');
        }
        q(bd, '#rDateHint').classList.toggle('hidden', !(g && graded && !val(bd, '#rDate')));
      }
      q(bd, '#rCourse').addEventListener('change', function () { sync(); });
      q(bd, '#rDate').addEventListener('input', function () { sync(); });
      q(bd, '#rDate').addEventListener('change', function () { sync(); });
      bd._sws['r-graded'] = function (on) { graded = on; sync(); };
      sync(true);
      if (isNew) focusOnOpen(q(bd, '#rText'));
      bd._acts.cancel = function () { closeSheet(bd); };
      bd._acts.save = function () {
        var text = val(bd, '#rText').trim();
        if (!text) { setErr(bd, 'Write what you want to remember.'); return; }
        var date = val(bd, '#rDate') || null;
        var c = course();
        if (canGrade(c) && graded) {
          var cat = findCategory(c, val(bd, '#rCat')) || c.categories[0];
          cat.items.push({ id: S.uid('i'), name: text, status: 'pending', done: false, score: null, points: null, max: null, date: date, weight: null, adjustments: [] });
          if (rem) data.reminders = reminders().filter(function (r) { return r !== rem; });
          closeSheet(bd);
          commit([text, 'pending']);
          return;
        }
        if (rem) { rem.text = text; rem.date = date; rem.courseId = c ? c.id : null; }
        else reminders().push({ id: S.uid('r'), text: text, date: date, courseId: c ? c.id : null, createdAt: Date.now() });
        closeSheet(bd);
        refreshUserText();
        commit();
      };
      bd._acts['delete'] = function () {
        var list = reminders(), at = list.indexOf(rem);
        list.splice(at, 1);
        closeSheet(bd);
        commit();
        showUndo('Reminder deleted', function () { reminders().splice(at, 0, rem); commit(); });
      };
    });
  }

  // ---------- item ----------

  function adjEditorHTML(list) {
    return '<div id="adjRows" class="edit-rows"></div><button class="add-row" data-act="add-adj" style="border-top:none;padding-left:0"><svg><use href="#sym-plus"/></svg>Add bonus or adjustment</button>';
  }
  function wireAdjEditor(bd, list) {
    function draw() {
      q(bd, '#adjRows').innerHTML = list.length ? '<div class="adj-row"><span class="edit-row-head">What</span><span class="edit-row-head">Points</span><span class="edit-row-head">Applied</span><span></span></div>' + list.map(function (a, i) {
        return '<div class="adj-row" data-i="' + i + '"><input class="input" data-f="label" value="' + esc(a.label) + '" placeholder="+1 point owed" maxlength="40">' +
          '<input class="input" data-f="points" inputmode="decimal" value="' + (isNum(a.points) ? (SY().isMx ? a.points : adjTxt(a.points)) : '') + '" placeholder="' + (SY().isMx ? '1' : adjTxt(adjDefault())) + '">' +
          switchHTML('adj-confirm', a.confirmed, ' data-i="' + i + '"') +
          '<button class="mini-btn" data-act="remove-adj" data-i="' + i + '" aria-label="Remove"><svg><use href="#sym-close"/></svg></button></div>';
      }).join('') + '<p class="field-hint">Pending points don’t count until you switch them on.</p>' : '';
    }
    q(bd, '#adjRows').addEventListener('input', function (e) {
      var row = e.target.closest('.adj-row'); if (!row || !e.target.dataset.f) return;
      var a = list[+row.dataset.i];
      if (e.target.dataset.f === 'label') a.label = e.target.value;
      else { var v = num(e.target.value.replace(/^\+/, '')); a.points = v === null || isNaN(v) ? null : SY().isMx ? v : G.deltaFromScale(v); }
    });
    bd._sws['adj-confirm'] = function (on, input) { list[+input.dataset.i].confirmed = on; };
    bd._acts['add-adj'] = function () { list.push({ id: S.uid('a'), label: '', points: adjDefault(), confirmed: false }); redrawRows(bd, draw, { rows: '#adjRows', add: list.length - 1 }); };
    bd._acts['remove-adj'] = function (el) { var i = +el.dataset.i; list.splice(i, 1); redrawRows(bd, draw, { rows: '#adjRows', gone: i }); };
    draw();
  }
  // A new bonus starts at 1 point of the system's own scale (0.3 on a short one like Germany's).
  function adjDefault() { var s = SY(); return s.isMx ? 1 : G.deltaFromScale(s.span >= 10 ? 1 : 0.3); }
  function cleanAdj(list) {
    return list.filter(function (a) { return isNum(a.points) && a.points !== 0; }).map(function (a) { return { id: a.id || S.uid('a'), label: (a.label || '').trim(), points: a.points, confirmed: !!a.confirmed }; });
  }

  function itemSheet(c, itemId, catId) {
    var found = itemId ? findItem(c, itemId) : null;
    var isNew = !found;
    var it = found ? found.item : { name: '', status: 'graded', score: null, points: null, max: null, date: null, weight: null, adjustments: [] };
    var cat = found ? found.cat : (findCategory(c, catId) || c.categories[0]);
    if (!cat) return;
    var status = it.status;
    var adj = it.adjustments.map(function (a) { return { id: a.id, label: a.label, points: a.points, confirmed: a.confirmed }; });
    var scoreText = isNum(it.points) && isNum(it.max) ? G.fmtNum(it.points, 4) + '/' + G.fmtNum(it.max, 4) : (isNum(it.score) ? (SY().isMx ? G.fmtNum(it.score, 4) : sc(it.score, 4)) : '');
    var share = shareHint(c, cat, isNew);
    var moreOpen = isNum(it.weight) || it.adjustments.length > 0;
    var html = '<h2>' + (isNew ? 'New item' : 'Edit item') + '</h2>' +
      '<div class="field" data-sub-user data-sub="' + esc(c.name) + '"><label for="iName">Name</label><input type="text" id="iName" class="is-suggested" maxlength="60" autocomplete="off" placeholder="' + esc(suggestName(cat)) + '" value="' + esc(it.name) + '"></div>' +
      (c.categories.length > 1 ? '<div class="field"><label for="iCat">Category</label><select id="iCat">' + c.categories.map(function (g) { return '<option value="' + g.id + '"' + (g.id === cat.id ? ' selected' : '') + '>' + esc(g.name) + ' (' + G.fmtNum(g.weight) + '%)</option>'; }).join('') + '</select></div>' : '') +
      '<div class="field">' + segHTML('i-status', [{ val: 'graded', label: icon('check') + '<span>Graded</span>' }, { val: 'pending', label: icon('clock') + '<span>Pending</span>' }], status) + '</div>' +
      '<div class="field-inline" id="doneField"><span>Done, waiting for grade<small style="display:block;color:var(--ink-soft);font-size:.8rem">Checked off in Coming up</small></span>' + switchHTML('i-done', !!it.done) + '</div>' +
      '<div class="field" id="scoreField"><label for="iScore">Grade</label><input type="text" id="iScore" inputmode="' + gradeMode() + '" autocorrect="off" autocapitalize="characters" spellcheck="false" autocomplete="off" placeholder="' + esc(gradePH()) + '" value="' + esc(scoreText) + '"><p class="field-hint" id="scoreHint">' + esc(gradeHint()) + '</p></div>' +
      '<div class="field"><label for="iDate">Date <span class="opt">optional</span></label><input type="date" id="iDate" value="' + (it.date || '') + '"></div>' +
      moreToggleHTML('i-more', '', moreOpen) +
      '<div id="iMore"' + (moreOpen ? '' : ' class="hidden"') + '>' +
      '<div class="field"><label for="iWeight">Weight</label><input type="text" id="iWeight" inputmode="decimal" placeholder="' + esc(share) + '" value="' + (isNum(it.weight) ? it.weight : '') + '">' +
      '<p class="field-hint">Leave empty to split the category equally. A custom weight is a % of the whole course, like 30 for an exam worth 30%.</p></div>' +
      '<div class="sheet-section">Bonus points and adjustments</div>' + adjEditorHTML(adj) + '</div>' +
      '<div class="field-error" data-main></div>' +
      '<div class="sheet-actions">' + (isNew ? '<button class="btn" data-act="save-another">Add another</button>' : '<button class="btn" data-act="cancel">Cancel</button>') +
      '<button class="btn btn-primary" data-act="save">' + (isNew ? 'Add' : 'Save') + '</button></div>' +
      (isNew ? '' : '<div class="danger-zone"><button class="text-btn text-btn-danger" data-act="delete">Delete item</button></div>');
    openSheet(html, function (bd) {
      function sync() {
        q(bd, '#scoreField').classList.toggle('hidden', status !== 'graded');
        q(bd, '#doneField').classList.toggle('hidden', status !== 'pending');
      }
      function preview() {
        var p = G.parseScore(val(bd, '#iScore'));
        var hint = q(bd, '#scoreHint');
        if (p && isNum(p.max)) hint.textContent = SY().isMx ? 'That’s ' + G.fmtNum(p.score, 4) + ' out of 10.' : thatIs(p);
        else if (p && p.letter) hint.textContent = thatIs(p);
        else hint.textContent = gradeHint();
      }
      bd._acts['i-more'] = function (btn) { toggleMore(btn, q(bd, '#iMore')); };
      bd._segs['i-status'] = function (v) { status = v; sync(); };
      q(bd, '#iScore').addEventListener('input', preview);
      q(bd, '#iDate').addEventListener('input', sync);
      q(bd, '#iDate').addEventListener('change', sync);
      // A new item's suggested name follows the category it goes in.
      if (isNew && q(bd, '#iCat')) q(bd, '#iCat').addEventListener('change', function () {
        var g = findCategory(c, val(bd, '#iCat'));
        if (g) q(bd, '#iName').placeholder = suggestName(g);
      });
      sync(); preview();
      wireAdjEditor(bd, adj);
      if (isNew) focusOnOpen(q(bd, '#iName'));
      function save(another) {
        var name = val(bd, '#iName').trim() || q(bd, '#iName').placeholder;
        var parsed = null;
        if (status === 'graded') {
          parsed = G.parseScore(val(bd, '#iScore'));
          if (!parsed) { setErr(bd, SY().isMx ? 'Enter a grade from 0 to 10, or points like 17/20. Or mark it pending.' : gradeBad() + ' Or mark it pending.'); return; }
        }
        var w = num(val(bd, '#iWeight'));
        if (w !== null && (isNaN(w) || w <= 0 || w > 100)) { setErr(bd, 'Weight is a % of the course, from 0 to 100. Or leave it empty.'); return; }
        var target = found ? found.item : { id: S.uid('i') };
        target.name = name;
        target.status = status;
        target.score = parsed ? parsed.score : (status === 'pending' ? null : target.score);
        target.points = parsed && isNum(parsed.max) ? parsed.points : null;
        target.max = parsed && isNum(parsed.max) ? parsed.max : null;
        target.date = val(bd, '#iDate') || null;
        target.done = status === 'pending' && q(bd, '[data-sw="i-done"]').checked;
        target.weight = w;
        target.adjustments = cleanAdj(adj);
        var newCat = q(bd, '#iCat') ? findCategory(c, val(bd, '#iCat')) : cat;
        if (found && newCat !== found.cat) found.cat.items = found.cat.items.filter(function (x) { return x !== target; });
        if (!found || newCat !== found.cat) newCat.items.push(target);
        closeSheet(bd);
        commit([name, status === 'pending' ? 'pending' : itemGradeTxt(target)], status === 'graded' ? 'grade' : null);
        if (another) setTimeout(function () { itemSheet(c, null, newCat.id); }, 200);
      }
      bd._acts.save = function () { save(false); };
      bd._acts['save-another'] = function () { save(true); };
      bd._acts.cancel = function () { closeSheet(bd); };
      bd._acts['delete'] = function () {
        confirmSheet('Delete ' + it.name + '?', 'There’s no undo.', 'Delete', function () {
          found.cat.items = found.cat.items.filter(function (x) { return x !== it; });
          closeSheet(bd);
          commit(it.name + ' removed');
        });
      };
    });
  }
  function shareHint(c, cat, adding) {
    var plain = cat.items.filter(function (x) { return !isNum(x.weight); }).length + (adding ? 1 : 0);
    var custom = cat.items.reduce(function (s, x) { return s + (isNum(x.weight) ? x.weight : 0); }, 0);
    var each = plain ? Math.max(0, cat.weight - custom) / plain : 0;
    return 'Equal (' + G.fmtNum(each, 2) + ')';
  }
  function suggestName(cat) {
    var base = I.singular(cat.name.split(/[+\/]/)[0]) || 'Item';
    var n = cat.items.length + 1, has = function (x) { return cat.items.some(function (it) { return it.name.trim().toLowerCase() === x.toLowerCase(); }); };
    while (has(base + ' ' + n)) n++;
    return base + ' ' + n;
  }

  // ---------- end of term: enter the official finals in one place ----------

  function finalsNotes(c, r) {
    var notes = [];
    if (c.mode === 'weighted' && r.pendingSlots.length) notes.push(plural(r.pendingSlots.length, 'item') + ' pending');
    var owed = G.hasPendingAdjustments(c.adjustments) || (c.categories || []).some(function (g) { return g.items.some(function (it) { return G.hasPendingAdjustments(it.adjustments); }); });
    if (owed) notes.push('owed points');
    if (r.estimate) notes.push('estimate');
    if (!c.counts) notes.push('not counted');
    return notes;
  }

  function finalsSheet(t) {
    var cs = coursesOf(t.id);
    var open = cs.filter(function (c) { return !isFinal(c); });
    var already = cs.filter(isFinal);
    var rows = open.map(function (c) {
      var r = result(c), th = thr(c);
      var exp = expText(r.expected, th);
      var notes = finalsNotes(c, r);
      return '<div class="fg-row" data-id="' + c.id + '"><div class="fg-main"><span class="row-title">' + esc(c.name) + '</span>' +
        '<span class="row-sub">Expected ' + exp + notes.map(function (n) { return chip(n); }).join('') + '</span></div>' +
        '<div class="fg-end"><input class="fg-in" type="text" inputmode="' + gradeMode() + '" autocorrect="off" autocapitalize="characters" spellcheck="false" autocomplete="off" enterkeyhint="next" placeholder="' + (isNum(r.expectedFinal) ? finTxt(r.expectedFinal) : '') + '" aria-label="Official final for ' + esc(c.name) + '"><span class="fg-fin" aria-live="polite"></span></div></div>';
    }).join('');
    var done = already.length ? '<div class="sheet-section">Already final</div><div class="fg-done">' + already.map(function (c) {
      return '<div class="fg-row is-final"><span class="row-title">' + esc(c.name) + '</span>' + gradeHTML(c, result(c), 'is-final fg-final') + '</div>';
    }).join('') + '</div>' : '';
    openSheet('<h2>Final grades</h2><p class="sheet-text">' + esc(termLabel(t)) + '. Type each final as the school posts it, and leave the rest blank for later.</p>' +
      '<div class="fg-list">' + rows + '</div>' + done +
      '<div class="field-error" data-main></div>' +
      '<div class="sheet-actions"><button class="btn" data-act="cancel">Cancel</button><button class="btn btn-primary" data-act="save">Save finals</button></div>', function (bd) {
      var inputs = Array.prototype.slice.call(bd.querySelectorAll('.fg-in'));
      function read(inp) {
        var text = inp.value.trim().replace(',', '.');
        if (!text) return { empty: true };
        if (!SY().isMx) { var p = G.parseScore(text); return p ? { v: p.score } : { bad: true }; }
        var v = Number(text);
        return isFinite(v) && v >= 0 && v <= 10 ? { v: v } : { bad: true };
      }
      inputs.forEach(function (inp, i) {
        var row = inp.closest('.fg-row'), c = courseById(row.dataset.id);
        inp.addEventListener('input', function () {
          var x = read(inp);
          row.classList.toggle('is-bad', !!x.bad);
          row.classList.toggle('is-set', isNum(x.v));
          // A grade with decimals shows what it rounds to under this course's rule: 9.6 → 10.
          row.querySelector('.fg-fin').textContent = !SY().isMx ? (isNum(x.v) && (SY().letters || (!G.onStep(x.v) && thr(c) !== 0)) ? '→ ' + finTxt(G.roundFinal(x.v, thr(c))) : '')
            : isNum(x.v) && Math.round(x.v) !== x.v && thr(c) !== 0 ? '→ ' + G.roundFinal(x.v, thr(c)) : '';
          setErr(bd, '');
        });
        inp.addEventListener('keydown', function (e) {
          if (e.key !== 'Enter') return;
          e.preventDefault();
          if (inputs[i + 1]) inputs[i + 1].focus(); else inp.blur();
        });
      });
      bd._acts.cancel = function () { closeSheet(bd); };
      bd._acts.save = function () {
        var picks = [], bad = false;
        inputs.forEach(function (inp) {
          var x = read(inp);
          if (x.bad) bad = true;
          else if (isNum(x.v)) picks.push({ c: courseById(inp.closest('.fg-row').dataset.id), v: x.v });
        });
        if (bad) { setErr(bd, SY().isMx ? 'Finals go from 0 to 10.' : 'Finals go from ' + scaleText() + '.'); return; }
        if (!picks.length) { setErr(bd, 'Type at least one final grade, or tap Cancel.'); return; }
        var before = G.summarize(data), snap = lastSnap;
        picks.forEach(function (p) { p.c.posted = p.v; p.c.done = true; });
        persist();
        closeSheet(bd);
        renderAll();
        var good = isGoodNews('finals', snap, lastSnap);
        setTimeout(function () { finalsSummary(t, before, picks.length, good); }, 260);
      };
    });
  }

  // What the new finals did: the term, your cumulative, and each goal.
  // good: the finals were good news; it's told once you close this summary, not while it's open.
  function finalsSummary(t, before, saved, good) {
    var after = G.summarize(data);
    var cs = coursesOf(t.id);
    var left = cs.filter(function (c) { return !isFinal(c); }).length;
    var tavg = G.termAverage(data, t.id);
    function line(label, was, now, note) {
      var changed = isNum(was) && isNum(now) && Math.abs(was - now) > 1e-9;
      return '<div class="fs-line"><span>' + label + (note ? '<small>' + note + '</small>' : '') + '</span><span class="num">' +
        (changed ? '<span class="fs-was">' + G.fmtAvg(was) + '</span> → ' : '') + '<b>' + (isNum(now) ? G.fmtAvg(now) : '–') + '</b></span></div>';
    }
    var h = '<h2>' + esc(termLabel(t)) + '</h2><p class="sheet-text">' + plural(saved, 'final') + ' saved. ' +
      (left ? plural(left, 'course') + ' still in progress.' : 'Every course in this term is final.') + '</p><div class="fs-card">' +
      line(SY().gpa ? (left ? 'Term GPA so far' : 'Term GPA') : (left ? 'Term average so far' : 'Term average'), null, tavg.average) +
      line('Cumulative', before.official, after.official, 'official') +
      (after.remaining > 0 ? line('Projected', before.projected, after.projected) : '') + '</div>';
    if (after.tiers.length) {
      h += '<div class="sheet-section">Goals</div><div class="fs-card">' + after.tiers.map(function (tier) {
        var was = (before.tiers.filter(function (x) { return x.id === tier.id; })[0] || {}).status;
        var st = TIER_STATUS[tier.status] || TIER_STATUS.out;
        var moved = was && was !== tier.status;
        return '<div class="fs-line"><span>' + esc(tier.name) + ' <span class="cat-weight">' + G.fmtNum(tier.target) + '</span></span><span>' +
          (moved ? '<small class="fs-was">' + esc((TIER_STATUS[was] || {}).label || '') + ' → </small>' : '') +
          '<span class="chip ' + (st.kind ? 'chip-' + st.kind : '') + '">' + st.label + '</span></span></div>';
      }).join('') + '</div>';
    }
    h += '<div class="sheet-actions"><button class="btn btn-primary" data-act="done">Done</button></div>';
    openSheet(h, function (bd) {
      function close() { closeSheet(bd); if (good) { good = false; tellGoodNews('finals'); } }
      bd._acts.done = close;
      bd.addEventListener('click', function (e) { if (e.target === bd) close(); });
    });
  }

  // ---------- course adjustments, expected, posted ----------

  function adjustmentsSheet(c) {
    var adj = c.adjustments.map(function (a) { return { id: a.id, label: a.label, points: a.points, confirmed: a.confirmed }; });
    if (!adj.length) adj.push({ id: S.uid('a'), label: '', points: adjDefault(), confirmed: false });
    openSheet('<h2>Course adjustments</h2><p class="sheet-text">Points added to (or taken off) the whole course grade, like a participation bonus. Leave one switched off until it’s confirmed.</p>' +
      adjEditorHTML(adj) + '<div class="sheet-actions"><button class="btn" data-act="cancel">Cancel</button><button class="btn btn-primary" data-act="save">Save</button></div>', function (bd) {
      wireAdjEditor(bd, adj);
      bd._acts.cancel = function () { closeSheet(bd); };
      bd._acts.save = function () { c.adjustments = cleanAdj(adj); closeSheet(bd); commit('Adjustments'); };
    });
  }

  function expectedSheet(c) {
    var r = result(c);
    var useSet = isNum(c.expectedPending);
    var avgLabel = r.gradedWeight > 0 ? 'My average (' + rawTxt(r.earned / r.gradedWeight, thr(c)) + ')' : 'Assumed (' + sc(assumed()) + ')';
    openSheet('<h2>Expected case</h2><p class="sheet-text">What should pending items count as in the expected projection?</p>' +
      '<div class="field">' + segHTML('exp-mode', [{ val: 'avg', label: esc(avgLabel) }, { val: 'set', label: 'A number' }], useSet ? 'set' : 'avg') + '</div>' +
      '<div class="field" id="expField"><input type="text" inputmode="' + gradeMode() + '" autocorrect="off" autocapitalize="characters" spellcheck="false" id="expIn" placeholder="' + (SY().isMx ? '10' : G.fmtNum(SY().best, 2)) + '" value="' + (useSet ? singleVal(c.expectedPending) : '') + '"></div>' +
      '<div class="field-error" data-main></div><div class="sheet-actions"><button class="btn" data-act="cancel">Cancel</button><button class="btn btn-primary" data-act="save">Save</button></div>', function (bd) {
      function sync() { q(bd, '#expField').classList.toggle('hidden', !useSet); }
      bd._segs['exp-mode'] = function (v) { useSet = v === 'set'; sync(); if (useSet) q(bd, '#expIn').focus(); };
      sync();
      bd._acts.cancel = function () { closeSheet(bd); };
      bd._acts.save = function () {
        if (useSet) {
          var v = singleRead(val(bd, '#expIn'));
          if (v === null || isNaN(v) || v < 0 || v > 10) { setErr(bd, gradeRangeErr() + '.'); return; }
          c.expectedPending = v;
        } else c.expectedPending = null;
        closeSheet(bd); commit('Expected case');
      };
    });
  }

  // ---------- goals (tiers) ----------

  function tiersSheet() {
    var rows = data.settings.tiers.map(function (t) { return { id: t.id, name: t.name, target: t.target }; });
    openSheet('<h2>Goals</h2><p class="sheet-text">' + esc(goalsText()) + '</p>' +
      '<div id="tierRows" class="edit-rows"></div><button class="add-row" data-act="add" style="border-top:none;padding-left:0"><svg><use href="#sym-plus"/></svg>Add a goal</button>' +
      '<div class="field-error" data-main></div><div class="btn-row"><button class="btn btn-sm" data-act="reset">Reset to defaults</button></div>' +
      '<div class="sheet-actions"><button class="btn" data-act="cancel">Cancel</button><button class="btn btn-primary" data-act="save">Save</button></div>', function (bd) {
      function rowHTML(r) {
        return '<div class="edit-row" data-id="' + esc(r.id) + '"><input class="input" data-f="name" value="' + esc(r.name) + '" placeholder="Goal" maxlength="30">' +
          '<input class="input" data-f="target" inputmode="decimal" value="' + (isNum(r.target) ? (SY().isMx ? r.target : ptsTxt(r.target, 4)) : '') + '" placeholder="' + (SY().isMx ? '9.0' : ptsTxt(defaultTargets(data.grading).goal)) + '">' +
          '<button class="mini-btn" data-act="remove" aria-label="Remove"><svg><use href="#sym-close"/></svg></button></div>';
      }
      function draw() { q(bd, '#tierRows').innerHTML = rows.map(rowHTML).join(''); }
      function rowOf(el) {
        var node = el.closest('.edit-row');
        return node && rows.filter(function (r) { return r.id === node.dataset.id; })[0];
      }
      q(bd, '#tierRows').addEventListener('input', function (e) {
        var r = rowOf(e.target); if (!r) return;
        if (e.target.dataset.f === 'name') r.name = e.target.value;
        else { var v = SY().isMx ? num(e.target.value) : ptsFromText(e.target.value); r.target = v === null || isNaN(v) ? null : v; }
      });
      // Only the row that changes is touched, so the keyboard stays up and nothing jumps.
      bd._acts.add = function () {
        var r = { id: S.uid('tier'), name: '', target: null };
        rows.push(r);
        var box = q(bd, '#tierRows');
        box.insertAdjacentHTML('beforeend', rowHTML(r));
        box.lastElementChild.classList.add('is-new');
        box.lastElementChild.querySelector('input').focus({ preventScroll: true });
      };
      bd._acts.remove = function (el) {
        var r = rowOf(el); if (!r) return;
        rows.splice(rows.indexOf(r), 1);
        el.closest('.edit-row').remove();
      };
      bd._acts.reset = function () {
        rows = freshTiers(data.grading);
        draw();
      };
      bd._acts.cancel = function () { closeSheet(bd); };
      bd._acts.save = function () {
        for (var i = 0; i < rows.length; i++) {
          if (!rows[i].name.trim()) { setErr(bd, 'Every goal needs a name.'); return; }
          if (!isNum(rows[i].target) || rows[i].target <= 0 || rows[i].target > SY().maxPoints + 1e-9) { setErr(bd, targetsErr()); return; }
        }
        data.settings.tiers = rows.map(function (r) { return { id: r.id, name: r.name.trim(), target: r.target }; }).sort(function (a, b) { return a.target - b.target; });
        closeSheet(bd); commit();
      };
      draw();
    });
  }

  // ================================================================
  // Backup and restore
  // ================================================================

  function backupAgeLabel() {
    var last = (S.getPref('backup') || {}).last;
    if (!last) return 'Not backed up yet';
    var days = Math.floor((Date.now() - last) / 86400000);
    return 'Last backup: ' + (days <= 0 ? 'today' : days === 1 ? 'yesterday' : days + ' days ago');
  }
  function markBackedUp() {
    var info = S.getPref('backup') || {};
    info.last = Date.now();
    S.setPref('backup', info);
    renderTab('settings');
  }

  function backupSheet() {
    openSheet('<h2>Backup and restore</h2><p class="sheet-text">Your grades live only on this iPhone. Save a backup file to Files or iCloud Drive now and then, and restore it if you ever reinstall.</p>' +
      '<button class="btn btn-primary btn-block" data-act="export">' + icon('share') + 'Save backup file</button>' +
      '<button class="btn btn-block" data-act="copy" style="margin-top:.6rem">Copy backup as text</button>' +
      '<div class="divider"></div><div class="sheet-section" style="margin-top:0">Restore</div>' +
      '<button class="btn btn-block" data-act="pick">' + icon('download') + 'Choose a backup file</button>' +
      '<div class="field" style="margin-top:.8rem"><textarea id="pasteIn" rows="3" placeholder="Or paste backup text here"></textarea></div>' +
      '<div class="field-error" data-main></div>' +
      '<div class="sheet-actions"><button class="btn" data-act="cancel">Close</button><button class="btn btn-danger" data-act="paste">Restore text</button></div>', function (bd) {
      bd._acts.cancel = function () { closeSheet(bd); };
      bd._acts['export'] = exportBackupFile;
      bd._acts.copy = function () {
        var text = S.exportBackup(data);
        var done = function () { markBackedUp(); showToast('copy', 'Copied', 'Backup copied. Paste it somewhere safe.'); };
        var failed = function () { showError('Save the file instead', "Couldn't copy. Use Save backup file instead."); };
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, function () { fallbackCopy(text) ? done() : failed(); });
        else if (fallbackCopy(text)) done(); else failed();
      };
      bd._acts.pick = function () { restoreFrom = bd; $('restoreFile').click(); };
      bd._acts.paste = function () {
        var text = val(bd, '#pasteIn').trim();
        if (!text) { setErr(bd, 'Paste your backup text first.'); return; }
        tryRestore(text, bd);
      };
    });
  }
  var restoreFrom = null;

  function fallbackCopy(text) {
    var ta = document.createElement('textarea');
    ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    var ok = false; try { ok = document.execCommand('copy'); } catch (e) {}
    ta.remove();
    return ok;
  }

  function exportBackupFile() {
    var text = S.exportBackup(data);
    var name = S.backupFileName();
    var blob = new Blob([text], { type: 'application/json' });
    var file = null;
    try { file = new File([blob], name, { type: 'application/json' }); } catch (e) {}
    if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
      navigator.share({ files: [file], title: 'Ace Compass backup' }).then(function () { markBackedUp(); showToast('check', 'Saved', 'Backup saved.'); }, function (err) {
        if (err && err.name !== 'AbortError') downloadBlob(blob, name);
      });
      return;
    }
    downloadBlob(blob, name);
  }
  function downloadBlob(blob, name) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
    markBackedUp();
    showToast('check', 'Saved', 'Backup file saved.');
  }

  var RESTORE_ERRORS = {
    'bad-json': 'That file isn’t a backup. Check you picked an Ace Compass backup.',
    'not-backup': 'That doesn’t look like an Ace Compass backup.',
    'newer-version': 'That backup is from a newer version of Ace Compass. Update the app (close and reopen it) and try again.'
  };

  // The same, for the small popup when no sheet is open to say it in.
  var RESTORE_SHORT = { 'bad-json': 'Pick a backup file', 'not-backup': 'Pick a backup file', 'newer-version': 'Update the app first' };

  function tryRestore(text, bd) {
    var parsed;
    try { parsed = S.parseBackup(text); } catch (e) {
      var msg = RESTORE_ERRORS[e.message] || 'That backup couldn’t be read.';
      if (bd) setErr(bd, msg); else showError(RESTORE_SHORT[e.message] || 'Try another backup', msg);
      return;
    }
    var summary = plural(parsed.terms.length, 'term') + ' and ' + plural(parsed.courses.length, 'course');
    function apply() {
      data = parsed;
      persist();
      // Lets a sync layer treat the restored copy as your own new change.
      try { document.dispatchEvent(new CustomEvent('aceit:restored')); } catch (e) {}
      if (bd) closeSheet(bd);
      hideSetup();
      popToRoot();
      renderAll();
      goTab('overview');
      markBackedUp();
      showToast('check', 'Restored', 'Restored ' + summary + '.');
    }
    if (data.courses.length || data.terms.length) {
      confirmSheet('Replace everything?', 'This replaces all the data on this phone with the backup’s ' + summary + '. There’s no undo.', 'Restore', apply);
    } else apply();
  }

  $('restoreFile').addEventListener('change', function (e) {
    var f = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!f) return;
    var reader = new FileReader();
    reader.onload = function () { tryRestore(String(reader.result || ''), restoreFrom && document.body.contains(restoreFrom) ? restoreFrom : null); };
    reader.onerror = function () { showError('Try another file', 'That file couldn’t be opened.'); };
    reader.readAsText(f);
  });

  // A monthly nudge to back up, like the habit apps. Never with iCloud sync on: the grades are
  // already somewhere else. The iPhone app finds out a moment after opening (AceCloud.known),
  // so until then it waits, and if it never finds out it says nothing.
  function maybeNudgeBackup(tries) {
    if (!data.courses.length) return;
    var cloud = window.AceCloud;
    if (cloud && cloud.on) return;
    if (cloud && !cloud.known) {
      if ((tries || 0) < 10) setTimeout(function () { maybeNudgeBackup((tries || 0) + 1); }, 1000);
      return;
    }
    if (document.querySelector('.sheet-backdrop')) return;   // busy: next time
    var info = S.getPref('backup') || {};
    var now = Date.now();
    var since = info.last || Math.min.apply(null, data.courses.map(function (c) { return c.createdAt || now; }));
    if (now - since < 30 * 86400000) return;
    if (info.nudged && now - info.nudged < 7 * 86400000) return;
    info.nudged = now;
    S.setPref('backup', info);
    showPill('share', 'Back up', info.last ? 'A month since your last backup.' : 'Your grades only live on this phone.', backupSheet, 6000);
  }

  // ================================================================
  // First launch
  // ================================================================

  var setup = null;

  function showSetup() {
    setup = { step: langPref() ? 0 : -1, total: data.settings.totalCourses, passing: data.settings.passingGrade, tiers: data.settings.tiers.map(function (t) { return { id: t.id, name: t.name, target: t.target }; }), threshold: data.settings.defaultThreshold,
      draft: gradingDraft(data.grading), grading: G.normGrading(data.grading) };
    setup.basis = JSON.stringify(setup.grading);
    // Language already chosen as Spanish (say, setup left halfway): goals get Spanish names too.
    if (langPref() && I.getLang() === 'es') setup.tiers.forEach(function (t) { if (SPANISH_TIER_NAMES[t.name]) t.name = SPANISH_TIER_NAMES[t.name]; });
    $('setup').classList.remove('hidden');
    renderSetup();
  }
  function hideSetup() { $('setup').classList.add('hidden'); setup = null; }

  // Return in a setup field closes the keyboard, so the Continue button under it can be reached.
  document.addEventListener('keydown', function (e) {
    var t = e.target;
    if (e.key === 'Enter' && t && t.tagName === 'INPUT' && t.closest && t.closest('#setup')) { e.preventDefault(); t.blur(); }
  });
  function renderSetup() {
    var el = $('setup');
    var s = setup;
    G.setSystem(s.grading);   // setup shows numbers in the system being picked
    var progress = function (n) { return '<div class="setup-progress">' + [1, 2, 3, 4].map(function (i) { return '<i class="' + (i <= n ? 'is-on' : '') + '"></i>'; }).join('') + '</div>'; };
    var h = '<div class="setup-inner">';
    if (s.step === -1) {
      // Shown in both languages, before anything else.
      h += '<div class="setup-mark">' + APP_ICON + '</div>' +
        '<div translate="no"><h2>Choose your language<span class="setup-alt">Elige tu idioma</span></h2>' +
        '<button class="choice" data-act="setup-lang" data-val="en"><b>English</b></button>' +
        '<button class="choice" data-act="setup-lang" data-val="es"><b>Español</b></button>' +
        '<p class="setup-small">You can change it later in Settings.<br>Puedes cambiarlo después en Ajustes.</p></div>';
    } else if (s.step === 0) {
      h += '<div class="setup-mark">' + APP_ICON + '</div>' +
        '<h2>Every grade,<br>one clear average.</h2>' +
        '<p class="setup-lede">Ace Compass predicts your final grades, tells you what you need on what’s left, and tracks your cumulative average across your whole degree.</p>' +
        '<div class="setup-foot"><button class="btn btn-primary btn-lg btn-block" data-act="setup-next">Start from scratch</button>' +
        '<button class="btn btn-lg btn-block" data-act="setup-restore">Restore from backup</button>' +
        '<p class="setup-small">Everything stays on this iPhone. No account, no cloud.</p></div>';
    } else if (s.step === 1) {
      h += progress(1) + '<h2>How you’re graded</h2><p class="setup-lede">Pick your school’s grading system. You can change it any time in Settings.</p>' +
        gradingChoicesHTML(s.draft, 'setup-sys') + '<div class="field-error" id="suErr"></div>' + setupFoot();
    } else if (s.step === 2) {
      h += progress(2) + '<h2>Your degree</h2><p class="setup-lede">You can change these any time in Settings.</p>' +
        '<div class="field"><label for="suTotal">Total courses in your degree <span class="opt">optional</span></label><input type="text" inputmode="numeric" id="suTotal" placeholder="Skip for now" value="' + (s.total || '') + '">' +
        '<p class="field-hint">Only needed to plan the whole degree. Without it, predictions use the courses you add.</p></div>' +
        '<div class="field"><label for="suPass">Passing grade</label><input type="text" inputmode="' + (SY().letters ? 'text' : 'decimal') + '" autocorrect="off" autocapitalize="characters" spellcheck="false" id="suPass" value="' + (SY().isMx ? G.fmtNum(s.passing) : sc(s.passing, 4)) + '"><p class="field-hint">' + (SY().isMx ? 'Courses heading below it get flagged.' : 'Courses heading below it get flagged. Most schools on this system pass at ' + passTxt(usualPass(s.grading)) + '.') + '</p></div>' +
        '<div class="field-error" id="suErr"></div>' + setupFoot();
    } else if (s.step === 3) {
      h += progress(3) + '<h2>Your goals</h2><p class="setup-lede">' + (SY().gpa ? 'Your cumulative GPA is checked against each one, unrounded. Change them to fit your plans.' : 'Your cumulative is checked against each one, unrounded. Change them to fit your plans.') + '</p>' +
        '<div class="edit-rows">' + s.tiers.map(function (t, i) {
          return '<div class="edit-row" style="grid-template-columns:minmax(0,1fr) 84px" data-i="' + i + '"><input class="input" data-f="name" value="' + esc(t.name) + '" maxlength="30"><input class="input" data-f="target" inputmode="decimal" value="' + (SY().isMx ? G.fmtNum(t.target) : ptsTxt(t.target, 4)) + '"></div>';
        }).join('') + '</div><div class="field-error" id="suErr"></div>' + setupFoot();
    } else if (s.step === 4) {
      h += progress(4) + '<h2>How grades round</h2><p class="setup-lede">' + (SY().letters ? 'How a course’s grade rounds before it gets its letter. The default for new courses; you can set a different rule for any professor.' : 'The default for new courses. You can set a different rule for any professor.') + '</p>' +
        ruleChoicesHTML(s.threshold, 'setup-rule') + setupFoot('Add your first term');
    }
    h += '</div>';
    el.innerHTML = h;
    el.scrollTop = 0;
  }
  function setupFoot(label) {
    return '<div class="setup-foot"><button class="btn btn-primary btn-lg btn-block" data-act="setup-next">' + (label || 'Continue') + '</button><button class="btn btn-ghost btn-block" data-act="setup-back">Back</button></div>';
  }
  function setupCollect() {
    var el = $('setup');
    var err = el.querySelector('#suErr');
    G.setSystem(setup.grading);
    if (setup.step === 1) {
      readCustom(el, setup.draft);
      var r = draftGrading(setup.draft);
      if (r.error) { err.textContent = r.error; return false; }
      setupSystem(r.grading);
    } else if (setup.step === 2) {
      var tot = num(el.querySelector('#suTotal').value), pass = readPass(el.querySelector('#suPass').value);
      if (tot !== null && (isNaN(tot) || tot < 1 || tot > 200 || Math.round(tot) !== tot)) { err.textContent = 'Enter a whole number of courses, or leave it empty.'; return false; }
      if (pass === null) { err.textContent = 'Enter a passing grade from ' + scaleText() + '.'; return false; }
      setup.total = tot; setup.passing = pass;
    } else if (setup.step === 3) {
      var ok = true;
      el.querySelectorAll('.edit-row').forEach(function (row) {
        var t = setup.tiers[+row.dataset.i];
        t.name = row.querySelector('[data-f="name"]').value.trim() || t.name;
        var txt = row.querySelector('[data-f="target"]').value;
        var v = SY().isMx ? num(txt) : ptsFromText(txt);
        if (v === null || isNaN(v) || v <= 0 || v > SY().maxPoints + 1e-9) ok = false; else t.target = v;
      });
      if (!ok) { err.textContent = targetsErr(); return false; }
    }
    return true;
  }
  // A system picked in setup: the passing grade and goals start at that system's usual ones.
  function setupSystem(g) {
    setup.grading = g;
    var key = JSON.stringify(g);
    if (key === setup.basis) return;
    var aPlusOnly = g.preset === 'us' && JSON.parse(setup.basis).preset === 'us';
    setup.basis = key;
    if (aPlusOnly) { capGoals(setup, g); return; }
    setup.passing = usualPass(g);
    var dt = defaultTargets(g);
    setup.tiers.forEach(function (t) { if (isNum(dt[t.id])) t.target = dt[t.id]; });
    G.setSystem(g);
  }
  function finishSetup() {
    data.grading = setup.grading;
    if (data.grading.preset === 'mx') data.courses.forEach(function (c) { delete c.credits; });
    useGrading();
    data.settings.totalCourses = setup.total || null;
    data.settings.passingGrade = setup.passing;
    data.settings.tiers = setup.tiers.slice().sort(function (a, b) { return a.target - b.target; });
    data.settings.defaultThreshold = setup.threshold;
    data.onboarded = true;
    hideSetup();
    commit();
    goTab('overview');
    setTimeout(function () { termSheet(null); }, 250);
  }

  // ================================================================
  // Global actions
  // ================================================================

  function currentCourse() {
    var top = ui.stack[ui.stack.length - 1];
    return top && top.type === 'course' ? courseById(top.id) : null;
  }

  var ACTIONS = {
    back: function () { closeTop(); },
    'open-term': function (el) { push('term', el.dataset.id, el); },
    'open-course': function (el) { push('course', el.dataset.id, el); },
    'add-rem': function () { reminderSheet(null); },
    'edit-rem': function (el) { if (Date.now() - holdFiredAt < 800) return; reminderSheet(el.dataset.id); },
    'rem-done': function (el) {
      var list = reminders();
      var rem = list.filter(function (r) { return r.id === el.dataset.id; })[0];
      if (!rem) return;
      var row = el.closest('.up-row');
      if (row) { row.classList.add('is-done', 'is-new'); el.setAttribute('aria-checked', 'true'); }
      setTimeout(function () {
        var at = list.indexOf(rem);
        if (at < 0) return;
        list.splice(at, 1);
        persist();
        slideRows(rem.id, renderAll);
        showUndo(rem.text + ', done', function () { reminders().splice(Math.min(at, reminders().length), 0, rem); persist(); slideRows(rem.id, renderAll); });
      }, reducedMotion() ? 0 : 380);
    },
    'toggle-upcoming': function () { ui.showAllUpcoming = !ui.showAllUpcoming; renderTab('overview'); },
    'toggle-done': function (el) {
      var c = courseById(el.dataset.course);
      var f = c ? findItem(c, el.dataset.item) : null;
      if (!f || f.item.status === 'graded') return;
      var it = f.item;
      function set(on) {
        it.done = on;
        ui.justChecked = on ? it.id : null;
        persist();
        slideRows(it.id, renderAll);
        ui.justChecked = null;
      }
      set(!it.done);
      showUndo(it.done ? it.name + ', pending grade' : it.name + ', not done yet', function () { set(!it.done); });
    },
    'grade-bar': function (el, e) {
      // Already opened by the finger lifting (see wireGradeBars); a click from a mouse or
      // the keyboard still works on its own.
      if (e && Date.now() - gradeBarLiftAt < 800) return;
      openGradePop(el);
    },
    'gb-open': function (el) {
      if (Date.now() - gradePopAt < 500) return;
      var id = el.dataset.id;
      closeGradePop(true);
      push('course', id, el);
    },
    'try-reset': function (el) {
      var screen = el.closest('.screen');
      if (screen) screen._trial = {};
      renderAll();
    },
    'open-whatif': function (el) { startWhatIf(); push('whatif', 'sandbox', el); },
    'wi-pick': function (el) {
      if (!ui.whatIf) return;
      ui.whatIf.finals[el.dataset.id] = +el.dataset.val;
      var top = ui.stack[ui.stack.length - 1];
      if (top && top.type === 'whatif') { renderWhatIf(top.el, backLabelFor(ui.stack.length - 1)); react(top.el); }
    },
    'wi-reset': function () {
      startWhatIf();
      var top = ui.stack[ui.stack.length - 1];
      if (top && top.type === 'whatif') { renderWhatIf(top.el, backLabelFor(ui.stack.length - 1)); react(top.el); }
      showToast('check', 'All reset', 'Back to your expected grades.');
    },
    'add-term': function () { termSheet(null); },
    'edit-term': function (el) { termSheet(termById(el.dataset.id)); },
    'enter-finals': function (el) { var t = termById(el.dataset.id); if (t) finalsSheet(t); },
    'add-course': function (el) {
      if (!data.terms.length) { termSheet(null); return; }
      courseSheet(null, el.dataset.term);
    },
    'quick-add': function () {
      if (!data.terms.length) { termSheet(null); showToast('terms', 'Term first', 'Add a term first, then its courses.'); return; }
      courseSheet(null);
    },
    'edit-course': function () { var c = currentCourse(); if (c) courseSheet(c); },
    'edit-categories': function () { var c = currentCourse(); if (c) categoriesSheet(c); },
    'edit-note': function () { var c = currentCourse(); if (c) noteSheet(c); },
    'course-more': function (el) { toggleMore(el, el.nextElementSibling); },
    'edit-absences': function () { var c = currentCourse(); if (c) absencesSheet(c); },
    'abs-plus': function () {
      var c = currentCourse(); if (!c || !c.absences) return;
      c.absences.count++;
      commit();
      var a = c.absences;
      showUndo('Absence added, ' + (isNum(a.limit) ? a.count + ' of ' + a.limit : a.count + ' so far'), function () { if (a.count > 0) a.count--; commit(); });
    },
    'abs-minus': function () { var c = currentCourse(); if (!c || !c.absences || !c.absences.count) return; c.absences.count--; commit(); },
    'recap-best': function (el) {
      var list = el.nextElementSibling;
      var open = list.classList.toggle('hidden') === false;
      el.classList.toggle('is-open', open);
      el.setAttribute('aria-expanded', String(open));
    },
    'recap-image': function (el) { var t = termById(el.dataset.id); if (t) recapImage(t); },
    'edit-alt': function () { var c = currentCourse(); if (c) altSheet(c); },
    'add-item': function (el) { var c = currentCourse(); if (c) itemSheet(c, null, el.dataset.cat); },
    'edit-item': function (el) { var c = currentCourse(); if (c) itemSheet(c, el.dataset.id); },
    'edit-expected': function () { var c = currentCourse(); if (c) expectedSheet(c); },
    'edit-adjustments': function () { var c = currentCourse(); if (c) adjustmentsSheet(c); },
    'edit-posted': function () {
      var c = currentCourse(); if (!c) return;
      numberSheet({ title: 'Official final grade', text: 'Once the school posts the grade, enter it here (as posted, e.g. ' + postedExamples() + '). It replaces the calculation and marks the course finished.', value: c.posted, min: 0, max: 10, kind: 'grade', allowEmpty: true, clearLabel: 'Remove',
        onSave: function (v) { c.posted = v; if (v !== null) c.done = true; commit(v !== null ? ['Official grade', postedTxt(c)] : 'Official grade removed', v !== null ? 'final' : null); } });
    },
    'edit-credits': function () {
      var c = currentCourse(); if (!c) return;
      numberSheet({ title: 'Credits', text: 'How many credits this course is worth. Your GPA weighs each course by its credits.', value: c.credits, min: 0.5, max: 99, allowEmpty: true, clearLabel: 'Use ' + G.fmtNum(SY().defCredits, 2), placeholder: G.fmtNum(SY().defCredits, 2),
        onSave: function (v) { if (v === null) delete c.credits; else c.credits = v; commit([c.name, plural(G.courseWeight(c), 'credit')]); } });
    },
    'delete-course': function () {
      var c = currentCourse(); if (!c) return;
      confirmSheet('Delete ' + c.name + '?', 'All its categories and grades go too. There’s no undo.', 'Delete', function () {
        data.courses = data.courses.filter(function (x) { return x !== c; });
        commit(c.name + ' deleted');
      });
    },
    'edit-tiers': tiersSheet,
    'set-grading': gradingSheet,
    'set-total': function () {
      numberSheet({ title: 'Total courses in degree', text: SY().isMx ? 'Optional. With it, Ace Compass plans your whole degree: the average you need on every remaining course, and how many 9s you can afford. Summer courses don’t change the total; they just come out of later terms.'
        : 'Optional. With it, Ace Compass plans your whole degree: the ' + avgWord() + ' you need on every remaining course. Summer courses don’t change the total; they just come out of later terms.', value: data.settings.totalCourses, min: 1, max: 200, integer: true, allowEmpty: true, placeholder: 'Not set',
        onSave: function (v) { data.settings.totalCourses = v; commit(); } });
    },
    'set-passing': function () {
      numberSheet({ title: 'Passing grade', text: 'Courses expected to finish below this are flagged at risk.', value: data.settings.passingGrade, min: 0, max: 10, kind: 'grade',
        onSave: function (v) { data.settings.passingGrade = v; commit(); } });
    },
    'set-assumed': function () {
      numberSheet({ title: 'Future courses assumed at', text: SY().gpa ? 'Courses you haven’t added yet count at this GPA in the projected GPA. Leave it empty to use your Goal.' : 'Courses you haven’t added yet count at this grade in the projected average. Leave it empty to use your Goal.', value: data.settings.futureAssumed, min: 0, max: 10, kind: 'points', allowEmpty: true, clearLabel: 'Use Goal', placeholder: ptsTxt(G.defaultAssumed({ tiers: data.settings.tiers })),
        onSave: function (v) { data.settings.futureAssumed = v; commit(); } });
    },
    'open-backup': backupSheet,
    'send-feedback': sendFeedback,
    'erase-all': function () {
      confirmSheet('Erase all data?', 'Every term, course and grade on this phone is deleted. Save a backup first if you might want it back.', 'Erase', function () {
        S.erase();
        data = S.freshData();
        popToRoot();
        renderAll();
        goTab('overview');
        showSetup();
      });
    },
    'setup-next': function () {
      if (!setupCollect()) return;
      if (setup.step >= 4) { finishSetup(); return; }
      setup.step++; renderSetup();
    },
    'setup-back': function () { setup.step = Math.max(0, setup.step - 1); renderSetup(); },
    'setup-restore': function () { backupSheet(); },
    'setup-rule': function (el) { setup.threshold = +el.dataset.val; renderSetup(); },
    'setup-sys': function (el) {
      readCustom($('setup'), setup.draft);
      setup.draft.preset = el.dataset.val;
      var r = draftGrading(setup.draft);
      if (r.grading) setupSystem(r.grading);
      var y = $('setup').scrollTop;
      renderSetup();
      if (el.dataset.val === 'custom') $('setup').scrollTop = y;
    },
    'setup-lang': function (el) {
      var l = el.dataset.val === 'es' ? 'es' : 'en';
      S.setPref('lang', l);
      I.setLang(l);
      document.documentElement.setAttribute('lang', l);
      if (l === 'es') {
        // A new Spanish user's goals get Spanish names they can see and edit.
        setup.tiers.forEach(function (t) { if (SPANISH_TIER_NAMES[t.name]) t.name = SPANISH_TIER_NAMES[t.name]; });
        I.watch(document);
        I.translateTree(document.body);
      }
      setup.step = 0;
      renderSetup();
    }
  };

  var SEGS = {
    'gs-aplus-gpa': function (v) { if (setup) { setAPlus($('setup'), setup.draft, null, +v); setupSystem(draftGrading(setup.draft).grading); } },
    theme: function (v) { setThemePref(v); },
    lang: function (v) {
      if (v === I.getLang()) return;
      S.setPref('lang', v);
      setTimeout(function () { location.reload(); }, 220);   // redraw everything in the new language
    },
    'default-rule': function (v) { data.settings.defaultThreshold = +v; persist(); },
    'course-tab': function (v, group) {
      var screen = group.closest('.screen');
      var was = screen._courseTab || 'grades';
      screen._courseTab = v;
      screen.querySelectorAll('.course-pane').forEach(function (p) {
        var on = p.dataset.pane === v;
        p.classList.toggle('hidden', !on);
        p.classList.remove('pane-next', 'pane-prev');
        if (on && was !== v) { void p.offsetWidth; p.classList.add(v === 'forecast' ? 'pane-next' : 'pane-prev'); }
      });
    }
  };
  var SWITCHES = {
    'gs-aplus': function (on) { if (setup) { setAPlus($('setup'), setup.draft, on); setupSystem(draftGrading(setup.draft).grading); } },
    'course-done': function (on) {
      var c = currentCourse(); if (!c) return;
      c.done = on;
      if (!on && isNum(c.posted)) c.posted = null;
      commit(on ? 'Marked finished' : 'Back in progress');
    }
  };

  document.addEventListener('click', function (e) {
    if (Date.now() - holdFiredAt < 700 && e.target.closest('[data-hold]')) { e.preventDefault(); e.stopPropagation(); return; }
    if (document.querySelector('.gb-pop') && !e.target.closest('.gb-pop, [data-act="grade-bar"]')) closeGradePop();
    var tipTarget = e.target.closest('.chart [data-tip]');
    document.querySelectorAll('.chart-tip').forEach(function (t) { if (!tipTarget || t.parentNode !== tipTarget.closest('.chart')) t.remove(); });
    if (tipTarget) { showChartTip(tipTarget); return; }
    var seg = e.target.closest('.seg-opt');
    if (seg) {
      var group = seg.closest('.seg');
      var bd = seg.closest('.sheet-backdrop');
      setSeg(group, seg.dataset.val);
      var fn = (bd && bd._segs[group.dataset.seg]) || SEGS[group.dataset.seg];
      if (fn) fn(seg.dataset.val, group);
      return;
    }
    var el = e.target.closest('[data-act]');
    if (!el) return;
    var sheet = el.closest('.sheet-backdrop');
    var act = sheet ? sheet._acts[el.dataset.act] : ACTIONS[el.dataset.act];
    if (act) { e.preventDefault(); act(el, e); }
  });
  // The what-if slider updates the numbers live without redrawing itself mid-drag.
  document.addEventListener('input', function (e) {
    if (e.target.dataset && e.target.dataset.try != null) { onTryInput(e.target); return; }
    if (e.target.id !== 'wiFuture' || !ui.whatIf) return;
    ui.whatIf.future = +e.target.value;
    var lab = $('wiFutureVal');
    if (lab) lab.textContent = wiFutureText(ui.whatIf.future);
    refreshWhatIf();
  });

  document.addEventListener('change', function (e) {
    var sw = e.target.closest('[data-sw]');
    if (!sw) return;
    var bd = sw.closest('.sheet-backdrop');
    var fn = (bd && bd._sws[sw.dataset.sw]) || (!bd && SWITCHES[sw.dataset.sw]);
    if (fn) fn(sw.checked, sw);
  });

  // ================================================================
  // Toast, appearance, text size
  // ================================================================

  // Small popups, all the same pill in the same place: an icon and one to three words.
  // Solid red ones are buttons (Undo, Back up). Light ones only say something (Saved), and
  // taps go through them. The whole sentence is only said to VoiceOver.
  var toastTimer = null;
  function springIn(box, sayIn, said) {
    // One already there springs in again for the new one.
    sayIn.textContent = '';
    box.classList.remove('hidden', 'is-open');
    box.classList.add('is-reset');
    void box.offsetWidth;
    sayIn.textContent = said;
    box.classList.remove('is-reset');
    box.classList.add('is-open');
  }
  function symbol(box, id) { box.querySelector('use').setAttribute('href', '#sym-' + id); }
  function showToast(sym, text, said, ms) {
    if (saveFailed() && sym !== 'alert') return;
    var t = $('toast');
    hideImpact();
    hideUndo();
    symbol(t, sym);
    $('toastText').textContent = text;
    springIn(t, $('toastSaid'), said || text);
    clearTimeout(toastTimer);
    toastTimer = setTimeout(hideToast, ms || 2600);
  }
  // Something went wrong: a few more words, about what to do, and longer to read them.
  function showError(text, said) { showToast('alert', text, said, 6000); }
  function hideToast() { var t = $('toast'); t.classList.remove('is-open'); setTimeout(function () { if (!t.classList.contains('is-open')) t.classList.add('hidden'); }, 300); }

  // The red one: a button.
  var undoTimer = null;
  function showPill(sym, label, said, onTap, ms) {
    if (saveFailed()) return;
    var u = $('undo');
    hideImpact();
    hideToast();
    symbol(u, sym);
    $('undoLabel').textContent = label;
    $('undoBtn').onclick = function () { hideUndo(); onTap(); };
    springIn(u, $('undoSaid'), said);
    clearTimeout(undoTimer);
    undoTimer = setTimeout(hideUndo, ms);
  }
  function showUndo(said, onUndo) { showPill('undo', 'Undo', said, onUndo, 4000); }
  function hideUndo() {
    var u = $('undo');
    clearTimeout(undoTimer);
    if (!u.classList.contains('is-open')) return;
    u.classList.remove('is-open');
    setTimeout(function () { if (!u.classList.contains('is-open')) u.classList.add('hidden'); }, 300);
  }

  var THEME_COLORS = { light: '#FFFFFF', dark: '#141012' };
  var darkQuery = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  function themePref() { var p = S.getPref('theme'); return p === 'light' || p === 'dark' ? p : 'auto'; }
  function applyTheme() {
    var pref = themePref();
    var dark = pref === 'dark' || (pref === 'auto' && !!darkQuery && darkQuery.matches);
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', THEME_COLORS[dark ? 'dark' : 'light']);
  }
  function setThemePref(pref) {
    S.setPref('theme', pref === 'auto' ? null : pref);
    applyTheme();
    var hint = $('themeHint');
    if (hint) hint.textContent = THEME_HINTS[pref];
  }
  if (darkQuery) {
    if (darkQuery.addEventListener) darkQuery.addEventListener('change', applyTheme);
    else if (darkQuery.addListener) darkQuery.addListener(applyTheme);
  }

  // The root size follows the iPhone's text-size setting.
  function applyTextSize() {
    if (!window.CSS || !CSS.supports('font', '-apple-system-body')) return;
    var probe = document.createElement('div');
    probe.style.cssText = 'font: -apple-system-body; position: absolute; visibility: hidden;';
    document.body.appendChild(probe);
    var px = parseFloat(getComputedStyle(probe).fontSize);
    probe.remove();
    if (!px) return;
    document.documentElement.style.fontSize = Math.min(21, Math.max(14, 16 * px / 17)) + 'px';
  }

  // ================================================================
  // Start
  // ================================================================

  document.addEventListener('touchstart', function () {}, { passive: true });
  applyTextSize();
  document.addEventListener('visibilitychange', function () { if (!document.hidden) applyTextSize(); });
  wireTabBar();
  wireEdgeSwipe();
  wireTryTracks();
  wireGradeBars();
  wireAvgChart();
  wireHold();
  I.watch(document);
  if (history.state && history.state.ace) history.replaceState(null, '');
  renderAll();
  goTab('overview');
  requestAnimationFrame(moveTabLens);
  if (!data.onboarded) showSetup();
  else { persistAsked = true; S.requestPersistence(); }
  setTimeout(function () { maybeNudgeBackup(0); }, 1600);

  // For a sync layer (the iPhone app's iCloud sync): replaces the data with a newer copy
  // from another device and redraws. Returns false while a sheet is open, so nothing
  // being edited there is pulled out from under it; the caller tries again later.
  window.AceApp = {
    getData: function () { return data; },
    // The iPhone app hands over its real version (from the app itself) once it's known.
    setVersion: function (v) {
      if (!v || v === APP_VERSION) return;
      APP_VERSION = String(v);
      var el = document.querySelector('.about-version');
      if (el) el.textContent = 'Version ' + APP_VERSION;
    },
    applyData: function (d) {
      if (document.querySelector('.sheet-backdrop')) return false;
      data = d;
      S.save(data);
      if (!data.onboarded) {
        popToRoot();
        renderAll();
        goTab('overview');
        if (!setup) showSetup();
        return true;
      }
      if (setup) hideSetup();
      renderAll();
      return true;
    }
  };

  // Debug/test hook (no data leaves the page).
  window.__aceit ={ get data() { return data; }, renderAll: renderAll, push: push, pop: closeTop, commit: commit, get morph() { return morph; } };

  if ('serviceWorker' in navigator) {
    // When a new version takes over, reload once so it's used right away
    // instead of only after the app is closed and reopened again.
    var hadController = !!navigator.serviceWorker.controller;
    var reloading = false;
    navigator.serviceWorker.addEventListener('controllerchange', function () {
      if (!hadController || reloading) return;
      reloading = true;
      location.reload();
    });
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(function (reg) {
        if (!reg || !reg.update) return;
        reg.update();
        // Home-screen apps often resume instead of relaunching, so check then too.
        document.addEventListener('visibilitychange', function () { if (!document.hidden) reg.update(); });
      }).catch(function () {});
    });
  }
})();
