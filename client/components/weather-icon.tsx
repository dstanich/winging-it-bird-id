import type { WeatherIconKind } from "@/lib/weather";

/**
 * Custom inline SVG weather icons styled for both light and dark modes.
 */
export function WeatherIcon({
  kind,
  className = "h-4 w-4",
}: {
  kind: WeatherIconKind;
  className?: string;
}) {
  switch (kind) {
    case "clear-day":
      return (
        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={className}>
          <circle cx="12" cy="12" r="4.5" className="fill-amber-400 stroke-amber-500 dark:fill-amber-300 dark:stroke-amber-400" strokeWidth="1.5" />
          <g className="stroke-amber-500 dark:stroke-amber-400" strokeWidth="1.8" strokeLinecap="round">
            <line x1="12" y1="2.5" x2="12" y2="5" />
            <line x1="12" y1="19" x2="12" y2="21.5" />
            <line x1="2.5" y1="12" x2="5" y2="12" />
            <line x1="19" y1="12" x2="21.5" y2="12" />
            <line x1="5.3" y1="5.3" x2="7.1" y2="7.1" />
            <line x1="16.9" y1="16.9" x2="18.7" y2="18.7" />
            <line x1="18.7" y1="5.3" x2="16.9" y2="7.1" />
            <line x1="7.1" y1="16.9" x2="5.3" y2="18.7" />
          </g>
        </svg>
      );

    case "clear-night":
      return (
        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={className}>
          <path
            d="M19.5 14.5A7.5 7.5 0 0 1 9.5 4.5a7.5 7.5 0 1 0 10 10Z"
            className="fill-indigo-400 stroke-indigo-500 dark:fill-indigo-300 dark:stroke-indigo-400"
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
        </svg>
      );

    case "partly-cloudy-day":
      return (
        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={className}>
          <circle cx="9.5" cy="9.5" r="3.5" className="fill-amber-400 stroke-amber-500 dark:fill-amber-300 dark:stroke-amber-400" strokeWidth="1.4" />
          <g className="stroke-amber-500 dark:stroke-amber-400" strokeWidth="1.5" strokeLinecap="round">
            <line x1="9.5" y1="3" x2="9.5" y2="4.5" />
            <line x1="3" y1="9.5" x2="4.5" y2="9.5" />
            <line x1="4.9" y1="4.9" x2="6" y2="6" />
            <line x1="14.1" y1="4.9" x2="13" y2="6" />
          </g>
          <path
            d="M8.5 19h9a3.5 3.5 0 0 0 .4-7A4.5 4.5 0 0 0 9.4 11a3 3 0 0 0-.9 8Z"
            className="fill-zinc-200 stroke-zinc-500 dark:fill-zinc-600 dark:stroke-zinc-300"
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
        </svg>
      );

    case "partly-cloudy-night":
      return (
        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={className}>
          <path
            d="M14.2 10.6A4.5 4.5 0 0 1 8.4 4.8a4.5 4.5 0 1 0 5.8 5.8Z"
            className="fill-indigo-400 stroke-indigo-500 dark:fill-indigo-300 dark:stroke-indigo-400"
            strokeWidth="1.4"
            strokeLinejoin="round"
          />
          <path
            d="M8.5 19h9a3.5 3.5 0 0 0 .4-7A4.5 4.5 0 0 0 9.4 11a3 3 0 0 0-.9 8Z"
            className="fill-zinc-200 stroke-zinc-500 dark:fill-zinc-600 dark:stroke-zinc-300"
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
        </svg>
      );

    case "cloudy":
      return (
        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={className}>
          <path
            d="M6.5 18h11a4 4 0 0 0 .6-7.95A5.5 5.5 0 0 0 7.4 9.2 4 4 0 0 0 6.5 18Z"
            className="fill-zinc-300 stroke-zinc-500 dark:fill-zinc-600 dark:stroke-zinc-300"
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
        </svg>
      );

    case "fog":
      return (
        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={className}>
          <path
            d="M6.5 13h11a3.2 3.2 0 0 0 .5-6.35A4.5 4.5 0 0 0 9.2 6a3.3 3.3 0 0 0-2.7 7Z"
            className="fill-zinc-300 stroke-zinc-500 dark:fill-zinc-600 dark:stroke-zinc-300"
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
          <g className="stroke-zinc-400 dark:stroke-zinc-400" strokeWidth="1.8" strokeLinecap="round">
            <line x1="4" y1="16.5" x2="20" y2="16.5" />
            <line x1="6.5" y1="20" x2="17.5" y2="20" />
          </g>
        </svg>
      );

    case "drizzle":
      return (
        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={className}>
          <path
            d="M6.5 14.5h11a3.5 3.5 0 0 0 .5-6.95A5 5 0 0 0 8.2 6.8a3.6 3.6 0 0 0-1.7 7.7Z"
            className="fill-zinc-300 stroke-zinc-500 dark:fill-zinc-600 dark:stroke-zinc-300"
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
          <g className="stroke-sky-500 dark:stroke-sky-400" strokeWidth="1.8" strokeLinecap="round">
            <line x1="8.5" y1="17.5" x2="8" y2="19.5" />
            <line x1="12.5" y1="17.5" x2="12" y2="19.5" />
            <line x1="16.5" y1="17.5" x2="16" y2="19.5" />
          </g>
        </svg>
      );

    case "rain":
      return (
        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={className}>
          <path
            d="M6.5 14h11a3.5 3.5 0 0 0 .5-6.95A5 5 0 0 0 8.2 6.3a3.6 3.6 0 0 0-1.7 7.7Z"
            className="fill-zinc-300 stroke-zinc-500 dark:fill-zinc-600 dark:stroke-zinc-300"
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
          <g className="stroke-blue-500 dark:stroke-blue-400" strokeWidth="1.8" strokeLinecap="round">
            <line x1="8.5" y1="16.8" x2="7.2" y2="20.5" />
            <line x1="12.5" y1="16.8" x2="11.2" y2="20.5" />
            <line x1="16.5" y1="16.8" x2="15.2" y2="20.5" />
          </g>
        </svg>
      );

    case "freezing-rain":
      return (
        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={className}>
          <path
            d="M6.5 14h11a3.5 3.5 0 0 0 .5-6.95A5 5 0 0 0 8.2 6.3a3.6 3.6 0 0 0-1.7 7.7Z"
            className="fill-zinc-300 stroke-zinc-500 dark:fill-zinc-600 dark:stroke-zinc-300"
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
          <g className="stroke-cyan-500 dark:stroke-cyan-300" strokeWidth="1.8" strokeLinecap="round">
            <line x1="8.5" y1="16.8" x2="7.5" y2="20" />
            <line x1="16" y1="16.8" x2="15" y2="20" />
          </g>
          <circle cx="12" cy="18.8" r="1.3" className="fill-cyan-500 dark:fill-cyan-300" />
        </svg>
      );

    case "snow":
      return (
        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={className}>
          <path
            d="M6.5 14h11a3.5 3.5 0 0 0 .5-6.95A5 5 0 0 0 8.2 6.3a3.6 3.6 0 0 0-1.7 7.7Z"
            className="fill-zinc-200 stroke-zinc-500 dark:fill-zinc-600 dark:stroke-zinc-300"
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
          <g className="fill-sky-400 dark:fill-sky-300">
            <circle cx="8" cy="17.5" r="1.2" />
            <circle cx="12" cy="19.5" r="1.2" />
            <circle cx="16" cy="17.5" r="1.2" />
          </g>
        </svg>
      );

    case "thunderstorm":
      return (
        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={className}>
          <path
            d="M6.5 14h11a3.5 3.5 0 0 0 .5-6.95A5 5 0 0 0 8.2 6.3a3.6 3.6 0 0 0-1.7 7.7Z"
            className="fill-zinc-400 stroke-zinc-600 dark:fill-zinc-600 dark:stroke-zinc-300"
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
          <path
            d="M13 13.5 9.8 18h2.6l-.8 3.5 3.6-4.8h-2.5l.3-3.2Z"
            className="fill-amber-400 stroke-amber-500 dark:fill-amber-300 dark:stroke-amber-400"
            strokeWidth="1"
            strokeLinejoin="round"
          />
        </svg>
      );

    default:
      return (
        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={className}>
          <circle cx="12" cy="12" r="8" className="stroke-zinc-400 dark:stroke-zinc-500" strokeWidth="1.6" />
          <path
            d="M9.8 9.5a2.3 2.3 0 0 1 4.4.8c0 1.4-2.2 1.8-2.2 3"
            className="stroke-zinc-500 dark:stroke-zinc-400"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
          <circle cx="12" cy="16.5" r="0.9" className="fill-zinc-500 dark:fill-zinc-400" />
        </svg>
      );
  }
}
