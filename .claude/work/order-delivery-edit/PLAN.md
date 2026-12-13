# Admin: edit City/Area and delivery charge on an order (owner-approved 2026-12-13)

Explicit exception to the clone freeze (owner asked for it in LeatherWallah).

## Rules
- City/Area change that crosses inside/outside Dhaka puts the new default charge in the field.
  Same zone keeps the current charge. "Inside Dhaka" = division Dhaka (checkout's existing rule).
- Charge is always hand-editable (up, down, 0).
- Location/charge editable only in pending / on_hold / confirmed / processing and not courier-locked.
- Pickup orders: no location or charge.
- Paid / part-paid: warn about the due, never change payment_status.
- Audit line appended to internal_note. No schema change.

## Also fixed here
- Admin order detail never received internal_note (Save Note overwrote the history).
- Steadfast lost city/area once delivery_address was set.
- Stored pathao city/zone ids are cleared when the location changes.

## Out of scope (reported to owner)
- Courier COD amount is grand_total, ignoring advance/paid.

## Status
2026-12-13: tsc, admin build, 16 backend scenarios and 9 browser scenarios passed on a throwaway DB.
Pushed backend first, then admin. Owner verifies on live.
