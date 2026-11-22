import { test } from 'node:test';
import assert from 'node:assert/strict';

import { RangeReader, InvalidRangeError, ShortReadError } from '../src/index.js';

// A deterministic in-memory source. It returns exactly the bytes that exist
// in the backing buffer, so a request past the end comes back short. That is
// the behaviour a real file gives, and the reader must cope with it.
function bufferSource(bytes) {
  const data = Uint8Array.from(bytes);
  return {
    read(offset, length) {
      if (offset >= data.length) {
        return new Uint8Array(0);
      }
      const end = Math.min(offset + length, data.length);
      return data.slice(offset, end);
    },
  };
}

const HELLO = [104, 101, 108, 108, 111, 32, 119, 111, 114, 108, 100]; // "hello world"

function asString(u8) {
  return Buffer.from(u8).toString('utf8');
}

test('reads a range in the middle of the source', () => {
  const reader = new RangeReader(bufferSource(HELLO), { size: HELLO.length });
  assert.equal(asString(reader.readRange(6, 5)), 'world');
});

test('reads the first byte', () => {
  const reader = new RangeReader(bufferSource(HELLO), { size: HELLO.length });
  assert.equal(asString(reader.readRange(0, 1)), 'h');
});

test('clamps a range that runs past the declared end', () => {
  const reader = new RangeReader(bufferSource(HELLO), { size: HELLO.length });
  const got = reader.readRange(6, 100);
  assert.equal(got.length, 5);
  assert.equal(asString(got), 'world');
});

test('reading entirely past the end returns an empty array without calling the source', () => {
  let calls = 0;
  const source = {
    read() {
      calls += 1;
      return new Uint8Array(0);
    },
  };
  const reader = new RangeReader(source, { size: 4 });
  const got = reader.readRange(4, 10);
  assert.equal(got.length, 0);
  assert.equal(calls, 0);
});

test('a zero-length request returns an empty array', () => {
  const reader = new RangeReader(bufferSource(HELLO), { size: HELLO.length });
  assert.equal(reader.readRange(3, 0).length, 0);
});

test('without a declared size a short read is returned as-is', () => {
  const reader = new RangeReader(bufferSource(HELLO));
  const got = reader.readRange(8, 10);
  assert.equal(asString(got), 'rld');
});

test('strict mode throws on a short read that is not at the declared end', () => {
  const source = {
    read() {
      return new Uint8Array(2);
    },
  };
  const reader = new RangeReader(source, { size: 100, strict: true });
  assert.throws(() => reader.readRange(0, 10), ShortReadError);
});

test('strict mode tolerates a short read at the declared end', () => {
  const reader = new RangeReader(bufferSource(HELLO), {
    size: HELLO.length,
    strict: true,
  });
  const got = reader.readRange(6, 100);
  assert.equal(asString(got), 'world');
});

test('negative offset is rejected', () => {
  const reader = new RangeReader(bufferSource(HELLO), { size: HELLO.length });
  assert.throws(() => reader.readRange(-1, 4), InvalidRangeError);
});

test('negative length is rejected', () => {
  const reader = new RangeReader(bufferSource(HELLO), { size: HELLO.length });
  assert.throws(() => reader.readRange(0, -4), InvalidRangeError);
});

test('non-integer offset is rejected', () => {
  const reader = new RangeReader(bufferSource(HELLO), { size: HELLO.length });
  assert.throws(() => reader.readRange(1.5, 4), InvalidRangeError);
});

test('readPage walks pages in order', () => {
  const reader = new RangeReader(bufferSource(HELLO), { size: HELLO.length });
  assert.equal(asString(reader.readPage(0, 5)), 'hello');
  assert.equal(asString(reader.readPage(1, 5)), ' worl');
  assert.equal(asString(reader.readPage(2, 5)), 'd');
});

test('readPage rejects a non-positive page size', () => {
  const reader = new RangeReader(bufferSource(HELLO), { size: HELLO.length });
  assert.throws(() => reader.readPage(0, 0), InvalidRangeError);
});

test('pageCount rounds up and reports zero for an empty source', () => {
  const reader = new RangeReader(bufferSource(HELLO), { size: HELLO.length });
  assert.equal(reader.pageCount(5), 3);
  assert.equal(reader.pageCount(11), 1);

  const empty = new RangeReader(bufferSource([]), { size: 0 });
  assert.equal(empty.pageCount(4), 0);
});

test('pageCount is null when the size is unknown', () => {
  const reader = new RangeReader(bufferSource(HELLO));
  assert.equal(reader.pageCount(5), null);
});

test('a source that returns a non-Uint8Array is rejected', () => {
  const source = {
    read() {
      return 'not bytes';
    },
  };
  const reader = new RangeReader(source, { size: 10 });
  assert.throws(() => reader.readRange(0, 4), TypeError);
});

test('constructing with a missing read method is rejected', () => {
  assert.throws(() => new RangeReader({}), TypeError);
  assert.throws(() => new RangeReader(null), TypeError);
});

test('constructing with a negative size is rejected', () => {
  assert.throws(
    () => new RangeReader(bufferSource(HELLO), { size: -1 }),
    InvalidRangeError
  );
});

test('size getter reports the declared size or null', () => {
  assert.equal(new RangeReader(bufferSource(HELLO), { size: 11 }).size, 11);
  assert.equal(new RangeReader(bufferSource(HELLO)).size, null);
});
