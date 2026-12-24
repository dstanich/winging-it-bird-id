import * as path from 'path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Storage } from '../lib/storage.ts';
import { SQLiteStorage } from '../lib/sqlite-storage.ts';
import { useTempDirs } from './helpers.ts';

type Method = keyof Storage & keyof SQLiteStorage;

const makeTempDir = useTempDirs();

const facadeMethods = Object.getOwnPropertyNames(Storage.prototype).filter(name => name !== 'constructor') as Method[];

describe('Storage facade', () => {
  let storage: Storage | undefined;

  afterEach(() => {
    (storage?.provider as SQLiteStorage | undefined)?.db?.close();
    storage = undefined;
  });

  it('uses SQLiteStorage as the default provider', () => {
    vi.stubEnv('DATA_DIR', path.join(makeTempDir(), 'data'));
    storage = new Storage();
    expect(storage.provider).toBeInstanceOf(SQLiteStorage);
  });

  // Representative arguments for each facade method. Adding a method to the
  // facade without adding it here fails the coverage test below.
  const callArgs: Record<Method, unknown[]> = {
    addClip: [{ id: 1 }],
    commit: [],
    data: ['2026-01-01T00:00:00.000Z'],
    getSetting: ['ai_model'],
    getSettingWithId: ['ai_model'],
    getSettings: ['ai_model'],
    setSetting: ['ai_model', 'gemini-x', 1],
    updateSetting: [3, { value: 'v', isActive: 0 }],
    deleteSetting: [3],
    getMostRecentClipTimestamp: [],
    pruneClipsBefore: ['2026-01-01T00:00:00.000Z'],
    getLatestAudioDetectionId: [],
    addAudioIdentification: [{ birdnet_detection_id: 1 }],
    getSpeciesImage: ['Turdus migratorius'],
    addSpeciesImage: [{ scientific_name: 'Turdus migratorius', local_path: 'p.jpg' }],
    pruneAudioIdentificationsBefore: ['2026-01-01T00:00:00.000Z'],
    getBirdSpeciesBetween: ['2026-01-01T06:00:00.000Z', '2026-01-02T06:00:00.000Z'],
    getDailyImage: ['2026-01-01'],
    addDailyImage: [{ date: '2026-01-01', species: ['House Finch'], local_path: 'p.png' }],
    pruneDailyImagesBefore: ['2026-01-01'],
    getWeatherByHour: ['2026-01-01T12:00:00Z'],
    upsertWeatherBatch: [[{
      observed_at: '2026-01-01T12:00:00Z',
      temperature_f: 50,
      apparent_temperature_f: 48,
      weather_code: 0,
      is_day: 1,
      relative_humidity: 50,
      dew_point_f: 32,
      wind_speed_mph: 5,
      wind_gusts_mph: 9,
      wind_direction_deg: 180,
      cloud_cover: 10,
      pressure_msl_hpa: 1013,
      visibility_mi: 10,
      uv_index: 2,
    }]],
    getClipsMissingWeather: ['2026-01-01T00:00:00.000Z'],
    setClipWeather: [1, 2],
    getAudioIdentificationsMissingWeather: ['2026-01-01T00:00:00.000Z'],
    setAudioIdentificationWeather: [1, 2],
    pruneWeatherBefore: ['2026-01-01T00:00:00.000Z'],
    getDailyWeather: ['2026-01-01'],
    upsertDailyWeatherBatch: [[{
      date: '2026-01-01',
      weather_code: 2,
      temperature_max_f: 54,
      temperature_min_f: 38,
      apparent_temperature_max_f: 51,
      apparent_temperature_min_f: 33,
      precipitation_sum_in: 0.12,
      precipitation_hours: 2,
      snowfall_sum_in: 0,
      wind_speed_max_mph: 12,
      wind_gusts_max_mph: 20,
      wind_direction_dominant_deg: 270,
      sunrise: '2026-01-01T07:18',
      sunset: '2026-01-01T16:31',
      daylight_duration_s: 33180,
      uv_index_max: 2.1,
    }]],
    getObservationTimestampsSince: ['2026-01-01T00:00:00.000Z'],
    pruneDailyWeatherBefore: ['2026-01-01'],
  };

  it('has delegation test arguments for every facade method', () => {
    expect(Object.keys(callArgs).sort()).toEqual([...facadeMethods].sort());
  });

  it.each(facadeMethods)('SQLiteStorage implements %s', (method) => {
    expect(typeof SQLiteStorage.prototype[method]).toBe('function');
  });

  it.each(facadeMethods)('%s delegates to the provider with the same arguments and return value', (method) => {
    const facade = Object.create(Storage.prototype);
    const sentinel = Symbol(method);
    facade.provider = { [method]: vi.fn().mockReturnValue(sentinel) };

    const result = facade[method](...callArgs[method]);

    expect(facade.provider[method]).toHaveBeenCalledExactlyOnceWith(...callArgs[method]);
    expect(result).toBe(sentinel);
  });

  it('data() defaults since to null', () => {
    const facade = Object.create(Storage.prototype);
    facade.provider = { data: vi.fn() };
    facade.data();
    expect(facade.provider.data).toHaveBeenCalledExactlyOnceWith(null);
  });

  it('setSetting() defaults isActive to 0', () => {
    const facade = Object.create(Storage.prototype);
    facade.provider = { setSetting: vi.fn() };
    facade.setSetting('name', 'value');
    expect(facade.provider.setSetting).toHaveBeenCalledExactlyOnceWith('name', 'value', 0);
  });

  it('works end to end against a real SQLite provider', () => {
    vi.stubEnv('DATA_DIR', path.join(makeTempDir(), 'data'));
    storage = new Storage();
    storage.addClip({ id: 10, created_at: '2026-01-01T00:00:00.000Z', birdIdentification: [{ is_bird: true, species: 'blue jay' }] });
    storage.commit();
    expect(storage.data()).toEqual({ 10: true });
    expect(storage.getMostRecentClipTimestamp()).toBe('2026-01-01T00:00:00.000Z');
  });
});
