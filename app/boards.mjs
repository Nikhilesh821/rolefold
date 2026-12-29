const greenhouse = {
  stripe: "Stripe",
  razorpaysoftwareprivatelimited: "Razorpay",
  hackerrank: "HackerRank",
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
};
const ashby = {
  "Abnormal.ai": "Abnormal AI",
  certa: "Certa",
  aiprise: "AiPrise",
  "interview-kickstart": "Interview Kickstart",
  applied: "Applied Intuition",
};
export const employers = Object.freeze({ ...greenhouse, ...ashby });
export const provider = (board) =>
  Object.hasOwn(ashby, board) ? "Ashby" : "Greenhouse";
