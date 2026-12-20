import Database from 'better-sqlite3';
import * as fs from 'fs';
import * as path from 'path';
import { DEFAULT_PROMPT, DEFAULT_MODEL, DEFAULT_IMAGE_PROMPT, DEFAULT_IMAGE_MODEL, PREVIOUS_DEFAULT_PROMPTS } from './ai-provider.ts';
import type {
    AudioIdentificationInput,
    BirdSpecies,
    Clip,
    DailyImageInput,
    DailyImageRow,
    SettingRow,
    SettingUpdates,
    SettingWithId,
    SpeciesImageInput,
    SpeciesImageRow,
    StorageProvider,
    WeatherInput,
    WeatherRow,
} from './types.ts';

export class SQLiteStorage implements StorageProvider {
    dataDir: string;
    db: Database.Database;

    constructor() {
        this.dataDir = process.env.DATA_DIR || './data';
        if (!fs.existsSync(this.dataDir)) {
            fs.mkdirSync(this.dataDir, { recursive: true });
        }
        this.db = new Database(path.join(this.dataDir, 'bird-data.db'));
        this.db.pragma('journal_mode = WAL'); // allow concurrent reads/writes and reduce locking issues
        this.db.pragma('foreign_keys = ON');
        this._createSchema();
    }

    _createSchema(): void {
        this.db.exec(`
            CREATE TABLE IF NOT EXISTS weather (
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

            CREATE TABLE IF NOT EXISTS clips (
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

            CREATE TABLE IF NOT EXISTS identifications (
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

            CREATE INDEX IF NOT EXISTS idx_identifications_species ON identifications(species);
            CREATE INDEX IF NOT EXISTS idx_clips_created_at ON clips(created_at);

            CREATE TABLE IF NOT EXISTS settings (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                value TEXT NOT NULL,
                is_active BOOLEAN NOT NULL DEFAULT 0
            );

            CREATE INDEX IF NOT EXISTS idx_settings_name ON settings(name);

            CREATE TABLE IF NOT EXISTS species_images (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                scientific_name TEXT NOT NULL UNIQUE,
                common_name TEXT,
                local_path TEXT NOT NULL,
                created_at TEXT
            );

            CREATE TABLE IF NOT EXISTS audio_identifications (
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

            CREATE INDEX IF NOT EXISTS idx_audio_identifications_species ON audio_identifications(scientific_name);
            CREATE INDEX IF NOT EXISTS idx_audio_identifications_detected_at ON audio_identifications(detected_at);

            CREATE TABLE IF NOT EXISTS daily_images (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                date TEXT NOT NULL UNIQUE,
                species TEXT NOT NULL,
                local_path TEXT,
                ai_model_id INTEGER REFERENCES settings(id),
                ai_prompt_id INTEGER REFERENCES settings(id),
                created_at TEXT
            );
        `);

        this._seedDefaultSettings();
        this._migrateDefaultPrompt();
        this._migrateIdentifications();
        this._migrateWeather();
    }

    _migrateWeather(): void {
        const clipColumns = this.db.pragma('table_info(clips)') as { name: string }[];
        if (!clipColumns.some(c => c.name === 'weather_id')) {
            this.db.exec('ALTER TABLE clips ADD COLUMN weather_id INTEGER REFERENCES weather(id)');
        }
        const audioColumns = this.db.pragma('table_info(audio_identifications)') as { name: string }[];
        if (!audioColumns.some(c => c.name === 'weather_id')) {
            this.db.exec('ALTER TABLE audio_identifications ADD COLUMN weather_id INTEGER REFERENCES weather(id)');
        }
    }

