// E2 pure algorithm tests. No database needed.   node --test tests/e2.algorithms.test.js
const test = require("node:test");
const assert = require("node:assert/strict");
const iv = require("../E1_Scheduling_Engine/intervals");

const T = (s) => iv.parseDateTime(`2099-06-01 ${s}`);
const I = (a, b) => ({ start: T(a), end: T(b) });

test("date-time parsing and formatting round-trip", () => {
    assert.equal(iv.formatDateTime(iv.parseDateTime("2099-06-01 09:05:00")), "2099-06-01 09:05:00");
    assert.equal(iv.formatDateTime(iv.parseDateTime("2099-06-01T09:05")), "2099-06-01 09:05:00");
    assert.throws(() => iv.parseDateTime("nonsense"), RangeError);
    assert.equal(iv.dayOfWeek(iv.parseDateTime("2099-06-01 00:00")), 1, "2099-06-01 is a Monday");
});

test("overlap rule S1 < E2 AND S2 < E1: truth table", () => {
    const base = I("10:00", "11:00");
    const cases = [
        ["identical", I("10:00", "11:00"), true],
        ["partial overlap at the start", I("09:30", "10:30"), true],
        ["partial overlap at the end", I("10:30", "11:30"), true],
        ["contained", I("10:15", "10:45"), true],
        ["contains", I("09:00", "12:00"), true],
        ["one minute of overlap", I("10:59", "11:30"), true],
        ["back-to-back after (touching)", I("11:00", "12:00"), false],
        ["back-to-back before (touching)", I("09:00", "10:00"), false],
        ["clearly before", I("08:00", "09:00"), false],
        ["clearly after", I("12:00", "13:00"), false]
    ];
    for (const [name, other, expected] of cases) {
        assert.equal(iv.overlaps(base, other), expected, name);
        assert.equal(iv.overlaps(other, base), expected, `${name} (symmetric)`);
    }
});

test("IntervalIndex.query matches brute force on 500 random sets", () => {
    let seed = 12345;
    const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
    for (let round = 0; round < 500; round++) {
        const items = [];
        const n = rnd(25);
        for (let i = 0; i < n; i++) {
            const s = rnd(600);
            items.push({ start: s * 60000, end: (s + 1 + rnd(120)) * 60000, id: i }); // overlapping stored data on purpose
        }
        const index = new iv.IntervalIndex(items);
        for (let k = 0; k < 8; k++) {
            const qs = rnd(700) * 60000;
            const q = { start: qs, end: qs + (1 + rnd(150)) * 60000 };
            const expected = items.filter((x) => iv.overlaps(x, q)).map((x) => x.id).sort((a, b) => a - b);
            const got = index.query(q.start, q.end).map((x) => x.id).sort((a, b) => a - b);
            assert.deepEqual(got, expected, `round ${round}`);
        }
    }
});

test("IntervalIndex edge cases", () => {
    assert.deepEqual(new iv.IntervalIndex([]).query(0, 100), []);
    const idx = new iv.IntervalIndex([I("10:00", "11:00")]);
    assert.equal(idx.query(T("11:00"), T("12:00")).length, 0, "touching end is not a hit");
    assert.equal(idx.query(T("09:00"), T("10:00")).length, 0, "touching start is not a hit");
    assert.equal(idx.query(T("10:59"), T("11:01")).length, 1);
});

test("mergeIntervals joins overlapping and touching intervals", () => {
    const merged = iv.mergeIntervals([I("13:00", "14:00"), I("09:00", "10:00"), I("09:30", "10:30"), I("10:30", "11:00")]);
    assert.deepEqual(merged, [I("09:00", "11:00"), I("13:00", "14:00")]);
    assert.deepEqual(iv.mergeIntervals([]), []);
    const input = [I("10:00", "11:00"), I("10:30", "12:00")];
    iv.mergeIntervals(input);
    assert.deepEqual(input, [I("10:00", "11:00"), I("10:30", "12:00")], "input is not mutated");
});

test("freeGaps", () => {
    const win = [T("09:00"), T("18:00")];
    assert.deepEqual(iv.freeGaps([], ...win), [I("09:00", "18:00")]);
    assert.deepEqual(iv.freeGaps([I("09:00", "18:00")], ...win), [], "fully booked");
    assert.deepEqual(
        iv.freeGaps([I("10:00", "11:00"), I("10:30", "12:00"), I("16:00", "17:00")], ...win),
        [I("09:00", "10:00"), I("12:00", "16:00"), I("17:00", "18:00")]);
    assert.deepEqual(iv.freeGaps([I("07:00", "09:30"), I("17:30", "20:00")], ...win), [I("09:30", "17:30")], "bookings sticking out of the window");
    assert.deepEqual(iv.freeGaps([I("06:00", "08:00")], ...win), [I("09:00", "18:00")], "booking entirely before the window");
});

