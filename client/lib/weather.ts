/**
 * Browser-safe weather types, WMO weather code descriptions, and formatting
 * helpers shared by build-time queries (db.ts) and client UI components.
 */

export interface Weather {
  observedAt: string;
  temperatureF: number | null;
  apparentTemperatureF: number | null;
  weatherCode: number | null;
  isDay: boolean | null;
  relativeHumidity: number | null;
  dewPointF: number | null;
  windSpeedMph: number | null;
  windGustsMph: number | null;
  windDirectionDeg: number | null;
  cloudCover: number | null;
  pressureMslHpa: number | null;
  visibilityMi: number | null;
  uvIndex: number | null;
}

export interface DailyWeather {
  date: string;
  weatherCode: number | null;
  temperatureMaxF: number | null;
  temperatureMinF: number | null;
  apparentTemperatureMaxF: number | null;
  apparentTemperatureMinF: number | null;
  precipitationSumIn: number | null;
  precipitationHours: number | null;
  snowfallSumIn: number | null;
  windSpeedMaxMph: number | null;
  windGustsMaxMph: number | null;
  windDirectionDominantDeg: number | null;
  sunrise: string | null;
  sunset: string | null;
  daylightDurationS: number | null;
  uvIndexMax: number | null;
}

export type WeatherIconKind =
  | "clear-day"
  | "clear-night"
  | "partly-cloudy-day"
  | "partly-cloudy-night"
  | "cloudy"
  | "fog"
  | "drizzle"
  | "rain"
  | "freezing-rain"
  | "snow"
  | "thunderstorm"
  | "unknown";

const COMPASS_POINTS = [
  "N", "NNE", "NE", "ENE",
  "E", "ESE", "SE", "SSE",
  "S", "SSW", "SW", "WSW",
  "W", "WNW", "NW", "NNW",
] as const;

const HPA_TO_INHG = 0.0295299830714;

const weatherHourFormat = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Chicago",
  hour: "numeric",
  minute: "2-digit",
});

/** Maps a WMO weather interpretation code (0-99) and day/night flag to a label and icon kind. */
export function describeWeatherCode(
  code: number | null,
  isDay: boolean | null
): { label: string; icon: WeatherIconKind } {
  const night = isDay === false;
  switch (code) {
    case 0:
      return { label: "Clear Sky", icon: night ? "clear-night" : "clear-day" };
    case 1:
      return { label: "Mainly Clear", icon: night ? "clear-night" : "clear-day" };
    case 2:
      return { label: "Partly Cloudy", icon: night ? "partly-cloudy-night" : "partly-cloudy-day" };
    case 3:
      return { label: "Overcast", icon: "cloudy" };
    case 45:
      return { label: "Fog", icon: "fog" };
    case 48:
      return { label: "Depositing Rime Fog", icon: "fog" };
    case 51:
      return { label: "Light Drizzle", icon: "drizzle" };
    case 53:
      return { label: "Moderate Drizzle", icon: "drizzle" };
    case 55:
      return { label: "Dense Drizzle", icon: "drizzle" };
    case 56:
      return { label: "Light Freezing Drizzle", icon: "freezing-rain" };
    case 57:
      return { label: "Dense Freezing Drizzle", icon: "freezing-rain" };
    case 61:
      return { label: "Light Rain", icon: "rain" };
    case 63:
      return { label: "Moderate Rain", icon: "rain" };
    case 65:
      return { label: "Heavy Rain", icon: "rain" };
    case 66:
      return { label: "Light Freezing Rain", icon: "freezing-rain" };
    case 67:
      return { label: "Heavy Freezing Rain", icon: "freezing-rain" };
    case 71:
      return { label: "Light Snow", icon: "snow" };
    case 73:
      return { label: "Moderate Snow", icon: "snow" };
    case 75:
      return { label: "Heavy Snow", icon: "snow" };
    case 77:
      return { label: "Snow Grains", icon: "snow" };
    case 80:
      return { label: "Light Rain Showers", icon: "rain" };
    case 81:
      return { label: "Moderate Rain Showers", icon: "rain" };
    case 82:
      return { label: "Heavy Rain Showers", icon: "rain" };
    case 85:
      return { label: "Light Snow Showers", icon: "snow" };
    case 86:
      return { label: "Heavy Snow Showers", icon: "snow" };
    case 95:
      return { label: "Thunderstorm", icon: "thunderstorm" };
    case 96:
      return { label: "Thunderstorm with Light Hail", icon: "thunderstorm" };
    case 99:
      return { label: "Thunderstorm with Heavy Hail", icon: "thunderstorm" };
    default:
      return { label: "Unknown", icon: "unknown" };
  }
}