    _migrateIdentifications(): void {
        // Migrate from old `model` TEXT column to `ai_model_id` + `ai_prompt_id` foreign keys
        const columns = this.db.pragma('table_info(identifications)') as { name: string }[];
        const hasModelColumn = columns.some(c => c.name === 'model');
        if (!hasModelColumn) return; // already migrated or fresh DB

        const hasAiModelId = columns.some(c => c.name === 'ai_model_id');
        if (!hasAiModelId) {
            this.db.exec('ALTER TABLE identifications ADD COLUMN ai_model_id INTEGER REFERENCES settings(id)');
        }
        const hasAiPromptId = columns.some(c => c.name === 'ai_prompt_id');
        if (!hasAiPromptId) {
            this.db.exec('ALTER TABLE identifications ADD COLUMN ai_prompt_id INTEGER REFERENCES settings(id)');
        }

        // Backfill ai_model_id from the model text value by matching against settings
        this.db.exec(`
            UPDATE identifications
            SET ai_model_id = (
                SELECT s.id FROM settings s
                WHERE s.name = 'ai_model' AND s.value = identifications.model
                LIMIT 1
            )
            WHERE ai_model_id IS NULL AND model IS NOT NULL
        `);

        // Backfill ai_prompt_id with the active prompt for rows that had a model set
        const activePrompt = this.db.prepare("SELECT id FROM settings WHERE name = 'ai_prompt' AND is_active = 1").get() as { id: number } | undefined;
        if (activePrompt) {
            this.db.exec(`
                UPDATE identifications
                SET ai_prompt_id = ${activePrompt.id}
                WHERE ai_prompt_id IS NULL AND model IS NOT NULL
            `);
        }

        // Drop the old model column by recreating the table
        this.db.exec(`
            CREATE TABLE IF NOT EXISTS identifications_new (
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
            INSERT INTO identifications_new (id, clip_id, is_bird, species, gender, count, confidence, non_bird_species, ai_model_id, ai_prompt_id)
                SELECT id, clip_id, is_bird, species, gender, count, confidence, non_bird_species, ai_model_id, ai_prompt_id FROM identifications;
            DROP TABLE identifications;
            ALTER TABLE identifications_new RENAME TO identifications;
            CREATE INDEX IF NOT EXISTS idx_identifications_species ON identifications(species);
        `);
    }

    _seedDefaultSettings(): void {
        const defaults = [
            {
                name: 'ai_prompt',
                value: DEFAULT_PROMPT,
            },
            {
                name: 'ai_model',
                value: DEFAULT_MODEL,
            },
            {
                name: 'ai_image_prompt',
                value: DEFAULT_IMAGE_PROMPT,
            },
            {
                name: 'ai_image_model',
                value: DEFAULT_IMAGE_MODEL,
            },
        ];

        const insert = this.db.prepare('INSERT INTO settings (name, value, is_active) VALUES (?, ?, 1)');
        for (const { name, value } of defaults) {
            const existing = this.db.prepare('SELECT COUNT(*) as count FROM settings WHERE name = ?').get(name) as { count: number };
            if (existing.count === 0) {
                insert.run(name, value);
            }
        }
    }

    /**
     * Upgrades an untouched default prompt: if the active ai_prompt is still a previous
     * DEFAULT_PROMPT, inserts the current DEFAULT_PROMPT as a new active row and deactivates
     * the old one (settings are versioned, so the old row stays for existing identifications).
     * Customized prompts are left alone.
     */
    _migrateDefaultPrompt(): void {
        const active = this.db.prepare("SELECT id, value FROM settings WHERE name = 'ai_prompt' AND is_active = 1").all() as SettingWithId[];
        if (active.length !== 1 || !PREVIOUS_DEFAULT_PROMPTS.includes(active[0].value)) return;
        this.db.transaction(() => {
            this.db.prepare('UPDATE settings SET is_active = 0 WHERE id = ?').run(active[0].id);
            this.db.prepare("INSERT INTO settings (name, value, is_active) VALUES ('ai_prompt', ?, 1)").run(DEFAULT_PROMPT);
        })();
    }

    getSetting(name: string): string | null {
        const row = this.db.prepare('SELECT value FROM settings WHERE name = ? AND is_active = 1').get(name) as { value: string } | undefined;
        return row ? row.value : null;
    }

    getSettingWithId(name: string): SettingWithId | null {
        const row = this.db.prepare('SELECT id, value FROM settings WHERE name = ? AND is_active = 1').get(name) as SettingWithId | undefined;
        return row || null;
    }

    getSettings(name: string): SettingRow[] {
        return this.db.prepare('SELECT * FROM settings WHERE name = ?').all(name) as SettingRow[];
    }

    setSetting(name: string, value: string, isActive: number | boolean = 0): Database.RunResult {
        return this.db.prepare('INSERT INTO settings (name, value, is_active) VALUES (?, ?, ?)').run(name, value, isActive ? 1 : 0);
    }

