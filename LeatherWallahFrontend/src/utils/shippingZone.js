// Inside Dhaka = Dhaka DISTRICT only, the same rule as the backend's
// order.recompute.ts. Dhaka division also holds Gazipur, Narayanganj,
// Faridpur and others, which are charged the outside rate.
export const isInsideDhaka = (districtName) =>
  String(districtName || "").trim().toLowerCase() === "dhaka";
