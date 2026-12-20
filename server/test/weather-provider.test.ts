import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { roundToNearestUtcHour, WeatherProvider } from '../lib/weather-provider.ts';
import type { SQLiteStorage } from '../lib/sqlite-storage.ts';
import { Storage } from '../lib/storage.ts';
import { useTempDirs } from './helpers.ts';

const makeTempDir = useTempDirs();

const NOW = new Date('2026-07-15T18:20:00.000Z');
const LAT = 41.8781;
const LON = -87.6298;

/** Builds a realistic Open-Meteo hourly response for the requested date range. */
function makeHourlyPayload(
  startDate: string,
  endDate: string,
  { includeForecastOnly = true, baseTemp = 65 }: { includeForecastOnly?: boolean; baseTemp?: number } = {},
) {
  const times: string[] = [];
  const startMs = Date.parse(`${startDate}T00:00:00Z`);
  const endMs = Date.parse(`${endDate}T00:00:00Z`);
  for (let dayMs = startMs; dayMs <= endMs; dayMs += 86_400_000) {
    const dateStr = new Date(dayMs).toISOString().slice(0, 10);
    for (let h = 0; h < 24; h++) {
      times.push(`${dateStr}T${String(h).padStart(2, '0')}:00`);
    }
  }
  const n = times.length;
  const hourly: Record<string, (string | number | null)[]> = {
    time: times,
    temperature_2m: times.map((_, i) => baseTemp + (i % 24) * 0.5),
    apparent_temperature: times.map((_, i) => baseTemp - 1 + (i % 24) * 0.5),
    weather_code: times.map((_, i) => (i % 24 < 12 ? 0 : 2)),
    is_day: times.map((_, i) => (i % 24 >= 11 && i % 24 <= 23 ? 1 : 0)),
    relative_humidity_2m: Array(n).fill(55),
    dew_point_2m: Array(n).fill(48.2),
    wind_speed_10m: Array(n).fill(8.5),
    wind_gusts_10m: Array(n).fill(14.2),
    wind_direction_10m: Array(n).fill(210),
    cloud_cover: Array(n).fill(35),
    pressure_msl: Array(n).fill(1015.4),
  };
  if (includeForecastOnly) {
    hourly.visibility = Array(n).fill(16093.44); // 10.0 miles
    hourly.uv_index = Array(n).fill(4.2);
  }
  return { hourly };
}

describe('roundToNearestUtcHour', () => {
  it('rounds down before the half-hour and up at or after the half-hour', () => {
    expect(roundToNearestUtcHour('2026-07-04T14:29:59.000Z')).toBe('2026-07-04T14:00:00Z');
    expect(roundToNearestUtcHour('2026-07-04T14:30:00.000Z')).toBe('2026-07-04T15:00:00Z');
    expect(roundToNearestUtcHour('2026-07-04T14:00:00.000Z')).toBe('2026-07-04T14:00:00Z');
  });

  it('rolls over UTC midnight cleanly', () => {
    expect(roundToNearestUtcHour('2026-07-04T23:30:00.000Z')).toBe('2026-07-05T00:00:00Z');
    expect(roundToNearestUtcHour('2026-12-31T23:45:00.000Z')).toBe('2027-01-01T00:00:00Z');
  });

  it('normalizes timestamps with UTC offsets to UTC hours', () => {
    // 13:45-05:00 == 18:45Z -> rounds to 19:00Z
    expect(roundToNearestUtcHour('2026-07-04T13:45:00-05:00')).toBe('2026-07-04T19:00:00Z');
    // 19:20-05:00 == 00:20Z next day -> rounds to 00:00Z next day
    expect(roundToNearestUtcHour('2026-07-04T19:20:00-05:00')).toBe('2026-07-05T00:00:00Z');
  });

  it('throws on invalid timestamps', () => {
    expect(() => roundToNearestUtcHour('not-a-timestamp')).toThrow(/Invalid timestamp/);
  });
});

