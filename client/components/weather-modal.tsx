"use client";

import { useEffect, useId, useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";
import {
  describeWeatherCode,
  formatPressure,
  formatTemperature,
  formatUvIndex,
  formatVisibility,
  formatWeatherHour,
  formatWind,
  formatWindSpeed,
  type Weather,
} from "@/lib/weather";
import { WeatherIcon } from "./weather-icon";

const ENTER_EASING = "cubic-bezier(0.22, 1, 0.36, 1)";
const EXIT_EASING = "cubic-bezier(0.4, 0, 1, 1)";
const BACKDROP_ENTER_MS = 180;
const CONTENT_ENTER_MS = 200;
const EXIT_MS = 150;

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches === true;
}

/**
 * Portaled modal displaying detailed hourly weather metrics for an observation.
 * Closes via backdrop click, the × button, or Escape, and restores focus on close.
 */
export function WeatherModal({
  weather,
  timeLabel,
  onClose,
}: {
  weather: Weather | null;
  timeLabel: string;
  onClose: () => void;
}) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const closingGhostRef = useRef<HTMLElement | null>(null);

  const isOpen = weather !== null;

  useEffect(() => {
    if (!isOpen) return;
    previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeButtonRef.current?.focus();

    return () => {
      const prev = previousFocusRef.current;
      previousFocusRef.current = null;
      if (prev && prev.isConnected) {
        prev.focus();
      }
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [isOpen, onClose]);

  useLayoutEffect(() => {
    if (!weather) return;

    if (closingGhostRef.current) {
      closingGhostRef.current.remove();
      closingGhostRef.current = null;
    }

    const dialogEl = dialogRef.current;
    const panelEl = panelRef.current;
    if (!dialogEl || prefersReducedMotion()) return;

    if (typeof dialogEl.animate === "function") {
      dialogEl.animate([{ opacity: 0 }, { opacity: 1 }], {
        duration: BACKDROP_ENTER_MS,
        easing: "ease-out",
      });
    }
    if (panelEl && typeof panelEl.animate === "function") {
      panelEl.animate(
        [
          { opacity: 0, transform: "scale(0.92)" },
          { opacity: 1, transform: "scale(1)" },
        ],
        {
          duration: CONTENT_ENTER_MS,
          easing: ENTER_EASING,
        }
      );
    }

    return () => {
      if (prefersReducedMotion() || typeof dialogEl.animate !== "function") {
        return;
      }
      const ghost = dialogEl.cloneNode(true) as HTMLElement;
      ghost.removeAttribute("role");
      ghost.removeAttribute("aria-modal");
      ghost.removeAttribute("aria-labelledby");
      ghost.setAttribute("aria-hidden", "true");
      ghost.dataset.weatherModalClosing = "true";
      ghost.classList.remove("animate-lightbox-backdrop-in");
      ghost.style.pointerEvents = "none";

      const ghostPanel = ghost.querySelector("[data-weather-panel]");
      ghostPanel?.classList.remove("animate-lightbox-content-in");

      document.body.appendChild(ghost);
      closingGhostRef.current = ghost;

      const backdropAnim = ghost.animate([{ opacity: 1 }, { opacity: 0 }], {
        duration: EXIT_MS,
        easing: EXIT_EASING,
        fill: "forwards",
      });
      if (ghostPanel && typeof ghostPanel.animate === "function") {
        ghostPanel.animate(
          [
            { opacity: 1, transform: "scale(1)" },
            { opacity: 0, transform: "scale(0.92)" },
          ],
          {
            duration: EXIT_MS,
            easing: EXIT_EASING,
            fill: "forwards",
          }
        );
      }

      const removeGhost = () => {
        ghost.remove();
        if (closingGhostRef.current === ghost) {
          closingGhostRef.current = null;
        }
      };
      backdropAnim.onfinish = removeGhost;
      backdropAnim.oncancel = removeGhost;
    };
  }, [weather]);

  if (!weather) return null;

  const { label, icon } = describeWeatherCode(weather.weatherCode, weather.isDay);
  const weatherHour = formatWeatherHour(weather.observedAt);
  const subtitle = weatherHour
    ? (timeLabel ? `${timeLabel} · Weather for ${weatherHour} hour` : `Weather for ${weatherHour} hour`)
    : timeLabel;

  const metrics: { label: string; value: string }[] = [];
  if (weather.relativeHumidity != null) {
    metrics.push({ label: "Humidity", value: `${Math.round(weather.relativeHumidity)}%` });
  }
  if (weather.dewPointF != null) {
    metrics.push({ label: "Dew Point", value: formatTemperature(weather.dewPointF) });
  }
  if (weather.windSpeedMph != null) {
    metrics.push({ label: "Wind", value: formatWind(weather.windSpeedMph, weather.windDirectionDeg) });
  }
  if (weather.windGustsMph != null) {
    metrics.push({ label: "Wind Gusts", value: formatWindSpeed(weather.windGustsMph) });
  }
  if (weather.cloudCover != null) {
    metrics.push({ label: "Cloud Cover", value: `${Math.round(weather.cloudCover)}%` });
  }
  if (weather.pressureMslHpa != null) {
    metrics.push({ label: "Barometric Pressure", value: formatPressure(weather.pressureMslHpa) });
  }
  if (weather.visibilityMi != null) {
    metrics.push({ label: "Visibility", value: formatVisibility(weather.visibilityMi) });
  }
  if (weather.uvIndex != null) {
    metrics.push({ label: "UV Index", value: formatUvIndex(weather.uvIndex) });
  }

  return createPortal(
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 animate-lightbox-backdrop-in"
      onClick={onClose}
    >
      <div
        ref={panelRef}
        data-weather-panel
        className="relative w-full max-w-md max-h-[90vh] overflow-y-auto rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 shadow-xl text-zinc-900 dark:text-zinc-100 animate-lightbox-content-in"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          ref={closeButtonRef}
          type="button"
          aria-label="Close weather details"
          onClick={onClose}
          className="absolute top-3.5 right-3.5 rounded-md px-2 py-0.5 text-2xl leading-none text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
        >
          &times;
        </button>

        {/* Header */}
        <div className="flex items-center gap-4 pr-8">
          <WeatherIcon kind={icon} className="h-12 w-12 shrink-0" />
          <div>
            <div className="flex items-baseline gap-2.5">
              {weather.temperatureF != null && (
                <span className="text-3xl font-bold tracking-tight">
                  {formatTemperature(weather.temperatureF)}
                </span>
              )}
              <h2 id={titleId} className="text-base font-semibold text-zinc-800 dark:text-zinc-200">
                {label}
              </h2>
            </div>
            {weather.apparentTemperatureF != null && (
              <p className="text-sm text-zinc-500 dark:text-zinc-400">
                Feels like {formatTemperature(weather.apparentTemperatureF)}
              </p>
            )}
            {subtitle && (
              <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                {subtitle}
              </p>
            )}
          </div>
        </div>

        {/* Metrics Grid */}
        {metrics.length > 0 && (
          <dl className="mt-4 grid grid-cols-2 gap-3 border-t border-zinc-200 dark:border-zinc-800 pt-4">
            {metrics.map(({ label: metricLabel, value }) => (
              <div
                key={metricLabel}
                className="rounded-lg bg-zinc-50 dark:bg-zinc-800/60 px-3 py-2"
              >
                <dt className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                  {metricLabel}
                </dt>
                <dd className="mt-0.5 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  {value}
                </dd>
              </div>
            ))}
          </dl>
        )}

        {/* Open-Meteo CC BY 4.0 Attribution */}
        <p className="mt-4 border-t border-zinc-200 dark:border-zinc-800 pt-3 text-right text-xs text-zinc-400 dark:text-zinc-500">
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
    </div>,
    document.body
  );
}
