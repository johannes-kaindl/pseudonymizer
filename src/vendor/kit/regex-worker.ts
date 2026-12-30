// vendored from code-kit@0.152.0, src/ts/web/regex-worker.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Run patterns nobody vouches for (a JSON file, a model) in a worker that is terminated after a time limit:
 *  `matchInWorker(text, patterns, { timeoutMs, maxHits, perLine?, ignoreTrailingCr?, signal? })`.
 *
 *  Why: the risk rules (`pure/user-regex`), the probe (`pure/regex-probe`) and the line cap of `pure/regex-execute` are brakes, not guarantees; on the
 *  thread of the window one `exec` that runs away never returns. A worker can be terminated from outside.
 *
 *  ── The contract ──
 *  - `perLine` (default `true`) is the line-by-line run of `runRule`: each line without its `\n` is matched on its own, offsets are those of the whole
 *    text. `false` runs each pattern once over the whole text (`runRule` with `multiline`).
 *  - `g` is forced, `y` is dropped (a sticky pattern would find only a match at the start and report a complete run).
 *  - The answer is all or nothing: `complete: false` carries NO matches and says nothing about the text. `reason`: `timeout`, `too-many` (more than
 *    `maxHits` over all patterns), `failed` (a pattern that does not compile, or the worker threw), `no-worker` (it could not be started), `aborted`.
 *  - One worker per call, terminated before the promise settles. Matches come pattern by pattern, in text order within one pattern.
 *  - No replacement and no `$` expansion here: `hitsOfMatches` of `pure/regex-execute` builds from the matches of one pattern the hits `runRule` would give,
 *    without running the pattern again on the thread of the window.
 *  - Start through `web/blob-worker` (a `Blob` worker of fixed source text; no path, no network). `makeWorker` replaces it (tests, another host).
 *
 *  Not measured: the start and the termination in Obsidian on a phone (iOS / Android web view). A caller there treats `no-worker` like any other
 *  incomplete run and does not fall back to the main thread for such a pattern.
 *
 *  Origin: new in code-kit (Welle 48), from the open item of the review of obsidian-transmute's regex run (Welle 47). */
import { makeBlobWorker } from "./blob-worker";

export interface WorkerPattern {
  source: string;
  flags: string;
}

/** `pattern` is the index in the list given, `start`/`end` are UTF-16 offsets in the text. */
export interface WorkerMatch {
  pattern: number;
  start: number;
  end: number;
  matched: string;
  /** What the groups 1, 2, … caught; `undefined` for one that took no part. */
  groups: (string | undefined)[];
}

export type RegexWorkerFailure = "timeout" | "too-many" | "failed" | "no-worker" | "aborted";

export type RegexWorkerResult =
  | { complete: true; matches: WorkerMatch[] }
  | { complete: false; reason: RegexWorkerFailure; matches: WorkerMatch[] };

/** What of a `Worker` is used. */
export interface RegexWorkerHandle {
  onmessage: ((event: { data: unknown }) => void) | null;
  onerror: ((event: unknown) => void) | null;
  postMessage(message: unknown): void;
  terminate(): void;
}