    updateSetting(id: number, { value, isActive }: SettingUpdates = {}): void {
        const fields: string[] = [];
        const params: (string | number)[] = [];
        if (value !== undefined) { fields.push('value = ?'); params.push(value); }
        if (isActive !== undefined) { fields.push('is_active = ?'); params.push(isActive ? 1 : 0); }
        if (fields.length === 0) return;
        params.push(id);
        this.db.prepare(`UPDATE settings SET ${fields.join(', ')} WHERE id = ?`).run(...params);
    }

    deleteSetting(id: number): void {
        this.db.prepare('DELETE FROM settings WHERE id = ?').run(id);
    }

    addClip(clip: Clip): void {
        const insertClip = this.db.prepare(`
            INSERT OR REPLACE INTO clips (id, created_at, updated_at, device_name, network_name, type, source, thumbnail, media, time_zone, local_thumbnail_path, weather_id)
            VALUES (@id, @created_at, @updated_at, @device_name, @network_name, @type, @source, @thumbnail, @media, @time_zone, @local_thumbnail_path, @weather_id)
        `);

        const insertIdentification = this.db.prepare(`
            INSERT INTO identifications (clip_id, is_bird, species, gender, count, confidence, non_bird_species, ai_model_id, ai_prompt_id)
            VALUES (@clip_id, @is_bird, @species, @gender, @count, @confidence, @non_bird_species, @ai_model_id, @ai_prompt_id)
        `);

        const transaction = this.db.transaction((clip: Clip) => {
            insertClip.run({
                id: clip.id,
                created_at: clip.created_at || null,
                updated_at: clip.updated_at || null,
                device_name: clip.device_name || null,
                network_name: clip.network_name || null,
                type: clip.type || null,
                source: clip.source || null,
                thumbnail: clip.thumbnail || null,
                media: clip.media || null,
                time_zone: clip.time_zone || null,
                local_thumbnail_path: clip.localThumbnailPath || null,
                weather_id: clip.weather_id ?? null,
            });

            let identifications = clip.birdIdentification;
            if (!identifications) return;
            if (!Array.isArray(identifications)) {
                identifications = [identifications];
            }

            for (const ident of identifications) {
                insertIdentification.run({
                    clip_id: clip.id,
                    is_bird: ident.is_bird ? 1 : 0,
                    species: ident.species || null,
                    gender: ident.gender || null,
                    count: ident.count ?? null,
                    confidence: ident.confidence ?? null,
                    non_bird_species: ident.non_bird_species || null,
                    ai_model_id: ident.ai_model_id ?? null,
                    ai_prompt_id: ident.ai_prompt_id ?? null,
                });
            }
        });

        transaction(clip);
    }

    commit(): void {
        // No-op: SQLite writes are immediate
    }

    data(since: string | Date | null = null): Record<number, boolean> {
        let rows: { id: number }[];
        if (since) {
            const sinceStr = since instanceof Date ? since.toISOString() : String(since);
            rows = this.db.prepare('SELECT id FROM clips WHERE created_at >= ?').all(sinceStr) as { id: number }[];
        } else {
            rows = this.db.prepare('SELECT id FROM clips').all() as { id: number }[];
        }
        const result: Record<number, boolean> = {};
        for (const row of rows) {
            result[row.id] = true;
        }
        return result;
    }

    getMostRecentClipTimestamp(): string | null {
        const row = this.db.prepare('SELECT created_at FROM clips ORDER BY created_at DESC LIMIT 1').get() as { created_at: string | null } | undefined;
        return row ? row.created_at : null;
    }

    pruneClipsBefore(cutoffIso: string): { clipsDeleted: number; identificationsDeleted: number } {
        const deleteIdents = this.db.prepare(
            'DELETE FROM identifications WHERE clip_id IN (SELECT id FROM clips WHERE created_at < ?)'
        );
        const deleteClips = this.db.prepare('DELETE FROM clips WHERE created_at < ?');

        const transaction = this.db.transaction((cutoff: string) => {
            const identsResult = deleteIdents.run(cutoff);
            const clipsResult = deleteClips.run(cutoff);
            return {
                identificationsDeleted: identsResult.changes,
                clipsDeleted: clipsResult.changes,
            };
        });

        return transaction(cutoffIso);
    }

    getLatestAudioDetectionId(): number {
        const row = this.db.prepare('SELECT MAX(birdnet_detection_id) as maxId FROM audio_identifications').get() as { maxId: number | null } | undefined;
        return row?.maxId || 0;
    }

