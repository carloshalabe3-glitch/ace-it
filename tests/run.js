// Ace Compass tests: `node tests/run.js` (or `npm test`). No dependencies.
// Uses made-up courses only. Checks against your real data live outside the repo
// (../ace-it-private/seed.test.js) and run here too when that folder exists.
'use strict';
var path = require('path');
var fs = require('fs');
var G = require('../grades.js');
var Store = require('../store.js');

var passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ok   ' + name); }
  catch (e) { failed++; console.log('  FAIL ' + name + '\n       ' + e.message); }
}
function eq(actual, expected, msg) {
  if (actual !== expected) throw new Error((msg || '') + ' expected ' + JSON.stringify(expected) + ', got ' + JSON.stringify(actual));
}
function near(actual, expected, tol, msg) {
  if (typeof actual !== 'number' || Math.abs(actual - expected) > (tol || 1e-6)) throw new Error((msg || '') + ' expected ~' + expected + ', got ' + actual);
}
function finiteOrNull(x, msg) {
  if (x !== null && !(typeof x === 'number' && isFinite(x))) throw new Error((msg || '') + ' not finite: ' + x);
}

var n = 0;
function item(name, score, extra) {
  var it = { id: 'i' + (++n), name: name, status: score == null ? 'pending' : 'graded', score: score == null ? null : score, adjustments: [] };
  for (var k in extra) it[k] = extra[k];
  return it;
}
function course(cats, extra) {
  var c = { id: 'c' + (++n), termId: 't1', name: 'Test', mode: 'weighted', rounding: { threshold: 5 }, categories: cats, adjustments: [] };
  for (var k in extra) c[k] = extra[k];
  return c;
}
function cat(id, weight, items) { return { id: id, name: id, weight: weight, items: items || [] }; }

console.log('How a course grade is shown');
test('shown grade: an official whole final shows the grade its items add up to', function () {
  var c = course([cat('a', 60, [item('x', 9.5)]), cat('b', 40, [item('y', 9.75)])], { posted: 10, done: true });
  var g = G.shownGrade(c, G.computeCourse(c));
  near(g.raw, 9.6); eq(g.rawText, '9.60'); eq(g.final, 10);
  eq(G.shownGradeText(c, G.computeCourse(c)), '9.60 → 10');
});
test('shown grade: official final only (no items) shows just the final', function () {
  var c = { id: 's1', mode: 'single', rounding: { threshold: 5 }, single: {}, posted: 10, done: true };
  var g = G.shownGrade(c, G.computeCourse(c));
  eq(g.raw, null); eq(g.final, 10); eq(G.shownGradeText(c, G.computeCourse(c)), '10');
});
test('shown grade: an official final with decimals is the raw grade', function () {
  var c = { id: 's2', mode: 'single', rounding: { threshold: 5 }, single: {}, posted: 9.47, done: true };
  eq(G.shownGradeText(c, G.computeCourse(c)), '9.47 → 9');
  var w = course([cat('a', 100, [item('x', 8)])], { posted: 9.6, done: true });
  eq(G.shownGradeText(w, G.computeCourse(w)), '9.60 → 10');
});
test('shown grade: items still pending or a different official final → just the final', function () {
  var p = course([cat('a', 50, [item('x', 9.6)]), cat('b', 50, [item('y', null)])], { posted: 10, done: true });
  eq(G.shownGradeText(p, G.computeCourse(p)), '10');
  var d = course([cat('a', 100, [item('x', 8.2)])], { posted: 10, done: true });
  eq(G.shownGradeText(d, G.computeCourse(d)), '10');
});
test('shown grade: a whole raw from items keeps its raw; a whole estimate does not', function () {
  var w = course([cat('a', 100, [item('x', 10)])], { done: true });
  eq(G.shownGradeText(w, G.computeCourse(w)), '10.00 → 10');
  var s = { id: 's3', mode: 'single', rounding: { threshold: 5 }, single: { expected: 9 } };
  eq(G.shownGradeText(s, G.computeCourse(s)), '9');
  var ip = course([cat('a', 50, [item('x', 9.62)]), cat('b', 50, [item('y', null)])]);
  eq(G.shownGradeText(ip, G.computeCourse(ip)), '9.62 → 10');
});
test('recap: rounded-up count and best text use the shown grade', function () {
  var d = { settings: {}, terms: [{ id: 't1', order: 1 }], courses: [
    course([cat('a', 100, [item('x', 9.6)])], { posted: 10, done: true, counts: true }),
    { id: 's4', termId: 't1', name: 'S', mode: 'single', rounding: { threshold: 5 }, single: {}, posted: 9, done: true, counts: true }
  ] };
  var rc = G.termRecap(d, 't1');
  eq(rc.roundedUp, 1); eq(rc.best.text, '9.60 → 10');
});

console.log('Rounding');
test('rule .5: 8.49 -> 8, 8.50 -> 9, 9.49 -> 9, 9.50 -> 10', function () {
  eq(G.roundFinal(8.49, 5), 8); eq(G.roundFinal(8.5, 5), 9); eq(G.roundFinal(9.49, 5), 9); eq(G.roundFinal(9.5, 5), 10);
});
test('rule .6: 8.59 -> 8, 8.60 -> 9, 8.5 -> 8', function () {
  eq(G.roundFinal(8.59, 6), 8); eq(G.roundFinal(8.6, 6), 9); eq(G.roundFinal(8.5, 6), 8);
});
test('floating-point noise at the threshold still rounds up', function () {
  eq(G.roundFinal(8.4999999999, 5), 9);
  eq(G.roundFinal(0.1 * 3 * 10 + 5.5, 5), 9); // 8.500000000000002
  eq(G.roundFinal((0.7 + 0.1) * 10 + 0.6, 6), 9); // 8.6 via 7.999999999999999 + 0.6
  eq(G.roundFinal(10, 5), 10); eq(G.roundFinal(0, 5), 0);
});
test('display: two decimals, never a misleading one', function () {
  eq(G.fmtRaw(9.6549, 5), '9.65');
  eq(G.fmtRaw(9.4975, 5), '9.498');
  eq(G.fmtRaw(8.5, 5), '8.50');
  eq(G.fmtAvg(9.4975), '9.49');
  eq(G.fmtAvg(64 / 7), '9.14');
  eq(G.fmtAvg(null), '–');
});

test('display: a grade in whole hundredths shows as itself and agrees with its rounding', function () {
  // Counting numbers step through hundredths, so every step must be safe to show.
  [5, 6].forEach(function (t) {
    for (var i = 0; i <= 1000; i++) {
      var q = i / 100;
      eq(G.fmtRaw(q, t), q.toFixed(2), 'fmtRaw ' + q);
      eq(G.roundFinal(parseFloat(G.fmtRaw(q, t)), t), G.roundFinal(q, t), 'rounding ' + q);
    }
  });
});
test('display: an average on its way between two values is never shown above itself', function () {
  for (var i = 0; i <= 400; i++) {
    var x = 9 + i / 400 + 1 / 3000;
    if (parseFloat(G.fmtAvg(x)) > x + 1e-9) throw new Error('fmtAvg rounded ' + x + ' up to ' + G.fmtAvg(x));
  }
});

