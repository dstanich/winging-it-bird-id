/**
 * Historical hourly weather lookup via Open-Meteo (free for non-commercial use,
 * no API key required; CC BY 4.0 attribution: "Weather data by Open-Meteo.com").
 *
 * Rounds each observation timestamp to the nearest UTC hour, caches fetched
 * hours in SQLite so repeated observations in the same day incur zero extra
 * HTTP requests, and supports batched multi-day backfilling for existing rows.
 */

import type { Storage } from './storage.ts';
import type { WeatherInput } from './types.ts';

const MS_PER_HOUR = 3_600_000;
const MS_PER_DAY = 86_400_000;
const METERS_PER_MILE = 1609.344;
const FORECAST_MAX_AGE_DAYS = 90;
const MAX_BATCH_SPAN_DAYS = 31;
const DEFAULT_TIMEOUT_MS = 15_000;

const FORECAST_ENDPOINT = 'https://api.open-meteo.com/v1/forecast';
const ARCHIVE_ENDPOINT = 'https://archive-api.open-meteo.com/v1/archive';

const ARCHIVE_HOURLY_VARS = [
  'temperature_2m',
  'apparent_temperature',
  'weather_code',
  'is_day',
  'relative_humidity_2m',
  'dew_point_2m',
  'wind_speed_10m',
  'wind_gusts_10m',
  'wind_direction_10m',
  'cloud_cover',
  'pressure_msl',
] as const;

const FORECAST_HOURLY_VARS = [
  ...ARCHIVE_HOURLY_VARS,
  'visibility',
  'uv_index',
] as const;

export interface WeatherProviderOptions {
  latitude: number;
  longitude: number;
  /** Per-request HTTP timeout in milliseconds (defaults to 15000). */
  timeoutMs?: number;
}

interface OpenMeteoHourlyPayload {
  time?: string[];
  temperature_2m?: (number | null)[];
  apparent_temperature?: (number | null)[];
  weather_code?: (number | null)[];
  is_day?: (number | null)[];
  relative_humidity_2m?: (number | null)[];
  dew_point_2m?: (number | null)[];
  wind_speed_10m?: (number | null)[];
  wind_gusts_10m?: (number | null)[];
  wind_direction_10m?: (number | null)[];
  cloud_cover?: (number | null)[];
  pressure_msl?: (number | null)[];
  visibility?: (number | null)[];
  uv_index?: (number | null)[];
}

interface OpenMeteoResponse {
  error?: boolean;
  reason?: string;
  hourly?: OpenMeteoHourlyPayload;
}

/**
 * Rounds an ISO 8601 timestamp (Z or UTC offset) to the nearest whole UTC hour,
 * formatted as `YYYY-MM-DDTHH:00:00Z`.
 */
export function roundToNearestUtcHour(timestampIso: string): string {
  const ms = Date.parse(timestampIso);
  if (Number.isNaN(ms)) {
    throw new Error(`Invalid timestamp: "${timestampIso}"`);
  }
  const roundedMs = Math.round(ms / MS_PER_HOUR) * MS_PER_HOUR;
  return new Date(roundedMs).toISOString().replace('.000Z', 'Z');
}

/** Normalizes Open-Meteo's UTC strings (`YYYY-MM-DDTHH:MM` or `YYYY-MM-DDTHH:MM:SS`) to `YYYY-MM-DDTHH:00:00Z`. */
function normalizeOpenMeteoTime(timeStr: string): string | null {
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(timeStr)) {
    return `${timeStr}:00Z`;
  }
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(timeStr)) {
    return `${timeStr}Z`;
  }
  const ms = Date.parse(timeStr);
  if (Number.isNaN(ms)) return null;
  return new Date(ms).toISOString().replace('.000Z', 'Z');
}

function numericOrNull(values: (number | null)[] | undefined, index: number): number | null {
  if (!values || index >= values.length) return null;
  const val = values[index];
  return typeof val === 'number' && Number.isFinite(val) ? val : null;
}

