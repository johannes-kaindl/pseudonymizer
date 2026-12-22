// vendored from code-kit@0.131.0, src/ts/pure/regex-evaluate.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Origin: obsidian-plugins `obsidian-kit/src/apps/transmute/core/regex/evaluate.ts`, moved for the second user (the pseudonymizer). The code is the
// original's.
import { compileRule, isMultilinePattern, type ReplacementRule, type RuleProblem } from "./regex-compile";
import { runRule, type RegexHit } from "./regex-execute";

/** `ignoreTrailingCr` and `maxLineChars`: see `ExecuteOptions`. */
export type EvalOptions = { budgetMs: number; now: () => number; maxHits: number; ignoreTrailingCr?: boolean; maxLineChars?: number };

export type EvalResult = { kind: "ok"; hits: RegexHit[]; timedOutAtLine: number | null } | RuleProblem;

/**
 * Compile and run in one call.
 *
 * The one place where the two come together, used by every path that runs a rule (proposed by a model, edited by hand, revalidated before writing). With
 * three places, sooner or later one of them works by other rules than the rest; that is exactly how a display once drifted away from the execution.
 */
export function evaluate(rule: ReplacementRule, text: string, allowRisky: boolean, opts: EvalOptions): EvalResult {
  const compiled = compileRule(rule, { allowRisky });
  if (!compiled.ok) {
    if (compiled.kind === "risky") return { kind: "risky", rule: compiled.rule };
    return { kind: compiled.kind, message: compiled.message };
  }

  const res = runRule(text, compiled.re, rule.replacement, isMultilinePattern(rule), opts);
  if (res.tooMany) return { kind: "too-many", limit: opts.maxHits };
  return { kind: "ok", hits: res.hits, timedOutAtLine: res.timedOutAtLine };
}
