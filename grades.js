/* Ace Compass grade math. Pure functions only: no DOM, no storage.
   Loads in the browser as window.Grades and in Node with require('./grades.js'). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Grades = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var SCALE = 1000000;   // raw grades are compared as integers in millionths
  var EPS = 1e-9;

  function isNum(x) { return typeof x === 'number' && isFinite(x); }
  function clamp(x, lo, hi) { return Math.max(lo, Math.min(hi, x)); }
  function sum(list) { var s = 0; for (var i = 0; i < list.length; i++) s += list[i]; return s; }
  function gte(a, b) { return a >= b - EPS; }

  // ---------- rounding ----------

  // threshold is in tenths: 5 = round up from .5 (default), 6 = round up from .6,
  // 0 = no rounding (the final is the grade itself, cut to two decimals: 8.768 -> 8.76).
  function normThreshold(t) { return t === 6 ? 6 : t === 0 ? 0 : 5; }

  // Raw grade (full precision) -> final grade: a whole number, or with no rounding the
  // grade cut to two decimals. Works on scaled integers so a value like 8.4999999999
  // (floating-point noise for 8.5) still counts as 8.5.
  function roundFinal(raw, threshold) {
    if (!isNum(raw)) return null;
    var t = normThreshold(threshold);
    var s = Math.round(clamp(raw, 0, 10) * SCALE);
    if (t === 0) return Math.floor(s / (SCALE / 100)) / 100;
    var base = Math.floor(s / SCALE);
    var rem = s - base * SCALE;
    return Math.min(10, base + (rem >= t * (SCALE / 10) ? 1 : 0));
  }

  // Lowest raw grade that rounds to `final`: F - 1 + t (8.5 for a 9 under the .5 rule).
  function minRawFor(final, threshold) {
    if (final <= 0) return 0;
    if (normThreshold(threshold) === 0) return final;
    return (final * 10 - 10 + normThreshold(threshold)) / 10;
  }

  // Two decimals, unless two decimals would suggest the wrong final
  // (9.4975 shows as 9.4975, not "9.50", because it rounds to 9).
  function fmtRaw(raw, threshold) {
    if (!isNum(raw)) return '–';
    if (normThreshold(threshold) === 0) return roundFinal(raw, 0).toFixed(2);
    var fin = roundFinal(raw, threshold);
    for (var d = 2; d <= 4; d++) {
      var s = raw.toFixed(d);
      if (roundFinal(parseFloat(s), threshold) === fin) return s;
    }
    return raw.toFixed(4);
  }

  // Averages are compared against tiers unrounded, so they're cut (not rounded) to
  // two decimals: 9.4975 shows as 9.49, never as a "9.50" that doesn't reach 9.5.
  function fmtAvg(x) {
    if (!isNum(x)) return '–';
    return (Math.floor(x * 100 + EPS * 100) / 100).toFixed(2);
  }

  // A final grade as text: "9", or with no rounding two decimals like every grade: "8.76", "9.50".
  function fmtFinal(f) {
    if (!isNum(f)) return '–';
    return Math.abs(f - Math.round(f)) < 1e-9 ? String(Math.round(f)) : f.toFixed(2);
  }

  // The whole grade a final reaches: itself when rounded, 8 for an unrounded 8.76.
  function wholeOf(f) { return isNum(f) ? Math.floor(f + EPS) : f; }

  function fmtNum(x, maxDecimals) {
    if (!isNum(x)) return '–';
    var d = maxDecimals == null ? 2 : maxDecimals;
    return String(parseFloat(x.toFixed(d)));
  }

  // How a course's grade is shown everywhere (rows, finals, recap, widgets):
  // raw -> rounded ("9.62 -> 10"), or just the final when there is no raw grade.
  // An official final typed with decimals is itself the raw grade. A whole official
  // final shows the grade its items add up to, if every item is graded and it rounds
  // to that same final; otherwise there's nothing to show before it. A whole number
  // you set yourself (a single-grade estimate) isn't a raw grade either.
  // Returns { raw, rawText, final } (raw/rawText null = show just the final).
  function shownGrade(course, r) {
    var out = { raw: null, rawText: null, final: null };
    if (!r || !isNum(r.raw)) return out;
    var t = r.threshold;
    out.final = r.final;
    var raw = r.raw;
    if (t === 0) return out;
    var whole = function (x) { return Math.abs(x - Math.round(x)) < 1e-9; };
    if (course && isNum(course.posted) && whole(course.posted)) {
      raw = isNum(r.itemsRaw) && roundFinal(r.itemsRaw, t) === r.final ? r.itemsRaw : null;
    } else if (whole(raw) && !(course && course.mode !== 'single' && r.gradedWeight > 0)) {
      raw = null;
    }
    if (isNum(raw)) { out.raw = raw; out.rawText = fmtRaw(raw, t); }
    return out;
  }
  // The same as text: "9.62 → 10", or "10".
  function shownGradeText(course, r) {
    var g = shownGrade(course, r);
    if (!isNum(g.final)) return '–';
    return (g.rawText ? g.rawText + ' → ' : '') + fmtFinal(g.final);
  }

  // ---------- input parsing ----------

  // "8.9", "17/20", "17 / 20", "89%" -> { score (0-10), points?, max? }. null if invalid.
  function parseScore(text) {
    if (text == null) return null;
    var s = String(text).trim().replace(',', '.');
    if (!s) return null;
    var m = s.match(/^(\d+(?:\.\d+)?)\s*(?:\/|of|out of)\s*(\d+(?:\.\d+)?)$/i);
    if (m) {
      var p = parseFloat(m[1]), mx = parseFloat(m[2]);
      if (!(mx > 0)) return null;
      return { score: (p / mx) * 10, points: p, max: mx };
    }
    m = s.match(/^(\d+(?:\.\d+)?)\s*%$/);
    if (m) {
      var pct = parseFloat(m[1]);
      return pct <= 100 ? { score: pct / 10 } : null;
    }
    if (!/^\d+(?:\.\d+)?$/.test(s)) return null;
    var v = parseFloat(s);
    return v >= 0 && v <= 10 ? { score: v } : null;
  }

  // "Exams 60% / Homework 40" -> [{ name, weight }]. Splits on / , ; or new lines.
  function parseCategories(text) {
    if (!text) return [];
    var out = [];
    String(text).split(/[\/,;\n]+/).forEach(function (part) {
      var p = part.trim();
      if (!p) return;
      var m = p.match(/^(.*?)[\s:=-]*(\d+(?:\.\d+)?)\s*%?$/);
      if (m && m[1].trim()) out.push({ name: m[1].trim(), weight: parseFloat(m[2]) });
      else out.push({ name: p.replace(/\s*%$/, ''), weight: null });
    });
    return out;
  }

  // ---------- items and adjustments ----------

  function itemBaseScore(item) {
    if (!item) return null;
    if (isNum(item.points) && isNum(item.max) && item.max > 0) return (item.points / item.max) * 10;
    return isNum(item.score) ? item.score : null;
  }

  function adjustmentTotal(list, includePending) {
    if (!Array.isArray(list)) return 0;
    return sum(list.filter(function (a) { return a && isNum(a.points) && (a.confirmed || includePending); })
      .map(function (a) { return a.points; }));
  }

  function hasPendingAdjustments(list) {
    return Array.isArray(list) && list.some(function (a) { return a && isNum(a.points) && !a.confirmed; });
  }

  // Score that counts for a graded item: base + confirmed adjustments, kept within 0-10.
  function itemScore(item, includePending) {
    if (!item || item.status !== 'graded') return null;
    var s = itemBaseScore(item);
    if (!isNum(s)) return null;
    return clamp(s + adjustmentTotal(item.adjustments, includePending), 0, 10);
  }

  // ---------- weights ----------

  // Every item's share of the whole course. Items split their category equally unless
  // they have a custom weight (a % of the course). A category with no items is one
  // pending slot. weightOverride ({ categoryId: weight }) is the alternative split;
  // custom item weights scale with their category.
  function weightSlots(course, weightOverride) {
    var slots = [];
    var warnings = [];
    var catWeightSum = 0;
    (course.categories || []).forEach(function (cat) {
      var base = isNum(cat.weight) ? Math.max(0, cat.weight) : 0;
      var W = weightOverride && isNum(weightOverride[cat.id]) ? Math.max(0, weightOverride[cat.id]) : base;
      catWeightSum += W;
      var scale = base > 0 ? W / base : 1;
      var items = Array.isArray(cat.items) ? cat.items : [];
      if (!items.length) {
        if (W > 0) slots.push({ cat: cat, item: null, w: W });
        return;
      }
      var custom = items.filter(function (it) { return isNum(it.weight) && it.weight > 0; });
      var plain = items.filter(function (it) { return !(isNum(it.weight) && it.weight > 0); });
      var customSum = sum(custom.map(function (it) { return it.weight * scale; }));
      var fix = 1;
      if (customSum > W + EPS || (!plain.length && Math.abs(customSum - W) > 1e-6 && customSum > 0)) {
        fix = customSum > 0 ? W / customSum : 1;
        warnings.push({ type: 'custom-weights', category: cat.name });
      }
      custom.forEach(function (it) { slots.push({ cat: cat, item: it, w: it.weight * scale * fix }); });
      var rest = Math.max(0, W - customSum * fix);
      plain.forEach(function (it) { slots.push({ cat: cat, item: it, w: rest / plain.length }); });
    });
    if ((course.categories || []).length && Math.abs(catWeightSum - 100) > 0.01) {
      warnings.push({ type: 'weight-sum', total: catWeightSum });
    }
    return { slots: slots, warnings: warnings, total: sum(slots.map(function (s) { return s.w; })), categoryTotal: catWeightSum };
  }

  function hasAltGrading(course) {
    return !!(course && course.mode !== 'single' && course.altGrading && Array.isArray(course.altGrading.categories) && course.altGrading.categories.length);
  }

  // Which alternative category an item goes in: the one chosen for it, else the one that
  // shares its own category's id (a copy of it), else the first.
  function altPlace(course, item, ownCat) {
    var ag = course.altGrading, ids = ag.categories.map(function (g) { return g.id; });
    var chosen = ag.place && ag.place[item.id];
    if (ids.indexOf(chosen) >= 0) return chosen;
    if (ids.indexOf(ownCat.id) >= 0) return ownCat.id;
    return ids[0];
  }

  // The course as it would be under its alternative grading: the same items, sorted into
  // the alternative categories. An item that stays in the copy of its own category keeps
  // its custom weight, scaled with the category; one that moves splits its new category
  // equally with the rest. Returns null without an alternative.
  function altCourse(course) {
    if (!hasAltGrading(course)) return null;
    var copy = JSON.parse(JSON.stringify(course));
    var cats = copy.altGrading.categories.map(function (g) { return { id: g.id, name: g.name, weight: isNum(g.weight) ? Math.max(0, g.weight) : 0, items: [] }; });
    var byId = {};
    cats.forEach(function (g) { byId[g.id] = g; });
    (copy.categories || []).forEach(function (own) {
      (own.items || []).forEach(function (it) {
        var to = byId[altPlace(copy, it, own)];
        if (isNum(it.weight) && it.weight > 0) {
          if (to.id === own.id && own.weight > 0) it.weight = it.weight * to.weight / own.weight;
          else if (to.id !== own.id) it.weight = null;
        }
        to.items.push(it);
      });
    });
    copy.categories = cats;
    copy.altGrading = null;
    return copy;
  }

  // ---------- one course ----------

  function emptyResult(course, threshold) {
    return {
      mode: course.mode, threshold: threshold, hasData: false,
      soFar: null, gradedWeight: 0, pendingWeight: 0, totalWeight: 0,
      expected: null, best: null, worst: null, raw: null, itemsRaw: null,
      expectedFinal: null, bestFinal: null, worstFinal: null, final: null,
      expectedPending: null, expectedPendingSource: null, estimate: false, posted: false,
      warnings: [], pendingSlots: [], categoryStats: [], withOwed: null
    };
  }

  // opts.assumed: fallback grade when a course has nothing to go on yet.
  // opts.weights: alternative category weights.
  function computeCourse(course, opts) {
    opts = opts || {};
    var t = normThreshold(course && course.rounding ? course.rounding.threshold : 5);
    var r = emptyResult(course || {}, t);
    if (!course) return r;
    var courseAdj = adjustmentTotal(course.adjustments, false);
    var adj = function (x) { return isNum(x) ? clamp(x + courseAdj, 0, 10) : null; };

    if (course.mode === 'single') {
      var s = course.single || {};
      if (isNum(course.posted)) {
        r.raw = r.expected = r.best = r.worst = course.posted;
        r.posted = true;
      } else {
        var exp = isNum(s.expected) ? s.expected : (isNum(opts.assumed) ? opts.assumed : null);
        r.expected = adj(exp);
        r.best = adj(isNum(s.high) ? s.high : exp);
        r.worst = adj(isNum(s.low) ? s.low : exp);
        r.raw = r.expected;
        r.estimate = true;
        r.expectedPendingSource = isNum(s.expected) ? 'set' : 'assumed';
      }
      r.hasData = isNum(r.raw);
    } else {
      var ws = weightSlots(course, opts.weights);
      r.warnings = ws.warnings;
      var total = ws.total;
      r.totalWeight = total;
      if (total > 0) {
        var graded = 0, earned = 0, earnedOwed = 0;
        var catMap = {};
        ws.slots.forEach(function (slot) {
          var key = slot.cat.id;
          if (!catMap[key]) catMap[key] = { category: slot.cat, weight: 0, graded: 0, earned: 0, items: [] };
          var cs = catMap[key];
          cs.weight += slot.w;
          var sc = slot.item ? itemScore(slot.item, false) : null;
          var scOwed = slot.item ? itemScore(slot.item, true) : null;
          cs.items.push({ item: slot.item, w: slot.w, score: sc });
          if (isNum(sc)) {
            graded += slot.w; earned += slot.w * sc; earnedOwed += slot.w * scOwed;
            cs.graded += slot.w; cs.earned += slot.w * sc;
          } else {
            r.pendingSlots.push(slot);
          }
        });
        r.categoryStats = (course.categories || []).map(function (c) {
          var cs = catMap[c.id] || { category: c, weight: 0, graded: 0, earned: 0, items: [] };
          cs.average = cs.graded > 0 ? cs.earned / cs.graded : null;
          return cs;
        });
        var pending = Math.max(0, total - graded);
        if (pending < 1e-9) pending = 0;
        r.gradedWeight = graded;
        r.pendingWeight = pending;
        r.earned = earned;
        r.soFar = graded > 0 ? adj(earned / graded) : null;
        var expP;
        if (isNum(course.expectedPending)) { expP = course.expectedPending; r.expectedPendingSource = 'set'; }
        else if (graded > 0) { expP = earned / graded; r.expectedPendingSource = 'average'; }
        else if (isNum(opts.assumed)) { expP = opts.assumed; r.expectedPendingSource = 'assumed'; }
        else { expP = null; }
        r.expectedPending = expP;
        r.best = adj((earned + pending * 10) / total);
        r.worst = adj(earned / total);
        // Every item graded: the grade the items add up to, kept even when an official
        // final is typed over it (see shownGrade).
        r.itemsRaw = graded > 0 && pending === 0 ? r.worst : null;
        r.expected = isNum(expP) ? adj((earned + pending * expP) / total) : null;
        if (hasPendingAdjustments(course.adjustments) || earnedOwed > earned + EPS) {
          var owedAdj = adjustmentTotal(course.adjustments, true);
          // Pending items follow your average; with the owed points in, that average is higher too.
          var expPOwed = r.expectedPendingSource === 'average' ? earnedOwed / graded : expP;
          var expOwed = isNum(expPOwed) ? (earnedOwed + pending * expPOwed) / total : null;
          r.withOwed = isNum(expOwed) ? clamp(expOwed + owedAdj, 0, 10) : null;
          r.soFarWithOwed = graded > 0 ? clamp(earnedOwed / graded + owedAdj, 0, 10) : null;
        }
        r.hasData = graded > 0 || isNum(course.posted) || isNum(expP);
      }
      if (isNum(course.posted)) {
        r.raw = course.posted; r.posted = true;
      } else if (course.done) {
        r.raw = r.worst;  // a finished course: anything still pending counts as 0
      } else {
        r.raw = r.expected;
        r.estimate = r.gradedWeight === 0 && isNum(r.expected);
      }
    }
    r.expectedFinal = roundFinal(r.expected, t);
    r.bestFinal = roundFinal(r.best, t);
    r.worstFinal = roundFinal(r.worst, t);
    r.final = roundFinal(r.raw, t);
    r.withOwedFinal = roundFinal(r.withOwed, t);
    if (isNum(course.posted) || course.done) {
      r.expected = r.best = r.worst = r.raw;
      r.expectedFinal = r.bestFinal = r.worstFinal = r.final;
    }
    return r;
  }

  // What's needed on the remaining (pending) weight to finish with `finalTarget`.
  // status: 'secured' | 'needed' | 'impossible' | 'done' (nothing left to grade)
  function neededForFinal(course, finalTarget, opts) {
    var res = computeCourse(course, opts);
    var t = res.threshold;
    var minRaw = minRawFor(finalTarget, t);
    var out = { target: finalTarget, minRaw: minRaw, status: 'done', average: null, pendingWeight: res.pendingWeight };
    if (course.mode === 'single' || isNum(course.posted)) { out.status = 'na'; return out; }
    if (!(res.totalWeight > 0)) { out.status = 'na'; return out; }
    if (res.pendingWeight <= 0) {
      out.status = gte(res.worst, minRaw) ? 'secured' : 'impossible';
      return out;
    }
    var courseAdj = adjustmentTotal(course.adjustments, false);
    var need = ((minRaw - courseAdj) * res.totalWeight - res.earned) / res.pendingWeight;
    out.average = need;
    if (need <= EPS) out.status = 'secured';
    else if (need > 10 + EPS) out.status = 'impossible';
    else out.status = 'needed';
    return out;
  }

  // What one pending item needs for the course to finish with `finalTarget`, with every
  // other pending item at the expected-case grade (your average, or the number you set).
  // status: 'secured' (any grade does it) | 'needed' | 'impossible' | 'na'
  function neededOnItem(course, itemId, finalTarget, opts) {
    var out = { target: finalTarget, status: 'na', score: null };
    if (!course || course.mode === 'single' || isNum(course.posted) || course.done) return out;
    var res = computeCourse(course, opts);
    if (!(res.totalWeight > 0)) return out;
    var mine = null, otherW = 0;
    res.pendingSlots.forEach(function (sl) {
      if (sl.item && sl.item.id === itemId) mine = sl; else otherW += sl.w;
    });
    if (!mine || !(mine.w > 0)) return out;
    var expP = isNum(res.expectedPending) ? res.expectedPending : 0;
    var minRaw = minRawFor(finalTarget, res.threshold) - adjustmentTotal(course.adjustments, false);
    var x = (minRaw * res.totalWeight - res.earned - otherW * expP) / mine.w;
    out.score = x;
    out.weight = mine.w;
    if (x <= EPS) out.status = 'secured';
    else if (x > 10 + EPS) out.status = 'impossible';
    else out.status = 'needed';
    return out;
  }

  // Which "to get a ..." rows to show: the expected final, the one above it (or below,
  // if it's already a 10), and the floor: what's already locked in, or the passing grade.
  function neededTargets(res, passingGrade) {
    var pass = Math.max(1, Math.ceil((isNum(passingGrade) ? passingGrade : 6) - EPS));
    // Targets are whole grades: with no rounding, an expected 8.76 aims at 8 and 9.
    var E = wholeOf(isNum(res.expectedFinal) ? res.expectedFinal : (isNum(res.bestFinal) ? res.bestFinal : 10));
    var floor = isNum(res.worstFinal) && wholeOf(res.worstFinal) >= pass ? wholeOf(res.worstFinal) : pass;
    var seen = {}, out = [];
    [E, E < 10 ? E + 1 : E - 1, floor].forEach(function (f) {
      if (f > 0 && f <= 10 && !seen[f]) { seen[f] = true; out.push(f); }
    });
    return out.sort(function (a, b) { return b - a; });
  }

  // A copy of the course with some pending work "graded" at made-up scores, for the
  // Try grades sandbox. trials: { itemId: score, 'cat:'+categoryId: score } (an empty
  // category is one pending slot). holdPending keeps untried work at today's expected
  // grade, so trying one exam doesn't move the guess for the others. Never saved.
  function withTrialScores(course, trials, holdPending) {
    var copy = JSON.parse(JSON.stringify(course));
    trials = trials || {};
    (copy.categories || []).forEach(function (g) {
      var items = Array.isArray(g.items) ? g.items : (g.items = []);
      items.forEach(function (it) {
        if (it.status !== 'graded' && isNum(trials[it.id])) {
          it.status = 'graded'; it.score = clamp(trials[it.id], 0, 10); it.points = null; it.max = null;
        }
      });
      var key = 'cat:' + g.id;
      if (!items.length && isNum(trials[key])) {
        g.items = [{ id: key, name: g.name, status: 'graded', score: clamp(trials[key], 0, 10), adjustments: [] }];
      }
    });
    if (!isNum(copy.expectedPending) && isNum(holdPending)) copy.expectedPending = holdPending;
    return copy;
  }

  // Where the course final changes as one pending piece's made-up grade goes from 0 to 10,
  // the rest held where Try grades holds them. Returns [{ final, at }]: the lowest grade on
  // that piece (to two decimals, rounded up) that gets each final. The raw grade moves in a
  // straight line with that one score, so two points give the whole line.
  function trialMarks(course, trials, key, holdPending, opts) {
    var t = courseThreshold(course);
    function rawAt(score) {
      var tt = {}, k;
      for (k in (trials || {})) tt[k] = trials[k];
      tt[key] = score;
      return computeCourse(withTrialScores(course, tt, holdPending), opts).expected;
    }
    var a = rawAt(0), b10 = rawAt(10);
    if (!isNum(a) || !isNum(b10) || b10 - a <= EPS) return [];
    var slope = (b10 - a) / 10;
    var out = [];
    for (var F = 1; F <= 10; F++) {
      var s = (minRawFor(F, t) - a) / slope;
      if (!(s > EPS && s <= 10 + EPS)) continue;
      var at = Math.min(10, Math.ceil(s * 100 - 1e-6) / 100);
      if (roundFinal(rawAt(at), t) < F && at < 10) at = Math.min(10, at + 0.01);
      if (roundFinal(rawAt(at), t) >= F) out.push({ final: F, at: at });
    }
    return out;
  }

  function courseThreshold(course) { return normThreshold(course && course.rounding ? course.rounding.threshold : 5); }

  // ---------- the whole degree ----------

  function defaultAssumed(settings) {
    if (settings && isNum(settings.futureAssumed)) return settings.futureAssumed;
    var tiers = (settings && settings.tiers) || [];
    var goal = tiers.filter(function (t) { return t.id === 'goal'; })[0] || tiers[Math.min(1, tiers.length - 1)];
    return goal && isNum(goal.target) ? goal.target : 9;
  }

  function countsToward(course) { return course && course.counts !== false; }

  function termAverage(data, termId, opts) {
    var assumed = defaultAssumed(data.settings);
    var finals = [];
    var official = true;
    (data.courses || []).forEach(function (c) {
      if (c.termId !== termId || !countsToward(c)) return;
      var r = computeCourse(c, { assumed: assumed });
      var done = c.done || isNum(c.posted);
      var f = done ? r.final : r.expectedFinal;
      if (!isNum(f)) return;
      if (!done || r.estimate) official = false;
      finals.push(f);
    });
    if (!finals.length) return { average: null, count: 0, official: false };
    return { average: sum(finals) / finals.length, count: finals.length, official: official };
  }

  // ---------- grade trend in one course ----------
  // Graded items in the order they happened: by date when there is one, otherwise by when
  // the item was added (ids carry the time they were made; older ids carry a number).
  function itemOrderKey(item, index) {
    if (item.date && /^\d{4}-\d{2}-\d{2}$/.test(item.date)) return Date.parse(item.date + 'T12:00:00Z');
    var m = /_([0-9a-z]+)$/.exec(String(item.id || ''));
    if (m && m[1].length > 5) {
      var t = parseInt(m[1].slice(0, -5), 36);
      if (t > 1.5e12 && t < 4.2e12) return t;
    }
    var n = /(\d+)$/.exec(String(item.id || ''));
    return n ? +n[1] : index;
  }
  // { points: [{ id, name, score }], dir: 'up' | 'down' | 'flat', change } once there are 3 grades.
  function gradeTrend(course) {
    var list = [], i = 0;
    ((course && course.categories) || []).forEach(function (g) {
      g.items.forEach(function (it) {
        var sc = itemScore(it, false);
        if (isNum(sc)) list.push({ id: it.id, name: it.name, score: sc, key: itemOrderKey(it, i) });
        i++;
      });
    });
    if (list.length < 3) return null;
    list.sort(function (a, b) { return a.key - b.key; });
    var k = Math.min(3, Math.floor(list.length / 2));
    var recent = list.slice(-k), earlier = list.slice(0, list.length - k);
    var avg = function (l) { return sum(l.map(function (p) { return p.score; })) / l.length; };
    var change = avg(recent) - avg(earlier);
    return {
      points: list.map(function (p) { return { id: p.id, name: p.name, score: p.score }; }),
      dir: change >= 0.3 ? 'up' : change <= -0.3 ? 'down' : 'flat',
      change: change
    };
  }

  // ---------- absences ----------
  // left: how many more you can miss; level: 'ok' | 'close' (1 left) | 'limit' (none left) | 'over'.
  function absenceStatus(a) {
    if (!a) return null;
    if (!isNum(a.limit)) return { count: a.count, limit: null, left: null, level: 'ok' };
    var left = a.limit - a.count;
    return { count: a.count, limit: a.limit, left: left, level: left < 0 ? 'over' : left === 0 ? 'limit' : left === 1 ? 'close' : 'ok' };
  }

  // ---------- end of a term ----------
  // Only once every course in the term is final. Cumulative before/after use official finals.
  function termRecap(data, termId) {
    var assumed = defaultAssumed(data.settings);
    var terms = (data.terms || []).slice().sort(function (a, b) { return a.order - b.order; });
    var term = terms.filter(function (t) { return t.id === termId; })[0];
    if (!term) return null;
    var mine = (data.courses || []).filter(function (c) { return c.termId === termId; });
    if (!mine.length || mine.some(function (c) { return !(c.done || isNum(c.posted)); })) return null;
    var rows = [];
    mine.forEach(function (c) {
      if (!countsToward(c)) return;
      var r = computeCourse(c, { assumed: assumed });
      var g = shownGrade(c, r);
      if (isNum(r.final)) rows.push({ id: c.id, name: c.name, final: r.final, raw: r.raw, shownRaw: g.raw, text: shownGradeText(c, r) });
    });
    if (!rows.length) return null;
    var before = { sum: 0, n: 0 };
    (data.courses || []).forEach(function (c) {
      if (!countsToward(c) || !(c.done || isNum(c.posted))) return;
      var t = terms.filter(function (x) { return x.id === c.termId; })[0];
      if (!t || t.order >= term.order) return;
      var f = computeCourse(c, { assumed: assumed }).final;
      if (isNum(f)) { before.sum += f; before.n++; }
    });
    var termSum = sum(rows.map(function (x) { return x.final; }));
    // Best: the highest final; a higher grade before rounding breaks a tie. Still tied = all of them.
    var topFinal = Math.max.apply(null, rows.map(function (x) { return x.final; }));
    var tops = rows.filter(function (x) { return x.final === topFinal; });
    var topRaw = Math.max.apply(null, tops.map(function (x) { return isNum(x.raw) ? x.raw : -1; }));
    var bestAll = tops.filter(function (x) { return (isNum(x.raw) ? x.raw : -1) >= topRaw - EPS; });
    var best = bestAll[0];
    var buckets = { 10: 0, 9: 0, 8: 0, 7: 0, 6: 0 };
    rows.forEach(function (x) { var f = wholeOf(x.final); buckets[f >= 10 ? 10 : f <= 6 ? 6 : f]++; });
    return {
      average: termSum / rows.length,
      count: rows.length,
      before: before.n ? before.sum / before.n : null,
      after: (before.sum + termSum) / (before.n + rows.length),
      best: best,
      bestAll: bestAll,
      roundedUp: rows.filter(function (x) { return isNum(x.shownRaw) && x.final > x.shownRaw + EPS; }).length,
      buckets: buckets
    };
  }

  // Cumulative average = sum of rounded finals / number of counted courses. Never rounded.
  function summarize(data) {
    var settings = (data && data.settings) || {};
    var courses = ((data && data.courses) || []).filter(countsToward);
    var assumed = defaultAssumed(settings);
    var passing = isNum(settings.passingGrade) ? settings.passingGrade : 6;
    var off = { n: 0, sum: 0 };
    var ip = { n: 0, exp: 0, best: 0, worst: 0, estimates: 0 };
    var perCourse = {};
    courses.forEach(function (c) {
      var r = computeCourse(c, { assumed: assumed });
      perCourse[c.id] = r;
      if (c.done || isNum(c.posted)) {
        if (!isNum(r.final)) return;
        off.n++; off.sum += r.final;
      } else {
        ip.n++;
        var e = isNum(r.expectedFinal) ? r.expectedFinal : roundFinal(assumed, courseThreshold(c));
        ip.exp += e;
        ip.best += isNum(r.bestFinal) ? r.bestFinal : 10;
        ip.worst += isNum(r.worstFinal) ? r.worstFinal : 0;
        if (r.estimate || !isNum(r.expectedFinal)) ip.estimates++;
      }
    });

    var total = isNum(settings.totalCourses) && settings.totalCourses > 0 ? Math.round(settings.totalCourses) : null;
    var future;
    if (total) {
      future = Math.max(0, total - off.n - ip.n);
    } else {
      future = 0;
      (data.terms || []).forEach(function (term) {
        if (!isNum(term.planned) || term.planned <= 0) return;
        var have = courses.filter(function (c) { return c.termId === term.id; }).length;
        future += Math.max(0, Math.round(term.planned) - have);
      });
    }
    var D = off.n + ip.n + future;
    var R = D - off.n;
    var official = off.n ? off.sum / off.n : null;
    var projected = D ? (off.sum + ip.exp + future * assumed) / D : null;
    var worstCum = D ? (off.sum + ip.worst + future * passing) / D : null;
    var bestCum = D ? (off.sum + ip.best + future * 10) / D : null;

    var tiers = (settings.tiers || []).filter(function (t) { return isNum(t.target); }).map(function (tier) {
      var T = tier.target;
      var res = { id: tier.id, name: tier.name, target: T, status: 'out', neededAverage: null, ninesAffordable: null, remaining: R };
      if (!D) { res.status = 'none'; return res; }
      // Integer-safe: compare sums of grades against target x count in hundredths.
      var T100 = Math.round(T * 100);
      if (R > 0) {
        res.neededAverage = (T * D - off.sum) / R;
        var spare = off.sum * 100 + R * 1000 - T100 * D;     // hundredths of a grade to spare with all 10s
        res.ninesAffordable = spare < 0 ? null : Math.min(R, Math.floor(spare / 100 + EPS));
      }
      if (R === 0) res.status = gte(official, T) ? 'secured' : 'out';
      else if (gte(worstCum, T)) res.status = 'secured';
      else if (gte(projected, T)) res.status = 'track';
      else if (gte(bestCum, T)) res.status = 'reachable';
      else res.status = 'out';
      return res;
    });

    return {
      official: official, officialCount: off.n, officialSum: off.sum,
      projected: projected, best: bestCum, worst: worstCum,
      inProgress: ip.n, estimates: ip.estimates, future: future, assumed: assumed,
      denominator: D, remaining: R, totalCourses: total, tiers: tiers, perCourse: perCourse
    };
  }

  function atRisk(course, result, passing) {
    var p = isNum(passing) ? passing : 6;
    if (!result) return false;
    if (isNum(result.expectedFinal) && result.expectedFinal < p) return true;
    if (!course.done && isNum(result.soFar) && roundFinal(result.soFar, result.threshold) < p) return true;
    return false;
  }

  return {
    EPS: EPS,
    isNum: isNum,
    roundFinal: roundFinal,
    minRawFor: minRawFor,
    fmtRaw: fmtRaw,
    fmtFinal: fmtFinal,
    wholeOf: wholeOf,
    shownGrade: shownGrade,
    shownGradeText: shownGradeText,
    fmtAvg: fmtAvg,
    fmtNum: fmtNum,
    parseScore: parseScore,
    parseCategories: parseCategories,
    itemBaseScore: itemBaseScore,
    itemScore: itemScore,
    adjustmentTotal: adjustmentTotal,
    hasPendingAdjustments: hasPendingAdjustments,
    weightSlots: weightSlots,
    hasAltGrading: hasAltGrading,
    altPlace: altPlace,
    altCourse: altCourse,
    computeCourse: computeCourse,
    neededForFinal: neededForFinal,
    neededOnItem: neededOnItem,
    neededTargets: neededTargets,
    withTrialScores: withTrialScores,
    trialMarks: trialMarks,
    courseThreshold: courseThreshold,
    defaultAssumed: defaultAssumed,
    termAverage: termAverage,
    summarize: summarize,
    gradeTrend: gradeTrend,
    absenceStatus: absenceStatus,
    termRecap: termRecap,
    atRisk: atRisk
  };
});
