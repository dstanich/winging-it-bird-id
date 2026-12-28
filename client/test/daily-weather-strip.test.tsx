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
  it("renders main weather info, 3-column tiles without precip, and starts collapsed below lg", () => {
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

    const attribution = container.querySelector("[data-weather-attribution]")!;
    expect(attribution).toHaveClass("grid-rows-[0fr]", "opacity-0", "invisible");
    expect(attribution).toHaveClass("lg:col-start-2", "lg:row-start-1", "lg:opacity-100", "lg:visible");

    const grid = container.querySelector("dl")!;
    expect(grid).toHaveClass("sm:grid-cols-3");

    expect(screen.queryByText("Precipitation")).not.toBeInTheDocument();
    expect(screen.getByText("Wind")).toBeInTheDocument();
    expect(screen.getByText("Max 12 mph NW")).toBeInTheDocument();
    expect(screen.getByText("Gusts 20 mph")).toBeInTheDocument();
    expect(screen.getByText("Daylight")).toBeInTheDocument();
    expect(screen.getByText("7:14 AM")).toHaveClass("whitespace-nowrap");
    expect(screen.getByText("4:28 PM")).toHaveClass("whitespace-nowrap");
    expect(screen.getByText("Daylight").nextElementSibling?.firstElementChild).toHaveTextContent(
      "7:14 AM – 4:28 PM"
    );
    expect(screen.getByText("9h 14m")).toBeInTheDocument();
    expect(screen.getByText("UV Index Max")).toBeInTheDocument();
    expect(screen.getByText("3.1")).toBeInTheDocument();
    expect(screen.getByText("Moderate")).toBeInTheDocument();

    const links = screen.getAllByRole("link", { name: "Open-Meteo.com" });
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveAttribute("href", "https://open-meteo.com/");
    expect(screen.queryByText(/more details/i)).not.toBeInTheDocument();
  });

  it("toggles expanded and collapsed state for tiles and attribution when clicking the chevron button", async () => {
    const user = userEvent.setup();
    const { container } = render(<DailyWeatherStrip weather={makeDailyWeather()} />);

    const showButton = screen.getByRole("button", { name: "Show weather details" });
    const detailsRegion = container.querySelector("[data-weather-details]")!;
    const attribution = container.querySelector("[data-weather-attribution]")!;
    const chevronSvg = showButton.querySelector("svg")!;

    expect(chevronSvg).not.toHaveClass("rotate-180");

    await user.click(showButton);
    const hideButton = screen.getByRole("button", { name: "Hide weather details" });
    expect(hideButton).toHaveAttribute("aria-expanded", "true");
    expect(detailsRegion).toHaveClass("grid-rows-[1fr]", "opacity-100", "visible");
    expect(attribution).toHaveClass("grid-rows-[1fr]", "opacity-100", "visible");
    expect(chevronSvg).toHaveClass("rotate-180");

    await user.click(hideButton);
    expect(screen.getByRole("button", { name: "Show weather details" })).toHaveAttribute(
      "aria-expanded",
      "false"
    );
    expect(detailsRegion).toHaveClass("grid-rows-[0fr]", "opacity-0", "invisible");
    expect(attribution).toHaveClass("grid-rows-[0fr]", "opacity-0", "invisible");
    expect(chevronSvg).not.toHaveClass("rotate-180");
  });

  it("uses 4 columns when precipitation, wind, daylight, and UV are all present", () => {
    const { container } = render(
      <DailyWeatherStrip
        weather={makeDailyWeather({
          weatherCode: 73,
          precipitationSumIn: 0.28,
          precipitationHours: 6,
          snowfallSumIn: 2.6,
        })}
      />
    );

    const grid = container.querySelector("dl")!;
    expect(grid).toHaveClass("grid-cols-2", "lg:grid-cols-4");
    expect(screen.getByText("Moderate Snow")).toBeInTheDocument();
    expect(screen.getByText("Precipitation")).toBeInTheDocument();
    expect(
      screen.getByText("Precipitation").nextElementSibling?.firstElementChild
    ).toHaveTextContent("0.28 in · 2.6 in snow");
    expect(screen.getByText("0.28 in")).toHaveClass("whitespace-nowrap");
    expect(screen.getByText("2.6 in snow")).toHaveClass("whitespace-nowrap");
    expect(screen.getByText("4:28 PM")).toHaveClass("whitespace-nowrap");
    expect(screen.getByText("6 hrs total")).toBeInTheDocument();
  });

  it("uses singular hr label and omits absent optional tiles", () => {
    render(
      <DailyWeatherStrip
        weather={makeDailyWeather({
          weatherCode: 61,
          precipitationSumIn: 0.12,
          precipitationHours: 1,
          snowfallSumIn: 0,
          uvIndexMax: null,
        })}
      />
    );

    expect(screen.getByText("0.12 in")).toBeInTheDocument();
    expect(screen.getByText("1 hr total")).toBeInTheDocument();
    expect(screen.queryByText("UV Index Max")).not.toBeInTheDocument();
  });

  it("links aria-controls to the attribution region when there are no metric tiles", () => {
    const { container } = render(
      <DailyWeatherStrip
        weather={makeDailyWeather({
          precipitationSumIn: 0,
          snowfallSumIn: 0,
          windSpeedMaxMph: null,
          windGustsMaxMph: null,
          sunrise: null,
          sunset: null,
          uvIndexMax: null,
        })}
      />
    );

    const toggle = screen.getByRole("button", { name: "Show weather details" });
    const attribution = container.querySelector("[data-weather-attribution]")!;
    expect(container.querySelector("dl")).toBeNull();
    expect(toggle).toHaveAttribute("aria-controls", attribution.id);
  });
});