console.log('Needed grade');
test('minimum raw for a 9: 8.50 under .5, 8.60 under .6; a 10 needs 9.5 / 9.6', function () {
  eq(G.minRawFor(9, 5), 8.5); eq(G.minRawFor(9, 6), 8.6); eq(G.minRawFor(10, 5), 9.5); eq(G.minRawFor(10, 6), 9.6);
});
test('needed average on the pending weight', function () {
  // 80% graded at 9.0 (7.2 points); for a 9 (8.5) need (8.5 - 7.2) / 0.2 = 6.5 on the rest
  var c = course([cat('a', 80, [item('x', 9)]), cat('b', 20, [item('p', null)])]);
  var need = G.neededForFinal(c, 9);
  eq(need.status, 'needed'); near(need.average, 6.5);
  eq(G.neededForFinal(c, 10).status, 'impossible'); near(G.neededForFinal(c, 10).average, 11.5);
});
test('needed: secured and impossible', function () {
  var c = course([cat('a', 80, [item('x', 10)]), cat('b', 20, [item('p', null)])]);
  eq(G.neededForFinal(c, 8).status, 'secured');
  var low = course([cat('a', 80, [item('x', 5)]), cat('b', 20, [item('p', null)])]);
  eq(G.neededForFinal(low, 10).status, 'impossible');
});

console.log('Weighted courses');
test('try grades marks: the grade a pending piece needs for each final', function () {
  // 75% graded at 9.8 (7.35 points); the last 25% decides: a 10 needs 9.50 raw -> (9.5 - 7.35) / 0.25 = 8.6
  var c = course([cat('a', 75, [item('x', 9.8)]), cat('b', 25, [item('p', null)])]);
  var key = c.categories[1].items[0].id;
  var marks = G.trialMarks(c, {}, key, 9.8);
  var byF = {}; marks.forEach(function (m) { byF[m.final] = m.at; });
  near(byF[10], 8.6); near(byF[9], 4.6); near(byF[8], 0.6);
  eq(byF[7], undefined);                 // a 7 can't happen: even a 0 gives 7.35 -> 7 (already there)
  eq(G.roundFinal(7.35 + 0.25 * byF[10], 5), 10);
  eq(G.roundFinal(7.35 + 0.25 * (byF[10] - 0.01), 5), 9);
  // with the .6 rule the 10 sits higher: (9.6 - 7.35) / 0.25 = 9.0
  var c6 = course([cat('a', 75, [item('x', 9.8)]), cat('b', 25, [item('p2', null)])], { rounding: { threshold: 6 } });
  near(G.trialMarks(c6, {}, c6.categories[1].items[0].id, 9.8).filter(function (m) { return m.final === 10; })[0].at, 9);
  eq(G.trialMarks(course([]), {}, 'none', 9).length, 0);
});

test('try grades: made-up scores on pending work, never touching the course', function () {
  var c = course([cat('a', 60, [item('x', 9)]), cat('b', 40, [item('p1', null), item('p2', null)])]);
  var p1 = c.categories[1].items[0].id;
  var now = G.computeCourse(c);
  near(now.expected, 9);
  var tried = G.withTrialScores(c, (function () { var o = {}; o[p1] = 10; return o; })(), now.expectedPending);
  near(G.computeCourse(tried).expected, 9.2);          // the untried 20% stays at today's 9
  eq(c.categories[1].items[0].status, 'pending');      // the real course is unchanged
  var empty = course([cat('a', 60, [item('x', 9)]), cat('b', 40, [])]);
  var t2 = G.withTrialScores(empty, { 'cat:b': 8 }, 9);
  var r2 = G.computeCourse(t2);
  near(r2.expected, 8.6); near(r2.pendingWeight, 0);
  near(G.computeCourse(G.withTrialScores(c, { nope: 3 }, 9)).expected, 9);
});

test('needed rows: expected, one next to it, and the floor', function () {
  var list = function (e, b, w, p) { return G.neededTargets({ expectedFinal: e, bestFinal: b, worstFinal: w }, p == null ? 6 : p).join(','); };
  eq(list(10, 10, 8), '10,9,8');      // already a 10: show the one below instead
  eq(list(9, 10, 3), '10,9,6');       // nothing locked in yet: floor is passing
  eq(list(9, 10, 9), '10,9');         // floor is the expected grade: no repeat
  eq(list(null, 10, 0), '10,9,6');    // no expected grade yet
});

test('needed on one pending item, others at your average', function () {
  // 60% graded at 9; two pending items of 20% each. Expected-case average = 9.
  // For a 9 (8.5): 540 + 20*9 + 20*x >= 850 -> x >= 6.5. For a 10 (9.5): x >= 11.5 -> impossible.
  var c = course([cat('a', 60, [item('x', 9)]), cat('b', 40, [item('p1', null), item('p2', null)])]);
  var p1 = c.categories[1].items[0].id;
  var n9 = G.neededOnItem(c, p1, 9);
  eq(n9.status, 'needed'); near(n9.score, 6.5);
  eq(G.neededOnItem(c, p1, 10).status, 'impossible');
  near(G.neededOnItem(c, p1, 8).score, 1.5);
  eq(G.neededOnItem(c, p1, 7).status, 'secured');
  eq(G.neededOnItem(c, 'nope', 9).status, 'na');
});


