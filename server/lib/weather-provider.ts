/**
 * Historical hourly weather lookup via Open-Meteo (free for non-commercial use,
 * no API key required; CC BY 4.0 attribution: "Weather data by Open-Meteo.com").
 *
 * Rounds each observation timestamp to the nearest UTC hour, caches fetched
 * hours in SQLite so repeated observations in the same day incur zero extra
 * HTTP requests, and supports batched multi-day backfilling for existing rows.
 */

import type { Storage } from './storage.ts';
import type { DailyWeatherInput, WeatherInput } from './types.ts';

const MS_PER_HOUR = 3_600_000;
const MS_PER_DAY = 86_400_000;
const METERS_PER_MILE = 1609.344;
const CM_PER_INCH = 2.54;
const MM_PER_INCH = 25.4;
const FORECAST_MAX_AGE_DAYS = 90;
const MAX_BATCH_SPAN_DAYS = 31;
const DEFAULT_TIMEOUT_MS = 15_000;
const DEFAULT_TIMEZONE = 'America/Chicago';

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

const ARCHIVE_DAILY_VARS = [
  'weather_code',
  'temperature_2m_max',
  'temperature_2m_min',
  'apparent_temperature_max',
  'apparent_temperature_min',
  'precipitation_sum',
  'precipitation_hours',
  'snowfall_sum',
  'wind_speed_10m_max',
  'wind_gusts_10m_max',
  'wind_direction_10m_dominant',
  'sunrise',
  'sunset',
  'daylight_duration',
] as const;

const FORECAST_DAILY_VARS = [
  ...ARCHIVE_DAILY_VARS,
  'uv_index_max',
] as const;

export interface WeatherProviderOptions {
  latitude: number;
  longitude: number;
  /** Per-request HTTP timeout in milliseconds (defaults to 15000). */
  timeoutMs?: number;
  /** IANA time zone for daily weather boundaries and sunrise/sunset (defaults to process TZ or America/Chicago). */
  timezone?: string;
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

interface OpenMeteoDailyPayload {
  time?: string[];
  weather_code?: (number | null)[];
  temperature_2m_max?: (number | null)[];
  temperature_2m_min?: (number | null)[];
  apparent_temperature_max?: (number | null)[];
  apparent_temperature_min?: (number | null)[];
  precipitation_sum?: (number | null)[];
  precipitation_hours?: (number | null)[];
  snowfall_sum?: (number | null)[];
  wind_speed_10m_max?: (number | null)[];
  wind_gusts_10m_max?: (number | null)[];
  wind_direction_10m_dominant?: (number | null)[];
  sunrise?: (string | null)[];
  sunset?: (string | null)[];
  daylight_duration?: (number | null)[];
  uv_index_max?: (number | null)[];
}

interface OpenMeteoDailyUnits {
  snowfall_sum?: string;
  precipitation_sum?: string;
}

interface OpenMeteoResponse {
  error?: boolean;
  reason?: string;
  hourly?: OpenMeteoHourlyPayload;
  daily?: OpenMeteoDailyPayload;
  daily_units?: OpenMeteoDailyUnits;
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

function stringOrNull(values: (string | null)[] | undefined, index: number): string | null {
  if (!values || index >= values.length) return null;
  const val = values[index];
  return typeof val === 'string' && val.trim() !== '' ? val.trim() : null;
}

function toInches(value: number | null, unit: string | undefined): number | null {
  if (value === null) return null;
  const normalizedUnit = unit?.toLowerCase();
  if (normalizedUnit === 'cm') return Math.round((value / CM_PER_INCH) * 100) / 100;
  if (normalizedUnit === 'mm') return Math.round((value / MM_PER_INCH) * 100) / 100;
  return Math.round(value * 100) / 100;
}

function resolveDefaultTimezone(): string {
  const tz = process.env.TZ?.trim() || Intl.DateTimeFormat().resolvedOptions().timeZone;
  return tz || DEFAULT_TIMEZONE;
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
  timezone: string;
  private dateFormatter: Intl.DateTimeFormat;
  private failedDates: Set<string>;
  private failedDailyDates: Set<string>;

  constructor(storage: Storage, { latitude, longitude, timeoutMs = DEFAULT_TIMEOUT_MS, timezone }: WeatherProviderOptions) {
    this.storage = storage;
    this.latitude = latitude;
    this.longitude = longitude;
    this.timeoutMs = timeoutMs;
    this.timezone = timezone || resolveDefaultTimezone();
    this.dateFormatter = new Intl.DateTimeFormat('en-CA', { timeZone: this.timezone });
    this.failedDates = new Set();
    this.failedDailyDates = new Set();
  }

  /**
   * Clears the per-pass failed-date caches so transient Open-Meteo errors are
   * retried on the next server tick without hammering the API within one tick.
   */
  resetPass(): void {
    this.failedDates.clear();
    this.failedDailyDates.clear();
  }

  _formatLocalDate(timestampIso: string): string | null {
    const ms = Date.parse(timestampIso);
    if (Number.isNaN(ms)) return null;
    return this.dateFormatter.format(new Date(ms));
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

  _buildDailyUrl(startDate: string, endDate: string, useArchive: boolean): string {
    const endpoint = useArchive ? ARCHIVE_ENDPOINT : FORECAST_ENDPOINT;
    const dailyVars = useArchive ? ARCHIVE_DAILY_VARS : FORECAST_DAILY_VARS;
    // Keep commas literal in `daily=...`; Open-Meteo rejects percent-encoded `%2C`.
    const params = [
      `latitude=${encodeURIComponent(String(this.latitude))}`,
      `longitude=${encodeURIComponent(String(this.longitude))}`,
      `daily=${dailyVars.join(',')}`,
      'temperature_unit=fahrenheit',
      'wind_speed_unit=mph',
      'precipitation_unit=inch',
      `timezone=${encodeURIComponent(this.timezone)}`,
      `start_date=${startDate}`,
      `end_date=${endDate}`,
    ];
    return `${endpoint}?${params.join('&')}`;
  }

  async _fetchAndCacheDailyRange(
    startDate: string,
    endDate: string,
    useArchive: boolean,
    todayDate: string,
  ): Promise<number> {
    const url = this._buildDailyUrl(startDate, endDate, useArchive);
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(this.timeoutMs) });
      if (!response.ok) {
        throw new Error(`Open-Meteo daily request failed (${response.status}): ${startDate}..${endDate}`);
      }
      const payload = await response.json() as OpenMeteoResponse;
      if (payload.error) {
        throw new Error(`Open-Meteo daily API error: ${payload.reason || 'unknown error'}`);
      }

      const daily = payload.daily;
      const times = daily?.time;
      if (!daily || !Array.isArray(times) || times.length === 0) {
        throw new Error(`Open-Meteo returned no daily data for ${startDate}..${endDate}`);
      }

      const precipUnit = payload.daily_units?.precipitation_sum;
      const snowfallUnit = payload.daily_units?.snowfall_sum;
      const nowIso = new Date().toISOString();
      const records: DailyWeatherInput[] = [];

      for (let i = 0; i < times.length; i++) {
        const date = times[i];
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > todayDate) continue;
        records.push({
          date,
          weather_code: numericOrNull(daily.weather_code, i),
          temperature_max_f: numericOrNull(daily.temperature_2m_max, i),
          temperature_min_f: numericOrNull(daily.temperature_2m_min, i),
          apparent_temperature_max_f: numericOrNull(daily.apparent_temperature_max, i),
          apparent_temperature_min_f: numericOrNull(daily.apparent_temperature_min, i),
          precipitation_sum_in: toInches(numericOrNull(daily.precipitation_sum, i), precipUnit),
          precipitation_hours: numericOrNull(daily.precipitation_hours, i),
          snowfall_sum_in: toInches(numericOrNull(daily.snowfall_sum, i), snowfallUnit),
          wind_speed_max_mph: numericOrNull(daily.wind_speed_10m_max, i),
          wind_gusts_max_mph: numericOrNull(daily.wind_gusts_10m_max, i),
          wind_direction_dominant_deg: numericOrNull(daily.wind_direction_10m_dominant, i),
          sunrise: stringOrNull(daily.sunrise, i),
          sunset: stringOrNull(daily.sunset, i),
          daylight_duration_s: numericOrNull(daily.daylight_duration, i),
          uv_index_max: useArchive ? null : numericOrNull(daily.uv_index_max, i),
          updated_at: nowIso,
        });
      }

