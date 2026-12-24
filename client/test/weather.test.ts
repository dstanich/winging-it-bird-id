import { describe, expect, it } from "vitest";
import {
  describeWeatherCode,
  formatCompassDirection,
  formatDuration,
  formatLocalClockTime,
  formatPrecipitation,
  formatPressure,
  formatTemperature,
  formatTemperatureRange,
  formatUvIndex,
  formatVisibility,
  formatWeatherHour,
  formatWind,
  formatWindSpeed,
} from "@/lib/weather";

describe("describeWeatherCode", () => {
  it("maps clear and partly cloudy codes with day and night variants", () => {
    expect(describeWeatherCode(0, true)).toEqual({ label: "Clear Sky", icon: "clear-day" });
    expect(describeWeatherCode(0, false)).toEqual({ label: "Clear Sky", icon: "clear-night" });
    expect(describeWeatherCode(1, null)).toEqual({ label: "Mainly Clear", icon: "clear-day" });
    expect(describeWeatherCode(2, true)).toEqual({ label: "Partly Cloudy", icon: "partly-cloudy-day" });
    expect(describeWeatherCode(2, false)).toEqual({ label: "Partly Cloudy", icon: "partly-cloudy-night" });
  });

  it("maps cloudy, fog, precipitation, snow, and thunderstorm WMO codes", () => {
    expect(describeWeatherCode(3, true)).toEqual({ label: "Overcast", icon: "cloudy" });
    expect(describeWeatherCode(45, true)).toEqual({ label: "Fog", icon: "fog" });
    expect(describeWeatherCode(48, false)).toEqual({ label: "Depositing Rime Fog", icon: "fog" });
    expect(describeWeatherCode(51, true)).toEqual({ label: "Light Drizzle", icon: "drizzle" });
    expect(describeWeatherCode(56, true)).toEqual({ label: "Light Freezing Drizzle", icon: "freezing-rain" });
    expect(describeWeatherCode(61, true)).toEqual({ label: "Light Rain", icon: "rain" });
    expect(describeWeatherCode(67, true)).toEqual({ label: "Heavy Freezing Rain", icon: "freezing-rain" });
    expect(describeWeatherCode(73, true)).toEqual({ label: "Moderate Snow", icon: "snow" });
    expect(describeWeatherCode(80, true)).toEqual({ label: "Light Rain Showers", icon: "rain" });
    expect(describeWeatherCode(86, true)).toEqual({ label: "Heavy Snow Showers", icon: "snow" });
    expect(describeWeatherCode(95, true)).toEqual({ label: "Thunderstorm", icon: "thunderstorm" });
    expect(describeWeatherCode(99, false)).toEqual({ label: "Thunderstorm with Heavy Hail", icon: "thunderstorm" });
  });

  it("falls back to unknown for null or unrecognized codes", () => {
    expect(describeWeatherCode(null, true)).toEqual({ label: "Unknown", icon: "unknown" });
    expect(describeWeatherCode(999, true)).toEqual({ label: "Unknown", icon: "unknown" });
  });
});

describe("weather formatters", () => {
  it("formats temperatures rounded to whole degrees without negative zero", () => {
    expect(formatTemperature(42.4)).toBe("42°F");
    expect(formatTemperature(42.5)).toBe("43°F");
    expect(formatTemperature(-0.2)).toBe("0°F");
    expect(formatTemperature(-5.6)).toBe("-6°F");
  });

  it("formats 16-point compass directions and wraps angles", () => {
    expect(formatCompassDirection(0)).toBe("N");
    expect(formatCompassDirection(360)).toBe("N");
    expect(formatCompassDirection(90)).toBe("E");
    expect(formatCompassDirection(180)).toBe("S");
    expect(formatCompassDirection(225)).toBe("SW");
    expect(formatCompassDirection(315)).toBe("NW");
    expect(formatCompassDirection(-45)).toBe("NW");
  });

  it("formats wind with direction and omits direction when calm (0 mph)", () => {
    expect(formatWind(9.6, 315)).toBe("10 mph NW");
    expect(formatWind(5.2, null)).toBe("5 mph");
    expect(formatWind(0, 180)).toBe("0 mph");
    expect(formatWind(0.3, 90)).toBe("0 mph");
    expect(formatWindSpeed(18.7)).toBe("19 mph");
  });

  it("formats barometric pressure in inHg and hPa", () => {
    expect(formatPressure(1013.25)).toBe("29.92 inHg (1013 hPa)");
  });

  it("formats visibility in miles", () => {
    expect(formatVisibility(10)).toBe("10 mi");
    expect(formatVisibility(2.5)).toBe("2.5 mi");
    expect(formatVisibility(0.76)).toBe("0.8 mi");
  });

  it("formats UV index with risk category", () => {
    expect(formatUvIndex(0)).toBe("0 (Low)");
    expect(formatUvIndex(2.4)).toBe("2.4 (Low)");
    expect(formatUvIndex(3.2)).toBe("3.2 (Moderate)");
    expect(formatUvIndex(6.5)).toBe("6.5 (High)");
    expect(formatUvIndex(9.1)).toBe("9.1 (Very High)");
    expect(formatUvIndex(11.3)).toBe("11.3 (Extreme)");
  });

  it("formats UTC observedAt into America/Chicago clock hour", () => {
    // 19:00Z in July (CDT, UTC-5) -> 2:00 PM
    expect(formatWeatherHour("2026-07-04T19:00:00Z")?.replace(/\s/g, " ")).toBe("2:00 PM");
    expect(formatWeatherHour("not-a-date")).toBeNull();
  });

  it("formats daily temperature ranges, handling partial or missing values", () => {
    expect(formatTemperatureRange(54.4, 38.6)).toBe("54° / 39°F");
    expect(formatTemperatureRange(-0.2, -5.6)).toBe("0° / -6°F");
    expect(formatTemperatureRange(54.4, null)).toBe("High 54°F");
    expect(formatTemperatureRange(null, 38.6)).toBe("Low 39°F");
    expect(formatTemperatureRange(null, null)).toBeNull();
  });

  it("formats precipitation in inches", () => {
    expect(formatPrecipitation(0)).toBe("0 in");
    expect(formatPrecipitation(0.004)).toBe("< 0.01 in");
    expect(formatPrecipitation(0.2)).toBe("0.2 in");
    expect(formatPrecipitation(0.426)).toBe("0.43 in");
    expect(formatPrecipitation(1)).toBe("1 in");
  });

  it("formats daylight duration in hours and minutes", () => {
    expect(formatDuration(33240)).toBe("9h 14m");
    expect(formatDuration(3600)).toBe("1h");
    expect(formatDuration(1800)).toBe("30m");
  });

  it("formats Open-Meteo local clock timestamps without timezone shifting", () => {
    expect(formatLocalClockTime("2026-12-24T07:14")).toBe("7:14 AM");
    expect(formatLocalClockTime("2026-12-24T16:28")).toBe("4:28 PM");
    expect(formatLocalClockTime("2026-12-24T00:05")).toBe("12:05 AM");
    expect(formatLocalClockTime("2026-12-24T12:00")).toBe("12:00 PM");
    expect(formatLocalClockTime("invalid")).toBeNull();
  });
});