describe('WeatherProvider', () => {
  let storage: Storage;
  let provider: WeatherProvider;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    vi.stubEnv('DATA_DIR', path.join(makeTempDir(), 'data'));
    storage = new Storage();
    provider = new WeatherProvider(storage, { latitude: LAT, longitude: LON });
  });

  afterEach(() => {
    (storage.provider as SQLiteStorage).db.close();
    vi.useRealTimers();
  });

  it('fetches from Open-Meteo forecast API with literal commas, converts visibility to miles, and caches hits', async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      expect(init?.signal).toBeDefined();
      const parsed = new URL(url);
      expect(parsed.origin + parsed.pathname).toBe('https://api.open-meteo.com/v1/forecast');
      // Verify literal commas (no %2C encoding) in hourly parameter
      expect(url).toContain('hourly=temperature_2m,apparent_temperature,weather_code,is_day,relative_humidity_2m,dew_point_2m,wind_speed_10m,wind_gusts_10m,wind_direction_10m,cloud_cover,pressure_msl,visibility,uv_index');
      expect(parsed.searchParams.get('latitude')).toBe(String(LAT));
      expect(parsed.searchParams.get('longitude')).toBe(String(LON));
      expect(parsed.searchParams.get('temperature_unit')).toBe('fahrenheit');
      expect(parsed.searchParams.get('wind_speed_unit')).toBe('mph');
      expect(parsed.searchParams.get('timezone')).toBe('UTC');
      expect(parsed.searchParams.get('start_date')).toBe('2026-07-10');
      expect(parsed.searchParams.get('end_date')).toBe('2026-07-10');
      return Response.json(makeHourlyPayload('2026-07-10', '2026-07-10'));
    });
    vi.stubGlobal('fetch', fetchMock);

    const id1 = await provider.getWeatherIdForTimestamp('2026-07-10T14:12:00.000Z');
    const id2 = await provider.getWeatherIdForTimestamp('2026-07-10T14:25:00.000Z');
    const id3 = await provider.getWeatherIdForTimestamp('2026-07-10T20:10:00.000Z');

    expect(id1).toEqual(expect.any(Number));
    expect(id2).toBe(id1); // same UTC hour -> same cached row
    expect(id3).not.toBe(id1); // different hour on same day -> cached from same fetch
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const row = storage.getWeatherByHour('2026-07-10T14:00:00Z');
    expect(row).toMatchObject({
      id: id1,
      observed_at: '2026-07-10T14:00:00Z',
      temperature_f: 72,
      apparent_temperature_f: 71,
      weather_code: 2,
      is_day: 1,
      relative_humidity: 55,
      dew_point_f: 48.2,
      wind_speed_mph: 8.5,
      wind_gusts_mph: 14.2,
      wind_direction_deg: 210,
      cloud_cover: 35,
      pressure_msl_hpa: 1015.4,
      visibility_mi: 10,
      uv_index: 4.2,
    });
  });

  it('does not cache future forecast hours on the current UTC day', async () => {
    // NOW is 2026-07-15T18:20:00Z -> current rounded UTC hour is 18:00Z
    const fetchMock = vi.fn(async () => Response.json(makeHourlyPayload('2026-07-15', '2026-07-15')));
    vi.stubGlobal('fetch', fetchMock);

    const id = await provider.getWeatherIdForTimestamp('2026-07-15T14:05:00.000Z');
    expect(id).not.toBeNull();
    expect(storage.getWeatherByHour('2026-07-15T18:00:00Z')).not.toBeNull();
    expect(storage.getWeatherByHour('2026-07-15T19:00:00Z')).toBeNull();
    expect(storage.getWeatherByHour('2026-07-15T23:00:00Z')).toBeNull();
  });

  it('falls back to the Open-Meteo archive API for dates older than 90 days without visibility or uv_index', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      const parsed = new URL(url);
      expect(parsed.origin + parsed.pathname).toBe('https://archive-api.open-meteo.com/v1/archive');
      expect(url).not.toContain('visibility');
      expect(url).not.toContain('uv_index');
      return Response.json(makeHourlyPayload('2026-03-01', '2026-03-01', { includeForecastOnly: false, baseTemp: 30 }));
    });
    vi.stubGlobal('fetch', fetchMock);

    const id = await provider.getWeatherIdForTimestamp('2026-03-01T15:10:00.000Z');
    expect(id).not.toBeNull();
    const row = storage.getWeatherByHour('2026-03-01T15:00:00Z');
    expect(row).toMatchObject({
      temperature_f: 37.5,
      visibility_mi: null,
      uv_index: null,
    });
  });

  it('handles network errors gracefully, deduplicates failed dates within a pass, and retries after resetPass()', async () => {
    const fetchMock = vi.fn(async () => new Response('service unavailable', { status: 503 }));
    vi.stubGlobal('fetch', fetchMock);

    expect(await provider.getWeatherIdForTimestamp('2026-07-12T10:00:00.000Z')).toBeNull();
    expect(await provider.getWeatherIdForTimestamp('2026-07-12T15:00:00.000Z')).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1); // deduplicated for the same UTC date in this pass
    expect(console.error).toHaveBeenCalled();

    // Next tick resets pass state and succeeds
    provider.resetPass();
    fetchMock.mockImplementationOnce(async () => Response.json(makeHourlyPayload('2026-07-12', '2026-07-12')));
    const id = await provider.getWeatherIdForTimestamp('2026-07-12T15:00:00.000Z');
    expect(id).toEqual(expect.any(Number));
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('returns null for invalid timestamps without calling fetch', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    expect(await provider.getWeatherIdForTimestamp('invalid')).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('backfillMissingWeather batches multi-day date ranges and updates both clips and audio identifications', async () => {
    // Seed clips and audio across multiple days (within 60-day retention) + one older than retention
    storage.addClip({ id: 1, created_at: '2026-06-01T14:10:00.000Z' });
    storage.addClip({ id: 2, created_at: '2026-06-20T16:40:00.000Z' }); // rounds to 17:00Z
    storage.addClip({ id: 3, created_at: '2026-07-14T15:05:00.000Z' });
    storage.addClip({ id: 4, created_at: '2026-01-01T12:00:00.000Z' }); // outside 60d retention

    storage.addAudioIdentification({
      birdnet_detection_id: 101,
      species: 'Blue Jay',
      detected_at: '2026-06-20T12:15:00-05:00', // 17:15Z -> rounds to 17:00Z (same as clip 2)
    });
    storage.addAudioIdentification({
      birdnet_detection_id: 102,
      species: 'Cardinal',
      detected_at: '2026-07-14T10:10:00-05:00', // 15:10Z -> rounds to 15:00Z (same as clip 3)
    });

    const requestedRanges: [string, string][] = [];
    const fetchMock = vi.fn(async (url: string) => {
      const parsed = new URL(url);
      const start = parsed.searchParams.get('start_date')!;
      const end = parsed.searchParams.get('end_date')!;
      requestedRanges.push([start, end]);
      return Response.json(makeHourlyPayload(start, end));
    });
    vi.stubGlobal('fetch', fetchMock);

    const result = await provider.backfillMissingWeather(60);
    expect(result).toEqual({ clipsUpdated: 3, audioUpdated: 2 });

    // 2026-06-01 to 2026-06-20 fits in one 31-day chunk; 2026-07-14 is in the second chunk -> only 2 HTTP calls!
    expect(requestedRanges).toEqual([
      ['2026-06-01', '2026-06-20'],
      ['2026-07-14', '2026-07-14'],
    ]);

    const db = (storage.provider as SQLiteStorage).db;
    const clip2 = db.prepare('SELECT weather_id FROM clips WHERE id = 2').get() as { weather_id: number | null };
    const clip4 = db.prepare('SELECT weather_id FROM clips WHERE id = 4').get() as { weather_id: number | null };
    const audio101 = db.prepare('SELECT weather_id FROM audio_identifications WHERE birdnet_detection_id = 101').get() as { weather_id: number | null };

    expect(clip2.weather_id).not.toBeNull();
    expect(audio101.weather_id).toBe(clip2.weather_id); // same rounded UTC hour
    expect(clip4.weather_id).toBeNull(); // outside retention window

    // Second backfill is a complete no-op with zero HTTP calls
    const second = await provider.backfillMissingWeather(60);
    expect(second).toEqual({ clipsUpdated: 0, audioUpdated: 0 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('backfillMissingWeather splits forecast (<=90d) and archive (>90d) ranges separately', async () => {
    storage.addClip({ id: 10, created_at: '2026-03-10T14:00:00.000Z' }); // > 90 days before 2026-07-15
    storage.addClip({ id: 11, created_at: '2026-07-10T14:00:00.000Z' }); // <= 90 days

    const endpoints: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const parsed = new URL(url);
      endpoints.push(parsed.origin + parsed.pathname);
      const start = parsed.searchParams.get('start_date')!;
      const end = parsed.searchParams.get('end_date')!;
      return Response.json(makeHourlyPayload(start, end, { includeForecastOnly: !url.includes('archive-api') }));
    }));

    const result = await provider.backfillMissingWeather(180);
    expect(result).toEqual({ clipsUpdated: 2, audioUpdated: 0 });
    expect(endpoints).toEqual([
      'https://api.open-meteo.com/v1/forecast',
      'https://archive-api.open-meteo.com/v1/archive',
    ]);
  });
});