test('grade so far is normalized by the graded weight', function () {
  var c = course([cat('hw', 30, [item('h1', 10), item('h2', 9)]), cat('ex', 50, [item('e1', 8)]), cat('fp', 20, [])]);
  var r = G.computeCourse(c);
  near(r.gradedWeight, 80); near(r.earned, 30 * 9.5 + 50 * 8); near(r.soFar, (285 + 400) / 80);
  near(r.best, (685 + 200) / 100); near(r.worst, 6.85); near(r.expected, (685 + 20 * (685 / 80)) / 100);
});
test('custom item weights within a category (two exams at 30%)', function () {
  var c = course([cat('ex', 60, [item('e1', 9, { weight: 30 }), item('e2', null, { weight: 30 })]), cat('pr', 40, [item('p', 10)])]);
  var r = G.computeCourse(c);
  near(r.gradedWeight, 70); near(r.pendingWeight, 30); near(r.soFar, (270 + 400) / 70);
});
test('x out of y converts to 0-10', function () {
  var s = G.parseScore('17/20'); near(s.score, 8.5); eq(s.points, 17); eq(s.max, 20);
  near(G.parseScore('8,9').score, 8.9); near(G.parseScore('89%').score, 8.9);
  eq(G.parseScore('11'), null); eq(G.parseScore('abc'), null); eq(G.parseScore(''), null);
  var c = course([cat('a', 100, [item('x', null, { status: 'graded', points: 45, max: 50 })])]);
  near(G.computeCourse(c).soFar, 9);
});
test('owed points only count once confirmed', function () {
  var owed = [{ id: 'a', label: '+1 owed', points: 1, confirmed: false }];
  var c = course([cat('a', 100, [item('x', 8, { adjustments: owed })])]);
  var r = G.computeCourse(c);
  near(r.soFar, 8); near(r.withOwed, 9);
  owed[0].confirmed = true;
  near(G.computeCourse(c).soFar, 9);
  var capped = course([cat('a', 100, [item('x', 9.5, { adjustments: [{ id: 'b', points: 1, confirmed: true }] })])]);
  near(G.computeCourse(capped).soFar, 10);
});
test('expected case uses the course average or a number you set', function () {
  var c = course([cat('a', 50, [item('x', 8)]), cat('b', 50, [])]);
  near(G.computeCourse(c).expected, 8);
  c.expectedPending = 10;
  near(G.computeCourse(c).expected, 9);
});
test('alternative grading: same categories with other weights (the old split)', function () {
  var c = course([cat('ex', 80, [item('e', 10)]), cat('hw', 20, [item('h', 6)])]);
  c.altGrading = { categories: [{ id: 'ex', name: 'ex', weight: 90 }, { id: 'hw', name: 'hw', weight: 10 }], place: {} };
  var a = G.computeCourse(c), b = G.computeCourse(G.altCourse(c));
  near(a.expected, 9.2); near(b.expected, 9.6);
  eq(a.expectedFinal, 9); eq(b.expectedFinal, 10);
  eq(G.altCourse(course([cat('x', 100, [])])), null);
});
test('alternative grading: pull the project out of a one-category course', function () {
  // Now: Tasks 100% holds 3 tasks and the project. Option B: Tasks 60, Project 40.
  var c = course([cat('t', 100, [item('t1', 10), item('t2', 9), item('t3', 8), item('pr', 6)])]);
  c.altGrading = { categories: [{ id: 't', name: 'Tasks', weight: 60 }, { id: 'p', name: 'Project', weight: 40 }], place: {} };
  c.altGrading.place[c.categories[0].items[3].id] = 'p';
  near(G.computeCourse(c).expected, 8.25);                 // (10 + 9 + 8 + 6) / 4
  var b = G.computeCourse(G.altCourse(c));
  near(b.expected, 0.6 * 9 + 0.4 * 6);                     // 7.8
  eq(b.expectedFinal, 8);
  // items with no choice follow the copy of their own category; a new item lands there too
  c.categories[0].items.push(item('t4', 10));
  near(G.computeCourse(G.altCourse(c)).expected, 0.6 * 9.25 + 0.4 * 6);
  // an empty alternative category is one pending slot
  delete c.altGrading.place[c.categories[0].items[3].id];
  c.altGrading.categories.push({ id: 'q', name: 'Quiz', weight: 0 });
  c.altGrading.categories[1].weight = 40;
  var r = G.computeCourse(G.altCourse(c));
  eq(r.pendingSlots.length, 1); eq(r.pendingSlots[0].cat.name, 'Project');
});
test('alternative grading: custom item weights scale, or split equally once moved', function () {
  var c = course([cat('ex', 60, [Object.assign(item('e1', 9), { weight: 30 }), Object.assign(item('e2', 7), { weight: 30 })]), cat('pr', 40, [item('p', 10)])]);
  c.altGrading = { categories: [{ id: 'ex', name: 'Exams', weight: 50 }, { id: 'pr', name: 'Project', weight: 50 }], place: {} };
  var r = G.computeCourse(G.altCourse(c));
  eq(r.warnings.length, 0);
  near(r.expected, (25 * 9 + 25 * 7 + 50 * 10) / 100);
  c.altGrading.place[c.categories[0].items[1].id] = 'pr';   // e2 now shares Project with p
  near(G.computeCourse(G.altCourse(c)).expected, (50 * 9 + 25 * 7 + 25 * 10) / 100);
});
test('quick category entry', function () {
  var cats = G.parseCategories('Exams 60% / Homework 40');
  eq(cats.length, 2); eq(cats[0].name, 'Exams'); eq(cats[0].weight, 60); eq(cats[1].weight, 40);
  eq(G.parseCategories('Exercises+Homework 30, Exams 50, Final project 20').length, 3);
});
test('single-grade course is an estimate with a range', function () {
  var c = { id: 's', termId: 't1', mode: 'single', rounding: { threshold: 5 }, single: { expected: 9, low: 8.6, high: 9.8 }, adjustments: [] };
  var r = G.computeCourse(c);
  eq(r.estimate, true); eq(r.expectedFinal, 9); eq(r.worstFinal, 9); eq(r.bestFinal, 10);
});

console.log('Cumulative and tiers');
function finished(grade, termId) { return { id: 'f' + (++n), termId: termId || 't1', mode: 'single', done: true, posted: grade, rounding: { threshold: 5 }, adjustments: [] }; }
test('cumulative = sum of rounded finals / count, unrounded', function () {
  var data = { settings: Store.defaultSettings(), terms: [{ id: 't1' }], courses: [8, 10, 9, 10, 8, 9, 10].map(function (g) { return finished(g); }) };
  var s = G.summarize(data);
  near(s.official, 64 / 7); eq(G.fmtAvg(s.official), '9.14');
});
test('9.47 does not reach a 9.5 tier', function () {
  // 100 courses summing to 947
  var grades = []; for (var i = 0; i < 100; i++) grades.push(i < 47 ? 10 : 9);
  var settings = Store.defaultSettings();
  var data = { settings: settings, terms: [{ id: 't1' }], courses: grades.map(function (g) { return finished(g); }) };
  var s = G.summarize(data);
  near(s.official, 9.47);
  var honors = s.tiers.filter(function (t) { return t.id === 'honors'; })[0];
  eq(honors.status, 'out');
  eq(s.tiers.filter(function (t) { return t.id === 'ideal'; })[0].status, 'secured');
});
test('needed average across remaining courses and 9s you can afford', function () {
  var settings = Store.defaultSettings(); settings.totalCourses = 10;
  var data = { settings: settings, terms: [{ id: 't1' }], courses: [10, 10, 10, 10, 9].map(function (g) { return finished(g); }) };
  var s = G.summarize(data);
  eq(s.remaining, 5); eq(s.future, 5);
  var honors = s.tiers.filter(function (t) { return t.id === 'honors'; })[0];
  near(honors.neededAverage, (95 - 49) / 5);  // 9.2
  eq(honors.ninesAffordable, 4);              // 49 + 46 = 95 -> 9.5 exactly
  var goal = s.tiers.filter(function (t) { return t.id === 'goal'; })[0];
  eq(goal.ninesAffordable, 5);
});
test('a summer course moves a course out of the future pool, total stays', function () {
  var settings = Store.defaultSettings(); settings.totalCourses = 10;
  var base = { settings: settings, terms: [{ id: 't1' }, { id: 's1' }], courses: [finished(10)] };
  eq(G.summarize(base).future, 9);
  base.courses.push(finished(10, 's1'));
  var s = G.summarize(base);
  eq(s.future, 8); eq(s.denominator, 10);
});
test('pass/fail courses are left out', function () {
  var c = finished(6); c.counts = false;
  var data = { settings: Store.defaultSettings(), terms: [{ id: 't1' }], courses: [finished(10), c] };
  near(G.summarize(data).official, 10);
});

