// vendored from code-kit@0.148.0, src/ts/pure/regex-relax.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Origin: obsidian-plugins `obsidian-kit/src/apps/transmute/core/regex/relax.ts`, moved for the second user (the pseudonymizer). The code is the
// original's; the rule parameter is the structural minimum `ReplacementRule`.
import type { ReplacementRule } from "./regex-compile";
import { evaluate, type EvalOptions } from "./regex-evaluate";

export type ProbeKind = "ignore-case" | "no-anchors" | "no-boundaries" | "loose-space";

/** One finding: this one relaxation would match. `line` is null when the relaxation matches so often that the run stopped at the hit limit. */
export type ProbeFinding = { kind: ProbeKind; line: number | null };

/**
 * Replaces a character (or escape pair), but only outside character classes.
 *
 * `[\b]` is a backspace, not a word boundary, and `[^abc]` does not start with a line anchor. Replacing blindly builds another pattern than the one
 * written and reports a finding about something the user never wrote.
 */
function replaceOutsideClasses(pattern: string, needle: string, replacement: string): string {
  let out = "";
  let inClass = false;
  let i = 0;
  while (i < pattern.length) {
    const ch = pattern[i];
    if (ch === "\\") {
      // An escape pair always moves as a whole, unless it IS what is searched.
      const pair = pattern.slice(i, i + 2);
      if (!inClass && needle.length === 2 && pair === needle) {
        out += replacement;
      } else {
        out += pair;
      }
      i += 2;
      continue;
    }
    if (!inClass && ch === "[") inClass = true;
    else if (inClass && ch === "]") inClass = false;
    else if (!inClass && needle.length === 1 && ch === needle) {
      out += replacement;
      i++;
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

/**
 * Removes a leading line start and a trailing line end.
 *
 * A leading `^` cannot be escaped (the pattern would then start with `\`). A trailing `$` can (`\$` is a dollar sign): an odd number of backslashes before
 * it means it belongs to the escape and stays.
 */
function stripAnchors(pattern: string): string {
  let out = pattern.startsWith("^") ? pattern.slice(1) : pattern;
  if (out.endsWith("$")) {
    let slashes = 0;
    for (let i = out.length - 2; i >= 0 && out[i] === "\\"; i--) slashes++;
    if (slashes % 2 === 0) out = out.slice(0, -1);
  }
  return out;
}

type Relaxation = { kind: ProbeKind; apply: (rule: ReplacementRule) => ReplacementRule };

/** A relaxation loosens exactly one condition, at ALL of its occurrences. Loosening only the first would make the finding depend on which occurrence
 *  happened to be the one in the way. */
const RELAXATIONS: readonly Relaxation[] = [
  {
    kind: "ignore-case",
    apply: (rule) => ({ ...rule, flags: rule.flags.includes("i") ? rule.flags : `${rule.flags}i` }),
  },
  { kind: "no-anchors", apply: (rule) => ({ ...rule, regex: stripAnchors(rule.regex) }) },
  { kind: "no-boundaries", apply: (rule) => ({ ...rule, regex: replaceOutsideClasses(rule.regex, "\\b", "") }) },
  { kind: "loose-space", apply: (rule) => ({ ...rule, regex: replaceOutsideClasses(rule.regex, " ", "\\s+") }) },
];

/** The loosened rules `probeRelaxations` measures, without running any: one per relaxation that changes the rule. For a caller that must run them elsewhere
 *  (in a worker with a time limit), because a variant can backtrack where the rule itself does not. */
export function relaxedVariants(rule: ReplacementRule): { kind: ProbeKind; rule: ReplacementRule }[] {
  return (
    RELAXATIONS.map((relaxation) => ({ kind: relaxation.kind, rule: relaxation.apply(rule) }))
      // A relaxation that changes nothing would report "it would match if …" although nothing was loosened.
      .filter((variant) => variant.rule.regex !== rule.regex || variant.rule.flags !== rule.flags)
  );
}

/**
 * Measures why a pattern matches nothing (or whether it would match more when loosened).
 *
 * A model sees the text as a sample only; a diagnosis from that alone can claim there is nothing of the kind while line 400 has it. So it is measured
 * first, against the WHOLE text. When no probe matches, "there is nothing of the kind here" is shown instead of guessed.
 *
 * Every probe goes through `evaluate()`, with the same time budget and limit as the normal path and without a risk release. A relaxation that breaks
 * the pattern or that the guard refuses simply reports nothing: the damage of a probe that is wrong is a missing or a superfluous finding, never a wrong
 * result for the user.
 */
export function probeRelaxations(rule: ReplacementRule, text: string, opts: EvalOptions): ProbeFinding[] {
  const findings: ProbeFinding[] = [];
  for (const { kind, rule: variant } of relaxedVariants(rule)) {
    const res = evaluate(variant, text, false, opts);
    if (res.kind === "too-many") {
      findings.push({ kind, line: null });
      continue;
    }
    if (res.kind === "ok" && res.hits.length > 0) {
      findings.push({ kind, line: res.hits[0]?.line ?? null });
    }
  }
  return findings;
}