function metersToMiles(meters: number | null): number | null {
  if (meters === null) return null;
  return Math.round((meters / METERS_PER_MILE) * 10) / 10;
}

/** Enumerates every `YYYY-MM-DD` date inclusive from startDate to endDate. */
function eachUtcDate(startDate: string, endDate: string): string[] {
  const dates: string[] = [];
  const startMs = Date.parse(`${startDate}T00:00:00Z`);
  const endMs = Date.parse(`${endDate}T00:00:00Z`);
  if (Number.isNaN(startMs) || Number.isNaN(endMs) || startMs > endMs) return dates;
  for (let ms = startMs; ms <= endMs; ms += MS_PER_DAY) {
    dates.push(new Date(ms).toISOString().slice(0, 10));
  }
  return dates;
}

/**
 * Splits a sorted list of unique `YYYY-MM-DD` strings into `[startDate, endDate]`
 * chunks each spanning at most `maxSpanDays` calendar days.
 */
function chunkDateRanges(sortedDates: string[], maxSpanDays: number): [string, string][] {
  const ranges: [string, string][] = [];
  if (sortedDates.length === 0) return ranges;

  let rangeStart = sortedDates[0];
  let rangeStartMs = Date.parse(`${rangeStart}T00:00:00Z`);
  let rangeEnd = sortedDates[0];

  for (let i = 1; i < sortedDates.length; i++) {
    const date = sortedDates[i];
    const dateMs = Date.parse(`${date}T00:00:00Z`);
    const spanDays = Math.round((dateMs - rangeStartMs) / MS_PER_DAY) + 1;
    if (spanDays <= maxSpanDays) {
      rangeEnd = date;
    } else {
      ranges.push([rangeStart, rangeEnd]);
      rangeStart = date;
      rangeStartMs = dateMs;
      rangeEnd = date;
    }
  }
  ranges.push([rangeStart, rangeEnd]);
  return ranges;
}

export class WeatherProvider {
  storage: Storage;
  latitude: number;
  longitude: number;
  timeoutMs: number;
  private failedDates: Set<string>;

  constructor(storage: Storage, { latitude, longitude, timeoutMs = DEFAULT_TIMEOUT_MS }: WeatherProviderOptions) {
    this.storage = storage;
    this.latitude = latitude;
    this.longitude = longitude;
    this.timeoutMs = timeoutMs;
    this.failedDates = new Set();
  }

  /**
   * Clears the per-pass failed-date cache so transient Open-Meteo errors are
   * retried on the next server tick without hammering the API within one tick.
   */
  resetPass(): void {
    this.failedDates.clear();
  }

  _isArchiveDate(utcDate: string): boolean {
    const dateMs = Date.parse(`${utcDate}T00:00:00Z`);
    const todayStartMs = Date.UTC(
      new Date().getUTCFullYear(),
      new Date().getUTCMonth(),
      new Date().getUTCDate(),
    );
    return todayStartMs - dateMs > FORECAST_MAX_AGE_DAYS * MS_PER_DAY;
  }

  _buildUrl(startDate: string, endDate: string, useArchive: boolean): string {
    const endpoint = useArchive ? ARCHIVE_ENDPOINT : FORECAST_ENDPOINT;
    const hourlyVars = useArchive ? ARCHIVE_HOURLY_VARS : FORECAST_HOURLY_VARS;
    // Keep commas literal in `hourly=...`; Open-Meteo rejects percent-encoded `%2C`.
    const params = [
      `latitude=${encodeURIComponent(String(this.latitude))}`,
      `longitude=${encodeURIComponent(String(this.longitude))}`,
      `hourly=${hourlyVars.join(',')}`,
      'temperature_unit=fahrenheit',
      'wind_speed_unit=mph',
      'timezone=UTC',
      `start_date=${startDate}`,
      `end_date=${endDate}`,
    ];
    return `${endpoint}?${params.join('&')}`;
  }

