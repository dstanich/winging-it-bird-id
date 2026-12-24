/**
 * Local-testing helper: seeds a SQLite database and downloads directory with
 * multiple days of realistic video clips, BirdNET-Go audio detections, species
 * images, and daily images drawn from ../test-birds/, for offline development
 * and UI testing without the camera, BirdNET-Go, or Gemini API calls.
 */

import * as fs from 'fs';
import * as path from 'path';
import { mergeSpecies } from './daily-image.ts';
import {
  isNonBirdImage,
  listImages,
  nonBirdCount,
  pickRandom,
  reolinkTimestamp,
} from './seed-local-uploads.ts';
import { roundToNearestUtcHour } from './weather-provider.ts';
import type { Storage } from './storage.ts';
import type { BirdIdentification, DailyWeatherInput, WeatherInput } from './types.ts';

const AUDIO_EXTENSIONS = new Set(['wav']);

const DAY_MS = 24 * 60 * 60 * 1000;
const CLIP_SPACING_MS = 8 * 60 * 1000;
const AUDIO_SPACING_MS = 10 * 60 * 1000;

const GENDERS = ['male', 'female', 'unknown'] as const;

const IMAGE_SPECIES_MAP: Record<string, string> = {
  bluejay: 'blue jay',
  cardinal: 'northern cardinal',
  chickadee: 'black-capped chickadee',
  downywoodpecker: 'downy woodpecker',
  finch: 'house finch',
  goldfinch: 'american goldfinch',
  mourningdove: 'mourning dove',
  sparrow: 'house sparrow',
  canadagoose: 'canada goose',
  crow: 'american crow',
};

export interface AudioSpeciesInfo {
  species: string;
  scientificName: string;
  speciesCode: string;
}

const AUDIO_SPECIES_MAP: Record<string, AudioSpeciesInfo> = {
  bluejay: { species: 'Blue Jay', scientificName: 'Cyanocitta cristata', speciesCode: 'blujay' },
  canadagoose: { species: 'Canada Goose', scientificName: 'Branta canadensis', speciesCode: 'cangoo' },
  crow: { species: 'American Crow', scientificName: 'Corvus brachyrhynchos', speciesCode: 'amecro' },
  goldfinch: { species: 'American Goldfinch', scientificName: 'Spinus tristis', speciesCode: 'amegfi' },
  sparrow: { species: 'House Sparrow', scientificName: 'Passer domesticus', speciesCode: 'houspa' },
  cardinal: { species: 'Northern Cardinal', scientificName: 'Cardinalis cardinalis', speciesCode: 'norcar' },
  chickadee: { species: 'Black-capped Chickadee', scientificName: 'Poecile atricapillus', speciesCode: 'bkcchi' },
  downywoodpecker: { species: 'Downy Woodpecker', scientificName: 'Dryobates pubescens', speciesCode: 'dowwoo' },
  finch: { species: 'House Finch', scientificName: 'Haemorhous mexicanus', speciesCode: 'houfin' },
  mourningdove: { species: 'Mourning Dove', scientificName: 'Zenaida macroura', speciesCode: 'moudov' },
};

type WeatherPreset = Omit<WeatherInput, 'observed_at' | 'created_at'>;

