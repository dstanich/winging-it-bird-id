import {
  getAvailableDates,
  getClipsForDate,
  getAudioIdentificationsForDate,
  getDateSummary,
  getDailyImage,
  getDailyWeather,
  formatDateHeading,
  formatClipTime,
} from "@/lib/db";
import type { DailyImage } from "@/lib/db";
import { ClipGrid } from "./clip-grid";
import { ZoomableImage } from "@/components/lightbox";
import { DailyImagePlaceholder } from "@/components/daily-image-placeholder";
import { DailyWeatherStrip } from "@/components/daily-weather-strip";

export function generateStaticParams() {
  return getAvailableDates().map((date) => ({ date }));
}

export default async function DatePage({
  params,
}: {
  params: Promise<{ date: string }>;
}) {
  const { date } = await params;
  const clips = getClipsForDate(date);
  const audioIdentifications = getAudioIdentificationsForDate(date);
  const summary = getDateSummary(clips, audioIdentifications);
  const dailyImage = getDailyImage(date);
  const dailyWeather = getDailyWeather(date);

  return (
    <div className="px-4 py-8">
      <main className="max-w-6xl mx-auto">
        <a
          href="/"
          className="text-sm text-blue-600 dark:text-blue-400 hover:underline"
        >
          &larr; Home
        </a>
        <h1 className="text-3xl font-bold mt-2 mb-4 text-zinc-900 dark:text-zinc-100">
          {formatDateHeading(date)}
        </h1>

        {dailyWeather && <DailyWeatherStrip weather={dailyWeather} />}

        <h2 className="text-xl font-semibold mb-3 text-zinc-800 dark:text-zinc-200">
          Summary
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-x-8 gap-y-6 mb-8">
          <div>
            <h3 className="text-sm font-semibold uppercase tracking-wide mb-2 text-zinc-500 dark:text-zinc-400">
              Video
            </h3>
            <div className="flex flex-col gap-y-2">
              <div className="flex">
                <span className="w-36 shrink-0 text-sm font-medium text-zinc-500 dark:text-zinc-400">Clips</span>
                <span className="text-sm text-zinc-900 dark:text-zinc-100">{summary.video.clipCount}</span>
              </div>
              {summary.video.busiestHour && (
                <div className="flex">
                  <span className="w-36 shrink-0 text-sm font-medium text-zinc-500 dark:text-zinc-400">Busiest hour</span>
                  <span className="text-sm text-zinc-900 dark:text-zinc-100">{summary.video.busiestHour}</span>
                </div>
              )}
              <div className="flex">
                <span className="w-36 shrink-0 text-sm font-medium text-zinc-500 dark:text-zinc-400">Birds</span>
                <span className="text-sm text-zinc-900 dark:text-zinc-100">{summary.video.birdCount}</span>
              </div>
              {summary.video.mostCommonBirds.length > 0 && (
                <div className="flex">
                  <span className="w-36 shrink-0 text-sm font-medium text-zinc-500 dark:text-zinc-400">Most common</span>
                  <span className="text-sm text-zinc-900 dark:text-zinc-100">{summary.video.mostCommonBirds.join(", ")}</span>
                </div>
              )}
              {summary.video.uniqueSpeciesCount > 0 && (
                <div className="flex">
                  <span className="w-36 shrink-0 text-sm font-medium text-zinc-500 dark:text-zinc-400">Unique species</span>
                  <span className="text-sm text-zinc-900 dark:text-zinc-100">{summary.video.uniqueSpeciesCount}</span>
                </div>
              )}
              <div className="flex">
                <span className="w-36 shrink-0 text-sm font-medium text-zinc-500 dark:text-zinc-400">Non-birds</span>
                <span className="text-sm text-zinc-900 dark:text-zinc-100">{summary.video.nonBirdCount}</span>
              </div>
            </div>
          </div>

          <div>
            <h3 className="text-sm font-semibold uppercase tracking-wide mb-2 text-zinc-500 dark:text-zinc-400">
              Audio (BirdNET-Go)
            </h3>
            <div className="flex flex-col gap-y-2">
              <div className="flex">
                <span className="w-36 shrink-0 text-sm font-medium text-zinc-500 dark:text-zinc-400">Songs heard</span>
                <span className="text-sm text-zinc-900 dark:text-zinc-100">{summary.audio.detectionCount}</span>
              </div>
              {summary.audio.busiestHour && (
                <div className="flex">
                  <span className="w-36 shrink-0 text-sm font-medium text-zinc-500 dark:text-zinc-400">Busiest hour</span>
                  <span className="text-sm text-zinc-900 dark:text-zinc-100">{summary.audio.busiestHour}</span>
                </div>
              )}
              {summary.audio.uniqueSpeciesCount > 0 && (
                <div className="flex">
                  <span className="w-36 shrink-0 text-sm font-medium text-zinc-500 dark:text-zinc-400">Species heard</span>
                  <span className="text-sm text-zinc-900 dark:text-zinc-100">{summary.audio.uniqueSpeciesCount}</span>
                </div>
              )}
              {summary.audio.mostCommonSpecies.length > 0 && (
                <div className="flex">
                  <span className="w-36 shrink-0 text-sm font-medium text-zinc-500 dark:text-zinc-400">Most common</span>
                  <span className="text-sm text-zinc-900 dark:text-zinc-100">{summary.audio.mostCommonSpecies.join(", ")}</span>
                </div>
              )}
            </div>
          </div>

          <div>
            <h3 className="text-sm font-semibold uppercase tracking-wide mb-2 text-zinc-500 dark:text-zinc-400">
              Species of the Day
            </h3>
            <DailyImagePanel dailyImage={dailyImage} />
          </div>
        </div>

        <h2 className="text-xl font-semibold mb-3 text-zinc-800 dark:text-zinc-200">
          Feeder Activity
        </h2>
        <ClipGrid
          clips={clips}
          clipTimes={Object.fromEntries(clips.map((c) => [c.id, formatClipTime(c.createdAt)]))}
          audioIdentifications={audioIdentifications}
          audioTimes={Object.fromEntries(
            audioIdentifications.map((a) => [String(a.id), formatClipTime(a.detectedAt)])
          )}
        />
      </main>
    </div>
  );
}

function DailyImagePanel({ dailyImage }: { dailyImage: DailyImage | null }) {
  // Small fixed square so the placeholder doesn't make the summary taller than the stat columns.
  if (!dailyImage) {
    return (
      <div>
        <DailyImagePlaceholder status="pending" className="h-28 w-28" />
        <p className="mt-2 text-xs text-zinc-500 dark:text-zinc-400">
          Generated after the day ends (7 AM local time).
        </p>
      </div>
    );
  }
  if (!dailyImage.imagePath) return <DailyImagePlaceholder status="no-birds" className="h-28 w-28" />;

  const alt = `Cartoon illustration of ${dailyImage.species.join(", ")}`;
  return (
    <div className="max-w-xs">
      <ZoomableImage
        src={`/${dailyImage.imagePath}`}
        alt={alt}
        title={dailyImage.species.join(", ")}
        className="aspect-square w-full rounded-lg object-cover border border-zinc-200 dark:border-zinc-800 cursor-pointer"
      />
    </div>
  );
}
