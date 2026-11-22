# tiny-paginated-stream

Reads arbitrary byte ranges from large files using seek-style offset and length parameters.

```js
import { RangeReader } from 'tiny-paginated-stream';

// A source is any object with a read(offset, length) method returning a Uint8Array.
// Here we back it with a Node Buffer slice; a real file would use fs.read.
const bytes = Buffer.from('hello world');
const source = {
  read(offset, length) {
    return bytes.subarray(offset, offset + length);
  },
};

const reader = new RangeReader(source, { size: bytes.length });

reader.readRange(6, 5);   // Uint8Array of "world"
reader.readPage(0, 5);    // Uint8Array of "hello"
reader.pageCount(5);      // 3
```

## Why this exists

Reading a 4 GB file into memory to look at one header is not an option, and
most stream APIs are forward-only. This library wraps a seekable source in a
small object that turns `(offset, length)` into one call to that source. It
does not buffer the whole file; memory use is proportional to the requested
range, not to the file size. The trade-off is that the caller must loop if
they want the whole file, and that the source has to support random access.

## The awkward edge

A source at the end of a file legitimately returns fewer bytes than were
requested. That is not an error, so by default a short read is passed through
unchanged. If you need to treat an unexpected short read as a failure, pass
`strict: true` and declare `size`; the reader will then throw `ShortReadError`
for any short read that is not at the declared end. Without a declared size it
cannot tell the two apart, so it does not guess.

Ranges past a declared end are clamped, and a request that starts at or past
the end returns an empty `Uint8Array` without calling the source at all.

## Exports

- `RangeReader` — the reader. Methods: `readRange(offset, length)`,
  `readPage(index, pageSize)`, `pageCount(pageSize)`, and the `size` getter.
- `InvalidRangeError` — thrown for negative or non-integer offsets, lengths,
  and page sizes, and for a negative declared size.
- `ShortReadError` — thrown in strict mode for a short read away from the end.
