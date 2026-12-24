import Database from "better-sqlite3";
import path from "path";
import { isUnknownSpecies, toTitleCase } from "./species";
import type { DailyWeather, Weather } from "./weather";

export type { DailyWeather, Weather } from "./weather";

interface WeatherJoinColumns {
  w_observed_at?: string | null;
  w_temperature_f?: number | null;
  w_apparent_temperature_f?: number | null;
  w_weather_code?: number | null;
  w_is_day?: number | null;
  w_relative_humidity?: number | null;
  w_dew_point_f?: number | null;
  w_wind_speed_mph?: number | null;
  w_wind_gusts_mph?: number | null;
  w_wind_direction_deg?: number | null;
  w_cloud_cover?: number | null;
  w_pressure_msl_hpa?: number | null;
  w_visibility_mi?: number | null;
  w_uv_index?: number | null;
}

const WEATHER_SELECT_COLUMNS = `
  w.observed_at as w_observed_at,
  w.temperature_f as w_temperature_f,
  w.apparent_temperature_f as w_apparent_temperature_f,
  w.weather_code as w_weather_code,
  w.is_day as w_is_day,
  w.relative_humidity as w_relative_humidity,
  w.dew_point_f as w_dew_point_f,
  w.wind_speed_mph as w_wind_speed_mph,
  w.wind_gusts_mph as w_wind_gusts_mph,
  w.wind_direction_deg as w_wind_direction_deg,
  w.cloud_cover as w_cloud_cover,
  w.pressure_msl_hpa as w_pressure_msl_hpa,
  w.visibility_mi as w_visibility_mi,
  w.uv_index as w_uv_index
`;

interface ClipRow extends WeatherJoinColumns {
  id: number;
  created_at: string;
  local_thumbnail_path: string;
  time_zone: string;
  is_bird: number | null;
  species: string | null;
  gender: string | null;
  count: number | null;
  confidence: number | null;
  non_bird_species: string | null;
  ai_model_id: number | null;
  ai_prompt_id: number | null;
  model: string | null;
}

export interface Identification {
  isBird: boolean;
  species: string | null;
  gender: string | null;
  count: number | null;
  confidence: number | null;
  nonBirdSpecies: string | null;
  model: string | null;
}

export interface Clip {
  id: number;
  createdAt: string;
  thumbnailPath: string;
  identifications: Identification[];
  weather?: Weather | null;
}

export interface DateGroup {
  date: string;
  clips: Clip[];
}

interface AudioIdentificationRow extends WeatherJoinColumns {
  id: number;
  detected_at: string;
  species: string | null;
  scientific_name: string | null;
  confidence: number | null;
  local_audio_path: string | null;
  species_image_path: string | null;
}

export interface AudioIdentification {
  id: number;
  detectedAt: string;
  species: string | null;
  scientificName: string | null;
  confidence: number | null;
  audioPath: string | null;
  speciesImagePath: string | null;
  weather?: Weather | null;
}

interface DailyImageRow {
  date: string;
  species: string;
  local_path: string | null;
}

export interface DailyImage {
  date: string;
  /** Null when the day completed with no known bird species. */
  imagePath: string | null;
  species: string[];
}

interface DailyWeatherRow {
  date: string;
  weather_code: number | null;
  temperature_max_f: number | null;
  temperature_min_f: number | null;
  apparent_temperature_max_f: number | null;
  apparent_temperature_min_f: number | null;
  precipitation_sum_in: number | null;
  precipitation_hours: number | null;
  snowfall_sum_in: number | null;
  wind_speed_max_mph: number | null;
  wind_gusts_max_mph: number | null;
  wind_direction_dominant_deg: number | null;
  sunrise: string | null;
  sunset: string | null;
  daylight_duration_s: number | null;
  uv_index_max: number | null;
}

const RETENTION_DAYS = parseInt(process.env.RETENTION_DAYS || "60", 10);
const cutoffIso = new Date(Date.now() - RETENTION_DAYS * 1000 * 60 * 60 * 24).toISOString();

function getDb() {
  const dbPath = path.join(process.cwd(), "data", "bird-data.db");
  return new Database(dbPath, { readonly: true });
}

