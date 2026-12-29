import { norm } from "./engine.mjs";

const regions = /\b(india|bengaluru|bangalore|hyderabad|pune|gurgaon|gurugram|noida|mumbai|delhi|chennai|kolkata|ahmedabad|kochi|chandigarh|jaipur|thiruvananthapuram|indore|coimbatore)\b/i;
const excluded = /\b(?:(?:outside|except|excluding|not in) india|india excluded|pakistan|canada|ontario|usa|united states|new york|ohio|california|louisiana|united kingdom|australia)\b/i;

export function indiaLocation(location, country) {
  if (country && !/^(?:in|ind|india)$/i.test(String(country).trim())) return "";
  const places = String(location || "").split(/\s*(?:;|\||\s\/\s)\s*/);
  return places.map((place) => {
    const value = place.trim();
    if (!value || excluded.test(value)) return "";
    if (country && !/\bindia\b/i.test(value)) return value + ", India";
    return regions.test(value) ? value : "";
  }).filter(Boolean).join(" / ");
}

export function cityRank(cities, location) {
  const places = new Set(norm(location).split(/[,;|/]/).map((part) =>
    part.replace(/\s*[-(]?\s*\b(?:hybrid|remote|on[ -]?site)\)?$/i, "").trim(),
  ).filter(Boolean));
  const index = cities.findIndex((city) => places.has(norm(city)));
  return index < 0 ? Infinity : index;
}
