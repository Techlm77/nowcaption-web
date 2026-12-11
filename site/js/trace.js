// NowCaption Web: test hooks, only with ?trace=1.
// One of the page's scripts (index.html loads them in order; they share one global scope).
'use strict';

// ---- test hooks (?trace=1: the times of caption updates and the engine's load, for test/longrun.mjs) ----
const query = new URLSearchParams(location.search);
const trace = query.get('trace') === '1' ? {captions: [], load: [], lineWords: 0} : null;
if (trace) window.__trace = trace;
