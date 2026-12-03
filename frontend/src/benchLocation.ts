import type { WeatherInfo } from './types';

export interface BenchLocation {
  label: string;
  latitude: number;
  longitude: number;
  automatic?: boolean;
}

const key = 'mirrage.local-weather.location';

export function readBenchLocation(): BenchLocation | null {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (
      typeof value?.label === 'string' &&
      Number.isFinite(value.latitude) &&
      Number.isFinite(value.longitude)
    ) {
      return value as BenchLocation;
    }
  } catch {
    // A fresh test or unavailable browser storage has no assumed location.
  }
  return null;
}

export function saveBenchLocation(location: BenchLocation) {
  try {
    localStorage.setItem(key, JSON.stringify(location));
  } catch {
    /* Session only */
  }
}

async function post<T>(path: string, body: unknown): Promise<T> {
  const result = await fetch(new URL(path, import.meta.env.VITE_API_BASE_URL), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!result.ok) throw new Error('Location service unavailable.');
  return result.json() as Promise<T>;
}

export function findBenchLocation(city: string) {
  return post<BenchLocation | null>('/api/local-weather/find', { city });
}

export function initiallyUnsetWeather(): WeatherInfo {
  return {
    status: 'unavailable',
    location: 'Location not set',
    temperature_c: null,
    condition: 'Say “Mirrage, change my location”',
    updated: null,
  };
}

export interface LocalNews {
  status: 'online' | 'unsupported' | 'needs_location' | 'unavailable';
  region: string | null;
  source: string | null;
  message: string;
  headlines: { title: string; url: string }[];
}

export function getLocalNews(location: BenchLocation | null) {
  return post<LocalNews>('/api/local-news', {
    location: location?.automatic ? null : (location?.label ?? null),
  });
}

export function askLocalAssistant(message: string) {
  return post<{ reply: string }>('/api/local-assistant', { message });
}

export function approximateBrowserLocation(): Promise<BenchLocation | null> {
  return new Promise((resolve) => {
    if (!navigator.geolocation) {
      resolve(null);
      return;
    }
    navigator.geolocation.getCurrentPosition(
      ({ coords }) =>
        resolve({
          label: 'Near you',
          automatic: true,
          latitude: Math.round(coords.latitude * 20) / 20,
          longitude: Math.round(coords.longitude * 20) / 20,
        }),
      () => resolve(null),
      { enableHighAccuracy: false, maximumAge: 300000, timeout: 8000 },
    );
  });
}

export function getBenchWeather(location: BenchLocation | null) {
  return location
    ? post<WeatherInfo>('/api/local-weather/current', location)
    : Promise.resolve(initiallyUnsetWeather());
}
