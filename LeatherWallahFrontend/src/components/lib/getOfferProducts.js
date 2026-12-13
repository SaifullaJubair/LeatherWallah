import { BASE_URL } from "../utils/baseURL";

export async function getOfferProducts(id) {
  const res = await fetch(`${BASE_URL}/offer/${id}`, {
    cache: "no-store",
  });

  // No such offer (or a malformed id): the page shows "Offer Not Found".
  if (res.status === 404 || res.status === 400) return null;

  if (!res.ok) {
    throw new Error("product data fetching error!");
  }

  return res.json();
}
