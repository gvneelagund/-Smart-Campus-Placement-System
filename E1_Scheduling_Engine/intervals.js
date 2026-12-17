// Pure interval algorithms: no database, no I/O. Everything here is unit-testable on its own.
//
// An interval is { start, end } in milliseconds, half-open [start, end): a meeting that ends at
// 10:00 and one that starts at 10:00 do NOT conflict.
//
// Date-times are "naive" wall-clock values (no timezone), exactly as MySQL DATETIME stores them.
// They are converted to milliseconds as if they were UTC, so arithmetic never shifts across DST.

const MIN = 60 * 1000;
const DAY = 24 * 60 * MIN;

const DT_RE = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?$/;

function parseDateTime(str) {
    const m = typeof str === "string" ? DT_RE.exec(str) : null;
    if (!m) throw new RangeError(`Invalid date-time: ${str}`);
    return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0));
}

function formatDateTime(ms) {
    const iso = new Date(ms).toISOString();
    return `${iso.slice(0, 10)} ${iso.slice(11, 19)}`;
}

const startOfDay = (ms) => Math.floor(ms / DAY) * DAY;
const dayOfWeek = (ms) => new Date(ms).getUTCDay();

// Current server wall-clock time expressed in the same naive form as DB values.
function nowNaive() {
    const d = new Date();
    return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds());
}

// The conflict rule from the project brief:  S1 < E2  AND  S2 < E1.   O(1).
function overlaps(a, b) {
    return a.start < b.end && b.start < a.end;
}

// Length of overlap in minutes (0 if disjoint).  O(1).
function intersectionMinutes(a, b) {
    if (!overlaps(a, b)) return 0;
    return Math.round((Math.min(a.end, b.end) - Math.max(a.start, b.start)) / MIN);
}

// Classifies the geometric relationship between two intervals:
// DISJOINT | EXACT_MATCH | FULL_CONTAINMENT | PARTIAL_OVERLAP.  O(1).
function classifyOverlap(a, b) {
    if (!overlaps(a, b)) return "DISJOINT";
    if (a.start === b.start && a.end === b.end) return "EXACT_MATCH";
    if ((a.start <= b.start && a.end >= b.end) || (b.start <= a.start && b.end >= a.end)) {
        return "FULL_CONTAINMENT";
    }
    return "PARTIAL_OVERLAP";
}

// Explicit, stable Merge Sort: guaranteed O(n log n) worst-case time, O(n) auxiliary space.
// Preserves relative order of equal-key elements (<= 0 picks left).
function mergeSort(items, compareFn = (a, b) => a.start - b.start || a.end - b.end) {
    if (!Array.isArray(items)) return [];
    const n = items.length;
    if (n <= 1) return items.slice();
    const mid = n >>> 1;
    const left = mergeSort(items.slice(0, mid), compareFn);
    const right = mergeSort(items.slice(mid), compareFn);
    const merged = new Array(n);
    let i = 0, j = 0, k = 0;
    while (i < left.length && j < right.length) {
        if (compareFn(left[i], right[j]) <= 0) merged[k++] = left[i++];
        else merged[k++] = right[j++];
    }
    while (i < left.length) merged[k++] = left[i++];
    while (j < right.length) merged[k++] = right[j++];
    return merged;
}

// Index for "which stored intervals overlap this query interval?".
//   build: O(n log n) via Merge Sort    query: O(log n + k)  when the stored intervals are disjoint (the normal case)
// Items are sorted by start. Every item with index < lo starts before the query ends. Walking
// backwards from lo-1 we can stop as soon as the running maximum end (maxEnd) is <= query start,
// because then nothing earlier can reach the query. Intervals need not be disjoint for
// correctness; overlapping stored data only makes the backward walk longer.
class IntervalIndex {
    constructor(intervals) {
        this.items = mergeSort(intervals, (a, b) => a.start - b.start || a.end - b.end);
        this.maxEnd = new Array(this.items.length);
        let run = -Infinity;
        for (let i = 0; i < this.items.length; i++) {
            run = Math.max(run, this.items[i].end);
            this.maxEnd[i] = run;
        }
    }