export function formatTemperature(tempF: number): string {
  const rounded = Math.round(tempF) || 0;
  return `${rounded}°F`;
}

export function formatCompassDirection(deg: number): string {
  const normalized = ((deg % 360) + 360) % 360;
  const index = Math.round(normalized / 22.5) % COMPASS_POINTS.length;
  return COMPASS_POINTS[index];
}

export function formatWind(speedMph: number, directionDeg: number | null): string {
  const speed = Math.round(speedMph) || 0;
  if (speed === 0 || directionDeg == null) {
    return `${speed} mph`;
  }
  return `${speed} mph ${formatCompassDirection(directionDeg)}`;
}

export function formatWindSpeed(speedMph: number): string {
  const speed = Math.round(speedMph) || 0;
  return `${speed} mph`;
}

export function formatPressure(hpa: number): string {
  const inHg = (hpa * HPA_TO_INHG).toFixed(2);
  const roundedHpa = Math.round(hpa);
  return `${inHg} inHg (${roundedHpa} hPa)`;
}

export function formatVisibility(mi: number): string {
  const rounded = Math.round(mi * 10) / 10;
  return `${Number.isInteger(rounded) ? rounded : rounded.toFixed(1)} mi`;
}

export function formatUvIndex(uv: number): string {
  const rounded = Math.round(uv * 10) / 10;
  const display = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
  let category: string;
  if (rounded < 3) category = "Low";
  else if (rounded < 6) category = "Moderate";
  else if (rounded < 8) category = "High";
  else if (rounded < 11) category = "Very High";
  else category = "Extreme";
  return `${display} (${category})`;
}

/** Formats a UTC hourly `observedAt` ISO string as an America/Chicago clock time (e.g. "2:00 PM"). */
export function formatWeatherHour(observedAtIso: string): string | null {
  const ms = Date.parse(observedAtIso);
  if (Number.isNaN(ms)) return null;
  return weatherHourFormat.format(new Date(ms));
}

/** Formats daily high/low temperatures compactly (e.g. "54° / 38°F"). */
export function formatTemperatureRange(maxF: number | null, minF: number | null): string | null {
  if (maxF != null && minF != null) {
    const high = Math.round(maxF) || 0;
    const low = Math.round(minF) || 0;
    return `${high}° / ${low}°F`;
  }
  if (maxF != null) return `High ${formatTemperature(maxF)}`;
  if (minF != null) return `Low ${formatTemperature(minF)}`;
  return null;
}

/** Formats precipitation or snowfall totals in inches (e.g. "0.24 in", "< 0.01 in"). */
export function formatPrecipitation(inches: number): string {
  if (inches > 0 && inches < 0.01) return "< 0.01 in";
  const rounded = Math.round(inches * 100) / 100;
  return `${Number.isInteger(rounded) ? rounded : rounded.toFixed(2).replace(/0$/, "")} in`;
}

/** Formats a duration in seconds as hours and minutes (e.g. "9h 14m"). */
export function formatDuration(seconds: number): string {
  const totalMinutes = Math.max(0, Math.round(seconds / 60));
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) return `${minutes}m`;
  if (minutes === 0) return `${hours}h`;
  return `${hours}h ${minutes}m`;
}

/**
 * Formats an already-local ISO timestamp from Open-Meteo (e.g. "2026-12-24T07:14")
 * as a 12-hour clock time (e.g. "7:14 AM") without host timezone conversion.
 */
export function formatLocalClockTime(localIso: string): string | null {
  const match = /T(\d{2}):(\d{2})/.exec(localIso);
  if (!match) return null;
  const hour24 = parseInt(match[1], 10);
  const minute = match[2];
  if (hour24 < 0 || hour24 > 23) return null;
  const suffix = hour24 < 12 ? "AM" : "PM";
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  return `${hour12}:${minute} ${suffix}`;
}
