// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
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
  it("renders main weather info and starts collapsed below lg with desktop always expanded classes", () => {
    const { container } = render(<DailyWeatherStrip weather={makeDailyWeather()} />);

    expect(screen.getByText("55° / 38°F")).toBeInTheDocument();
    expect(screen.getByText("Partly Cloudy")).toBeInTheDocument();
    expect(screen.getByText("Feels like 51° / 34°F")).toBeInTheDocument();

    const toggle = screen.getByRole("button", { name: "Show weather details" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(toggle).toHaveClass("lg:hidden");

    const detailsRegion = container.querySelector("[data-weather-details]")!;
    expect(toggle).toHaveAttribute("aria-controls", detailsRegion.id);
    expect(detailsRegion).toHaveClass("grid-rows-[0fr]", "opacity-0", "invisible");
    expect(detailsRegion).toHaveClass("lg:grid-rows-[1fr]", "lg:opacity-100", "lg:visible");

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

  it("toggles expanded and collapsed state when clicking the chevron button", async () => {
    const user = userEvent.setup();
    const { container } = render(<DailyWeatherStrip weather={makeDailyWeather()} />);

    const showButton = screen.getByRole("button", { name: "Show weather details" });
    const detailsRegion = container.querySelector("[data-weather-details]")!;
    const chevronSvg = showButton.querySelector("svg")!;

    expect(chevronSvg).not.toHaveClass("rotate-180");

    await user.click(showButton);
    const hideButton = screen.getByRole("button", { name: "Hide weather details" });
    expect(hideButton).toHaveAttribute("aria-expanded", "true");
    expect(detailsRegion).toHaveClass("grid-rows-[1fr]", "opacity-100", "visible");
    expect(chevronSvg).toHaveClass("rotate-180");

    await user.click(hideButton);
    expect(screen.getByRole("button", { name: "Show weather details" })).toHaveAttribute("aria-expanded", "false");
    expect(detailsRegion).toHaveClass("grid-rows-[0fr]", "opacity-0", "invisible");
    expect(chevronSvg).not.toHaveClass("rotate-180");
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
