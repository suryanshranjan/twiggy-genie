export interface Point { lat: number; lng: number }

/** Delivery areas per city. The first is the default when a profile gives only a city. */
export const CITIES: Record<string, ({ area: string } & Point)[]> = {
  Bengaluru: [
    { area: "MG Road", lat: 12.9756, lng: 77.6066 },
    { area: "Indiranagar", lat: 12.9784, lng: 77.6408 },
    { area: "Koramangala", lat: 12.9352, lng: 77.6245 },
    { area: "Malleshwaram", lat: 13.0031, lng: 77.5643 },
  ],
  Mumbai: [
    { area: "Bandra Kurla Complex", lat: 19.0653, lng: 72.8693 },
    { area: "Bandra West", lat: 19.0596, lng: 72.8295 },
    { area: "Dadar", lat: 19.0178, lng: 72.8478 },
    { area: "Powai", lat: 19.1176, lng: 72.906 },
  ],
  Delhi: [
    { area: "Connaught Place", lat: 28.6315, lng: 77.2167 },
    { area: "Karol Bagh", lat: 28.6519, lng: 77.1909 },
    { area: "Lajpat Nagar", lat: 28.5677, lng: 77.2433 },
    { area: "Hauz Khas", lat: 28.5494, lng: 77.2001 },
  ],
  Hyderabad: [
    { area: "Himayatnagar", lat: 17.4021, lng: 78.4846 },
    { area: "Banjara Hills", lat: 17.4156, lng: 78.4347 },
    { area: "Secunderabad", lat: 17.4399, lng: 78.4983 },
    { area: "Charminar", lat: 17.3616, lng: 78.4747 },
  ],
  Chennai: [
    { area: "Egmore", lat: 13.0732, lng: 80.2609 },
    { area: "T. Nagar", lat: 13.0418, lng: 80.2341 },
    { area: "Mylapore", lat: 13.0339, lng: 80.2707 },
    { area: "Anna Nagar", lat: 13.085, lng: 80.2101 },
  ],
  Pune: [
    { area: "Shivajinagar", lat: 18.5308, lng: 73.8475 },
    { area: "Koregaon Park", lat: 18.5362, lng: 73.8939 },
    { area: "Kothrud", lat: 18.5074, lng: 73.8077 },
    { area: "Viman Nagar", lat: 18.5679, lng: 73.9143 },
  ],
};

const OTHER_NAMES: Record<string, string> = { bangalore: "Bengaluru", bombay: "Mumbai", "new delhi": "Delhi", madras: "Chennai" };

export function findCity(input: string): string | undefined {
  const wanted = input.trim().toLowerCase();
  return OTHER_NAMES[wanted] ?? Object.keys(CITIES).find((city) => city.toLowerCase() === wanted);
}

const ROAD_FACTOR = 1.3; // roads are longer than the straight line
const SPEED_KMPH = 30; // a two-wheeler in city traffic

export function distanceKm(a: Point, b: Point): number {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

export const travelMinutes = (a: Point, b: Point) => Math.ceil(((distanceKm(a, b) * ROAD_FACTOR) / SPEED_KMPH) * 60);