test("intersectGaps", () => {
    const A = [I("09:00", "11:00"), I("13:00", "15:00")];
    const B = [I("10:00", "14:00"), I("14:30", "16:00")];
    assert.deepEqual(iv.intersectGaps(A, B), [I("10:00", "11:00"), I("13:00", "14:00"), I("14:30", "15:00")]);
    assert.deepEqual(iv.intersectGaps(A, []), []);
    assert.deepEqual(iv.intersectGaps([I("09:00", "10:00")], [I("10:00", "11:00")]), [], "touching gaps share no time");
});

test("gridStarts", () => {
    const step = 15 * 60000, dur = 30 * 60000;
    const starts = iv.gridStarts(I("09:10", "10:00"), dur, step).map((t) => iv.formatDateTime(t).slice(11, 16));
    assert.deepEqual(starts, ["09:15", "09:30"], "snaps to the grid and the last slot must end inside the gap");
    assert.deepEqual(iv.gridStarts(I("09:00", "09:20"), dur, step), [], "gap shorter than the duration");
    assert.deepEqual(iv.gridStarts(I("09:00", "09:30"), dur, step).length, 1, "exact fit");
});

test("mergeSort: correctness, edge cases, and stability", () => {
    assert.deepEqual(iv.mergeSort([]), []);
    assert.deepEqual(iv.mergeSort([I("09:00", "10:00")]), [I("09:00", "10:00")]);
    const items = [
        { k: 2, tag: "a" },
        { k: 1, tag: "b" },
        { k: 2, tag: "c" },
        { k: 3, tag: "d" },
        { k: 1, tag: "e" }
    ];
    const sorted = iv.mergeSort(items, (x, y) => x.k - y.k);
    assert.deepEqual(sorted.map((x) => `${x.k}:${x.tag}`), ["1:b", "1:e", "2:a", "2:c", "3:d"], "stable merge sort preserves equal-key order");
});

test("classifyOverlap and intersectionMinutes", () => {
    assert.equal(iv.classifyOverlap(I("09:00", "10:00"), I("10:00", "11:00")), "DISJOINT");
    assert.equal(iv.intersectionMinutes(I("09:00", "10:00"), I("10:00", "11:00")), 0);
    assert.equal(iv.classifyOverlap(I("09:00", "10:00"), I("09:00", "10:00")), "EXACT_MATCH");
    assert.equal(iv.intersectionMinutes(I("09:00", "10:00"), I("09:00", "10:00")), 60);
    assert.equal(iv.classifyOverlap(I("09:00", "12:00"), I("10:00", "11:00")), "FULL_CONTAINMENT");
    assert.equal(iv.classifyOverlap(I("10:00", "11:00"), I("09:00", "12:00")), "FULL_CONTAINMENT");
    assert.equal(iv.classifyOverlap(I("09:00", "10:30"), I("10:00", "11:00")), "PARTIAL_OVERLAP");
    assert.equal(iv.intersectionMinutes(I("09:00", "10:30"), I("10:00", "11:00")), 30);
});

test("sweepLinePeakConcurrency: boundary disjointness, overlaps, and edge cases", () => {
    assert.equal(iv.sweepLinePeakConcurrency([]), 0);
    assert.equal(iv.sweepLinePeakConcurrency([I("09:00", "10:00")]), 1);
    assert.equal(
        iv.sweepLinePeakConcurrency([I("09:00", "10:00"), I("10:00", "11:00"), I("11:00", "12:00")]),
        1,
        "back-to-back intervals must not count as concurrent"
    );
    assert.equal(
        iv.sweepLinePeakConcurrency([
            I("09:00", "11:00"),
            I("09:30", "10:30"),
            I("10:00", "12:00"),
            I("11:00", "12:00")
        ]),
        3,
        "three overlapping interviews at 10:00-10:30; 11:00 end processed before 11:00 start"
    );
    assert.equal(iv.sweepLinePeakConcurrency([{ start: 100, end: 100 }]), 0, "zero-length ignored");
});