    addAudioIdentification(record: AudioIdentificationInput): Database.RunResult {
        const insert = this.db.prepare(`
            INSERT OR IGNORE INTO audio_identifications
                (birdnet_detection_id, species, scientific_name, species_code, confidence, verified, source, detected_at, begin_time, end_time, local_audio_path, species_image_id, weather_id, created_at)
            VALUES
                (@birdnet_detection_id, @species, @scientific_name, @species_code, @confidence, @verified, @source, @detected_at, @begin_time, @end_time, @local_audio_path, @species_image_id, @weather_id, @created_at)
        `);
        return insert.run({
            birdnet_detection_id: record.birdnet_detection_id,
            species: record.species || null,
            scientific_name: record.scientific_name || null,
            species_code: record.species_code || null,
            confidence: record.confidence ?? null,
            verified: record.verified || null,
            source: record.source || null,
            detected_at: record.detected_at || null,
            begin_time: record.begin_time || null,
            end_time: record.end_time || null,
            local_audio_path: record.local_audio_path || null,
            species_image_id: record.species_image_id ?? null,
            weather_id: record.weather_id ?? null,
            created_at: record.created_at || new Date().toISOString(),
        });
    }

    getSpeciesImage(scientificName: string): SpeciesImageRow | null {
        const row = this.db.prepare('SELECT * FROM species_images WHERE scientific_name = ?').get(scientificName) as SpeciesImageRow | undefined;
        return row || null;
    }

    addSpeciesImage({ scientific_name, common_name, local_path }: SpeciesImageInput): number {
        const insert = this.db.prepare(`
            INSERT INTO species_images (scientific_name, common_name, local_path, created_at)
            VALUES (@scientific_name, @common_name, @local_path, @created_at)
        `);
        const result = insert.run({
            scientific_name,
            common_name: common_name || null,
            local_path,
            created_at: new Date().toISOString(),
        });
        return Number(result.lastInsertRowid);
    }

    pruneAudioIdentificationsBefore(cutoffIso: string): { audioIdentificationsDeleted: number } {
        // BirdNET-Go timestamps carry a UTC offset (e.g. -05:00), so compare instants, not strings.
        const result = this.db.prepare('DELETE FROM audio_identifications WHERE julianday(detected_at) < julianday(?)').run(cutoffIso);
        return { audioIdentificationsDeleted: result.changes };
    }

    getBirdSpeciesBetween(startIso: string, endIso: string): BirdSpecies {
        const video = this.db.prepare(`
            SELECT DISTINCT i.species FROM identifications i
            JOIN clips c ON c.id = i.clip_id
            WHERE i.is_bird = 1 AND i.species IS NOT NULL AND c.created_at >= ? AND c.created_at < ?
        `).all(startIso, endIso).map(r => (r as { species: string }).species);
        // BirdNET-Go timestamps carry a UTC offset (e.g. -05:00), so compare instants, not strings.
        const audio = this.db.prepare(`
            SELECT DISTINCT species FROM audio_identifications
            WHERE species IS NOT NULL AND julianday(detected_at) >= julianday(?) AND julianday(detected_at) < julianday(?)
        `).all(startIso, endIso).map(r => (r as { species: string }).species);
        return { video, audio };
    }

    getDailyImage(date: string): DailyImageRow | null {
        const row = this.db.prepare('SELECT * FROM daily_images WHERE date = ?').get(date) as DailyImageRow | undefined;
        return row || null;
    }

    addDailyImage({ date, species, local_path, ai_model_id, ai_prompt_id }: DailyImageInput): number {
        const insert = this.db.prepare(`
            INSERT INTO daily_images (date, species, local_path, ai_model_id, ai_prompt_id, created_at)
            VALUES (@date, @species, @local_path, @ai_model_id, @ai_prompt_id, @created_at)
        `);
        const result = insert.run({
            date,
            species: JSON.stringify(species),
            local_path: local_path || null,
            ai_model_id: ai_model_id ?? null,
            ai_prompt_id: ai_prompt_id ?? null,
            created_at: new Date().toISOString(),
        });
        return Number(result.lastInsertRowid);
    }

