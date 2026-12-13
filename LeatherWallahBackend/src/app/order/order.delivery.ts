/**
 * Admin edit of an order's delivery info, location and delivery charge.
 *
 * Call-to-confirm flow: the sales team phones the customer, the address turns
 * out to be elsewhere (Dhaka → Rangpur), and the charge is then negotiated.
 * So a zone change proposes the new default charge, and the admin can always
 * overrule it with any amount.
 */

import ApiError from "../../errors/ApiError";
import OrderModel from "./order.model";
import OrderProductModel from "../orderProducts/orderProduct.model";
import ProductModel from "../product/product.model";
import SettingModel from "../setting/setting.model";
import AdminModel from "../adminRegLog/admin.model";
import { resolveGeoSnapshotServices } from "../geo/geo.services";
import { recomputeShippingCost } from "./order.recompute";
import { isCourierLockedServer } from "./order.service";

/** Statuses in which the parcel has not left, so money and destination can move. */
const EDITABLE_STATUSES = ["pending", "on_hold", "confirmed", "processing"];

const isPickupOrder = (order: any): boolean =>
  order?.shipping_location === "Pickup";

// Same match as recomputeShippingCost: billing_state holds the DIVISION name.
const isInsideDhaka = (divisionName: any): boolean =>
  String(divisionName || "").trim().toLowerCase() === "dhaka";

/** The charge checkout would have produced for this order's lines at `division`. */
const defaultChargeFor = async (
  orderId: string,
  division: string,
  setting: any,
): Promise<number> => {
  const lines: any[] = await OrderProductModel.find({ order_id: orderId })
    .select("product_id product_quantity product_grand_total_price")
    .lean();
  const products: any[] = await ProductModel.find({
    _id: { $in: lines.map((l) => l.product_id) },
  })
    .select("delivery_mode delivery_flat_amount delivery_free_after_qty")
    .lean();
  const byId = new Map(products.map((p) => [String(p._id), p]));

  return recomputeShippingCost(
    { billing_state: division, delivery_type: "delivery" },
    lines.map((l) => {
      const product = byId.get(String(l.product_id));
      return {
        ...l,
        delivery_mode: product?.delivery_mode || "inherit",
        delivery_flat_amount: Number(product?.delivery_flat_amount) || 0,
        delivery_free_after_qty: Number(product?.delivery_free_after_qty) || 0,
      };
    }),
    setting,
  );
};

/** Resolve a picked area and work out what the charge would be there. */
const quoteLocation = async (order: any, upazilaId: string) => {
  const snapshot = await resolveGeoSnapshotServices(upazilaId);
  if (!snapshot.geo_upazila_id || !snapshot.geo_district_id) {
    throw new ApiError(400, "Please select a valid City and Area.");
  }

  const setting: any = await SettingModel.findOne({}).lean();
  const inside = isInsideDhaka(snapshot.geo_division_name);
  const defaultCharge = await defaultChargeFor(
    String(order._id),
    snapshot.geo_division_name || "",
    setting,
  );
  const zoneChanged = inside !== isInsideDhaka(order.billing_state);
  const days = inside
    ? setting?.inside_dhaka_shipping_days
    : setting?.outside_dhaka_shipping_days;

  return {
    snapshot,
    inside_dhaka: inside,
    default_charge: defaultCharge,
    // Same zone keeps what was already agreed with the customer.
    suggested_charge: zoneChanged
      ? defaultCharge
      : Number(order.shipping_cost) || 0,
    shipping_location: `${inside ? "Inside" : "Outside"} Dhaka, ${days || 0} Days`,
  };
};

export const getDeliveryQuoteServices = async (
  orderId: string,
  upazilaId: string,
) => {
  const order: any = await OrderModel.findById(orderId).lean();
  if (!order) throw new ApiError(404, "Order Not Found!");
  const { inside_dhaka, default_charge, suggested_charge } =
    await quoteLocation(order, upazilaId);
  return { inside_dhaka, default_charge, suggested_charge };
};