export interface RegexWorkerTimers {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export interface RegexWorkerOptions {
  /** Limit of the whole call, the start of the worker included. */
  timeoutMs: number;
  /** Limit of the matches over all patterns. */
  maxHits: number;
  perLine?: boolean;
  /** Line by line only: match each line without its trailing `\r`. */
  ignoreTrailingCr?: boolean;
  signal?: AbortSignal | undefined;
  /** Default: `makeBlobWorker(source, { name: "regex-worker" })`. */
  makeWorker?: (source: string) => RegexWorkerHandle;
  /** Default: the timers of `window`. */
  timers?: RegexWorkerTimers;
}

/** The script of the worker: plain JavaScript, self-contained. It answers one message with `{ matches }`, `{ tooMany: true }` or throws. */
export const REGEX_WORKER_SOURCE = `
self.onmessage = function (event) {
  var job = event.data;
  var matches = [];
  var segments = [];
  if (job.perLine) {
    var lines = job.text.split("\\n");
    for (var i = 0, offset = 0; i < lines.length; i++) {
      var line = lines[i];
      segments.push([offset, job.ignoreTrailingCr && line.charAt(line.length - 1) === "\\r" ? line.slice(0, -1) : line]);
      offset += line.length + 1;
    }
  } else {
    segments.push([0, job.text]);
  }
  try {
    for (var p = 0; p < job.patterns.length; p++) {
      var flags = job.patterns[p].flags.replace(/[gy]/g, "") + "g";
      var re = new RegExp(job.patterns[p].source, flags);
      var byCodePoint = flags.indexOf("u") >= 0 || flags.indexOf("v") >= 0;
      for (var s = 0; s < segments.length; s++) {
        var base = segments[s][0];
        var segment = segments[s][1];
        var m;
        re.lastIndex = 0;
        while ((m = re.exec(segment)) !== null) {
          if (matches.length >= job.maxHits) {
            self.postMessage({ tooMany: true });
            return;
          }
          matches.push({ pattern: p, start: base + m.index, end: base + m.index + m[0].length, matched: m[0], groups: Array.prototype.slice.call(m, 1) });
          if (m[0].length === 0) re.lastIndex += byCodePoint && segment.codePointAt(re.lastIndex) > 65535 ? 2 : 1;
        }
      }
    }
  } catch (e) {
    self.postMessage({ failed: true });
    return;
  }
  self.postMessage({ matches: matches });
};
`;

const incomplete = (reason: RegexWorkerFailure): RegexWorkerResult => ({ complete: false, reason, matches: [] });

const windowTimers: RegexWorkerTimers = {
  setTimeout: (fn, ms) => window.setTimeout(fn, ms),
  clearTimeout: (handle) => window.clearTimeout(handle as number),
};

const blobWorker = (source: string): RegexWorkerHandle => {
  // A `Worker` types its handlers with `MessageEvent`; only the members of the handle are used.
  const worker: unknown = makeBlobWorker(source, { name: "regex-worker" });
  return worker as RegexWorkerHandle;
};

/** Never rejects. */
export function matchInWorker(text: string, patterns: readonly WorkerPattern[], opts: RegexWorkerOptions): Promise<RegexWorkerResult> {
  const { signal } = opts;
  if (signal?.aborted === true) return Promise.resolve(incomplete("aborted"));
  let worker: RegexWorkerHandle;
  try {
    worker = (opts.makeWorker ?? blobWorker)(REGEX_WORKER_SOURCE);
  } catch {
    return Promise.resolve(incomplete("no-worker"));
  }
  const timers = opts.timers ?? windowTimers;
  return new Promise((resolve) => {
    let done = false;
    const onAbort = (): void => finish(incomplete("aborted"));
    const finish = (result: RegexWorkerResult): void => {
      if (done) return;
      done = true;
      timers.clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      worker.onmessage = null;
      worker.onerror = null;
      worker.terminate();
      resolve(result);
    };
    const timer = timers.setTimeout(() => finish(incomplete("timeout")), opts.timeoutMs);
    signal?.addEventListener("abort", onAbort);
    worker.onerror = () => finish(incomplete("failed"));
    worker.onmessage = (event) => {
      const data = event.data as { matches?: WorkerMatch[]; tooMany?: boolean } | null;
      if (data !== null && Array.isArray(data.matches)) finish({ complete: true, matches: data.matches });
      else finish(incomplete(data?.tooMany === true ? "too-many" : "failed"));
    };
    if (signal?.aborted === true) return onAbort(); // aborted while the worker was made
    try {
      worker.postMessage({
        text,
        patterns: patterns.map((p) => ({ source: p.source, flags: p.flags })),
        maxHits: opts.maxHits,
        perLine: opts.perLine !== false,
        ignoreTrailingCr: opts.ignoreTrailingCr === true,
      });
    } catch {
      finish(incomplete("failed"));
    }
  });
}