/** Sample weather presets covering clear, partly cloudy, cloudy, fog, drizzle, rain, snow, thunderstorm, day and night. */
const WEATHER_PRESETS: WeatherPreset[] = [
  // Sunny / clear day
  {
    temperature_f: 68.4, apparent_temperature_f: 67.1, weather_code: 0, is_day: 1,
    relative_humidity: 44, dew_point_f: 45.2, wind_speed_mph: 6.2, wind_gusts_mph: 11.4,
    wind_direction_deg: 225, cloud_cover: 8, pressure_msl_hpa: 1018.4, visibility_mi: 10, uv_index: 5.4,
  },
  // Partly cloudy day
  {
    temperature_f: 54.2, apparent_temperature_f: 51.0, weather_code: 2, is_day: 1,
    relative_humidity: 58, dew_point_f: 39.8, wind_speed_mph: 9.8, wind_gusts_mph: 16.5,
    wind_direction_deg: 310, cloud_cover: 48, pressure_msl_hpa: 1014.1, visibility_mi: 10, uv_index: 3.1,
  },
  // Overcast
  {
    temperature_f: 47.6, apparent_temperature_f: 43.2, weather_code: 3, is_day: 1,
    relative_humidity: 72, dew_point_f: 39.0, wind_speed_mph: 8.1, wind_gusts_mph: 14.0,
    wind_direction_deg: 95, cloud_cover: 96, pressure_msl_hpa: 1010.6, visibility_mi: 8.5, uv_index: 1.4,
  },
  // Foggy morning
  {
    temperature_f: 42.1, apparent_temperature_f: 41.5, weather_code: 45, is_day: 1,
    relative_humidity: 96, dew_point_f: 41.0, wind_speed_mph: 0, wind_gusts_mph: 2.1,
    wind_direction_deg: 180, cloud_cover: 100, pressure_msl_hpa: 1016.2, visibility_mi: 0.8, uv_index: 0.6,
  },
  // Light rain
  {
    temperature_f: 51.8, apparent_temperature_f: 48.0, weather_code: 61, is_day: 1,
    relative_humidity: 88, dew_point_f: 48.3, wind_speed_mph: 12.4, wind_gusts_mph: 22.1,
    wind_direction_deg: 155, cloud_cover: 98, pressure_msl_hpa: 1006.8, visibility_mi: 4.2, uv_index: 0.9,
  },
  // Snow
  {
    temperature_f: 26.5, apparent_temperature_f: 17.8, weather_code: 73, is_day: 1,
    relative_humidity: 84, dew_point_f: 22.4, wind_speed_mph: 11.2, wind_gusts_mph: 19.6,
    wind_direction_deg: 350, cloud_cover: 100, pressure_msl_hpa: 1019.7, visibility_mi: 1.8, uv_index: 0.5,
  },
  // Thunderstorm
  {
    temperature_f: 74.0, apparent_temperature_f: 78.6, weather_code: 95, is_day: 1,
    relative_humidity: 86, dew_point_f: 69.5, wind_speed_mph: 16.5, wind_gusts_mph: 31.2,
    wind_direction_deg: 210, cloud_cover: 100, pressure_msl_hpa: 1002.4, visibility_mi: 3.0, uv_index: 1.2,
  },
  // Clear night / early dawn
  {
    temperature_f: 38.9, apparent_temperature_f: 35.1, weather_code: 0, is_day: 0,
    relative_humidity: 66, dew_point_f: 28.5, wind_speed_mph: 4.5, wind_gusts_mph: 7.2,
    wind_direction_deg: 270, cloud_cover: 5, pressure_msl_hpa: 1021.3, visibility_mi: 10, uv_index: 0,
  },
  // Partly cloudy night
  {
    temperature_f: 44.3, apparent_temperature_f: 41.2, weather_code: 2, is_day: 0,
    relative_humidity: 70, dew_point_f: 35.2, wind_speed_mph: 5.8, wind_gusts_mph: 9.4,
    wind_direction_deg: 40, cloud_cover: 42, pressure_msl_hpa: 1015.8, visibility_mi: 10, uv_index: 0,
  },
];

type DailyWeatherPreset = Omit<DailyWeatherInput, 'date' | 'sunrise' | 'sunset' | 'created_at' | 'updated_at'>;

