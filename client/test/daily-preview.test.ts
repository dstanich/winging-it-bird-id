import { describe, expect, it } from "vitest";
import type { AudioIdentification, Clip, Identification } from "@/lib/db";
import { selectDailyPreviewItems } from "@/lib/daily-preview";

function makeIdent(overrides: Partial<Identification> = {}): Identification {
  return {
    isBird: true,
    species: "house sparrow",
    gender: null,
    count: 1,
    confidence: 0.9,
    nonBirdSpecies: null,
    model: "gemini-test",
    ...overrides,
  };
}

function makeClip(id: number, overrides: Partial<Clip> = {}): Clip {
  return {
    id,
    createdAt: `2026-12-28T12:${String(id % 60).padStart(2, "0")}:00.000Z`,
    thumbnailPath: `downloads/2026/12/28/${id}.jpg`,
    identifications: [makeIdent()],
    ...overrides,
  };
}

function makeAudio(id: number, overrides: Partial<AudioIdentification> = {}): AudioIdentification {
  return {
    id,
    detectedAt: `2026-12-28T12:${String(id % 60).padStart(2, "0")}:00-06:00`,
    species: "Blue Jay",
    scientificName: "Cyanocitta cristata",
    confidence: 0.85,
    audioPath: `downloads/2026/12/28/audio-${id}.wav`,
    speciesImagePath: "downloads/species/cyanocitta_cristata.jpg",
    ...overrides,
  };
}