console.log('Empty data');
test('nothing divides by zero with no data at all', function () {
  var s = G.summarize(Store.freshData());
  eq(s.official, null); eq(s.projected, null); eq(s.denominator, 0);
  s.tiers.forEach(function (t) { eq(t.status, 'none'); finiteOrNull(t.neededAverage); });
});
test('a term with no courses, a course with no categories, items all pending', function () {
  var data = Store.freshData();
  data.terms.push({ id: 't1', planned: 3 });
  var s = G.summarize(data);
  eq(s.future, 3); finiteOrNull(s.projected); eq(s.official, null);
  eq(G.termAverage(data, 't1').average, null);
  var empty = G.computeCourse(course([]));
  eq(empty.soFar, null); eq(empty.expected, null); eq(empty.final, null);
  var pend = G.computeCourse(course([cat('a', 100, [item('x', null)])]));
  eq(pend.soFar, null); near(pend.best, 10); near(pend.worst, 0); eq(pend.expected, null);
  var withAssumed = G.computeCourse(course([cat('a', 100, [item('x', null)])]), { assumed: 9 });
  near(withAssumed.expected, 9);
  var zero = G.computeCourse(course([cat('a', 0, [item('x', 9)])]));
  eq(zero.soFar, null); eq(zero.final, null);
  eq(G.neededForFinal(course([]), 9).status, 'na');
});

console.log('Storage');
test('done-but-ungraded mark survives saving, and clears once graded', function () {
  var d = Store.migrate({ terms: [{ id: 't1' }], courses: [{ id: 'c1', termId: 't1', name: 'X', mode: 'weighted', categories: [{ id: 'g', name: 'A', weight: 100, items: [
    { id: 'i1', name: 'Exam', status: 'pending', done: true }, { id: 'i2', name: 'Quiz', status: 'graded', score: 9, done: true }, { id: 'i3', name: 'HW', status: 'pending' }] }] }] });
  var items = d.courses[0].categories[0].items;
  eq(items[0].done, true); eq(items[1].done, false); eq(items[2].done, false);
});

