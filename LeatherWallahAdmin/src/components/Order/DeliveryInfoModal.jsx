import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { FiX } from "react-icons/fi";
import Select from "react-select";
import { toast } from "react-toastify";
import { BASE_URL } from "../../utils/baseURL";
import { isCourierLocked } from "./orderStatus.constants";

// Mirrors EDITABLE_STATUSES in backend order.delivery.ts (the real guard).
const EDITABLE_STATUSES = ["pending", "on_hold", "confirmed", "processing"];

const inputClass =
  "w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-400";

const selectProps = {
  // The modal body scrolls, so the menu has to live outside it.
  menuPortalTarget: document.body,
  styles: { menuPortal: (base) => ({ ...base, zIndex: 60 }) },
};

const getJson = async (url) => {
  const res = await fetch(url, { credentials: "include" });
  const json = await res.json();
  if (!json?.success) throw new Error(json?.message || "Request failed");
  return json.data;
};

/**
 * The stored location can be missing from the list (deactivated, or hidden as a
 * duplicate), so it is added back to keep the current value visible.
 */
const toOptions = (rows, currentId, currentName) => {
  const options = (rows || []).map((r) => ({ value: r._id, label: r.name_en }));
  if (currentId && !options.some((o) => o.value === currentId)) {
    options.unshift({ value: currentId, label: currentName || "Current" });
  }
  return options;
};

const Field = ({ label, hint, required, children }) => (
  <div>
    <label className="block text-xs font-medium text-gray-500 mb-1">
      {label}
      {required && <span className="text-red-500 ml-1">*</span>}
      {hint && <span className="text-gray-400 font-normal ml-1">{hint}</span>}
    </label>
    {children}
  </div>
);

