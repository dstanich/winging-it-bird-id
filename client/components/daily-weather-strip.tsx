"use client";

import { useId, useState } from "react";
import {
  describeWeatherCode,
  formatDuration,
  formatLocalClockTime,
  formatPrecipitation,
  formatTemperatureRange,
  formatUvIndex,
  formatWind,
  formatWindSpeed,
  type DailyWeather,
} from "@/lib/weather";
import { WeatherIcon } from "./weather-icon";

interface WeatherMetricTile {
  label: string;
  valueParts: string[];
  separator?: string;
  detail?: string;
}

function getMetricGridClass(count: number): string {
  if (count === 1) return "grid-cols-1";
  if (count === 2) return "grid-cols-1 sm:grid-cols-2";
  if (count === 3) {
    return "grid-cols-2 sm:grid-cols-3 [&>:last-child]:col-span-2 sm:[&>:last-child]:col-span-1";
  }
  return "grid-cols-2 lg:grid-cols-4";
}

function buildMetricTiles(weather: DailyWeather): WeatherMetricTile[] {
  const tiles: WeatherMetricTile[] = [];

  const hasRain = weather.precipitationSumIn != null && weather.precipitationSumIn > 0;
  const hasSnow = weather.snowfallSumIn != null && weather.snowfallSumIn > 0;
  if (hasRain || hasSnow) {
    const parts: string[] = [];
    if (hasRain) parts.push(formatPrecipitation(weather.precipitationSumIn!));
    if (hasSnow) parts.push(`${formatPrecipitation(weather.snowfallSumIn!)} snow`);

    const roundedHours =
      weather.precipitationHours != null && weather.precipitationHours > 0
        ? Math.round(weather.precipitationHours)
        : 0;
    const hoursDetail =
      roundedHours > 0
        ? `${roundedHours} ${roundedHours === 1 ? "hr" : "hrs"} total`
        : undefined;

    tiles.push({
      label: "Precipitation",
      valueParts: parts,
      separator: " · ",
      detail: hoursDetail,
    });
  }

  if (weather.windSpeedMaxMph != null) {
    const gustsDetail =
      weather.windGustsMaxMph != null && weather.windGustsMaxMph > 0
        ? `Gusts ${formatWindSpeed(weather.windGustsMaxMph)}`
        : undefined;
    tiles.push({
      label: "Wind",
      valueParts: [`Max ${formatWind(weather.windSpeedMaxMph, weather.windDirectionDominantDeg)}`],
      detail: gustsDetail,
    });
  }

  const sunrise = weather.sunrise ? formatLocalClockTime(weather.sunrise) : null;
  const sunset = weather.sunset ? formatLocalClockTime(weather.sunset) : null;
  if (sunrise && sunset) {
    tiles.push({
      label: "Daylight",
      valueParts: [sunrise, sunset],
      separator: " – ",
      detail:
        weather.daylightDurationS != null ? formatDuration(weather.daylightDurationS) : undefined,
    });
  } else if (sunrise) {
    tiles.push({ label: "Daylight", valueParts: [`Rise ${sunrise}`] });
  } else if (sunset) {
    tiles.push({ label: "Daylight", valueParts: [`Set ${sunset}`] });
  }

  if (weather.uvIndexMax != null) {
    const formatted = formatUvIndex(weather.uvIndexMax);
    const match = /^(\S+)\s+\((.+)\)$/.exec(formatted);
    tiles.push({
      label: "UV Index Max",
      valueParts: [match ? match[1] : formatted],
      detail: match ? match[2] : undefined,
    });
  }

  return tiles;
}

/**
 * Two-tier daily weather summary card shown beneath the date heading on each
 * date detail page: a hero row (icon, high/low, condition, feels-like) above
 * a responsive grid of subtle rounded metric tiles matching WeatherModal.
 * Always expanded on desktop (lg+); animated collapsible section on tablet
 * and mobile showing the hero row when collapsed.
 */
