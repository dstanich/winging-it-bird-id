// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AudioIdentification, Clip, DailyImage, DailyWeather, DateSummary } from "@/lib/db";

const mockClips = new Map<string, Clip[]>();
const mockAudio = new Map<string, AudioIdentification[]>();
const mockDailyImage = new Map<string, DailyImage | null>();
const mockDailyWeather = new Map<string, DailyWeather | null>();

vi.mock("@/lib/db", () => ({
  getClipsForDate: (date: string) => mockClips.get(date) ?? [],
  getAudioIdentificationsForDate: (date: string) => mockAudio.get(date) ?? [],
  getDailyImage: (date: string) => mockDailyImage.get(date) ?? null,
  getDailyWeather: (date: string) => mockDailyWeather.get(date) ?? null,
  getDateSummary: (clips: Clip[], audio: AudioIdentification[]): DateSummary => ({
    video: {
      clipCount: clips.length,
      birdCount: clips.reduce((n, c) => n + c.identifications.filter((i) => i.isBird).length, 0),
      nonBirdCount: clips.reduce((n, c) => n + c.identifications.filter((i) => !i.isBird).length, 0),
      mostCommonBirds: [],
      busiestHour: null,
      uniqueSpeciesCount: clips.filter((c) => c.identifications.some((i) => i.isBird)).length,
    },
    audio: {
      detectionCount: audio.length,
      uniqueSpeciesCount: audio.length,
      mostCommonSpecies: [],
      busiestHour: null,
    },
  }),
  formatDateHeading: (date: string) => `Heading ${date}`,
}));

import { DateCardGrid } from "@/components/date-card-grid";

beforeEach(() => {
  mockClips.clear();
  mockAudio.clear();
  mockDailyImage.clear();
  mockDailyWeather.clear();
});

afterEach(cleanup);

describe("DateCardGrid", () => {
  it("shows a live preview collage for pending days with known bird captures", () => {
    mockClips.set("2026-12-28", [
      {
        id: 1,
        createdAt: "2026-12-28T15:00:00.000Z",
        thumbnailPath: "downloads/2026/12/28/1.jpg",
        identifications: [
          {
            isBird: true,
            species: "northern cardinal",
            gender: "male",
            count: 1,
            confidence: 0.94,
            nonBirdSpecies: null,
            model: "gemini-test",
          },
        ],
      },
    ]);
    mockDailyImage.set("2026-12-28", null);

    render(<DateCardGrid dates={["2026-12-28"]} />);

    expect(screen.getByText("Art pending")).toBeInTheDocument();
    expect(screen.getByText("Live preview")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Preview photo of Northern Cardinal" })).toBeInTheDocument();
    expect(screen.queryByText("PENDING")).not.toBeInTheDocument();
  });

  it("falls back to the pending placeholder with a hint when no known bird images exist yet", () => {
    mockClips.set("2026-12-28", [
      {
        id: 1,
        createdAt: "2026-12-28T15:00:00.000Z",
        thumbnailPath: "downloads/2026/12/28/1.jpg",
        identifications: [
          {
            isBird: false,
            species: null,
            gender: null,
            count: 1,
            confidence: 0.9,
            nonBirdSpecies: "squirrel",
            model: "gemini-test",
          },
        ],
      },
    ]);
    mockDailyImage.set("2026-12-28", null);

    render(<DateCardGrid dates={["2026-12-28"]} />);

    expect(screen.getByText("PENDING")).toBeInTheDocument();
    expect(screen.getByText("Daily art after day ends")).toBeInTheDocument();
    expect(screen.queryByText("Art pending")).not.toBeInTheDocument();
  });

  it("renders the AI illustration for completed days and no-birds placeholder for empty completed days", () => {
    mockDailyImage.set("2026-12-27", {
      date: "2026-12-27",
      imagePath: "downloads/2026/12/27/daily-2026-12-27.png",
      species: ["Blue Jay"],
    });
    mockDailyImage.set("2026-12-26", {
      date: "2026-12-26",
      imagePath: null,
      species: [],
    });

    render(<DateCardGrid dates={["2026-12-27", "2026-12-26"]} />);

    expect(screen.getByRole("img", { name: "Cartoon illustration of Blue Jay" })).toBeInTheDocument();
    expect(screen.getByText("No birds identified")).toBeInTheDocument();
    expect(screen.queryByText("Art pending")).not.toBeInTheDocument();
  });
});