// Formatters are built once and reused: toLocale*String() constructs a new Intl
// formatter on every call, which dominated build time once every row was bucketed.
// en-CA is used only for its YYYY-MM-DD output (en-US gives M/D/YYYY), safe for URL paths and string comparison.
const chicagoDateFormat = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago" });
const humanDateFormat = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Chicago",
  weekday: "long",
  year: "numeric",
  month: "long",
  day: "numeric",
});
const hourFormat = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", hour: "numeric", hour12: false });
const clipTimeFormat = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Chicago",
  hour: "numeric",
  minute: "2-digit",
});

function toChicagoDate(isoString: string): string {
  return chicagoDateFormat.format(new Date(isoString));
}

function toHumanDate(isoString: string): string {
  return humanDateFormat.format(new Date(isoString));
}

/** Groups rows by Chicago date, preserving their order within each date. */
function groupByChicagoDate<T>(rows: T[], timestamp: (row: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const date = toChicagoDate(timestamp(row));
    const group = groups.get(date);
    if (group) group.push(row);
    else groups.set(date, [row]);
  }
  return groups;
}

// Every page and date card asks for one date's rows, so the whole retention window is
// loaded and bucketed once per build worker instead of once per call. Not cached under
// `next dev`, so the dev server picks up new data without a restart.
const cacheRows = process.env.NODE_ENV !== "development";
let clipsByDate: Map<string, Clip[]> | undefined;
let audioByDate: Map<string, AudioIdentification[]> | undefined;
let dailyWeatherByDate: Map<string, DailyWeather> | undefined;

