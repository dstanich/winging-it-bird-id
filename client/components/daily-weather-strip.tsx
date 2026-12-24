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

/**
 * Compact horizontal weather summary bar shown beneath the date heading on
 * each date detail page. Always expanded on desktop (lg+); animated
 * collapsible section on tablet and mobile, showing temperature, condition,
 * and feels-like when collapsed.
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

  const hasRain = weather.precipitationSumIn != null && weather.precipitationSumIn > 0;
  const hasSnow = weather.snowfallSumIn != null && weather.snowfallSumIn > 0;

  let precipValue: string | null = null;
  if (hasRain || hasSnow) {
    const parts: string[] = [];
    if (hasRain) {
      const hoursLabel =
        weather.precipitationHours != null && weather.precipitationHours > 0
          ? ` (${Math.round(weather.precipitationHours)} ${Math.round(weather.precipitationHours) === 1 ? "hr" : "hrs"})`
          : "";
      parts.push(`${formatPrecipitation(weather.precipitationSumIn!)}${hoursLabel}`);
    }
    if (hasSnow) {
      parts.push(`${formatPrecipitation(weather.snowfallSumIn!)} snow`);
    }
    precipValue = parts.join(" · ");
  }

  let windValue: string | null = null;
  if (weather.windSpeedMaxMph != null) {
    const base = `Max ${formatWind(weather.windSpeedMaxMph, weather.windDirectionDominantDeg)}`;
    windValue =
      weather.windGustsMaxMph != null && weather.windGustsMaxMph > 0
        ? `${base} (gusts ${formatWindSpeed(weather.windGustsMaxMph)})`
        : base;
  }

  const sunrise = weather.sunrise ? formatLocalClockTime(weather.sunrise) : null;
  const sunset = weather.sunset ? formatLocalClockTime(weather.sunset) : null;
  let sunValue: string | null = null;
  if (sunrise && sunset) {
    const daylight =
      weather.daylightDurationS != null ? ` (${formatDuration(weather.daylightDurationS)})` : "";
    sunValue = `${sunrise} – ${sunset}${daylight}`;
  } else if (sunrise) {
    sunValue = `Rise ${sunrise}`;
  } else if (sunset) {
    sunValue = `Set ${sunset}`;
  }

  const details: { label: string; value: string }[] = [];
  if (precipValue) details.push({ label: "Precip", value: precipValue });
  if (windValue) details.push({ label: "Wind", value: windValue });
  if (sunValue) details.push({ label: "Sun", value: sunValue });
  if (weather.uvIndexMax != null) {
    details.push({ label: "UV max", value: formatUvIndex(weather.uvIndexMax) });
  }

  return (
    <section
      aria-label="Daily weather summary"
      className="mb-6 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-4 py-3 shadow-sm"
    >
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <WeatherIcon kind={icon} className="h-9 w-9 shrink-0" />
            <div>
              <div className="flex flex-wrap items-baseline gap-x-2">
                {tempRange && (
                  <span className="text-lg font-bold tracking-tight text-zinc-900 dark:text-zinc-100">
                    {tempRange}
                  </span>
                )}
                <span className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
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
        </div>

        <div
          id={detailsId}
          data-weather-details
          className={`grid transition-[grid-template-rows,opacity,visibility] duration-200 ease-out motion-reduce:transition-none lg:grid-rows-[1fr] lg:opacity-100 lg:visible lg:transition-none ${
            expanded
              ? "grid-rows-[1fr] opacity-100 visible"
              : "grid-rows-[0fr] opacity-0 invisible"
          }`}
        >
          <div className="overflow-hidden">
            <div className="flex flex-col gap-2 pt-3 border-t border-zinc-200 dark:border-zinc-800 mt-3 lg:mt-0 lg:pt-0 lg:border-t-0 lg:items-end">
              {details.length > 0 && (
                <dl className="flex flex-wrap gap-x-5 gap-y-1.5 text-sm">
                  {details.map(({ label: detailLabel, value }) => (
                    <div key={detailLabel} className="flex items-baseline gap-1.5">
                      <dt className="text-xs font-medium uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
                        {detailLabel}
                      </dt>
                      <dd className="text-zinc-900 dark:text-zinc-100">{value}</dd>
                    </div>
                  ))}
                </dl>
              )}
              <p className="text-[11px] text-zinc-400 dark:text-zinc-500">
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
      </div>
    </section>
  );
}
