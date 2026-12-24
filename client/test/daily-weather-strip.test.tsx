// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { DailyWeatherStrip } from "@/components/daily-weather-strip";
import type { DailyWeather } from "@/lib/weather";

afterEach(cleanup);

function makeDailyWeather(overrides: Partial<DailyWeather> = {}): DailyWeather {
  return {
    date: "2026-12-24",
    weatherCode: 2,
    temperatureMaxF: 54.6,
    temperatureMinF: 38.2,
    apparentTemperatureMaxF: 51.4,
    apparentTemperatureMinF: 33.8,
    precipitationSumIn: 0,
    precipitationHours: 0,
    snowfallSumIn: 0,
    windSpeedMaxMph: 12.1,
    windGustsMaxMph: 19.8,
    windDirectionDominantDeg: 310,
    sunrise: "2026-12-24T07:14",
    sunset: "2026-12-24T16:28",
    daylightDurationS: 33240,
    uvIndexMax: 3.1,
    ...overrides,
  };
}

describe("DailyWeatherStrip", () => {
  it("renders high/low, feels-like, wind, sunrise/sunset, UV max, and Open-Meteo attribution without a details link or dry precip row", () => {
    render(<DailyWeatherStrip weather={makeDailyWeather()} />);

    expect(screen.getByText("55° / 38°F")).toBeInTheDocument();
    expect(screen.getByText("Partly Cloudy")).toBeInTheDocument();
    expect(screen.getByText("Feels like 51° / 34°F")).toBeInTheDocument();
    expect(screen.queryByText("Precip")).not.toBeInTheDocument();
    expect(screen.getByText("Max 12 mph NW (gusts 20 mph)")).toBeInTheDocument();
    expect(screen.getByText("7:14 AM – 4:28 PM (9h 14m)")).toBeInTheDocument();
    expect(screen.getByText("3.1 (Moderate)")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open-Meteo.com" })).toHaveAttribute(
      "href",
      "https://open-meteo.com/"
    );
    expect(screen.queryByText(/more details/i)).not.toBeInTheDocument();
  });

  it("renders precipitation hours and snowfall when present", () => {
    render(
      <DailyWeatherStrip
        weather={makeDailyWeather({
          weatherCode: 73,
          precipitationSumIn: 0.28,
          precipitationHours: 6,
          snowfallSumIn: 2.6,
          uvIndexMax: null,
        })}
      />
    );

    expect(screen.getByText("Moderate Snow")).toBeInTheDocument();
    expect(screen.getByText("Precip")).toBeInTheDocument();
    expect(screen.getByText("0.28 in (6 hrs) · 2.6 in snow")).toBeInTheDocument();
    expect(screen.queryByText("UV max")).not.toBeInTheDocument();
  });
});
