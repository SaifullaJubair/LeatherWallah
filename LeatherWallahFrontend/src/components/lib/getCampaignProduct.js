import { BASE_URL } from "../utils/baseURL";

export async function getCampaignProduct(id) {
  const res = await fetch(`${BASE_URL}/campaign/${id}`, {
    cache: "no-store",
  });

  // A missing or switched-off campaign shows "Campaign Not Found".
  if (res.status === 404 || res.status === 400) return null;

  if (!res.ok) {
    throw new Error("product data fetching error!");
  }

  return res.json();
}