test('fresh data has the current schema and default tiers', function () {
  var d = Store.freshData();
  eq(d.schemaVersion, Store.SCHEMA_VERSION); eq(d.settings.tiers.length, 4); eq(d.settings.totalCourses, null);
});
test('v1 alternative split becomes an alternative grading; notes are kept', function () {
  var d = Store.migrate({ schemaVersion: 1, terms: [{ id: 't1' }], courses: [
    { id: 'c1', termId: 't1', name: 'X', mode: 'weighted', weightsUnconfirmed: true, altWeights: { a: 50, b: 'x' },
      categories: [{ id: 'a', name: 'Exams', weight: 60, items: [] }, { id: 'b', name: 'Project', weight: 40, items: [] }] },
    { id: 'c2', termId: 't1', name: 'Y', mode: 'weighted', weightsUnconfirmed: false, altWeights: { a: 50 }, categories: [{ id: 'a', name: 'A', weight: 100, items: [] }],
      note: { text: '  Prof may add +1  ', at: 5 } },
    { id: 'c3', termId: 't1', name: 'Z', mode: 'weighted', categories: [], note: { text: '   ' } }] });
  eq(d.schemaVersion, Store.SCHEMA_VERSION);
  var ag = d.courses[0].altGrading;
  eq(ag.categories.length, 2); eq(ag.categories[0].weight, 50); eq(ag.categories[1].weight, 40); eq(ag.categories[1].name, 'Project');
  eq(d.courses[0].altWeights, undefined); eq(d.courses[0].weightsUnconfirmed, undefined);
  eq(d.courses[1].altGrading, null);                        // the split was switched off
  eq(d.courses[1].note.text, '  Prof may add +1  '); eq(d.courses[1].note.at, 5);
  eq(d.courses[2].note, null);
  // a choice that points at a category that's gone is dropped
  var e = Store.migrate({ schemaVersion: 2, terms: [{ id: 't1' }], courses: [{ id: 'c', termId: 't1', name: 'C', mode: 'weighted', categories: [],
    altGrading: { categories: [{ id: 'p', name: 'P', weight: 40 }], place: { i1: 'p', i2: 'gone' } } }] });
  eq(e.courses[0].altGrading.place.i1, 'p'); eq(e.courses[0].altGrading.place.i2, undefined);
});
test('quick reminders: v2 data gets an empty list; bad ones are dropped, gone courses unlinked', function () {
  var d = Store.migrate({ schemaVersion: 2, terms: [{ id: 't1' }], courses: [{ id: 'c1', termId: 't1', name: 'X', mode: 'weighted', categories: [] }] });
  eq(d.schemaVersion, Store.SCHEMA_VERSION); eq(d.reminders.length, 0);
  var e = Store.migrate({ schemaVersion: 3, terms: [{ id: 't1' }], courses: [{ id: 'c1', termId: 't1', name: 'X', mode: 'weighted', categories: [] }],
    reminders: [{ id: 'r1', text: '  Buy lab coat ', date: '2026-12-05', courseId: 'c1' }, { id: 'r2', text: 'Essay', date: 'soon', courseId: 'gone' }, { id: 'r3', text: '   ' }, null] });
  eq(e.reminders.length, 2);
  eq(e.reminders[0].text, 'Buy lab coat'); eq(e.reminders[0].date, '2026-12-05'); eq(e.reminders[0].courseId, 'c1');
  eq(e.reminders[1].date, null); eq(e.reminders[1].courseId, null);
  eq(Store.freshData().reminders.length, 0);
});
test('grade trend: needs 3 grades, follows dates then entry order, reads the direction', function () {
  function it(id, score, date) { return { id: id, name: id, status: 'graded', score: score, points: null, max: null, date: date || null, weight: null, adjustments: [] }; }
  var c = { categories: [{ id: 'a', items: [it('i_seed3', 9), it('i_seed1', 7)] }, { id: 'b', items: [{ id: 'p', name: 'p', status: 'pending', adjustments: [] }] }] };
  eq(G.gradeTrend(c), null);
  c.categories[1].items.push(it('i_seed2', 8));
  var t = G.gradeTrend(c);
  eq(t.points.map(function (p) { return p.id; }).join(','), 'i_seed1,i_seed2,i_seed3');
  eq(t.dir, 'up');
  // a dated item sorts by its date; new ids carry the time they were made
  var later = 'i_' + (Date.parse('2026-12-01T00:00:00Z')).toString(36) + 'abcde';
  c.categories[0].items.push(it(later, 6), it('x', 5, '2026-11-15'));
  t = G.gradeTrend(c);
  eq(t.points.map(function (p) { return p.id; }).slice(-2).join(','), 'x,' + later);
  eq(t.dir, 'down');
  near(G.gradeTrend({ categories: [{ items: [it('a1', 9), it('a2', 9.1), it('a3', 9)] }] }).change, -0.05);
  eq(G.gradeTrend({ categories: [{ items: [it('a1', 9), it('a2', 9.1), it('a3', 9)] }] }).dir, 'flat');
});
test('absence status levels', function () {
  eq(G.absenceStatus(null), null);
  eq(G.absenceStatus({ limit: null, count: 4 }).left, null);
  eq(G.absenceStatus({ limit: 6, count: 3 }).level, 'ok');
  eq(G.absenceStatus({ limit: 6, count: 5 }).level, 'close');
  eq(G.absenceStatus({ limit: 6, count: 6 }).level, 'limit');
  eq(G.absenceStatus({ limit: 6, count: 7 }).level, 'over');
  var d = Store.migrate({ schemaVersion: 3, terms: [{ id: 't1' }], courses: [
    { id: 'c1', termId: 't1', name: 'X', mode: 'weighted', categories: [], absences: { limit: 6.4, count: -2 } },
    { id: 'c2', termId: 't1', name: 'Y', mode: 'weighted', categories: [] }] });
  eq(d.schemaVersion, Store.SCHEMA_VERSION); eq(d.courses[0].absences.limit, 6); eq(d.courses[0].absences.count, 0); eq(d.courses[1].absences, null);
});
test('term recap: only for a finished term; cumulative before and after, best, rounded up', function () {
  var d = { settings: {}, terms: [{ id: 't1', order: 1 }, { id: 't2', order: 2 }], courses: [
    { id: 'a', termId: 't1', name: 'A', mode: 'single', counts: true, done: true, posted: 8, categories: [], adjustments: [], rounding: { threshold: 5 } },
    { id: 'b', termId: 't2', name: 'B', mode: 'single', counts: true, done: true, posted: 10, categories: [], adjustments: [], rounding: { threshold: 5 } },
    { id: 'c', termId: 't2', name: 'C', mode: 'weighted', counts: true, done: true, posted: null, rounding: { threshold: 5 }, adjustments: [],
      categories: [{ id: 'g', name: 'G', weight: 100, items: [{ id: 'i', name: 'i', status: 'graded', score: 8.6, adjustments: [] }] }] }] };
  var r = G.termRecap(d, 't2');
  eq(r.count, 2); eq(r.average, 9.5); eq(r.before, 8); near(r.after, 9);
  eq(r.best.name, 'B'); eq(r.bestAll.length, 1); eq(r.roundedUp, 1);
  // a tie the raw grade can't break lists every class; one it can break picks the higher raw
  d.courses.push({ id: 'e', termId: 't2', name: 'E', mode: 'single', counts: true, done: true, posted: 10, categories: [], adjustments: [], rounding: { threshold: 5 } });
  eq(G.termRecap(d, 't2').bestAll.map(function (x) { return x.name; }).join(','), 'B,E');
  d.courses[2].categories[0].items[0].score = 9.7;
  d.courses[1].posted = null; d.courses[1].mode = 'weighted'; d.courses[1].categories = [{ id: 'g', name: 'G', weight: 100, items: [{ id: 'j', name: 'j', status: 'graded', score: 9.6, adjustments: [] }] }];
  d.courses[3].posted = null; d.courses[3].mode = 'weighted'; d.courses[3].categories = [{ id: 'g', name: 'G', weight: 100, items: [{ id: 'k', name: 'k', status: 'graded', score: 9.9, adjustments: [] }] }];
  eq(G.termRecap(d, 't2').bestAll.map(function (x) { return x.name; }).join(','), 'E');
  d.courses.pop(); d.courses[2].categories[0].items[0].score = 8.6;
  d.courses[1].mode = 'single'; d.courses[1].posted = 10; d.courses[1].categories = []; eq(r.buckets[10], 1); eq(r.buckets[9], 1);
  d.courses[2].done = false;
  eq(G.termRecap(d, 't2'), null);
  eq(G.termRecap(d, 't1').before, null);
});
test('unversioned data migrates to the current schema', function () {
  var d = Store.migrate({ terms: [{ id: 't1', label: 'S1' }], courses: [{ id: 'c1', termId: 't1', name: 'X', mode: 'single', posted: 9 }] });
  eq(d.schemaVersion, Store.SCHEMA_VERSION); eq(d.courses.length, 1); eq(d.courses[0].rounding.threshold, 5);
});
test('a backup from a newer app version is refused, not mangled', function () {
  var threw = false;
  try { Store.migrate({ schemaVersion: 999, terms: [], courses: [] }); } catch (e) { threw = e.message === 'newer-version'; }
  eq(threw, true);
});
test('backup round trip', function () {
  var d = Store.freshData(); d.terms.push({ id: 't1', label: 'S1', kind: 'semester' });
  var back = Store.parseBackup(Store.exportBackup(Store.normalize(d)));
  eq(back.terms.length, 1); eq(back.onboarded, true);
  var bad = false; try { Store.parseBackup('{"hello":1}'); } catch (e) { bad = e.message === 'not-backup'; }
  eq(bad, true);
});

console.log('Languages');
var I18N = require('../i18n.js');
require('../i18n-es.js');
test('English is left exactly as written', function () {
  I18N.setLang('en'); eq(I18N.tr('Enter final grades'), 'Enter final grades');
});
test('Spanish: exact strings, patterns, spacing kept, numbers untouched', function () {
  I18N.setLang('es');
  eq(I18N.tr('Overview'), 'Resumen');
  eq(I18N.tr('  Settings '), '  Ajustes ');
  eq(I18N.tr('9.57'), '9.57');
  eq(I18N.tr('1 course'), '1 materia'); eq(I18N.tr('7 courses'), '7 materias');
  eq(I18N.tr('Semester 2'), 'Semestre 2');
  eq(I18N.tr('Something brand new'), 'Something brand new');   // unknown text stays as it was
  I18N.setLang('en');
});
test('names the person typed are never translated', function () {
  I18N.setLang('es');
  I18N.setUserText(['Overview', 'Exams']);
  eq(I18N.tr('Overview'), 'Overview');
  I18N.setUserText([]);
  eq(I18N.tr('Overview'), 'Resumen');
  I18N.setLang('en');
});

