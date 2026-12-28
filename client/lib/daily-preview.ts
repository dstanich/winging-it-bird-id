// Selects representative preview images for pending date cards.
// Uses only browser-safe helpers and type-only imports from lib/db.ts.

import type { AudioIdentification, Clip } from "./db";
import { isKnownSpecies, toTitleCase } from "./species";

export interface DailyPreviewItem {
  kind: "video" | "audio";
  src: string;
  label: string;
}

interface Candidate {
  item: DailyPreviewItem;
  speciesKey: string;
  confidence: number;
  order: number;
}

function toPublicSrc(filePath: string): string | null {
  const trimmed = filePath.trim();
  if (!trimmed) return null;
  return trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
}

function normalizeConfidence(confidence: number | null): number {
  return confidence ?? -1;
}

/** Prefer higher confidence; break ties by input order (newest first from db.ts). */
function compareCandidates(a: Candidate, b: Candidate): number {
  if (b.confidence !== a.confidence) return b.confidence - a.confidence;
  return a.order - b.order;
}

function keepBestBySpecies(map: Map<string, Candidate>, candidate: Candidate): void {
  const existing = map.get(candidate.speciesKey);
  if (!existing || compareCandidates(candidate, existing) < 0) {
    map.set(candidate.speciesKey, candidate);
  }
}

/**
 * Picks up to `maxItems` distinct preview images for a date that has no AI daily
 * illustration yet:
 *   1. One real bird video thumbnail per unique known species (highest confidence, newest tie-break).
 *   2. One BirdNET-Go species clipart per remaining unique known species not yet shown.
 *   3. Additional distinct bird video thumbnails to fill any remaining slots.
 *
 * Non-bird and unknown/unidentified detections are excluded so empty or noisy days
 * fall back to the pending placeholder instead of misleading imagery.
 */
export function selectDailyPreviewItems(
  clips: Clip[],
  audioIdentifications: AudioIdentification[],
  maxItems = 4
): DailyPreviewItem[] {
  if (maxItems <= 0) return [];

  const videoCandidates: Candidate[] = [];
  const bestVideoBySpecies = new Map<string, Candidate>();

  clips.forEach((clip, order) => {
    const src = toPublicSrc(clip.thumbnailPath);
    if (!src) return;

    let bestIdent: { species: string; confidence: number } | null = null;
    for (const ident of clip.identifications) {
      if (!ident.isBird || !isKnownSpecies(ident.species)) continue;
      const conf = normalizeConfidence(ident.confidence);
      if (!bestIdent || conf > bestIdent.confidence) {
        bestIdent = { species: ident.species.trim(), confidence: conf };
      }
    }
    if (!bestIdent) return;

    const candidate: Candidate = {
      item: {
        kind: "video",
        src,
        label: toTitleCase(bestIdent.species),
      },
      speciesKey: bestIdent.species.toLowerCase(),
      confidence: bestIdent.confidence,
      order,
    };

    videoCandidates.push(candidate);
    keepBestBySpecies(bestVideoBySpecies, candidate);
  });

  const bestAudioBySpecies = new Map<string, Candidate>();
  audioIdentifications.forEach((audio, order) => {
    if (!audio.speciesImagePath || !isKnownSpecies(audio.species)) return;
    const src = toPublicSrc(audio.speciesImagePath);
    if (!src) return;

    const species = audio.species.trim();
    const candidate: Candidate = {
      item: {
        kind: "audio",
        src,
        label: toTitleCase(species),
      },
      speciesKey: species.toLowerCase(),
      confidence: normalizeConfidence(audio.confidence),
      order,
    };

    keepBestBySpecies(bestAudioBySpecies, candidate);
  });

  const selected: DailyPreviewItem[] = [];
  const seenSrcs = new Set<string>();
  const seenSpecies = new Set<string>();

  const tryAdd = (candidate: Candidate, requireNewSpecies: boolean): boolean => {
    if (selected.length >= maxItems) return false;
    if (seenSrcs.has(candidate.item.src)) return false;
    if (requireNewSpecies && seenSpecies.has(candidate.speciesKey)) return false;
    selected.push(candidate.item);
    seenSrcs.add(candidate.item.src);
    seenSpecies.add(candidate.speciesKey);
    return true;
  };

  // Pass 1: unique bird species from real video thumbnails.
  for (const candidate of [...bestVideoBySpecies.values()].sort(compareCandidates)) {
    tryAdd(candidate, true);
  }

  // Pass 2: unique bird species from BirdNET-Go audio clipart not yet represented.
  if (selected.length < maxItems) {
    for (const candidate of [...bestAudioBySpecies.values()].sort(compareCandidates)) {
      tryAdd(candidate, true);
    }
  }

  // Pass 3: additional distinct bird video thumbnails (repeat species allowed).
  if (selected.length < maxItems) {
    for (const candidate of [...videoCandidates].sort(compareCandidates)) {
      tryAdd(candidate, false);
    }
  }

  return selected;
}