export const updateDeliveryInfoServices = async (
  orderId: string,
  body: any,
  adminId: string,
): Promise<void> => {
  const order: any = await OrderModel.findById(orderId).lean();
  if (!order) throw new ApiError(404, "Order Not Found!");

  const set: any = {};
  for (const field of [
    "delivery_name",
    "delivery_phone",
    "delivery_alt_phone",
    "delivery_address",
    "delivery_note",
  ]) {
    if (body[field] !== undefined) set[field] = body[field];
  }

  const upazilaId = body.geo_upazila_id;
  const locationChanged =
    !!upazilaId && String(upazilaId) !== String(order.geo_upazila_id || "");

  const oldCharge = Number(order.shipping_cost) || 0;
  let newCharge = oldCharge;
  const changes: string[] = [];
  const unset: any = {};

  if (locationChanged) {
    const quote = await quoteLocation(order, upazilaId);
    const { snapshot } = quote;
    Object.assign(set, snapshot, {
      billing_state: snapshot.geo_division_name,
      billing_city: snapshot.geo_upazila_name,
      shipping_location: quote.shipping_location,
    });
    // Ids stored for the OLD address would send a Pathao parcel there. Cleared,
    // dispatch resolves them again from the geo tree.
    Object.assign(unset, {
      pathao_city_id: "",
      pathao_city_name: "",
      pathao_zone_id: "",
      pathao_zone_name: "",
    });
    newCharge = quote.suggested_charge;
    changes.push(
      `location ${order.billing_state || "-"}/${order.billing_city || "-"} → ${snapshot.geo_division_name}/${snapshot.geo_upazila_name}`,
    );
  }

  if (body.shipping_cost !== undefined) {
    const value = body.shipping_cost;
    // Number("") is 0, so a blank field must not read as free delivery.
    if (value === "" || value === null || !(Number(value) >= 0)) {
      throw new ApiError(400, "Delivery charge must be 0 or more.");
    }
    newCharge = Math.round(Number(value));
  }

  const chargeChanged = newCharge !== oldCharge;
  const filter: any = { _id: orderId };

  if (locationChanged || chargeChanged) {
    if (isPickupOrder(order)) {
      throw new ApiError(400, "A pickup order has no delivery location or charge.");
    }
    if (isCourierLockedServer(order)) {
      throw new ApiError(
        400,
        "This order is already with the courier. City, Area and delivery charge can no longer be changed.",
      );
    }
    if (!EDITABLE_STATUSES.includes(order.order_status)) {
      throw new ApiError(
        400,
        `City, Area and delivery charge cannot be changed on a "${order.order_status}" order.`,
      );
    }
    // Re-checked in the write itself, so a dispatch or status change that lands
    // between the read above and here cannot slip through.
    filter.order_status = order.order_status;
    filter.shipping_cost = order.shipping_cost;
    filter.$nor = [
      { courier_type: "steadfast", steadfast_consignment_id: { $nin: [null, ""] } },
      { courier_type: "pathao", consignment_id: { $nin: [null, ""] } },
    ];
  }

  if (chargeChanged) {
    set.shipping_cost = newCharge;
    // Shift by the difference: whatever discount/VAT produced the stored total
    // stays exactly as it was.
    set.grand_total_amount = Math.max(
      0,
      (Number(order.grand_total_amount) || 0) - oldCharge + newCharge,
    );
    changes.push(`delivery charge ৳${oldCharge} → ৳${newCharge}`);
  }

  if (Object.keys(set).length === 0) {
    throw new ApiError(400, "No delivery fields provided to update");
  }

  if (changes.length > 0) {
    const admin: any = await AdminModel.findById(adminId)
      .select("admin_name")
      .lean();
    const time = new Date().toLocaleString("en-GB", { timeZone: "Asia/Dhaka" });
    const line = `[DELIVERY EDIT ${time} by ${admin?.admin_name || adminId}] ${changes.join(", ")}`;
    set.internal_note = order.internal_note
      ? `${order.internal_note}\n${line}`
      : line;
  }

  set.order_updated_by = adminId;

  const result = await OrderModel.updateOne(
    filter,
    Object.keys(unset).length ? { $set: set, $unset: unset } : { $set: set },
    { runValidators: true },
  );
  if (result.matchedCount === 0) {
    throw new ApiError(
      409,
      "The order changed while you were editing. Please reload and try again.",
    );
  }
};
