import { norm } from "./engine.mjs";
import { indianLocations, indiaPlace } from "./india.mjs";

export const indiaLocation = (location, country) =>
  country ? indiaPlace(location, country) : indianLocations([location]);

export function cityRank(cities, location) {
  const places = new Set(norm(location).split(/[,;|/]/).map((part) =>
    part.replace(/\s*[-(]?\s*\b(?:hybrid|remote|on[ -]?site)\)?$/i, "").trim(),
  ).filter(Boolean));
  const index = cities.findIndex((city) => places.has(norm(city)));
  return index < 0 ? Infinity : index;
}
