// Pseudonymizer — Einstieg. Das Plugin trägt nur Manifest, diese Verdrahtung und `styles.css`; alles andere ist die App `pseudonymizer` im obsidian-kit (`src/apps/pseudonymizer`), hier vendort nach
// `src/vendor/kit-app/pseudonymizer/`. Die Plugin-API v1 (`app.plugins.plugins.pseudonymizer.api`) legt `mountPseudonymizer` an dieses Objekt.
import { Plugin } from "obsidian";
import { mountPseudonymizer } from "./vendor/kit-app/pseudonymizer";

export default class PseudonymizerPlugin extends Plugin {
  async onload(): Promise<void> {
    await mountPseudonymizer(this);
  }
}