  async _fetchAndCacheRange(
    startDate: string,
    endDate: string,
    useArchive: boolean,
    maxRequestedHour: string | null,
  ): Promise<boolean> {
    const url = this._buildUrl(startDate, endDate, useArchive);
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(this.timeoutMs) });
      if (!response.ok) {
        throw new Error(`Open-Meteo request failed (${response.status}): ${startDate}..${endDate}`);
      }
      const payload = await response.json() as OpenMeteoResponse;
      if (payload.error) {
        throw new Error(`Open-Meteo API error: ${payload.reason || 'unknown error'}`);
      }

      const hourly = payload.hourly;
      const times = hourly?.time;
      if (!hourly || !Array.isArray(times) || times.length === 0) {
        throw new Error(`Open-Meteo returned no hourly data for ${startDate}..${endDate}`);
      }

      // Current-day forecast guard: never freeze future forecast hours beyond
      // max(currentRoundedUtcHour, requestedHour) into SQLite.
      const currentRoundedHour = roundToNearestUtcHour(new Date().toISOString());
      const maxCacheHour = maxRequestedHour && maxRequestedHour > currentRoundedHour
        ? maxRequestedHour
        : currentRoundedHour;

      const records: WeatherInput[] = [];
      for (let i = 0; i < times.length; i++) {
        const observedAt = normalizeOpenMeteoTime(times[i]);
        if (!observedAt || observedAt > maxCacheHour) continue;
        records.push({
          observed_at: observedAt,
          temperature_f: numericOrNull(hourly.temperature_2m, i),
          apparent_temperature_f: numericOrNull(hourly.apparent_temperature, i),
          weather_code: numericOrNull(hourly.weather_code, i),
          is_day: numericOrNull(hourly.is_day, i),
          relative_humidity: numericOrNull(hourly.relative_humidity_2m, i),
          dew_point_f: numericOrNull(hourly.dew_point_2m, i),
          wind_speed_mph: numericOrNull(hourly.wind_speed_10m, i),
          wind_gusts_mph: numericOrNull(hourly.wind_gusts_10m, i),
          wind_direction_deg: numericOrNull(hourly.wind_direction_10m, i),
          cloud_cover: numericOrNull(hourly.cloud_cover, i),
          pressure_msl_hpa: numericOrNull(hourly.pressure_msl, i),
          visibility_mi: useArchive ? null : metersToMiles(numericOrNull(hourly.visibility, i)),
          uv_index: useArchive ? null : numericOrNull(hourly.uv_index, i),
        });
      }

      this.storage.upsertWeatherBatch(records);
      return true;
    } catch (error) {
      console.error(`Error fetching weather for ${startDate}..${endDate}:`, error);
      for (const date of eachUtcDate(startDate, endDate)) {
        this.failedDates.add(date);
      }
      return false;
    }
  }

  /**
   * Resolves the cached `weather.id` for an observation timestamp, fetching its
   * UTC day from Open-Meteo on cache miss. Returns `null` on invalid timestamps
   * or API failures so bird ingestion is never blocked.
   */
  async getWeatherIdForTimestamp(timestampIso: string): Promise<number | null> {
    let observedAt: string;
    try {
      observedAt = roundToNearestUtcHour(timestampIso);
    } catch (error) {
      console.error('Skipping weather lookup for invalid timestamp:', error);
      return null;
    }

    const existing = this.storage.getWeatherByHour(observedAt);
    if (existing) return existing.id;

    const utcDate = observedAt.slice(0, 10);
    if (this.failedDates.has(utcDate)) return null;

    const ok = await this._fetchAndCacheRange(utcDate, utcDate, this._isArchiveDate(utcDate), observedAt);
    if (!ok) return null;

    return this.storage.getWeatherByHour(observedAt)?.id ?? null;
  }

  /**
   * Backfills `weather_id` for existing clips and audio identifications within
   * `retentionDays` that are missing weather. Missing UTC dates are fetched in
   * batched multi-day ranges (up to 31 days per request, split at the 90-day
   * forecast/archive boundary) to stay gentle on Open-Meteo's rate limits.
   */
  async backfillMissingWeather(retentionDays: number): Promise<{ clipsUpdated: number; audioUpdated: number }> {
    const cutoffIso = new Date(Date.now() - retentionDays * MS_PER_DAY).toISOString();
    const clips = this.storage.getClipsMissingWeather(cutoffIso);
    const audio = this.storage.getAudioIdentificationsMissingWeather(cutoffIso);

    if (clips.length === 0 && audio.length === 0) {
      return { clipsUpdated: 0, audioUpdated: 0 };
    }

    const clipHours: { id: number; observedAt: string }[] = [];
    const audioHours: { id: number; observedAt: string }[] = [];
    const maxHourByDate = new Map<string, string>();
    const missingDates = new Set<string>();
    const checkedHours = new Map<string, number | null>();

    const registerHour = (timestampIso: string): string | null => {
      let observedAt: string;
      try {
        observedAt = roundToNearestUtcHour(timestampIso);
      } catch (error) {
        console.error('Skipping weather backfill for invalid timestamp:', error);
        return null;
      }

      if (!checkedHours.has(observedAt)) {
        const cached = this.storage.getWeatherByHour(observedAt);
        checkedHours.set(observedAt, cached ? cached.id : null);
        if (!cached) {
          const utcDate = observedAt.slice(0, 10);
          if (!this.failedDates.has(utcDate)) {
            missingDates.add(utcDate);
            const prevMax = maxHourByDate.get(utcDate);
            if (!prevMax || observedAt > prevMax) {
              maxHourByDate.set(utcDate, observedAt);
            }
          }
        }
      }
      return observedAt;
    };

    for (const clip of clips) {
      const observedAt = registerHour(clip.created_at);
      if (observedAt) clipHours.push({ id: clip.id, observedAt });
    }
    for (const row of audio) {
      const observedAt = registerHour(row.detected_at);
      if (observedAt) audioHours.push({ id: row.id, observedAt });
    }

    if (missingDates.size > 0) {
      const forecastDates: string[] = [];
      const archiveDates: string[] = [];
      for (const date of [...missingDates].sort()) {
        if (this._isArchiveDate(date)) archiveDates.push(date);
        else forecastDates.push(date);
      }

      for (const [dates, useArchive] of [[forecastDates, false], [archiveDates, true]] as const) {
        for (const [startDate, endDate] of chunkDateRanges(dates, MAX_BATCH_SPAN_DAYS)) {
          const chunkMaxHour = maxHourByDate.get(endDate) ?? null;
          await this._fetchAndCacheRange(startDate, endDate, useArchive, chunkMaxHour);
        }
      }
    }

    let clipsUpdated = 0;
    const resolvedIds = new Map<string, number | null>();
    const resolveId = (observedAt: string): number | null => {
      const cached = checkedHours.get(observedAt);
      if (cached !== null && cached !== undefined) return cached;
      if (resolvedIds.has(observedAt)) return resolvedIds.get(observedAt) ?? null;
      const id = this.storage.getWeatherByHour(observedAt)?.id ?? null;
      resolvedIds.set(observedAt, id);
      return id;
    };

    for (const { id, observedAt } of clipHours) {
      const weatherId = resolveId(observedAt);
      if (weatherId !== null) {
        this.storage.setClipWeather(id, weatherId);
        clipsUpdated++;
      }
    }

    let audioUpdated = 0;
    for (const { id, observedAt } of audioHours) {
      const weatherId = resolveId(observedAt);
      if (weatherId !== null) {
        this.storage.setAudioIdentificationWeather(id, weatherId);
        audioUpdated++;
      }
    }

    if (clipsUpdated > 0 || audioUpdated > 0) {
      console.log(`✓ Backfilled weather for ${clipsUpdated} clip(s) and ${audioUpdated} audio detection(s)`);
    }

    return { clipsUpdated, audioUpdated };
  }
}
