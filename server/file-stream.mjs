/**
 * Shared HTTP file streaming helpers: RFC 7233 single-range parsing (incl. suffix ranges) and
 * leak-safe piping that destroys the file descriptor when the client aborts and never crashes
 * the process on read errors.
 */
import fs from 'node:fs';
import { pipeline } from 'node:stream';

/**
 * Parses a single `Range: bytes=…` header against a file size.
 * @returns {{ start: number, end: number } | 'unsatisfiable' | null} null when no range header was sent.
 */
export function parseByteRange(header, fileSize) {
  if (header == null || header === '') return null;
  const m = /^bytes=(\d*)-(\d*)$/.exec(String(header).trim());
  if (!m || (m[1] === '' && m[2] === '')) return 'unsatisfiable';
  let start;
  let end;
  if (m[1] === '') {
    // Suffix range: last N bytes
    const suffixLen = Number(m[2]);
    if (!Number.isFinite(suffixLen) || suffixLen <= 0) return 'unsatisfiable';
    start = Math.max(0, fileSize - suffixLen);
    end = fileSize - 1;
  } else {
    start = Number(m[1]);
    end = m[2] ? Math.min(Number(m[2]), fileSize - 1) : fileSize - 1;
  }
  if (!Number.isFinite(start) || !Number.isFinite(end) || start >= fileSize || start > end) {
    return 'unsatisfiable';
  }
  return { start, end };
}

/** Pipes a file (or byte slice) to the response, cleaning up on client abort and read errors. */
export function pipeFileToResponse(res, filePath, opts = undefined) {
  const stream = fs.createReadStream(filePath, opts);
  pipeline(stream, res, (err) => {
    if (!err || err.code === 'ERR_STREAM_PREMATURE_CLOSE') return;
    console.warn('[file stream]', filePath, err.message);
    if (!res.headersSent) {
      res.status(500).json({ error: 'Could not read audio file' });
    } else {
      res.destroy(err);
    }
  });
}

/**
 * Streams an audio file honoring HTTP Range requests (206 / 416), with leak-safe piping.
 */
export function streamFileWithRange(req, res, filePath, { contentType = 'audio/mpeg', cacheHeader, cacheControl = 'public, max-age=31536000, immutable' } = {}) {
  let fileSize;
  try {
    fileSize = fs.statSync(filePath).size;
  } catch {
    return res.status(404).json({ error: 'Audio file not found' });
  }
  res.setHeader('Content-Type', contentType);
  res.setHeader('Accept-Ranges', 'bytes');
  if (cacheControl) res.setHeader('Cache-Control', cacheControl);
  if (cacheHeader) res.setHeader('X-Audio-Cache', cacheHeader);

  const range = parseByteRange(req.headers.range, fileSize);
  if (range === 'unsatisfiable') {
    res.status(416).setHeader('Content-Range', `bytes */${fileSize}`);
    return res.end();
  }
  if (range) {
    res.status(206);
    res.setHeader('Content-Range', `bytes ${range.start}-${range.end}/${fileSize}`);
    res.setHeader('Content-Length', String(range.end - range.start + 1));
    return pipeFileToResponse(res, filePath, { start: range.start, end: range.end });
  }
  res.setHeader('Content-Length', String(fileSize));
  return pipeFileToResponse(res, filePath);
}