const DeliveryInfoModal = ({ order, onClose, onSuccess }) => {
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    delivery_name: order?.delivery_name ?? order?.customer_id?.user_name ?? "",
    delivery_phone: order?.delivery_phone ?? order?.customer_phone ?? "",
    delivery_alt_phone: order?.delivery_alt_phone ?? "",
    delivery_address: order?.delivery_address ?? order?.billing_address ?? "",
    delivery_note: order?.delivery_note ?? "",
  });

  const originalDistrict = String(order?.geo_district_id || "");
  const originalUpazila = String(order?.geo_upazila_id || "");
  const originalCharge = Number(order?.shipping_cost) || 0;
  // The zone is the district (Dhaka district only is inside). billing_state is
  // the fallback for orders without geo names, same as the backend.
  const originalInside =
    String(order?.geo_district_name || order?.billing_state || "")
      .trim()
      .toLowerCase() === "dhaka";

  const isPickup = order?.shipping_location === "Pickup";
  const courierLocked = isCourierLocked(order);
  const canEditCharge =
    !isPickup &&
    !courierLocked &&
    EDITABLE_STATUSES.includes(order?.order_status);

  const [districtId, setDistrictId] = useState(originalDistrict);
  const [upazilaId, setUpazilaId] = useState(originalUpazila);
  const [charge, setCharge] = useState(String(originalCharge));
  // Zone of the last applied quote. The charge is only replaced when this
  // flips, so a hand-typed amount survives a change within the same zone.
  const insideRef = useRef(originalInside);

  const { data: districts, isError: districtsError } = useQuery({
    queryKey: ["geo-districts"],
    queryFn: () => getJson(`${BASE_URL}/geo/districts`),
    enabled: canEditCharge,
  });

  const { data: upazilas, isLoading: upazilasLoading } = useQuery({
    queryKey: ["geo-children", districtId],
    queryFn: () => getJson(`${BASE_URL}/geo/children?parent=${districtId}`),
    enabled: canEditCharge && !!districtId,
  });

  const { data: quote, isError: quoteError } = useQuery({
    queryKey: ["delivery-quote", order?._id, upazilaId],
    queryFn: () =>
      getJson(
        `${BASE_URL}/order/delivery-quote/${order._id}?geo_upazila_id=${upazilaId}`,
      ),
    enabled: canEditCharge && !!upazilaId,
    gcTime: 0,
  });

  useEffect(() => {
    if (!quote || quote.inside_dhaka === insideRef.current) return;
    insideRef.current = quote.inside_dhaka;
    setCharge(
      String(
        quote.inside_dhaka === originalInside
          ? originalCharge
          : quote.default_charge,
      ),
    );
  }, [quote, originalInside, originalCharge]);

  const locationChanged = !!upazilaId && upazilaId !== originalUpazila;
  const areaMissing = districtId !== originalDistrict && !upazilaId;
  const quotePending = locationChanged && !quote;

  const newCharge = Number(charge);
  const chargeValid = charge.trim() !== "" && newCharge >= 0;
  const oldTotal = Number(order?.grand_total_amount) || 0;
  const newTotal = chargeValid
    ? Math.max(0, oldTotal - originalCharge + Math.round(newCharge))
    : oldTotal;
  const paid = Number(order?.paid_amount) || 0;
  const hasPayment =
    paid > 0 || ["paid", "partial"].includes(order?.payment_status);

  const handleChange = (e) =>
    setForm((prev) => ({ ...prev, [e.target.name]: e.target.value }));

  const handleSave = async () => {
    if (!form.delivery_phone.trim()) return toast.error("Phone number is required");
    if (!form.delivery_address.trim()) return toast.error("Address is required");

    const body = { ...form };
    if (canEditCharge) {
      if (areaMissing) return toast.error("Please select City and Area");
      if (!chargeValid) return toast.error("Delivery charge must be 0 or more");
      if (locationChanged) body.geo_upazila_id = upazilaId;
      // Sent only when it matters, so an untouched modal cannot overwrite a
      // charge someone else just changed.
      if (locationChanged || newCharge !== originalCharge) {
        body.shipping_cost = newCharge;
      }
    }

    try {
      setSaving(true);
      const res = await fetch(`${BASE_URL}/order/delivery-info/${order._id}`, {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!data?.success) throw new Error(data?.message || "Update failed");
      toast.success("Delivery info updated!");
      onSuccess();
      onClose();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  const districtOptions = toOptions(
    districts,
    originalDistrict,
    order?.geo_district_name,
  );
  const upazilaOptions = toOptions(
    upazilas,
    districtId === originalDistrict ? originalUpazila : "",
    order?.geo_upazila_name,
  );

  return (
    <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
      <div className="bg-white rounded-lg shadow-xl w-full max-w-md max-h-[90vh] flex flex-col">
        <div className="flex items-center justify-between px-5 py-4 border-b">
          <div>
            <h3 className="font-semibold text-gray-800">Edit Delivery Info</h3>
            <p className="text-xs text-gray-400 mt-0.5">
              Invoice: {order?.invoice_id} — এই info courier এ পাঠানো হবে
            </p>
          </div>
          <button
            onClick={onClose}
            className="text-gray-400 hover:text-gray-600 transition"
          >
            <FiX size={18} />
          </button>
        </div>

        <div className="px-5 py-4 space-y-3 overflow-y-auto">
          <Field label="Recipient Name">
            <input
              type="text"
              name="delivery_name"
              value={form.delivery_name}
              onChange={handleChange}
              placeholder="Customer name"
              className={inputClass}
            />
          </Field>

          <Field label="Phone" required>
            <input
              type="text"
              name="delivery_phone"
              value={form.delivery_phone}
              onChange={handleChange}
              placeholder="01XXXXXXXXX"
              className={inputClass}
            />
          </Field>

          <Field label="Alternative Phone" hint="(optional)">
            <input
              type="text"
              name="delivery_alt_phone"
              value={form.delivery_alt_phone}
              onChange={handleChange}
              placeholder="01XXXXXXXXX"
              className={inputClass}
            />
          </Field>

          {canEditCharge && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <Field label="City">
                  <Select
                    {...selectProps}
                    options={districtOptions}
                    value={
                      districtOptions.find((o) => o.value === districtId) || null
                    }
                    onChange={(option) => {
                      const next = option?.value || "";
                      setDistrictId(next);
                      setUpazilaId(
                        next === originalDistrict ? originalUpazila : "",
                      );
                    }}
                    placeholder="Select"
                  />
                </Field>
                <Field label="Area">
                  <Select
                    {...selectProps}
                    options={upazilaOptions}
                    value={
                      upazilaOptions.find((o) => o.value === upazilaId) || null
                    }
                    onChange={(option) => setUpazilaId(option?.value || "")}
                    isDisabled={!districtId}
                    isLoading={upazilasLoading && !!districtId}
                    placeholder="Select"
                  />
                </Field>
              </div>
              {!originalUpazila && (
                <p className="text-xs text-gray-400">
                  Order এর বর্তমান location: {order?.billing_state || "—"},{" "}
                  {order?.billing_city || "—"}
                </p>
              )}
              {(districtsError || quoteError) && (
                <p className="text-xs text-red-600">
                  Location/charge load হয়নি। Modal বন্ধ করে আবার খুলুন।
                </p>
              )}
            </>
          )}

          <Field label="Delivery Address" required>
            <textarea
              name="delivery_address"
              value={form.delivery_address}
              onChange={handleChange}
              rows={2}
              placeholder="Full delivery address"
              className={`${inputClass} resize-none`}
            />
          </Field>

          {canEditCharge && (
            <>
              <Field label="Delivery Charge (৳)">
                <input
                  type="number"
                  min="0"
                  value={charge}
                  onChange={(e) => setCharge(e.target.value)}
                  // A scroll over a focused number input would change the money.
                  onWheel={(e) => e.target.blur()}
                  className={inputClass}
                />
              </Field>
              {quote && newCharge !== quote.default_charge && (
                <button
                  type="button"
                  onClick={() => setCharge(String(quote.default_charge))}
                  className="text-xs text-blue-600 hover:underline"
                >
                  Default charge ৳{quote.default_charge} বসান
                </button>
              )}
              {newTotal !== oldTotal && (
                <div className="text-xs bg-blue-50 border border-blue-100 rounded px-3 py-2 text-blue-800 space-y-0.5">
                  <p>
                    Delivery: ৳{originalCharge} → <b>৳{Math.round(newCharge)}</b>
                  </p>
                  <p>
                    Grand total: ৳{oldTotal} → <b>৳{newTotal}</b>
                  </p>
                  {hasPayment && (
                    <p className="text-red-600">
                      এই order এ payment আছে (paid ৳{paid}, status{" "}
                      {order?.payment_status})। বাকি টাকা মিলিয়ে নিন।
                    </p>
                  )}
                </div>
              )}
            </>
          )}

          {!canEditCharge && !isPickup && (
            <p className="text-xs text-gray-500 bg-gray-50 border rounded px-3 py-2">
              City, Area ও delivery charge বদলানো যাবে না —{" "}
              {courierLocked
                ? "order courier এ পাঠানো হয়ে গেছে।"
                : `order status "${order?.order_status}"।`}
            </p>
          )}

          <Field label="Delivery Note" hint="(optional — courier instruction)">
            <input
              type="text"
              name="delivery_note"
              value={form.delivery_note}
              onChange={handleChange}
              placeholder="e.g. Call before delivery"
              className={inputClass}
            />
          </Field>
        </div>

        <div className="flex justify-end gap-2 px-5 py-4 border-t bg-gray-50 rounded-b-lg">
          <button
            onClick={onClose}
            className="px-4 py-2 text-sm text-gray-600 border border-gray-300 rounded-lg hover:bg-gray-100 transition"
          >
            Cancel
          </button>
          <button
            onClick={handleSave}
            disabled={saving || quotePending}
            className="px-4 py-2 text-sm text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 rounded-lg transition"
          >
            {saving ? "Saving..." : "Save Changes"}
          </button>
        </div>
      </div>
    </div>
  );
};

export default DeliveryInfoModal;