test('item name suggestions: one of a category, in Spanish and English', function () {
  var es = { 'Parciales': 'Parcial', 'Exámenes parciales': 'Examen parcial', 'Actividades': 'Actividad', 'Tareas': 'Tarea',
    'Tareas de los viernes': 'Tarea de los viernes', 'Entregables': 'Entregable', 'Reportes': 'Reporte', 'Evaluaciones': 'Evaluación',
    'Quizzes': 'Quiz', 'Clases': 'Clase', 'Controles': 'Control', 'Análisis de casos': 'Análisis de casos', 'Participación': 'Participación',
    'Puntos extras': 'Punto extra', 'EXÁMENES': 'EXAMEN',
    // English names in a Spanish app
    'Exams': 'Exam', 'Final exams': 'Final exam', 'Activities': 'Activity', 'Classes': 'Class', 'Labs': 'Lab', 'Project': 'Project' };
  Object.keys(es).forEach(function (k) { eq(I18N.singular(k, 'es'), es[k]); });
  var en = { 'Exams': 'Exam', 'Quizzes': 'Quiz', 'Activities': 'Activity', 'Classes': 'Class', 'Final exams': 'Final exam',
    'Homework': 'Homework', 'Analysis': 'Analysis', 'Bonus': 'Bonus', 'Exercises': 'Exercise', 'Midterms': 'Midterm',
    'Rules': 'Rule', 'Sources': 'Source', 'Slides': 'Slide', 'Tareas': 'Tarea' };
  Object.keys(en).forEach(function (k) { eq(I18N.singular(k, 'en'), en[k]); });
});
test('Spanish: What if goals, expected grade, categories, gauge tip', function () {
  I18N.setLang('es');
  eq(I18N.tr('short by 3 points'), 'faltan 3 puntos'); eq(I18N.tr('short by 1 point'), 'falta 1 punto');
  eq(I18N.tr('then needs'), 'luego necesita'); eq(I18N.tr('then needs 9.50 · all 9s ok'), 'luego necesita 9.50 · puros 9 bien');
  eq(I18N.tr('My average (9.69)'), 'Mi promedio (9.69)'); eq(I18N.tr('Assumed (9)'), 'Supuesta (9)');
  eq(I18N.tr('Exams 60 / Homework 40'), 'Exámenes 60 / Tareas 40');
  eq(I18N.tr('Now 9.80 · projected 9.75 · can finish 9.1–9.8'), 'Ahora 9.80 · proyectado 9.75 · puedes terminar entre 9.1 y 9.8');
  eq(I18N.tr('Now in Semester 2'), 'Ahora en Semester 2');
  eq(I18N.tr('Remove category 2'), 'Quitar categoría 2'); eq(I18N.tr('Remove Exams'), 'Quitar Exams');
  I18N.setLang('en');
});
test('Spanish: example term dates', function () {
  I18N.setLang('es');
  eq(I18N.tr('Jan–May 2027'), 'Ene–May 2027'); eq(I18N.tr('Aug–Dec 2026'), 'Ago–Dic 2026'); eq(I18N.tr('Jun–Jul 2027'), 'Jun–Jul 2027');
  I18N.setLang('en');
});

console.log('No rounding');
test('no rounding: the final is the grade, cut to two decimals', function () {
  eq(G.roundFinal(8.768, 0), 8.76); eq(G.roundFinal(9.5, 0), 9.5); eq(G.roundFinal(10, 0), 10);
  eq(G.roundFinal(0.29, 0), 0.29); eq(G.roundFinal(8.4999999999, 0), 8.5);
  eq(G.minRawFor(9, 0), 9); eq(G.fmtRaw(9.625, 0), '9.62');
  eq(G.fmtFinal(8.76), '8.76'); eq(G.fmtFinal(9.5), '9.50'); eq(G.fmtFinal(10), '10'); eq(G.fmtFinal(9.3), '9.30');
});
test('no rounding: a course shows just its grade, no arrow', function () {
  var c = course([cat('a', 60, [item('x', 8.5)]), cat('b', 40, [item('y', 9.15)])], { rounding: { threshold: 0 } });
  var r = G.computeCourse(c);
  near(r.final, 8.76); eq(r.threshold, 0);
  var g = G.shownGrade(c, r);
  eq(g.raw, null); eq(G.shownGradeText(c, r), '8.76');
  var p = course([], { rounding: { threshold: 0 }, posted: 9.5, done: true });
  eq(G.shownGradeText(p, G.computeCourse(p)), '9.50');
});
test('no rounding: averages, chart columns and targets use the grade as is', function () {
  var mk = function (g, t) { return course([cat('a', 100, [item('x', g)])], { rounding: { threshold: t }, done: true, counts: true }); };
  var data = { settings: Store.defaultSettings(), terms: [{ id: 't1', order: 1 }], courses: [mk(8.76, 0), mk(9.5, 0), mk(8.5, 5)] };
  var s = G.summarize(data);
  near(s.official, (8.76 + 9.5 + 9) / 3);
  var rc = G.termRecap(data, 't1');
  eq(rc.buckets[8], 1); eq(rc.buckets[9], 2); eq(rc.roundedUp, 1);
  eq(G.neededTargets({ expectedFinal: 8.76, bestFinal: 9.4, worstFinal: 7.2 }, 6).join(','), '9,8,7');
});
test('no rounding: kept on save, for a course and as the default', function () {
  var d = Store.freshData(); d.settings.defaultThreshold = 0;
  d.terms = [{ id: 't1', name: 'T', order: 1 }];
  d.courses = [{ id: 'a', termId: 't1', name: 'A', rounding: { threshold: 0 } }, { id: 'b', termId: 't1', name: 'B' }];
  var n = Store.normalize(d);
  eq(n.settings.defaultThreshold, 0); eq(n.courses[0].rounding.threshold, 0); eq(n.courses[1].rounding.threshold, 0);
});
test('Spanish: no rounding', function () {
  I18N.setLang('es');
  eq(I18N.tr('No rounding'), 'Sin redondeo'); eq(I18N.tr('None'), 'Ninguno'); eq(I18N.tr('Off'), 'No');
  eq(I18N.tr('8.76 stays 8.76. Nothing is rounded.'), '8.76 queda en 8.76. No se redondea nada.');
  eq(I18N.tr('Counts as 8.76 in your official average.'), 'Cuenta como 8.76 en tu promedio oficial.');
  eq(I18N.tr('The final is 8.76 either way.'), 'La final es 8.76 de cualquier forma.');
  eq(I18N.tr('The final is 8.76 now, 9.1 with option B.'), 'La final es 8.76 ahora y 9.1 con la opción B.');
  eq(I18N.tr('2 with a 9.5'), '2 con 9.5');
  I18N.setLang('en');
});

