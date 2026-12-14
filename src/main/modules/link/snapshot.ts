// Builds the part of the link snapshot that comes from the Bot Hub feature
// registry, and routes a feature toggle back to it. This is the one clean
// control surface shared by every migrated bot script (id + on/off + status),
// so it maps one-to-one onto LinkFeature / the setFeature command.
//
// The bot LIST (live gateway status, per-bot enable) is sourced by the runtime
// in index.ts, which has the vault and servermod to hand; this file stays
// self-contained on the registry.

import type { LinkFeature } from '@shared/link'
import { botRegistry } from '../../bots/registry'

/** Map the Bot Hub feature registry onto the snapshot's feature list (no secrets). */
export function buildFeatures(): LinkFeature[] {
  return botRegistry.list().map((f) => ({
    id: f.id,
    nameKey: f.nameKey,
    enabled: f.enabled,
    link: f.link
  }))
}

/** Flip one Bot Hub feature on/off (the setFeature command). Unknown ids are a no-op in the registry. */
export async function setFeature(id: string, on: boolean): Promise<void> {
  await botRegistry.setEnabled(id, on)
}

/** Subscribe to registry changes so the host can re-publish state promptly. Returns an unsubscribe. */
export function onFeatureChange(fn: () => void): () => void {
  botRegistry.on('change', fn)
  return () => botRegistry.off('change', fn)
}