/** Sample daily weather presets covering dry sunny/cloudy days, rain, snow, and thunderstorm. */
const DAILY_WEATHER_PRESETS: DailyWeatherPreset[] = [
  // Sunny & dry
  {
    weather_code: 0, temperature_max_f: 72.4, temperature_min_f: 51.8,
    apparent_temperature_max_f: 71.9, apparent_temperature_min_f: 49.6,
    precipitation_sum_in: 0, precipitation_hours: 0, snowfall_sum_in: 0,
    wind_speed_max_mph: 9.2, wind_gusts_max_mph: 15.4, wind_direction_dominant_deg: 225,
    daylight_duration_s: 33480, uv_index_max: 4.8,
  },
  // Partly cloudy & dry
  {
    weather_code: 2, temperature_max_f: 54.6, temperature_min_f: 38.2,
    apparent_temperature_max_f: 51.4, apparent_temperature_min_f: 33.8,
    precipitation_sum_in: 0, precipitation_hours: 0, snowfall_sum_in: 0,
    wind_speed_max_mph: 12.1, wind_gusts_max_mph: 19.8, wind_direction_dominant_deg: 310,
    daylight_duration_s: 33300, uv_index_max: 3.1,
  },
  // Rainy day
  {
    weather_code: 61, temperature_max_f: 52.8, temperature_min_f: 41.3,
    apparent_temperature_max_f: 48.5, apparent_temperature_min_f: 36.7,
    precipitation_sum_in: 0.42, precipitation_hours: 5, snowfall_sum_in: 0,
    wind_speed_max_mph: 15.3, wind_gusts_max_mph: 26.4, wind_direction_dominant_deg: 155,
    daylight_duration_s: 33180, uv_index_max: 1.2,
  },
  // Overcast & breezy
  {
    weather_code: 3, temperature_max_f: 48.1, temperature_min_f: 34.5,
    apparent_temperature_max_f: 43.0, apparent_temperature_min_f: 28.9,
    precipitation_sum_in: 0, precipitation_hours: 0, snowfall_sum_in: 0,
    wind_speed_max_mph: 14.0, wind_gusts_max_mph: 22.5, wind_direction_dominant_deg: 95,
    daylight_duration_s: 33120, uv_index_max: 1.5,
  },
  // Snowy day
  {
    weather_code: 73, temperature_max_f: 29.4, temperature_min_f: 18.2,
    apparent_temperature_max_f: 20.6, apparent_temperature_min_f: 8.9,
    precipitation_sum_in: 0.28, precipitation_hours: 6, snowfall_sum_in: 2.6,
    wind_speed_max_mph: 13.8, wind_gusts_max_mph: 24.1, wind_direction_dominant_deg: 350,
    daylight_duration_s: 33060, uv_index_max: 0.9,
  },
  // Thunderstorm
  {
    weather_code: 95, temperature_max_f: 76.2, temperature_min_f: 61.4,
    apparent_temperature_max_f: 80.5, apparent_temperature_min_f: 61.0,
    precipitation_sum_in: 1.15, precipitation_hours: 4, snowfall_sum_in: 0,
    wind_speed_max_mph: 19.6, wind_gusts_max_mph: 34.8, wind_direction_dominant_deg: 210,
    daylight_duration_s: 33420, uv_index_max: 2.4,
  },
];

export interface SeedLocalDbOptions {
  imageDir: string;
  audioDir: string;
  dailyImageDir: string;
  downloadDir: string;
  days?: number;
  minCount?: number;
  maxCount?: number;
  cameraName?: string;
  now?: Date;
  random?: () => number;
}

export interface SeedLocalDbDaySummary {
  date: string;
  birdClips: number;
  nonBirdClips: number;
  audioDetections: number;
  dailyImagePath: string | null;
}

export interface SeedLocalDbResult {
  days: SeedLocalDbDaySummary[];
  totalClips: number;
  totalBirdClips: number;
  totalNonBirdClips: number;
  totalAudioDetections: number;
  totalDailyImages: number;
}

/**
 * List WAV audio files directly inside audioDir, sorted by name.
 */
export function listAudio(audioDir: string): string[] {
  return fs.readdirSync(audioDir, { withFileTypes: true })
    .filter(entry => entry.isFile() && AUDIO_EXTENSIONS.has(path.extname(entry.name).slice(1).toLowerCase()))
    .map(entry => path.join(audioDir, entry.name))
    .sort();
}

