/**
 * Shared test helpers.
 */
import Database from "better-sqlite3";
import fs from "fs";
import os from "os";
import path from "path";
import { afterEach } from "vitest";

/**
 * Creates a temp directory per call and registers an afterEach hook that
 * removes every directory it created. Call at the top level of a test file.
 */
export function createTempDirFactory(): () => string {
  const created: string[] = [];
  afterEach(() => {
    for (const dir of created.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
  return () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "winging-it-client-test-"));
    created.push(dir);
    return dir;
  };
}

// Mirrors the tables/columns created by server/lib/sqlite-storage.ts _createSchema().
const SCHEMA = `
  CREATE TABLE weather (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    observed_at TEXT NOT NULL UNIQUE,
    temperature_f REAL,
    apparent_temperature_f REAL,
    weather_code INTEGER,
    is_day INTEGER,
    relative_humidity REAL,
    dew_point_f REAL,
    wind_speed_mph REAL,
    wind_gusts_mph REAL,
    wind_direction_deg REAL,
    cloud_cover REAL,
    pressure_msl_hpa REAL,
    visibility_mi REAL,
    uv_index REAL,
    created_at TEXT
  );
  CREATE TABLE clips (
    id INTEGER PRIMARY KEY,
    created_at TEXT,
    updated_at TEXT,
    device_name TEXT,
    network_name TEXT,
    type TEXT,
    source TEXT,
    thumbnail TEXT,
    media TEXT,
    time_zone TEXT,
    local_thumbnail_path TEXT,
    weather_id INTEGER REFERENCES weather(id)
  );
  CREATE TABLE settings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    value TEXT NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT 0
  );
  CREATE TABLE identifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    clip_id INTEGER NOT NULL REFERENCES clips(id),
    is_bird BOOLEAN NOT NULL,
    species TEXT,
    gender TEXT,
    count INTEGER,
    confidence REAL,
    non_bird_species TEXT,
    ai_model_id INTEGER REFERENCES settings(id),
    ai_prompt_id INTEGER REFERENCES settings(id)
  );
  CREATE TABLE species_images (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    scientific_name TEXT NOT NULL UNIQUE,
    common_name TEXT,
    local_path TEXT NOT NULL,
    created_at TEXT
  );
  CREATE TABLE audio_identifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    birdnet_detection_id INTEGER NOT NULL UNIQUE,
    species TEXT,
    scientific_name TEXT,
    species_code TEXT,
    confidence REAL,
    verified TEXT,
    source TEXT,
    detected_at TEXT,
    begin_time TEXT,
    end_time TEXT,
    local_audio_path TEXT,
    species_image_id INTEGER REFERENCES species_images(id),
    weather_id INTEGER REFERENCES weather(id),
    created_at TEXT
  );
  CREATE TABLE daily_images (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    date TEXT NOT NULL UNIQUE,
    species TEXT NOT NULL,
    local_path TEXT,
    ai_model_id INTEGER REFERENCES settings(id),
    ai_prompt_id INTEGER REFERENCES settings(id),
    created_at TEXT
  );
  CREATE TABLE daily_weather (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    date TEXT NOT NULL UNIQUE,
    weather_code INTEGER,
    temperature_max_f REAL,
    temperature_min_f REAL,
    apparent_temperature_max_f REAL,
    apparent_temperature_min_f REAL,
    precipitation_sum_in REAL,
    precipitation_hours REAL,
    snowfall_sum_in REAL,
    wind_speed_max_mph REAL,
    wind_gusts_max_mph REAL,
    wind_direction_dominant_deg REAL,
    sunrise TEXT,
    sunset TEXT,
    daylight_duration_s REAL,
    uv_index_max REAL,
    created_at TEXT,
    updated_at TEXT
  );
`;

export interface WeatherInput {
  observedAt: string;
  temperatureF?: number | null;
  apparentTemperatureF?: number | null;
  weatherCode?: number | null;
  isDay?: boolean | null;
  relativeHumidity?: number | null;
  dewPointF?: number | null;
  windSpeedMph?: number | null;
  windGustsMph?: number | null;
  windDirectionDeg?: number | null;
  cloudCover?: number | null;
  pressureMslHpa?: number | null;
  visibilityMi?: number | null;
  uvIndex?: number | null;
}

export interface ClipInput {
  id: number;
  createdAt: string;
  thumbnailPath?: string;
  weatherId?: number | null;
}

export interface IdentificationInput {
  clipId: number;
  isBird: boolean;
  species?: string | null;
  gender?: string | null;
  count?: number | null;
  confidence?: number | null;
  nonBirdSpecies?: string | null;
  aiModelId?: number | null;
  aiPromptId?: number | null;
}

export interface AudioInput {
  birdnetDetectionId: number;
  detectedAt: string;
  species?: string | null;
  scientificName?: string | null;
  confidence?: number | null;
  audioPath?: string | null;
  speciesImageId?: number | null;
  weatherId?: number | null;
}

export interface DailyWeatherTestInput {
  date: string;
  weatherCode?: number | null;
  temperatureMaxF?: number | null;
  temperatureMinF?: number | null;
  apparentTemperatureMaxF?: number | null;
  apparentTemperatureMinF?: number | null;
  precipitationSumIn?: number | null;
  precipitationHours?: number | null;
  snowfallSumIn?: number | null;
  windSpeedMaxMph?: number | null;
  windGustsMaxMph?: number | null;
  windDirectionDominantDeg?: number | null;
  sunrise?: string | null;
  sunset?: string | null;
  daylightDurationS?: number | null;
  uvIndexMax?: number | null;
}