    pruneDailyImagesBefore(cutoffDate: string): { dailyImagesDeleted: number } {
        // date is YYYY-MM-DD, so string comparison orders correctly.
        const result = this.db.prepare('DELETE FROM daily_images WHERE date < ?').run(cutoffDate);
        return { dailyImagesDeleted: result.changes };
    }

    getWeatherByHour(observedAtIso: string): WeatherRow | null {
        const row = this.db.prepare('SELECT * FROM weather WHERE observed_at = ?').get(observedAtIso) as WeatherRow | undefined;
        return row || null;
    }

    upsertWeatherBatch(records: WeatherInput[]): void {
        if (records.length === 0) return;
        const insert = this.db.prepare(`
            INSERT INTO weather (
                observed_at, temperature_f, apparent_temperature_f, weather_code, is_day,
                relative_humidity, dew_point_f, wind_speed_mph, wind_gusts_mph, wind_direction_deg,
                cloud_cover, pressure_msl_hpa, visibility_mi, uv_index, created_at
            )
            VALUES (
                @observed_at, @temperature_f, @apparent_temperature_f, @weather_code, @is_day,
                @relative_humidity, @dew_point_f, @wind_speed_mph, @wind_gusts_mph, @wind_direction_deg,
                @cloud_cover, @pressure_msl_hpa, @visibility_mi, @uv_index, @created_at
            )
            ON CONFLICT(observed_at) DO NOTHING
        `);
        const nowIso = new Date().toISOString();
        const transaction = this.db.transaction((rows: WeatherInput[]) => {
            for (const row of rows) {
                insert.run({
                    observed_at: row.observed_at,
                    temperature_f: row.temperature_f ?? null,
                    apparent_temperature_f: row.apparent_temperature_f ?? null,
                    weather_code: row.weather_code ?? null,
                    is_day: row.is_day ?? null,
                    relative_humidity: row.relative_humidity ?? null,
                    dew_point_f: row.dew_point_f ?? null,
                    wind_speed_mph: row.wind_speed_mph ?? null,
                    wind_gusts_mph: row.wind_gusts_mph ?? null,
                    wind_direction_deg: row.wind_direction_deg ?? null,
                    cloud_cover: row.cloud_cover ?? null,
                    pressure_msl_hpa: row.pressure_msl_hpa ?? null,
                    visibility_mi: row.visibility_mi ?? null,
                    uv_index: row.uv_index ?? null,
                    created_at: row.created_at || nowIso,
                });
            }
        });
        transaction(records);
    }

    getClipsMissingWeather(sinceIso: string): { id: number; created_at: string }[] {
        return this.db.prepare(`
            SELECT id, created_at FROM clips
            WHERE weather_id IS NULL AND created_at IS NOT NULL AND created_at >= ?
            ORDER BY created_at ASC
        `).all(sinceIso) as { id: number; created_at: string }[];
    }

    setClipWeather(clipId: number, weatherId: number): void {
        this.db.prepare('UPDATE clips SET weather_id = ? WHERE id = ?').run(weatherId, clipId);
    }

    getAudioIdentificationsMissingWeather(sinceIso: string): { id: number; detected_at: string }[] {
        // BirdNET-Go timestamps carry a UTC offset (e.g. -05:00), so compare instants, not strings.
        return this.db.prepare(`
            SELECT id, detected_at FROM audio_identifications
            WHERE weather_id IS NULL AND detected_at IS NOT NULL AND julianday(detected_at) >= julianday(?)
            ORDER BY julianday(detected_at) ASC
        `).all(sinceIso) as { id: number; detected_at: string }[];
    }

    setAudioIdentificationWeather(id: number, weatherId: number): void {
        this.db.prepare('UPDATE audio_identifications SET weather_id = ? WHERE id = ?').run(weatherId, id);
    }

    pruneWeatherBefore(cutoffIso: string): { weatherDeleted: number } {
        // Preserve any weather row still referenced by a clip or audio identification near the cutoff boundary.
        const result = this.db.prepare(`
            DELETE FROM weather
            WHERE julianday(observed_at) < julianday(?)
              AND id NOT IN (SELECT weather_id FROM clips WHERE weather_id IS NOT NULL)
              AND id NOT IN (SELECT weather_id FROM audio_identifications WHERE weather_id IS NOT NULL)
        `).run(cutoffIso);
        return { weatherDeleted: result.changes };
    }
}