export function DailyWeatherStrip({ weather }: { weather: DailyWeather }) {
  const [expanded, setExpanded] = useState(false);
  const detailsId = useId();

  const { label, icon } = describeWeatherCode(weather.weatherCode, true);
  const tempRange = formatTemperatureRange(weather.temperatureMaxF, weather.temperatureMinF);
  const feelsLikeRange = formatTemperatureRange(
    weather.apparentTemperatureMaxF,
    weather.apparentTemperatureMinF
  );
  const tiles = buildMetricTiles(weather);
  const hasTiles = tiles.length > 0;

  return (
    <section
      aria-label="Daily weather summary"
      className="mb-6 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 shadow-sm"
    >
      <div className="grid grid-cols-[1fr_auto] items-center gap-x-4">
        <div className="flex items-center gap-3 min-w-0">
          <WeatherIcon kind={icon} className="h-9 w-9 sm:h-10 sm:w-10 shrink-0" />
          <div className="min-w-0">
            <div className="flex flex-wrap items-baseline gap-x-2">
              {tempRange && (
                <span className="text-lg sm:text-xl font-bold tracking-tight text-zinc-900 dark:text-zinc-100">
                  {tempRange}
                </span>
              )}
              <span className="text-sm sm:text-[15px] font-medium text-zinc-700 dark:text-zinc-300">
                {label}
              </span>
            </div>
            {feelsLikeRange && (
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Feels like {feelsLikeRange}
              </p>
            )}
          </div>
        </div>

        <button
          type="button"
          aria-expanded={expanded}
          aria-controls={detailsId}
          aria-label={expanded ? "Hide weather details" : "Show weather details"}
          onClick={() => setExpanded((prev) => !prev)}
          className="lg:hidden shrink-0 rounded-md p-1.5 text-zinc-500 hover:text-zinc-800 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:text-zinc-200 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
        >
          <svg
            viewBox="0 0 20 20"
            fill="none"
            aria-hidden="true"
            className={`h-5 w-5 transition-transform duration-200 ease-out motion-reduce:transition-none ${expanded ? "rotate-180" : ""}`}
          >
            <path
              d="M5 7.5 10 12.5 15 7.5"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>

        {hasTiles && (
          <div
            id={detailsId}
            data-weather-details
            className={`col-span-full grid transition-[grid-template-rows,opacity,visibility] duration-200 ease-out motion-reduce:transition-none lg:grid-rows-[1fr] lg:opacity-100 lg:visible lg:transition-none ${
              expanded
                ? "grid-rows-[1fr] opacity-100 visible"
                : "grid-rows-[0fr] opacity-0 invisible"
            }`}
          >
            <div className="overflow-hidden">
              <div className="mt-3 border-t border-zinc-200 pt-3 dark:border-zinc-800 lg:mt-0 lg:border-t-0 lg:pt-3.5">
                <dl className={`grid gap-2.5 ${getMetricGridClass(tiles.length)}`}>
                  {tiles.map(({ label: tileLabel, valueParts, separator, detail }) => (
                    <div
                      key={tileLabel}
                      className="rounded-lg bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-100 dark:border-zinc-800 px-3 py-2.5"
                    >
                      <dt className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
                        {tileLabel}
                      </dt>
                      <dd className="mt-0.5 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                        {valueParts.length === 1 ? (
                          <span>{valueParts[0]}</span>
                        ) : (
                          <span>
                            {valueParts.map((part, idx) => (
                              <span key={part}>
                                {idx > 0 && separator}
                                <span className="whitespace-nowrap">{part}</span>
                              </span>
                            ))}
                          </span>
                        )}
                        {detail && (
                          <span className="mt-0.5 block text-xs font-normal text-zinc-500 dark:text-zinc-400">
                            {detail}
                          </span>
                        )}
                      </dd>
                    </div>
                  ))}
                </dl>
              </div>
            </div>
          </div>
        )}

        <div
          id={!hasTiles ? detailsId : undefined}
          data-weather-details={!hasTiles ? "" : undefined}
          data-weather-attribution
          className={`col-span-full grid transition-[grid-template-rows,opacity,visibility] duration-200 ease-out motion-reduce:transition-none lg:col-span-1 lg:col-start-2 lg:row-start-1 lg:self-center lg:justify-self-end lg:block lg:opacity-100 lg:visible lg:transition-none ${
            expanded
              ? "grid-rows-[1fr] opacity-100 visible"
              : "grid-rows-[0fr] opacity-0 invisible"
          }`}
        >
          <div className="overflow-hidden lg:overflow-visible">
            <p className="mt-3 text-right text-[11px] text-zinc-400 dark:text-zinc-500 lg:mt-0 lg:whitespace-nowrap">
              Weather data by{" "}
              <a
                href="https://open-meteo.com/"
                target="_blank"
                rel="noopener noreferrer"
                className="text-blue-600 dark:text-blue-400 hover:underline"
              >
                Open-Meteo.com
              </a>
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