/**
 * A writable test database at `<dir>/data/bird-data.db`, the path lib/db.ts
 * opens relative to process.cwd(), with insert helpers that return row IDs.
 */
export function createTestDb(dir: string) {
  fs.mkdirSync(path.join(dir, "data"), { recursive: true });
  const db = new Database(path.join(dir, "data", "bird-data.db"));
  db.exec(SCHEMA);

  return {
    db,
    addSetting(name: string, value: string, isActive: boolean): number {
      return Number(
        db
          .prepare("INSERT INTO settings (name, value, is_active) VALUES (?, ?, ?)")
          .run(name, value, isActive ? 1 : 0).lastInsertRowid
      );
    },
    addWeather(weather: WeatherInput): number {
      return Number(
        db
          .prepare(
            `INSERT INTO weather (
               observed_at, temperature_f, apparent_temperature_f, weather_code, is_day,
               relative_humidity, dew_point_f, wind_speed_mph, wind_gusts_mph, wind_direction_deg,
               cloud_cover, pressure_msl_hpa, visibility_mi, uv_index
             )
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            weather.observedAt,
            weather.temperatureF ?? null,
            weather.apparentTemperatureF ?? null,
            weather.weatherCode ?? null,
            weather.isDay == null ? null : weather.isDay ? 1 : 0,
            weather.relativeHumidity ?? null,
            weather.dewPointF ?? null,
            weather.windSpeedMph ?? null,
            weather.windGustsMph ?? null,
            weather.windDirectionDeg ?? null,
            weather.cloudCover ?? null,
            weather.pressureMslHpa ?? null,
            weather.visibilityMi ?? null,
            weather.uvIndex ?? null
          ).lastInsertRowid
      );
    },
    addClip({ id, createdAt, thumbnailPath, weatherId }: ClipInput): number {
      db.prepare(
        `INSERT INTO clips (id, created_at, updated_at, device_name, network_name, type, source, media, time_zone, local_thumbnail_path, weather_id)
         VALUES (?, ?, ?, 'Camera', 'Reolink FTP', 'recording', 'ftp', 'clip.mp4', 'America/Chicago', ?, ?)`
      ).run(id, createdAt, createdAt, thumbnailPath ?? `downloads/thumb-${id}.jpg`, weatherId ?? null);
      return id;
    },
    addIdentification(ident: IdentificationInput): number {
      return Number(
        db
          .prepare(
            `INSERT INTO identifications (clip_id, is_bird, species, gender, count, confidence, non_bird_species, ai_model_id, ai_prompt_id)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            ident.clipId,
            ident.isBird ? 1 : 0,
            ident.species ?? null,
            ident.gender ?? null,
            ident.count ?? null,
            ident.confidence ?? null,
            ident.nonBirdSpecies ?? null,
            ident.aiModelId ?? null,
            ident.aiPromptId ?? null
          ).lastInsertRowid
      );
    },
    addSpeciesImage(scientificName: string, localPath: string): number {
      return Number(
        db
          .prepare("INSERT INTO species_images (scientific_name, local_path) VALUES (?, ?)")
          .run(scientificName, localPath).lastInsertRowid
      );
    },
    addAudio(audio: AudioInput): number {
      return Number(
        db
          .prepare(
            `INSERT INTO audio_identifications
               (birdnet_detection_id, species, scientific_name, confidence, detected_at, local_audio_path, species_image_id, weather_id)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            audio.birdnetDetectionId,
            audio.species ?? null,
            audio.scientificName ?? null,
            audio.confidence ?? null,
            audio.detectedAt,
            audio.audioPath ?? null,
            audio.speciesImageId ?? null,
            audio.weatherId ?? null
          ).lastInsertRowid
      );
    },
    addDailyImage(date: string, species: string[], localPath: string | null): number {
      return Number(
        db
          .prepare("INSERT INTO daily_images (date, species, local_path) VALUES (?, ?, ?)")
          .run(date, JSON.stringify(species), localPath).lastInsertRowid
      );
    },
    addDailyWeather(dw: DailyWeatherTestInput): number {
      return Number(
        db
          .prepare(
            `INSERT INTO daily_weather (
               date, weather_code, temperature_max_f, temperature_min_f,
               apparent_temperature_max_f, apparent_temperature_min_f,
               precipitation_sum_in, precipitation_hours, snowfall_sum_in,
               wind_speed_max_mph, wind_gusts_max_mph, wind_direction_dominant_deg,
               sunrise, sunset, daylight_duration_s, uv_index_max
             )
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            dw.date,
            dw.weatherCode ?? null,
            dw.temperatureMaxF ?? null,
            dw.temperatureMinF ?? null,
            dw.apparentTemperatureMaxF ?? null,
            dw.apparentTemperatureMinF ?? null,
            dw.precipitationSumIn ?? null,
            dw.precipitationHours ?? null,
            dw.snowfallSumIn ?? null,
            dw.windSpeedMaxMph ?? null,
            dw.windGustsMaxMph ?? null,
            dw.windDirectionDominantDeg ?? null,
            dw.sunrise ?? null,
            dw.sunset ?? null,
            dw.daylightDurationS ?? null,
            dw.uvIndexMax ?? null
          ).lastInsertRowid
      );
    },
  };
}
