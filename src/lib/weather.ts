import type { Point } from "@/commerce/places";

/** Current weather in a few words, for example "raining, 24°C". Null if the service is slow or down: it is only a nicety. */
export async function weatherAt({ lat, lng }: Point): Promise<string | null> {
  try {
    const response = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&current=temperature_2m,precipitation`, {
      signal: AbortSignal.timeout(1500),
      next: { revalidate: 1800 }, // one request per area every half hour
    });
    if (!response.ok) return null;
    const { current } = (await response.json()) as { current: { temperature_2m: number; precipitation: number } };
    const degrees = Math.round(current.temperature_2m);
    const sky = current.precipitation > 0 ? "raining" : degrees >= 32 ? "hot" : degrees <= 18 ? "cold" : "dry";
    return `${sky}, ${degrees}°C`;
  } catch {
    return null;
  }
}