console.log('Grading systems');
function withSystem(id, fn) {
  G.setSystem(typeof id === 'string' ? G.presetGrading(id) : id);
  try { fn(); } finally { G.setSystem(null); }
}
test('systems: Mexico is the default and unknown settings fall back to it', function () {
  eq(G.system().isMx, true);
  eq(G.normGrading(null).preset, 'mx');
  eq(G.normGrading({ worst: 5, best: 5 }).best, 10);
  eq(G.normGrading({ preset: 'mx', worst: 0, best: 100 }).preset, 'custom');
});
test('US: typing percent, points and letters', function () {
  withSystem('us', function () {
    near(G.parseScore('92').score, 9.2); near(G.parseScore('92.4%').score, 9.24);
    near(G.parseScore('46/50').score, 9.2); eq(G.parseScore('46/50').points, 46);
    near(G.parseScore('a-').score, 9.0); near(G.parseScore('B+').score, 8.7); near(G.parseScore('A−').score, 9.0);
    eq(G.parseScore('101'), null); eq(G.parseScore('Z'), null);
  });
});
test('US: 89.5% rounds to A− with the .5 rule, stays B+ without rounding', function () {
  withSystem('us', function () {
    near(G.roundFinal(8.95, 5), 9.0); eq(G.finalLabel(G.roundFinal(8.95, 5)), 'A−');
    near(G.roundFinal(8.949, 5), 8.9); eq(G.finalLabel(G.roundFinal(8.95, 0)), 'B+');
    near(G.roundFinal(8.96, 6), 9.0); near(G.roundFinal(8.95, 6), 8.9);
    var c = course([cat('a', 100, [item('x', 8.95)])]);
    eq(G.shownGradeText(c, G.computeCourse(c)), '89.5% → A−');
    c.rounding.threshold = 0;
    eq(G.shownGradeText(c, G.computeCourse(c)), '89.50% → B+');
    var p = course([cat('a', 100, [item('x', 9.5)])], { posted: 9.3, done: true });
    eq(G.shownGradeText(p, G.computeCourse(p)), 'A');
  });
});
test('US: GPA weighted by credits, goals in grade points', function () {
  withSystem('us', function () {
    var d = Store.freshData();
    d.terms = [{ id: 't1', order: 0 }];
    d.settings.tiers = [{ id: 'goal', name: 'Goal', target: 3.5 }];
    d.courses = [
      { id: 'a', termId: 't1', name: 'A', mode: 'single', posted: 9.5, done: true, credits: 3 },
      { id: 'b', termId: 't1', name: 'B', mode: 'single', posted: 8.5, done: true, credits: 4 }
    ];
    d = Store.normalize(d);
    var s = G.summarize(d);
    near(s.official, (4 * 3 + 3 * 4) / 7); eq(G.fmtAvg(s.official), '3.42');
    eq(s.tiers[0].status, 'out');
    near(G.termAverage(d, 't1').average, 24 / 7);
    near(G.termRecap(d, 't1').average, 24 / 7);
    eq(G.termRecap(d, 't1').bands.map(function (b) { return b.key + b.count; }).join(' '), 'A1 B1 C0 D0 F0');
    near(G.assumedGrade(d.settings), 9.0);  // goal 3.5 GPA -> A− (3.7) is the lowest letter worth it
  });
});
test('US: what to aim for are letters', function () {
  withSystem('us', function () {
    var c = course([cat('a', 50, [item('x', 8.8)]), cat('b', 50, [item('y', null)])]);
    var r = G.computeCourse(c);
    var t = G.neededTargets(r, 6).map(G.finalLabel);
    eq(t.join(' '), 'A− B+ D−');                     // expected 88% (B+), the next letter up, passing
    near(G.neededForFinal(c, 9.0).average, 9.1);     // 89.5% overall needs 91% on the rest
    var marks = G.trialMarks(c, {}, c.categories[1].items[0].id, null);
    eq(marks.length > 3, true);
    eq(marks.every(function (m) { return G.letterOf(m.final) !== null; }), true);
  });
});
test('percent 0-100: whole percent finals', function () {
  withSystem('pct', function () {
    eq(G.fmtFinal(9.2), '92'); eq(G.fmtRaw(9.243, 5), '92.4'); eq(G.fmtRaw(9.2496, 5), '92.496');  // rounds to 92, so 92.5 would mislead
    near(G.roundFinal(9.25, 5), 9.3); near(G.roundFinal(9.249, 5), 9.2);
    eq(G.fmtAvg(9.2468), '92.4'); eq(G.fmtScore(8.55), '85.5'); eq(G.fmtNeed(8.501), '85.1');
    eq(G.bands(6).map(function (b) { return b.label; }).join(' | '), '90–100 | 80–89 | 70–79 | 60–69 | Below 60');
  });
});
test('0-20: whole finals, .5 rule on its own numbers', function () {
  withSystem('g20', function () {
    near(G.parseScore('15').score, 7.5); near(G.parseScore('14.5').score, 7.25);
    near(G.roundFinal(7.25, 5), 7.5); near(G.roundFinal(7.24, 5), 7.0);
    eq(G.fmtFinal(7.5), '15'); eq(G.fmtRaw(7.24, 5), '14.48');
    eq(G.neededTargets({ expectedFinal: 7.0, worstFinal: 5.5 }, 5).map(G.fmtFinal).join(' '), '15 14 11');
  });
});
test('Germany 1-6: 1 is best, finals in tenths, rounding goes toward the better grade', function () {
  withSystem('de', function () {
    near(G.parseScore('2.3').score, 7.4); near(G.parseScore('1').score, 10); near(G.parseScore('6').score, 0);
    eq(G.parseScore('0.5'), null);
    eq(G.fmtFinal(7.4), '2.3');
    near(G.roundFinal(7.3, 5), 7.4);   // 2.35 -> 2.3
    near(G.roundFinal(7.28, 5), 7.2);  // 2.36 -> 2.4
    eq(G.fmtRaw(7.28, 5), '2.36');
    eq(G.fmtAvg(7.33), '2.34');        // 2.335 cut toward the worse grade
    near(G.deltaFromScale(0.5), 1);
    var c = course([cat('a', 100, [item('x', 7.3)])]);
    eq(G.shownGradeText(c, G.computeCourse(c)), '2.35 → 2.3');
    var t = G.neededTargets({ expectedFinal: 7.0, worstFinal: 4.0 }, 4);
    eq(t.map(G.fmtFinal).join(' '), '2.3 2.7 4.0');
  });
});
test('custom: Chile-like 1-7, passing 4', function () {
  withSystem({ preset: 'custom', worst: 1, best: 7, step: 0.1, dec: 1 }, function () {
    near(G.parseScore('4').score, 5); eq(G.fmtFinal(G.roundFinal(G.fromScale(5.55), 5)), '5.6');
    eq(G.bands(5).length, 5);
  });
});
test('saved data: 1.0.1 data becomes schema 5 on Mexico 0-10, nothing else changes', function () {
  var old = { schemaVersion: 4, onboarded: true, settings: Store.defaultSettings(), terms: [{ id: 't1', order: 0 }],
    courses: [{ id: 'c1', termId: 't1', name: 'X', mode: 'single', single: { expected: 9 } }], reminders: [] };
  var d = Store.migrate(old);
  eq(d.schemaVersion, 5); eq(d.grading.preset, 'mx'); eq('credits' in d.courses[0], false);
  var back = Store.forOlder(d);
  eq(back.schemaVersion, 4); eq('grading' in back, false);
  eq(JSON.stringify(Store.normalize(back).courses), JSON.stringify(d.courses));
  eq(JSON.parse(Store.exportBackup(d)).schemaVersion, 4);
});
test('saved data: credits and another system need 1.1', function () {
  var d = Store.freshData();
  d.grading = G.presetGrading('us');
  d.terms = [{ id: 't1', order: 0 }];
  d.courses = [{ id: 'c1', termId: 't1', name: 'X', credits: 4 }, { id: 'c2', termId: 't1', name: 'Y', credits: -1 }];
  d = Store.normalize(d);
  eq(d.courses[0].credits, 4); eq('credits' in d.courses[1], false);
  eq(d.grading.preset, 'us'); eq(d.grading.letters.length, 12); eq(d.grading.gpa, true);
  eq(Store.forOlder(d), null);
  var b = JSON.parse(Store.exportBackup(d));
  eq(b.schemaVersion, 5);
  var r = Store.parseBackup(JSON.stringify(b));
  eq(r.grading.preset, 'us'); eq(r.courses[0].credits, 4);
  d.grading = G.presetGrading('mx');
  eq(Store.forOlder(d), null);  // credits still there
});
test('saved data: a backup from a newer app version is refused', function () {
  var threw = '';
  try { Store.parseBackup(JSON.stringify({ app: 'ace-it', kind: 'backup', schemaVersion: 6, data: { schemaVersion: 6, terms: [], courses: [] } })); } catch (e) { threw = e.message; }
  eq(threw, 'newer-version');
});
test('systems reset: Mexico again after other systems', function () {
  eq(G.fmtFinal(9), '9'); eq(G.parseScore('92'), null); eq(G.system().isMx, true);
});

