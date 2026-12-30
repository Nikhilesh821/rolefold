// No employer name, job description, currency or time zone counts as a location.
const cities =
  /\b(?:bengaluru|bangalore|pune|gurgaon|gurugram|noida|mumbai|chennai|kolkata|ahmedabad|kochi|chandigarh|jaipur|thiruvananthapuram|trivandrum|indore|coimbatore|mysuru|mysore|bhubaneswar|nagpur|vadodara|surat|mohali|visakhapatnam|faridabad|ghaziabad|lucknow|madurai|gandhinagar|karnataka|maharashtra|telangana|tamil nadu|kerala|gujarat|uttar pradesh|haryana)\b/i;
export function indiaPlace(value, country) {
  const place = String(value || "").trim();
  const code = String(country || "").trim();
  if (code && !/^(?:india|in|ind)$/i.test(code)) return "";
  if (
    /\b(?:not in india|excluding india|except india|outside india|india excluded|pakistan|ontario|canada|united states|usa|new york|ohio|california|louisiana|united kingdom|australia)\b/i.test(
      place,
    )
  )
    return "";
  if (
    /\b(?:london|montreal|madrid|warsaw|singapore|hong kong|houston|new york|tokyo|dubai)\b/i.test(
      place,
    )
  )
    return place
      .split(",")
      .filter((x) => cities.test(x))
      .map((x) => x.trim())
      .join(" / ");
  if (code)
    return place && !/^(?:multiple|remote|anywhere|global)$/i.test(place)
      ? place + (/\bindia\b/i.test(place) ? "" : ", India")
      : /^remote$/i.test(place)
        ? "Remote, India"
        : "India";
  return /\bindia\b/i.test(place) ||
    cities.test(place) ||
    /^(?:(?:new )?delhi(?: ncr)?|hyderabad)(?:\s*[-,(]\s*(?:hybrid|remote|on-?site|in)\)?)?$/i.test(
      place,
    )
    ? place
    : "";
}
export function indianLocations(places) {
  return [
    ...new Set(
      places
        .flatMap((p) => String(p || "").split(/\s*(?:;|\||\s\/\s)\s*/))
        .map((p) => indiaPlace(p))
        .filter(Boolean),
    ),
  ].join(" / ");
}
