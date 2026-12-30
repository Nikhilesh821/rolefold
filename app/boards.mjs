// Keys double as public board tokens. Never derive hosts or tokens from a request.
const greenhouse = {
  stripe: "Stripe",
  razorpaysoftwareprivatelimited: "Razorpay",
  zenoti: "Zenoti",
  databricks: "Databricks",
  quberesearchandtechnologies: "Qube Research & Technologies",
  twilio: "Twilio",
  coinbase: "Coinbase",
  rubrik: "Rubrik",
  superapp: "SuperApp",
  instawork: "Instawork",
  earnin: "EarnIn",
  cloudsek: "CloudSEK",
  karya: "Karya",
  arcesiumllc: "Arcesium",
  konovo: "Konovo",
  groww: "Groww",
  hackerrank: "HackerRank",
  inmobi: "InMobi",
  elastic: "Elastic",
  gitlab: "GitLab",
  mongodb: "MongoDB",
  yugabyte: "Yugabyte",
  datadog: "Datadog",
  netskope: "Netskope",
  zscaler: "Zscaler",
  okta: "Okta",
  newrelic: "New Relic",
  sumologic: "Sumo Logic",
  airbnb: "Airbnb",
  fivetran: "Fivetran",
  figma: "Figma",
  zoominfo: "ZoomInfo",
  harnessinc: "Harness",
  pubmatic: "PubMatic",
  toast: "Toast",
  appian: "Appian",
  roblox: "Roblox",
  gravitonresearchcapital: "Graviton Research Capital",
  waymo: "Waymo",
  project44: "project44",
  samsara: "Samsara",
  anthropic: "Anthropic",
  celonis: "Celonis",
  gleanwork: "Glean",
  towerresearchcapital: "Tower Research Capital",
  imc: "IMC",
  worldquant: "WorldQuant",
  squarepointcapital: "Squarepoint Capital",
  purestorage: "Pure Storage",
  nice: "NICE",
  yext: "Yext",
  alphagrepsecurities: "AlphaGrep",
  tide: "Tide",
};
const ashby = {
  "Abnormal.ai": "Abnormal AI",
  certa: "Certa",
  aiprise: "AiPrise",
  "interview-kickstart": "Interview Kickstart",
  applied: "Applied Intuition",
  openai: "OpenAI",
  elevenlabs: "ElevenLabs",
  atlan: "Atlan",
  sarvam: "Sarvam AI",
  atlys: "Atlys",
  airwallex: "Airwallex",
};
const lever = {
  cred: "CRED",
  paytm: "Paytm",
  meesho: "Meesho",
  zeta: "Zeta",
  acceldata: "Acceldata",
  cyderes: "Cyderes",
  coupa: "Coupa",
  veeva: "Veeva Systems",
  fampay: "Fam",
  gohighlevel: "HighLevel",
  jumpcloud: "JumpCloud",
  dnb: "Dun & Bradstreet",
};
const smart = {
  WesternDigital: "Western Digital",
  BoschGroup: "Bosch",
  Freshworks: "Freshworks",
  Experian: "Experian",
  NielsenIQ: "NielsenIQ",
  Eurofins: "Eurofins",
  Continental: "Continental",
  HitachiSolutions: "Hitachi Solutions",
  Sutherland: "Sutherland",
  Grab: "Grab",
  Wise: "Wise",
  SyngentaGroup: "Syngenta Group",
  AristaNetworks: "Arista Networks",
  Endava: "Endava",
  Intuitive: "Intuitive",
  AveryDennison: "Avery Dennison",
  Syntegon: "Syntegon",
};
const careers = { amazon: "Amazon", google: "Google", capgemini: "Capgemini" };
export const webBoards = Object.freeze({
  microsoft: "Microsoft",
  accenture: "Accenture",
  cognizant: "Cognizant",
  meta: "Meta",
});
export const employers = Object.freeze({
  ...greenhouse,
  ...ashby,
  ...lever,
  ...smart,
  ...careers,
  ...webBoards,
});
export const provider = (board) =>
  Object.hasOwn(ashby, board)
    ? "Ashby"
    : Object.hasOwn(lever, board)
      ? "Lever"
      : Object.hasOwn(smart, board)
        ? "SmartRecruiters"
        : Object.hasOwn(careers, board)
          ? "Company careers"
          : Object.hasOwn(webBoards, board)
            ? "Reviewed web import"
            : "Greenhouse";
export const boards = Object.keys(employers);
export const direct = boards.filter((b) => !Object.hasOwn(webBoards, b));
