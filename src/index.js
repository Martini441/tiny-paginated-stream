// Public surface of tiny-paginated-stream.
//
// The library is deliberately split so that core.js holds the logic and
// index.js is the only file consumers are expected to import. Keeping the
// re-export list explicit (rather than `export *`) means a name added to
// core.js for internal reasons never silently becomes public API.

export { RangeReader, InvalidRangeError, ShortReadError } from './core.js';