      this.storage.upsertDailyWeatherBatch(records);
      return records.length;
    } catch (error) {
      console.error(`Error fetching daily weather for ${startDate}..${endDate}:`, error);
      for (const date of eachUtcDate(startDate, endDate)) {
        this.failedDailyDates.add(date);
      }
      return 0;
    }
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

  /**
   * Syncs daily weather summaries for every local date with observations inside
   * `retentionDays`. Past finalized dates are cached permanently; today (and any
   * past date whose cached row was last updated before midnight ended that day)
   * is refreshed. Requests are batched in up to 31-day ranges split at the 90-day
   * forecast/archive boundary.
   */
  async syncDailyWeather(retentionDays: number): Promise<{ daysUpdated: number }> {
    const nowIso = new Date().toISOString();
    const todayDate = this._formatLocalDate(nowIso)!;
    const cutoffIso = new Date(Date.now() - retentionDays * MS_PER_DAY).toISOString();
    const timestamps = this.storage.getObservationTimestampsSince(cutoffIso);

    const observationDates = new Set<string>();
    for (const ts of timestamps) {
      const date = this._formatLocalDate(ts);
      if (date && date <= todayDate) observationDates.add(date);
    }

    if (observationDates.size === 0) return { daysUpdated: 0 };

    const staleDates: string[] = [];
    for (const date of [...observationDates].sort()) {
      if (this.failedDailyDates.has(date)) continue;
      const existing = this.storage.getDailyWeather(date);
      if (!existing || !existing.updated_at) {
        staleDates.push(date);
        continue;
      }
      const updatedLocalDate = this._formatLocalDate(existing.updated_at);
      // Refresh while the day is still current or if the last fetch happened before that day ended.
      if (!updatedLocalDate || updatedLocalDate <= date) {
        staleDates.push(date);
      }
    }

    if (staleDates.length === 0) return { daysUpdated: 0 };

    const forecastDates: string[] = [];
    const archiveDates: string[] = [];
    for (const date of staleDates) {
      if (this._isArchiveDate(date)) archiveDates.push(date);
      else forecastDates.push(date);
    }

    let daysUpdated = 0;
    for (const [dates, useArchive] of [[forecastDates, false], [archiveDates, true]] as const) {
      for (const [startDate, endDate] of chunkDateRanges(dates, MAX_BATCH_SPAN_DAYS)) {
        daysUpdated += await this._fetchAndCacheDailyRange(startDate, endDate, useArchive, todayDate);
      }
    }

    if (daysUpdated > 0) {
      console.log(`✓ Synced daily weather for ${daysUpdated} day(s)`);
    }

    return { daysUpdated };
  }
}