console.log('Goals when the system changes');
test('every pair of preset systems is a different system', function () {
  G.PRESET_IDS.forEach(function (a) {
    G.PRESET_IDS.forEach(function (b) { eq(G.sameSystem(G.presetGrading(a), G.presetGrading(b)), a === b, a + ' ' + b); });
  });
});
test('rounding, decimals and letter cutoffs keep the system; a new scale or top GPA changes it', function () {
  var us = G.presetGrading('us');
  function custom(extra) { var g = JSON.parse(JSON.stringify(us)); g.preset = 'custom'; for (var k in extra) g[k] = extra[k]; return g; }
  var cut = custom(); cut.letters[0].min = 95;
  eq(G.sameSystem(us, cut), true, 'cutoffs');
  eq(G.sameSystem(us, custom({ step: 0.5, dec: 2, credits: false })), true, 'rounding');
  eq(G.sameSystem(us, custom({ best: 120 })), false, 'scale');
  eq(G.sameSystem(us, custom({ gpa: false })), false, 'no GPA');
  var top = custom(); top.letters[0].gpa = 5;
  eq(G.sameSystem(us, top), false, 'top GPA');
  eq(G.sameSystem(null, { preset: 'custom', worst: 0, best: 10, step: 0.5 }), true, 'Mexico with half steps');
});

console.log('A+ switch (United States)');
test('off: the United States system is exactly the one before', function () {
  eq(JSON.stringify(G.presetGrading('us')), JSON.stringify(G.presetGrading('us', null)));
  eq(G.presetGrading('us').letters.length, 12); eq(G.presetGrading('us').letters[0].l, 'A');
  eq(G.aPlusOf(G.presetGrading('us')), null); eq(G.aPlusOf(G.presetGrading('mx', 4.3)), null);
  ['mx', 'pct', 'g20', 'de'].forEach(function (id) { eq(JSON.stringify(G.presetGrading(id, 4.3)), JSON.stringify(G.presetGrading(id))); });
});
test('on: A+ from 97%, worth 4.0 or 4.3', function () {
  [4, 4.3].forEach(function (worth) {
    var g = G.presetGrading('us', worth);
    eq(G.aPlusOf(g), worth); eq(g.preset, 'us'); eq(g.letters.length, 13);
    eq(G.aPlusOf(G.normGrading(JSON.parse(JSON.stringify(g)))), worth, 'saved and read back');
    withSystem(g, function () {
      eq(G.finalLabel(9.7), 'A+'); eq(G.finalLabel(9.6), 'A'); eq(G.finalLabel(10), 'A+');
      eq(G.finalLabel(G.roundFinal(9.65, 5)), 'A+'); eq(G.finalLabel(G.roundFinal(9.649, 5)), 'A'); eq(G.finalLabel(G.roundFinal(9.69, 0)), 'A');
      near(G.points(9.7), worth); near(G.points(9.6), 4); near(G.points(9.0), 3.7); eq(G.system().maxPoints, worth);
      near(G.parseScore('A+').score, 9.7); near(G.parseScore('a').score, 9.3);
      eq(G.bands(6).map(function (b) { return b.key; }).join(''), 'ABCDF');
    });
    eq(G.sameSystem(G.presetGrading('us'), g), true, 'the switch keeps the goals');
  });
});
test('A+ saves, backs up and restores', function () {
  var d = Store.freshData(); d.grading = G.presetGrading('us', 4.3);
  eq(G.aPlusOf(Store.normalize(d).grading), 4.3);
  eq(G.aPlusOf(Store.parseBackup(Store.exportBackup(d)).grading), 4.3);
});

console.log('Percent and letter together');
test('a whole percent shows beside its letter', function () {
  withSystem('us', function () {
    var c = course([cat('a', 100, [item('x', 8.9)])]);
    eq(G.shownGradeText(c, G.computeCourse(c)), '89.0% → B+');
    var s = { mode: 'single', rounding: { threshold: 5 }, categories: [], single: { expected: 8.9 } };
    eq(G.shownGradeText(s, G.computeCourse(s)), '89.0% → B+');
  });
});
test('an official final: typed percent shows both, a typed letter is just the letter', function () {
  withSystem('us', function () {
    function text(posted, t) { var c = { mode: 'single', rounding: { threshold: t }, categories: [], single: {}, posted: posted, done: true }; return G.shownGradeText(c, G.computeCourse(c)); }
    eq(text(9.2, 5), '92.0% → A−'); eq(text(9.0, 5), 'A−'); eq(text(G.parseScore('B+').score, 5), 'B+');
    eq(text(9.24, 5), '92.4% → A−'); eq(text(9.2, 0), '92.00% → A−'); eq(text(9.0, 0), 'A−');
  });
});
test('without letters a whole grade is still only itself', function () {
  var s = { mode: 'single', rounding: { threshold: 5 }, categories: [], single: { expected: 9 } };
  eq(G.shownGradeText(s, G.computeCourse(s)), '9');
  withSystem('pct', function () { eq(G.shownGradeText(s, G.computeCourse(s)), '90'); });
  withSystem('g20', function () { eq(G.shownGradeText(s, G.computeCourse(s)), '18'); });
});

var privateTests = path.join(__dirname, '..', '..', 'ace-it-private', 'seed.test.js');
if (fs.existsSync(privateTests)) {
  console.log('Your data (private, outside the repo)');
  require(privateTests)({ test: test, eq: eq, near: near, G: G, Store: Store });
}

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