/**
 * Normalize a media filename to a lowercase key with trailing digits stripped
 * (e.g. "bluejay2.jpg" → "bluejay").
 */
export function fileStem(filePath: string): string {
  return path.basename(filePath, path.extname(filePath)).replace(/\d+$/, '').toLowerCase();
}

/**
 * Random integer in [min, max] inclusive.
 */
export function randomInt(min: number, max: number, random: () => number = Math.random): number {
  return Math.floor(random() * (max - min + 1)) + min;
}

function randomConfidence(min: number, max: number, random: () => number): number {
  return Number((min + random() * (max - min)).toFixed(2));
}

function toTitleCase(name: string): string {
  return name.replace(/(^|\s)(\S)/g, (_, space: string, ch: string) => space + ch.toUpperCase());
}

function slugifyScientificName(scientificName: string): string {
  return scientificName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

/**
 * Build a BirdIdentification payload from a test-birds image filename.
 */
export function imageToIdentification(imagePath: string, random: () => number = Math.random): BirdIdentification {
  if (isNonBirdImage(imagePath)) {
    return {
      is_bird: false,
      non_bird_species: 'squirrel',
      confidence: randomConfidence(0.80, 0.98, random),
    };
  }
  const stem = fileStem(imagePath);
  const species = IMAGE_SPECIES_MAP[stem] ?? stem.replace(/[_-]+/g, ' ');
  const gender = GENDERS[Math.floor(random() * GENDERS.length)];
  return {
    is_bird: true,
    species,
    gender,
    count: 1,
    confidence: randomConfidence(0.80, 0.99, random),
  };
}

/**
 * Resolve common name, scientific name, and species code from a test-birds audio filename.
 */
export function audioToSpeciesInfo(audioPath: string): AudioSpeciesInfo {
  const stem = fileStem(audioPath);
  if (AUDIO_SPECIES_MAP[stem]) return AUDIO_SPECIES_MAP[stem];
  const readable = toTitleCase(stem.replace(/[_-]+/g, ' '));
  return {
    species: readable,
    scientificName: `${readable} sp.`,
    speciesCode: stem.slice(0, 6) || 'unkbrd',
  };
}

/**
 * Seed storage and downloadDir with `days` recent days of video clips,
 * BirdNET-Go audio detections, species images, and daily images (leaving the
 * most recent day's daily image unset so it appears as PENDING).
 */
export function seedLocalDb(
  storage: Storage,
  {
    imageDir,
    audioDir,
    dailyImageDir,
    downloadDir,
    days = 15,
    minCount = 10,
    maxCount = 30,
    cameraName = 'Bird',
    now = new Date(),
    random = Math.random,
  }: SeedLocalDbOptions,
): SeedLocalDbResult {
  if (!Number.isInteger(days) || days < 1) {
    throw new Error(`Invalid days "${days}": expected a positive integer`);
  }
  if (!Number.isInteger(minCount) || !Number.isInteger(maxCount) || minCount < 1 || maxCount < minCount) {
    throw new Error(`Invalid count range [${minCount}, ${maxCount}]`);
  }

  const images = listImages(imageDir);
  const birdImages = images.filter(img => !isNonBirdImage(img));
  const nonBirdImages = images.filter(isNonBirdImage);
  if (!birdImages.length) throw new Error(`No bird images found in ${imageDir}`);

  const audioFiles = listAudio(audioDir);
  if (!audioFiles.length) throw new Error(`No audio files found in ${audioDir}`);

  const dailyImages = listImages(dailyImageDir);
  if (!dailyImages.length) throw new Error(`No daily images found in ${dailyImageDir}`);
  const dailyPicks = pickRandom(dailyImages, days - 1, random);

  const birdImageByStem = new Map<string, string>();
  for (const img of birdImages) {
    const stem = fileStem(img);
    if (!birdImageByStem.has(stem)) birdImageByStem.set(stem, img);
  }

  const model = storage.getSettingWithId('ai_model');
  const prompt = storage.getSettingWithId('ai_prompt');
  const imageModel = storage.getSettingWithId('ai_image_model');
  const imagePrompt = storage.getSettingWithId('ai_image_prompt');

  const daySummaries: SeedLocalDbDaySummary[] = [];
  let totalClips = 0;
  let totalBirdClips = 0;
  let totalNonBirdClips = 0;
  let totalAudioDetections = 0;
  let totalDailyImages = 0;
  let nextDetectionId = 1000;

  for (let i = 0; i < days; i++) {
    const daysAgo = days - i;
    // Anchor at 14:00 UTC (08:00 CST / 09:00 CDT in America/Chicago) so all
    // spaced clips and detections stay within the same Chicago and UTC date.
    const dayStart = new Date(now.getTime() - daysAgo * DAY_MS);
    dayStart.setUTCHours(14, 0, 0, 0);

    const dateStr = dayStart.toLocaleDateString('en-CA', { timeZone: 'America/Chicago' });
    const [yearStr, monthStr, dayStr] = dateStr.split('-');
    const dayDir = path.join(downloadDir, yearStr, String(Number(monthStr)), String(Number(dayStr)));
    fs.mkdirSync(dayDir, { recursive: true });

    const birdClipCount = randomInt(minCount, maxCount, random);
    const nonBirdClipCount = nonBirdImages.length ? nonBirdCount(birdClipCount) : 0;

    const birdPicks = pickRandom(birdImages, birdClipCount, random).map(imagePath => ({ imagePath, isBird: true }));
    const picks = [...birdPicks];
    if (nonBirdClipCount > 0) {
      picks.push(...pickRandom(nonBirdImages, nonBirdClipCount, random).map(imagePath => ({ imagePath, isBird: false })));
    }
    const shuffledClips = pickRandom(picks, picks.length, random);

    const dayWeatherIds = new Map<string, number>();
    let presetOffset = i * 3;
    const ensureWeatherForTimestamp = (iso: string): number => {
      const observedAt = roundToNearestUtcHour(iso);
      const cached = dayWeatherIds.get(observedAt);
      if (cached !== undefined) return cached;
      const existing = storage.getWeatherByHour(observedAt);
      if (existing) {
        dayWeatherIds.set(observedAt, existing.id);
        return existing.id;
      }
      const preset = WEATHER_PRESETS[presetOffset % WEATHER_PRESETS.length];
      presetOffset++;
      storage.upsertWeatherBatch([{ observed_at: observedAt, ...preset }]);
      const row = storage.getWeatherByHour(observedAt)!;
      dayWeatherIds.set(observedAt, row.id);
      return row.id;
    };

    const dayVideoSpecies: string[] = [];
    for (let j = 0; j < shuffledClips.length; j++) {
      const { imagePath } = shuffledClips[j];
      const clipTime = new Date(dayStart.getTime() + j * CLIP_SPACING_MS);
      const id = Math.floor(clipTime.getTime() / 1000);
      const thumbnailPath = path.join(dayDir, `${id}.jpg`);
      fs.copyFileSync(imagePath, thumbnailPath);

      const identification = imageToIdentification(imagePath, random);
      if (identification.is_bird && identification.species) {
        dayVideoSpecies.push(identification.species);
      }

      const clipIso = clipTime.toISOString();
      const weatherId = ensureWeatherForTimestamp(clipIso);

      storage.addClip({
        id,
        created_at: clipIso,
        updated_at: clipIso,
        device_name: cameraName,
        network_name: 'Reolink FTP',
        type: 'recording',
        source: 'ftp',
        thumbnail: 'ftp-frame',
        media: `${cameraName}_00_${reolinkTimestamp(clipTime)}.mp4`,
        time_zone: 'America/Chicago',
        localThumbnailPath: thumbnailPath,
        weather_id: weatherId,
        birdIdentification: {
          ...identification,
          ai_model_id: model?.id,
          ai_prompt_id: prompt?.id,
        },
      });
    }

    const audioCount = randomInt(minCount, maxCount, random);
    const audioPicks = pickRandom(audioFiles, audioCount, random);
    const dayAudioSpecies: string[] = [];

    for (let k = 0; k < audioPicks.length; k++) {
      const sourceAudioPath = audioPicks[k];
      const detectionId = nextDetectionId++;
      const detectedAt = new Date(dayStart.getTime() + k * AUDIO_SPACING_MS + 30_000);
      const localAudioPath = path.join(dayDir, `audio-${detectionId}.wav`);
      fs.copyFileSync(sourceAudioPath, localAudioPath);

      const info = audioToSpeciesInfo(sourceAudioPath);
      dayAudioSpecies.push(info.species);

      let speciesImageId: number | null = null;
      const existingSpeciesImage = storage.getSpeciesImage(info.scientificName);
      if (existingSpeciesImage) {
        speciesImageId = existingSpeciesImage.id;
      } else {
        const matchingImage = birdImageByStem.get(fileStem(sourceAudioPath));
        if (matchingImage) {
          const slug = slugifyScientificName(info.scientificName);
          const speciesDir = path.join(downloadDir, 'species');
          fs.mkdirSync(speciesDir, { recursive: true });
          const speciesImagePath = path.join(speciesDir, `${slug}.jpg`);
          fs.copyFileSync(matchingImage, speciesImagePath);
          speciesImageId = storage.addSpeciesImage({
            scientific_name: info.scientificName,
            common_name: info.species,
            local_path: speciesImagePath,
          });
        }
      }

      const detectedIso = detectedAt.toISOString();
      const weatherId = ensureWeatherForTimestamp(detectedIso);

      storage.addAudioIdentification({
        birdnet_detection_id: detectionId,
        species: info.species,
        scientific_name: info.scientificName,
        species_code: info.speciesCode,
        confidence: randomConfidence(0.75, 0.99, random),
        verified: 'unverified',
        source: 'Seed BirdNET-Go',
        detected_at: detectedIso,
        begin_time: detectedIso,
        end_time: new Date(detectedAt.getTime() + 3000).toISOString(),
        local_audio_path: localAudioPath,
        species_image_id: speciesImageId,
        weather_id: weatherId,
      });
    }

    let dailyImagePath: string | null = null;
    const isMostRecentDay = i === days - 1;
    if (!isMostRecentDay) {
      const species = mergeSpecies({ video: dayVideoSpecies, audio: dayAudioSpecies });
      dailyImagePath = path.join(dayDir, `daily-${dateStr}.jpg`);
      fs.copyFileSync(dailyPicks[i], dailyImagePath);
      storage.addDailyImage({
        date: dateStr,
        species,
        local_path: dailyImagePath,
        ai_model_id: imageModel?.id,
        ai_prompt_id: imagePrompt?.id,
      });
      totalDailyImages++;
    }

    const dailyPreset = DAILY_WEATHER_PRESETS[i % DAILY_WEATHER_PRESETS.length];
    storage.upsertDailyWeatherBatch([{
      date: dateStr,
      ...dailyPreset,
      sunrise: `${dateStr}T07:14`,
      sunset: `${dateStr}T16:28`,
    }]);

    daySummaries.push({
      date: dateStr,
      birdClips: birdClipCount,
      nonBirdClips: nonBirdClipCount,
      audioDetections: audioCount,
      dailyImagePath,
    });
    totalClips += shuffledClips.length;
    totalBirdClips += birdClipCount;
    totalNonBirdClips += nonBirdClipCount;
    totalAudioDetections += audioCount;
  }

  return {
    days: daySummaries,
    totalClips,
    totalBirdClips,
    totalNonBirdClips,
    totalAudioDetections,
    totalDailyImages,
  };
}
