// Core implementation of tiny-paginated-stream.
//
// Design decision: a byte source is modelled as an object exposing a single
// `read(offset, length)` method that returns a Uint8Array. That is the
// smallest interface that can represent a seekable file, a memory buffer, or
// an HTTP range endpoint, and it keeps the reader itself free of any I/O
// policy. The reader is responsible for paging, clamping, and error
// reporting; the source is responsible for actually fetching bytes.

/**
 * Thrown when a range is requested with a negative offset or a negative
 * length. Negative values are never meaningful for a seek-style read, and
 * silently coercing them to zero would hide a caller bug.
 */
export class InvalidRangeError extends Error {
  constructor(message) {
    super(message);
    this.name = 'InvalidRangeError';
  }
}

/**
 * Thrown when a source returns fewer bytes than were requested and the
 * caller asked for strict behaviour. A short read is not necessarily an
 * error at the end of a file, so the reader only raises this when it was
 * told the exact size up front or when strict mode is enabled.
 */
export class ShortReadError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ShortReadError';
  }
}

/**
 * A seek-style reader over an arbitrary byte source.
 *
 * The reader never buffers the whole file. Each call to `readRange` issues
 * exactly one call to the underlying source, which keeps memory use
 * proportional to the requested range rather than to the file size. That is
 * the trade-off: callers who want to stream a whole file must loop
 * themselves, but callers who want one page pay only for that page.
 */
export class RangeReader {
  /**
   * @param {object} source
   * @param {(offset: number, length: number) => Uint8Array} source.read
   *   Returns up to `length` bytes starting at `offset`. May return fewer
   *   bytes when the requested range runs past the end of the source.
   * @param {number} [options.size] Total size of the source in bytes. When
   *   provided, the reader can detect short reads eagerly and clamp ranges
   *   to the real end instead of guessing.
   * @param {boolean} [options.strict] When true, a read that returns fewer
   *   bytes than requested throws ShortReadError. Defaults to false so that
   *   reading the final partial page of a file is not an error.
   */
  constructor(source, options = {}) {
    if (source === null || typeof source !== 'object') {
      throw new TypeError('source must be an object with a read method');
    }
    if (typeof source.read !== 'function') {
      throw new TypeError('source.read must be a function');
    }

    const { size, strict = false } = options;
    if (size !== undefined) {
      if (!Number.isInteger(size) || size < 0) {
        throw new InvalidRangeError('size must be a non-negative integer');
      }
    }

    this._source = source;
    this._size = size === undefined ? null : size;
    this._strict = Boolean(strict);
  }

  /** Total size of the source, or null when it was not declared. */
  get size() {
    return this._size;
  }

  /**
   * Read `length` bytes starting at `offset`.
   *
   * Ranges past the declared end are clamped when a size was supplied, so
   * `readRange(size, 10)` returns an empty array rather than asking the
   * source for bytes that cannot exist. Without a declared size the reader
   * passes the request through and trusts the source to return what it has.
   *
   * @param {number} offset
   * @param {number} length
   * @returns {Uint8Array}
   */
  readRange(offset, length) {
    if (!Number.isInteger(offset) || offset < 0) {
      throw new InvalidRangeError('offset must be a non-negative integer');
    }
    if (!Number.isInteger(length) || length < 0) {
      throw new InvalidRangeError('length must be a non-negative integer');
    }

    let effectiveLength = length;
    if (this._size !== null) {
      if (offset >= this._size) {
        // Past the end: nothing to read, and no reason to bother the source.
        return new Uint8Array(0);
      }
      const remaining = this._size - offset;
      if (effectiveLength > remaining) {
        effectiveLength = remaining;
      }
    }

    if (effectiveLength === 0) {
      return new Uint8Array(0);
    }

    const chunk = this._source.read(offset, effectiveLength);
    if (!(chunk instanceof Uint8Array)) {
      throw new TypeError('source.read must return a Uint8Array');
    }

    // A short read is only an error when the caller has told us the true
    // size and the source still under-delivered, or when strict mode is on.
    // At the natural end of a file the source legitimately returns less.
    if (chunk.length < effectiveLength) {
      const atDeclaredEnd =
        this._size !== null && offset + chunk.length >= this._size;
      if (this._strict && !atDeclaredEnd) {
        throw new ShortReadError(
          `expected ${effectiveLength} bytes at ${offset}, got ${chunk.length}`
        );
      }
    }

    return chunk;
  }

  /**
   * Read a page by index. Page 0 starts at offset 0. The last page may be
   * shorter than `pageSize`; that is normal and is not an error.
   *
   * @param {number} index zero-based page number
   * @param {number} pageSize bytes per page, must be positive
   * @returns {Uint8Array}
   */
  readPage(index, pageSize) {
    if (!Number.isInteger(index) || index < 0) {
      throw new InvalidRangeError('page index must be a non-negative integer');
    }
    if (!Number.isInteger(pageSize) || pageSize <= 0) {
      throw new InvalidRangeError('pageSize must be a positive integer');
    }
    return this.readRange(index * pageSize, pageSize);
  }

  /**
   * Number of pages needed to cover the whole source at `pageSize`.
   *
   * Returns null when the source size was not declared, because without a
   * size any answer would be a guess. A zero-length source has zero pages.
   *
   * @param {number} pageSize
   * @returns {number|null}
   */
  pageCount(pageSize) {
    if (!Number.isInteger(pageSize) || pageSize <= 0) {
      throw new InvalidRangeError('pageSize must be a positive integer');
    }
    if (this._size === null) {
      return null;
    }
    return Math.ceil(this._size / pageSize);
  }
}
