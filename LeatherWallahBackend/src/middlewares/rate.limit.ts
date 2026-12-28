/**
 * rate.limit.ts — per-IP rate limiters (F002).
 *
 * WHY: backend had zero throttling. Login/OTP/signup/order/review were all
 * brute-forceable from a single IP. OTP doc had a per-doc 5-attempt cap but
 * attacker could spam new OTP sends (= SMS cost + DoS). These limiters slot
 * onto specific routes; index.ts also calls `app.set("trust proxy", 1)` so
 * req.ip reflects the real client through Coolify's reverse proxy.
 *
 * Store: in-memory (default). Resets on container restart — acceptable for
 * clone-per-client single-container model. Switch to rate-limit-redis if we
 * move to multi-instance / SaaS.
 *
 * Tuning: limits are conservative defaults. Loosen if real users get blocked,
 * tighten if abuse observed in logs.
 */

import { Request, Response } from "express";
import rateLimit, { ipKeyGenerator } from "express-rate-limit";

const json429 = (msg: string) => ({ success: false, message: msg });

// Strict — login, password reset, OTP verify (brute-force targets)
// Owner-tuned 2026-06-03: 20 attempts / 10 min window.
export const authLimiter = rateLimit({
  windowMs: 10 * 60 * 1000, // 10 min
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: json429("Too many attempts. Try again in 10 minutes."),
});

// ── OTP sends (forgot password, resend) ──
// What is capped, and per whom:
//   per account  5 / hour, 10 / day    one person's phone and its SMS cost
//   per IP       20 / hour, 100 / day  one source spraying many accounts
// Only sends that went out count (skipFailedRequests), so a refused click, an
// unknown number or a provider failure never uses up a customer's quota. The
// per-IP caps stay loose because mobile carriers put many customers behind one
// address. otpRequestLimiter counts every request, to stop scripted hammering.
// The 60-second wait between sends lives in utils/auth.otp.ts.
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

// "+8801712…", "8801712…" and "01712…" are the same account.
const otpAccountKey = (req: Request): string => {
  const phone = req.body?.user_phone ?? req.body?.admin_phone;
  if (typeof phone === "string") {
    const digits = phone.replace(/\D/g, "").slice(-10);
    if (digits) return `phone:${digits}`;
  }
  const email = req.body?.admin_email;
  if (typeof email === "string" && email.trim())
    return `email:${email.trim().toLowerCase()}`;
  return `ip:${ipKeyGenerator(req.ip ?? "")}`;
};

// Tells the customer the real remaining time, not the length of the window.
const otpLimitMessage = (req: Request, _res: Response) => {
  const resetTime: Date | undefined = (req as any).rateLimit?.resetTime;
  const minutes = Math.max(
    1,
    Math.ceil(((resetTime?.getTime() ?? Date.now()) - Date.now()) / 60000),
  );
  const wait =
    minutes < 60
      ? `${minutes} minute${minutes === 1 ? "" : "s"}`
      : `${Math.ceil(minutes / 60)} hour${minutes === 60 ? "" : "s"}`;
  return json429(`Too many OTP requests. Please try again in ${wait}.`);
};

const otpSendLimiter = (windowMs: number, max: number, perAccount: boolean) =>
  rateLimit({
    windowMs,
    max,
    ...(perAccount && { keyGenerator: otpAccountKey }),
    skipFailedRequests: true,
    standardHeaders: true,
    legacyHeaders: false,
    message: otpLimitMessage,
  });

const otpRequestLimiter = rateLimit({
  windowMs: 10 * 60 * 1000, // 10 min
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: otpLimitMessage,
});

export const otpSendLimiters = [
  otpRequestLimiter,
  otpSendLimiter(HOUR, 20, false),
  otpSendLimiter(DAY, 100, false),
  otpSendLimiter(HOUR, 5, true),
  otpSendLimiter(DAY, 10, true),
];

// Signup — bot account prevention. Owner-tuned 2026-06-03: 20 / hour.
export const signupLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: json429("Too many signup attempts. Try again in 1 hour."),
});

// Order placement — burst spam control (generous for legitimate retry).
export const orderLimiter = rateLimit({
  windowMs: 10 * 60 * 1000, // 10 min
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: json429("Order rate limit reached. Try again shortly."),
});

// Review submission — spam control.
export const reviewLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: json429("Too many reviews submitted. Try again later."),
});

// Newsletter subscribe — public endpoint, bot/spam control.
export const newsletterLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: json429("Too many subscription attempts. Try again later."),
});