    // number of items with start < limit  (binary search)
    _countStartBefore(limit) {
        let lo = 0, hi = this.items.length;
        while (lo < hi) {
            const mid = (lo + hi) >>> 1;
            if (this.items[mid].start < limit) lo = mid + 1; else hi = mid;
        }
        return lo;
    }

    query(qStart, qEnd) {
        const out = [];
        for (let i = this._countStartBefore(qEnd) - 1; i >= 0 && this.maxEnd[i] > qStart; i--) {
            if (this.items[i].end > qStart) out.push(this.items[i]);
        }
        return out.reverse();
    }
}

// Union of intervals as sorted, disjoint intervals; touching intervals are joined.  O(n log n).
function mergeIntervals(list) {
    const sorted = mergeSort(list, (a, b) => a.start - b.start || a.end - b.end);
    const out = [];
    for (const iv of sorted) {
        const last = out[out.length - 1];
        if (last && iv.start <= last.end) last.end = Math.max(last.end, iv.end);
        else out.push({ start: iv.start, end: iv.end });
    }
    return out;
}

// Free time inside [winStart, winEnd) given busy intervals (any order, may overlap).
// One sweep over the merged busy list.  O(n log n) for the merge, O(n) for the sweep.
function freeGaps(busy, winStart, winEnd) {
    const gaps = [];
    let cursor = winStart;
    for (const b of mergeIntervals(busy)) {
        if (b.end <= cursor) continue;
        if (b.start >= winEnd) break;
        if (b.start > cursor) gaps.push({ start: cursor, end: b.start });
        cursor = Math.max(cursor, b.end);
    }
    if (cursor < winEnd) gaps.push({ start: cursor, end: winEnd });
    return gaps;
}

// Intersection of two sorted, disjoint interval lists with two pointers.  O(|A| + |B|).
function intersectGaps(A, B) {
    const out = [];
    let i = 0, j = 0;
    while (i < A.length && j < B.length) {
        const lo = Math.max(A[i].start, B[j].start);
        const hi = Math.min(A[i].end, B[j].end);
        if (lo < hi) out.push({ start: lo, end: hi });
        if (A[i].end < B[j].end) i++; else j++;
    }
    return out;
}

// Start times on the grid (multiples of stepMs) where an interval of durMs fits inside gap.  O(gap / step).
function gridStarts(gap, durMs, stepMs) {
    const out = [];
    for (let t = Math.ceil(gap.start / stepMs) * stepMs; t + durMs <= gap.end; t += stepMs) out.push(t);
    return out;
}

// Sweep-Line Peak Concurrency Analyzer for half-open intervals [start, end).
// End events (-1) are processed before start events (+1) at equal timestamps, so
// back-to-back intervals [s1, e1) and [e1, e2) do not overlap and yield peak 1.
// Time: O(n log n) via mergeSort on 2n events; Space: O(n).
function sweepLinePeakConcurrency(intervals) {
    if (!Array.isArray(intervals) || intervals.length === 0) return 0;
    const events = [];
    for (const iv of intervals) {
        if (!iv || !(iv.end > iv.start)) continue;
        events.push({ time: iv.start, delta: 1 });
        events.push({ time: iv.end, delta: -1 });
    }
    if (events.length === 0) return 0;
    const sorted = mergeSort(events, (a, b) => a.time - b.time || a.delta - b.delta);
    let current = 0;
    let peak = 0;
    for (const ev of sorted) {
        current += ev.delta;
        if (current > peak) peak = current;
    }
    return peak;
}

module.exports = {
    MIN, DAY, parseDateTime, formatDateTime, startOfDay, dayOfWeek, nowNaive,
    overlaps, intersectionMinutes, classifyOverlap, mergeSort,
    IntervalIndex, mergeIntervals, freeGaps, intersectGaps, gridStarts, sweepLinePeakConcurrency
};