describe("selectDailyPreviewItems", () => {
  it("returns an empty array when there are no clips or audio detections", () => {
    expect(selectDailyPreviewItems([], [])).toEqual([]);
  });

  it("returns an empty array when maxItems is non-positive", () => {
    expect(selectDailyPreviewItems([makeClip(1)], [makeAudio(1)], 0)).toEqual([]);
    expect(selectDailyPreviewItems([makeClip(1)], [makeAudio(1)], -2)).toEqual([]);
  });

  it("excludes non-bird, unknown, and unidentified entries", () => {
    const clips = [
      makeClip(1, { identifications: [makeIdent({ isBird: false, species: null, nonBirdSpecies: "squirrel" })] }),
      makeClip(2, { identifications: [makeIdent({ species: "unknown bird" })] }),
      makeClip(3, { identifications: [makeIdent({ species: "unidentified" })] }),
      makeClip(4, { identifications: [makeIdent({ species: "   " })] }),
    ];
    const audio = [
      makeAudio(1, { species: "Unknown" }),
      makeAudio(2, { species: null }),
    ];

    expect(selectDailyPreviewItems(clips, audio)).toEqual([]);
  });

  it("returns a single title-cased video item with a leading slash", () => {
    const result = selectDailyPreviewItems(
      [makeClip(10, { identifications: [makeIdent({ species: "northern cardinal", confidence: 0.92 })] })],
      []
    );

    expect(result).toEqual([
      {
        kind: "video",
        src: "/downloads/2026/12/28/10.jpg",
        label: "Northern Cardinal",
      },
    ]);
  });

  it("prefers one clip per unique species sorted by confidence desc, newest first on ties", () => {
    // Input is newest-first as returned by getClipsForDate
    const clips = [
      makeClip(1, { identifications: [makeIdent({ species: "house sparrow", confidence: 0.8 })] }),
      makeClip(2, { identifications: [makeIdent({ species: "House Sparrow", confidence: 0.95 })] }),
      makeClip(3, { identifications: [makeIdent({ species: "blue jay", confidence: 0.95 })] }),
      makeClip(4, { identifications: [makeIdent({ species: "american goldfinch", confidence: 0.7 })] }),
      makeClip(5, { identifications: [makeIdent({ species: "black-capped chickadee", confidence: 0.99 })] }),
      makeClip(6, { identifications: [makeIdent({ species: "mourning dove", confidence: 0.5 })] }),
    ];

    expect(selectDailyPreviewItems(clips, [])).toEqual([
      { kind: "video", src: "/downloads/2026/12/28/5.jpg", label: "Black-capped Chickadee" },
      { kind: "video", src: "/downloads/2026/12/28/2.jpg", label: "House Sparrow" },
      { kind: "video", src: "/downloads/2026/12/28/3.jpg", label: "Blue Jay" },
      { kind: "video", src: "/downloads/2026/12/28/4.jpg", label: "American Goldfinch" },
    ]);
  });

  it("fills remaining slots with unique audio species before backfilling repeat video species", () => {
    const clips = [
      makeClip(1, { identifications: [makeIdent({ species: "house sparrow", confidence: 0.95 })] }),
      makeClip(2, { identifications: [makeIdent({ species: "house sparrow", confidence: 0.92 })] }),
      makeClip(3, { identifications: [makeIdent({ species: "house sparrow", confidence: 0.9 })] }),
    ];
    const audio = [
      // Duplicate of video species (case-insensitive) should be skipped
      makeAudio(1, {
        species: "House Sparrow",
        confidence: 0.99,
        speciesImagePath: "downloads/species/passer_domesticus.jpg",
      }),
      makeAudio(2, {
        species: "Blue Jay",
        confidence: 0.88,
        speciesImagePath: "downloads/species/cyanocitta_cristata.jpg",
      }),
      makeAudio(3, {
        species: "American Goldfinch",
        confidence: 0.75,
        speciesImagePath: "downloads/species/spinus_tristis.jpg",
      }),
    ];

    expect(selectDailyPreviewItems(clips, audio)).toEqual([
      { kind: "video", src: "/downloads/2026/12/28/1.jpg", label: "House Sparrow" },
      { kind: "audio", src: "/downloads/species/cyanocitta_cristata.jpg", label: "Blue Jay" },
      { kind: "audio", src: "/downloads/species/spinus_tristis.jpg", label: "American Goldfinch" },
      { kind: "video", src: "/downloads/2026/12/28/2.jpg", label: "House Sparrow" },
    ]);
  });

  it("backfills distinct video thumbnails when fewer than 4 unique species exist", () => {
    const clips = [
      makeClip(1, { identifications: [makeIdent({ species: "northern cardinal", confidence: 0.6 })] }),
      makeClip(2, { identifications: [makeIdent({ species: "northern cardinal", confidence: 0.95 })] }),
      makeClip(3, { identifications: [makeIdent({ species: "northern cardinal", confidence: 0.8 })] }),
      makeClip(4, {
        thumbnailPath: "downloads/2026/12/28/3.jpg", // duplicate src should be ignored
        identifications: [makeIdent({ species: "northern cardinal", confidence: 0.99 })],
      }),
      makeClip(5, { identifications: [makeIdent({ species: "northern cardinal", confidence: 0.7 })] }),
    ];

    // Clip 4 shares 3.jpg with clip 3 and has the highest confidence (0.99),
    // so 3.jpg wins Pass 1 and clip 3's duplicate path is skipped in Pass 3.
    expect(selectDailyPreviewItems(clips, [])).toEqual([
      { kind: "video", src: "/downloads/2026/12/28/3.jpg", label: "Northern Cardinal" },
      { kind: "video", src: "/downloads/2026/12/28/2.jpg", label: "Northern Cardinal" },
      { kind: "video", src: "/downloads/2026/12/28/5.jpg", label: "Northern Cardinal" },
      { kind: "video", src: "/downloads/2026/12/28/1.jpg", label: "Northern Cardinal" },
    ]);
  });

  it("uses the highest-confidence known bird identification on multi-ident clips", () => {
    const clips = [
      makeClip(1, {
        identifications: [
          makeIdent({ isBird: false, species: null, nonBirdSpecies: "squirrel", confidence: 0.99 }),
          makeIdent({ species: "house finch", confidence: 0.6 }),
          makeIdent({ species: "northern cardinal", confidence: 0.9 }),
        ],
      }),
    ];

    expect(selectDailyPreviewItems(clips, [])).toEqual([
      { kind: "video", src: "/downloads/2026/12/28/1.jpg", label: "Northern Cardinal" },
    ]);
  });

  it("deduplicates identical audio clipart paths and skips blank media paths", () => {
    const clips = [
      makeClip(1, { thumbnailPath: "   " }),
    ];
    const audio = [
      makeAudio(1, { speciesImagePath: null }),
      makeAudio(2, { speciesImagePath: "  " }),
      makeAudio(3, { species: "Blue Jay", confidence: 0.9, speciesImagePath: "downloads/species/shared.jpg" }),
      makeAudio(4, { species: "Steller's Jay", confidence: 0.8, speciesImagePath: "downloads/species/shared.jpg" }),
    ];

    expect(selectDailyPreviewItems(clips, audio)).toEqual([
      { kind: "audio", src: "/downloads/species/shared.jpg", label: "Blue Jay" },
    ]);
  });

  it("ranks null confidence below explicit zero confidence", () => {
    const clips = [
      makeClip(1, { identifications: [makeIdent({ species: "house sparrow", confidence: null })] }),
      makeClip(2, { identifications: [makeIdent({ species: "blue jay", confidence: 0 })] }),
    ];

    expect(selectDailyPreviewItems(clips, [])).toEqual([
      { kind: "video", src: "/downloads/2026/12/28/2.jpg", label: "Blue Jay" },
      { kind: "video", src: "/downloads/2026/12/28/1.jpg", label: "House Sparrow" },
    ]);
  });

  it("preserves an existing leading slash on media paths", () => {
    const result = selectDailyPreviewItems(
      [makeClip(1, { thumbnailPath: "/downloads/2026/12/28/1.jpg" })],
      []
    );
    expect(result[0].src).toBe("/downloads/2026/12/28/1.jpg");
  });
});
