export const validClient = (id) =>
  typeof id === "string" &&
  /^\d{3,32}-[a-z0-9_-]{6,150}\.apps\.googleusercontent\.com$/i.test(id);