function hasWeatherJoin(db: Database.Database, tableName: "clips" | "audio_identifications"): boolean {
  const hasTable = db
    .prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'weather'`)
    .get();
  if (!hasTable) return false;
  const cols = db.pragma(`table_info(${tableName})`) as { name: string }[];
  return cols.some((c) => c.name === "weather_id");
}

function rowToWeather(row: WeatherJoinColumns): Weather | null {
  if (row.w_observed_at == null) return null;
  return {
    observedAt: row.w_observed_at,
    temperatureF: row.w_temperature_f ?? null,
    apparentTemperatureF: row.w_apparent_temperature_f ?? null,
    weatherCode: row.w_weather_code ?? null,
    isDay: row.w_is_day == null ? null : row.w_is_day === 1,
    relativeHumidity: row.w_relative_humidity ?? null,
    dewPointF: row.w_dew_point_f ?? null,
    windSpeedMph: row.w_wind_speed_mph ?? null,
    windGustsMph: row.w_wind_gusts_mph ?? null,
    windDirectionDeg: row.w_wind_direction_deg ?? null,
    cloudCover: row.w_cloud_cover ?? null,
    pressureMslHpa: row.w_pressure_msl_hpa ?? null,
    visibilityMi: row.w_visibility_mi ?? null,
    uvIndex: row.w_uv_index ?? null,
  };
}

function buildClips(rows: ClipRow[]): Clip[] {
  const clipMap = new Map<number, Clip>();
  const clipOrder: number[] = [];

  for (const row of rows) {
    if (!clipMap.has(row.id)) {
      clipMap.set(row.id, {
        id: row.id,
        createdAt: row.created_at,
        thumbnailPath: row.local_thumbnail_path,
        identifications: [],
        weather: rowToWeather(row),
      });
      clipOrder.push(row.id);
    }

    if (row.is_bird !== null) {
      clipMap.get(row.id)!.identifications.push({
        isBird: row.is_bird === 1,
        species: row.species,
        gender: row.gender,
        count: row.count,
        confidence: row.confidence,
        nonBirdSpecies: row.non_bird_species,
        model: row.model,
      });
    }
  }

  return clipOrder.map((id) => clipMap.get(id)!);
}

export function getAvailableDates(): string[] {
  const db = getDb();

  const clipRows = db
    .prepare(`SELECT DISTINCT created_at as ts FROM clips WHERE created_at >= ?`)
    .all(cutoffIso) as { ts: string }[];
  const audioRows = db
    .prepare(`SELECT DISTINCT detected_at as ts FROM audio_identifications WHERE julianday(detected_at) >= julianday(?)`)
    .all(cutoffIso) as { ts: string }[];

  db.close();

  const seen = new Set<string>();
  for (const row of [...clipRows, ...audioRows]) {
    seen.add(toChicagoDate(row.ts));
  }
  return [...seen].sort((a, b) => (a < b ? 1 : -1));
}

function loadClipsByDate(): Map<string, Clip[]> {
  const db = getDb();
  const joinWeather = hasWeatherJoin(db, "clips");

  const rows = db
    .prepare(
      joinWeather
        ? `SELECT c.id, c.created_at, c.local_thumbnail_path, c.time_zone,
                  i.is_bird, i.species, i.gender, i.count, i.confidence, i.non_bird_species,
                  i.ai_model_id, i.ai_prompt_id, s.value as model,
                  ${WEATHER_SELECT_COLUMNS}
           FROM clips c
           LEFT JOIN identifications i ON c.id = i.clip_id
           LEFT JOIN settings s ON i.ai_model_id = s.id
           LEFT JOIN weather w ON c.weather_id = w.id
           WHERE c.created_at >= ?
           ORDER BY c.created_at DESC, i.id ASC`
        : `SELECT c.id, c.created_at, c.local_thumbnail_path, c.time_zone,
                  i.is_bird, i.species, i.gender, i.count, i.confidence, i.non_bird_species,
                  i.ai_model_id, i.ai_prompt_id, s.value as model
           FROM clips c
           LEFT JOIN identifications i ON c.id = i.clip_id
           LEFT JOIN settings s ON i.ai_model_id = s.id
           WHERE c.created_at >= ?
           ORDER BY c.created_at DESC, i.id ASC`
    )
    .all(cutoffIso) as ClipRow[];

  db.close();

  const byDate = new Map<string, Clip[]>();
  for (const [date, dateRows] of groupByChicagoDate(rows, (r) => r.created_at)) {
    byDate.set(date, buildClips(dateRows));
  }
  return byDate;
}

export function getClipsForDate(date: string): Clip[] {
  const byDate = (cacheRows && clipsByDate) || loadClipsByDate();
  if (cacheRows) clipsByDate = byDate;
  return byDate.get(date) ?? [];
}

function loadAudioByDate(): Map<string, AudioIdentification[]> {
  const db = getDb();
  const joinWeather = hasWeatherJoin(db, "audio_identifications");

  const rows = db
    .prepare(
      joinWeather
        ? `SELECT a.id, a.detected_at, a.species, a.scientific_name, a.confidence, a.local_audio_path,
                  s.local_path as species_image_path,
                  ${WEATHER_SELECT_COLUMNS}
           FROM audio_identifications a
           LEFT JOIN species_images s ON a.species_image_id = s.id
           LEFT JOIN weather w ON a.weather_id = w.id
           WHERE julianday(a.detected_at) >= julianday(?)
           ORDER BY julianday(a.detected_at) DESC`
        : `SELECT a.id, a.detected_at, a.species, a.scientific_name, a.confidence, a.local_audio_path,
                  s.local_path as species_image_path
           FROM audio_identifications a
           LEFT JOIN species_images s ON a.species_image_id = s.id
           WHERE julianday(a.detected_at) >= julianday(?)
           ORDER BY julianday(a.detected_at) DESC`
    )
    .all(cutoffIso) as AudioIdentificationRow[];

  db.close();

  const identifications = rows.map((r) => ({
    id: r.id,
    detectedAt: r.detected_at,
    species: r.species,
    scientificName: r.scientific_name,
    confidence: r.confidence,
    audioPath: r.local_audio_path,
    speciesImagePath: r.species_image_path,
    weather: rowToWeather(r),
  }));
  return groupByChicagoDate(identifications, (a) => a.detectedAt);
}

export function getAudioIdentificationsForDate(date: string): AudioIdentification[] {
  const byDate = (cacheRows && audioByDate) || loadAudioByDate();
  if (cacheRows) audioByDate = byDate;
  return byDate.get(date) ?? [];
}

export interface DateSummary {
  video: {
    clipCount: number;
    birdCount: number;
    nonBirdCount: number;
    mostCommonBirds: string[];
    busiestHour: string | null;
    uniqueSpeciesCount: number;
  };
  audio: {
    detectionCount: number;
    uniqueSpeciesCount: number;
    mostCommonSpecies: string[];
    busiestHour: string | null;
  };
}

function findBusiestHour(isoTimestamps: string[]): string | null {
  if (isoTimestamps.length === 0) return null;

  const hourCounts = new Map<number, number>();
  for (const iso of isoTimestamps) {
    const hour = parseInt(hourFormat.format(new Date(iso)), 10);
    hourCounts.set(hour, (hourCounts.get(hour) ?? 0) + 1);
  }
  const maxCount = Math.max(...hourCounts.values());
  const peakHour = [...hourCounts.entries()].find(([, c]) => c === maxCount)![0];

  const fmt = (h: number) => {
    const suffix = h < 12 || h === 24 ? "AM" : "PM";
    const display = h === 0 || h === 24 ? 12 : h > 12 ? h - 12 : h;
    return `${display} ${suffix}`;
  };
  return `${fmt(peakHour)} – ${fmt(peakHour + 1)}`;
}

export function getDateSummary(clips: Clip[], audioIdentifications: AudioIdentification[] = []): DateSummary {
  let videoBirdCount = 0;
  let videoNonBirdCount = 0;
  const videoSpeciesCounts = new Map<string, number>();

  for (const clip of clips) {
    for (const ident of clip.identifications) {
      if (ident.isBird) {
        const count = ident.count ?? 1;
        videoBirdCount += count;
        if (ident.species) {
          videoSpeciesCounts.set(ident.species, (videoSpeciesCounts.get(ident.species) ?? 0) + count);
        }
      } else {
        videoNonBirdCount++;
      }
    }
  }

  let videoMostCommonBirds: string[] = [];
  const knownSpeciesCounts = [...videoSpeciesCounts.entries()].filter(([s]) => !isUnknownSpecies(s));

  if (knownSpeciesCounts.length > 0) {
    const maxCount = Math.max(...knownSpeciesCounts.map(([, c]) => c));
    videoMostCommonBirds = knownSpeciesCounts.filter(([, c]) => c === maxCount).map(([s]) => toTitleCase(s));
  }

  const videoBusiestHour = findBusiestHour(clips.map((c) => c.createdAt));

  const audioUniqueSpeciesCount = new Set(
    audioIdentifications.map((a) => a.scientificName).filter((s): s is string => s != null)
  ).size;

  const audioSpeciesCounts = new Map<string, number>();
  for (const ident of audioIdentifications) {
    if (ident.species) {
      audioSpeciesCounts.set(ident.species, (audioSpeciesCounts.get(ident.species) ?? 0) + 1);
    }
  }

  let audioMostCommonSpecies: string[] = [];
  if (audioSpeciesCounts.size > 0) {
    const maxCount = Math.max(...audioSpeciesCounts.values());
    audioMostCommonSpecies = [...audioSpeciesCounts.entries()].filter(([, c]) => c === maxCount).map(([s]) => s);
  }

  const audioBusiestHour = findBusiestHour(audioIdentifications.map((a) => a.detectedAt));

  return {
    video: {
      clipCount: clips.length,
      birdCount: videoBirdCount,
      nonBirdCount: videoNonBirdCount,
      mostCommonBirds: videoMostCommonBirds,
      busiestHour: videoBusiestHour,
      uniqueSpeciesCount: knownSpeciesCounts.length,
    },
    audio: {
      detectionCount: audioIdentifications.length,
      uniqueSpeciesCount: audioUniqueSpeciesCount,
      mostCommonSpecies: audioMostCommonSpecies,
      busiestHour: audioBusiestHour,
    },
  };
}

export function formatClipTime(isoString: string): string {
  return clipTimeFormat.format(new Date(isoString));
}

/**
 * The AI-generated species image for a date, or null if it hasn't been
 * generated yet (the day isn't complete, or generation hasn't succeeded).
 */
export function getDailyImage(date: string): DailyImage | null {
  if (date < toChicagoDate(cutoffIso)) return null;

  const db = getDb();
  // The server creates this table on startup; a DB it hasn't opened since then won't have it yet.
  const hasTable = db
    .prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'daily_images'`)
    .get();
  const row = hasTable
    ? (db
        .prepare(`SELECT date, species, local_path FROM daily_images WHERE date = ?`)
        .get(date) as DailyImageRow | undefined)
    : undefined;
  db.close();

  if (!row) return null;
  return {
    date: row.date,
    imagePath: row.local_path,
    species: JSON.parse(row.species) as string[],
  };
}

