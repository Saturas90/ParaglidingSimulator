import { rad } from "./math";
type Place = { lat: number; lon: number };
type Metadata = {
  utcMs: number;
  altitude: number;
  datum: string;
  source: "synthetic" | "GNSS" | "pressure";
};
export type Fix = Place & Metadata;
export type Local = Metadata & { x: number; y: number };
const metres = 6371000 * rad;
export function project(origin: Place, { lat, lon, ...info }: Fix): Local {
  return {
    ...info,
    x: (lon - origin.lon) * metres * Math.cos(origin.lat * rad),
    y: (lat - origin.lat) * metres,
  };
}
export function geographic(origin: Place, { x, y, ...info }: Local): Fix {
  return {
    ...info,
    lon: origin.lon + x / (metres * Math.cos(origin.lat * rad)),
    lat: origin.lat + y / metres,
  };
}
