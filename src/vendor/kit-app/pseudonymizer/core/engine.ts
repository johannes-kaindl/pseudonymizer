// vendored from obsidian-kit@0.159.6, src/apps/pseudonymizer/core/engine.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import type { ApiError as PseudonymizerApiError, RestoreResult, TransformRequest, TransformResult } from "../../../kit/pseudonymizer-source";
import type { PluginState } from "./status";

/** Was die Plugin-API von der Maschine hinter ihr braucht. Die API (`api.ts`) prüft Eingaben und Zustand, die Engine tut die Arbeit;
 *  so sind Hülle und Kern getrennt prüfbar. Die Engine darf werfen, die API fängt es und gibt einen Fehlerwert zurück. */
export interface Engine {
  state(): PluginState;
  /** `scope.idsOnly`: nur Kennnummern ersetzen (Lauf „Nur Kennnummern“); jeder andere offene Fund bleibt unberührt und hält die Notiz nicht an. Die Plugin-API reicht ihn nie durch. */
  transform(req: TransformRequest, scope?: { idsOnly?: boolean }): Promise<TransformResult | PseudonymizerApiError>;
  restore(text: string, caller: string): RestoreResult | PseudonymizerApiError;
  containsPlaceholder(text: string): boolean;
}