function loadDailyWeatherByDate(): Map<string, DailyWeather> {
  const db = getDb();
  const hasTable = db
    .prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'daily_weather'`)
    .get();
  const rows = hasTable
    ? (db
        .prepare(
          `SELECT date, weather_code, temperature_max_f, temperature_min_f,
                  apparent_temperature_max_f, apparent_temperature_min_f,
                  precipitation_sum_in, precipitation_hours, snowfall_sum_in,
                  wind_speed_max_mph, wind_gusts_max_mph, wind_direction_dominant_deg,
                  sunrise, sunset, daylight_duration_s, uv_index_max
           FROM daily_weather
           WHERE date >= ?`
        )
        .all(toChicagoDate(cutoffIso)) as DailyWeatherRow[])
    : [];
  db.close();

  const byDate = new Map<string, DailyWeather>();
  for (const row of rows) {
    byDate.set(row.date, {
      date: row.date,
      weatherCode: row.weather_code ?? null,
      temperatureMaxF: row.temperature_max_f ?? null,
      temperatureMinF: row.temperature_min_f ?? null,
      apparentTemperatureMaxF: row.apparent_temperature_max_f ?? null,
      apparentTemperatureMinF: row.apparent_temperature_min_f ?? null,
      precipitationSumIn: row.precipitation_sum_in ?? null,
      precipitationHours: row.precipitation_hours ?? null,
      snowfallSumIn: row.snowfall_sum_in ?? null,
      windSpeedMaxMph: row.wind_speed_max_mph ?? null,
      windGustsMaxMph: row.wind_gusts_max_mph ?? null,
      windDirectionDominantDeg: row.wind_direction_dominant_deg ?? null,
      sunrise: row.sunrise ?? null,
      sunset: row.sunset ?? null,
      daylightDurationS: row.daylight_duration_s ?? null,
      uvIndexMax: row.uv_index_max ?? null,
    });
  }
  return byDate;
}

/**
 * Daily weather summary for a local YYYY-MM-DD date, or null if unavailable,
 * outside the retention window, or the DB predates the `daily_weather` table.
 */
export function getDailyWeather(date: string): DailyWeather | null {
  if (date < toChicagoDate(cutoffIso)) return null;
  const byDate = (cacheRows && dailyWeatherByDate) || loadDailyWeatherByDate();
  if (cacheRows) dailyWeatherByDate = byDate;
  return byDate.get(date) ?? null;
}

export interface ActiveSettings {
  aiModel: string | null;
  aiPrompt: string | null;
  aiImageModel: string | null;
  aiImagePrompt: string | null;
}

export function getActiveSettings(): ActiveSettings {
  const db = getDb();

  const rows = db
    .prepare(
      `SELECT name, value FROM settings WHERE is_active = 1 AND name IN ('ai_model', 'ai_prompt', 'ai_image_model', 'ai_image_prompt')`
    )
    .all() as { name: string; value: string }[];

  db.close();

  const settings: ActiveSettings = { aiModel: null, aiPrompt: null, aiImageModel: null, aiImagePrompt: null };

  for (const row of rows) {
    if (row.name === "ai_model") settings.aiModel = row.value;
    if (row.name === "ai_prompt") settings.aiPrompt = row.value;
    if (row.name === "ai_image_model") settings.aiImageModel = row.value;
    if (row.name === "ai_image_prompt") settings.aiImagePrompt = row.value;
  }

  return settings;
}

export function formatDateHeading(date: string): string {
  // UTC noon is 6-7 AM in Chicago, so the day can't shift regardless of the host time zone.
  return toHumanDate(date + "T12:00:00Z");
}
