"use client";
import { useRef } from "react";

// Must match OTP_LENGTH in the backend's utils/auth.otp.ts.
export const OTP_LENGTH = 6;

const onlyDigits = (text) => text.replace(/\D/g, "").slice(0, OTP_LENGTH);

const OTPInput = ({ value, onChange, disabled }) => {
  const boxes = useRef([]);
  const digits = Array.from({ length: OTP_LENGTH }, (_, i) => value?.[i] || "");

  const focusBox = (index) =>
    boxes.current[Math.min(Math.max(index, 0), OTP_LENGTH - 1)]?.focus();

  const fill = (code) => {
    onChange(code);
    focusBox(code.length);
  };

  const handleChange = (index, text) => {
    // Three or more characters is a whole code dropped in by the phone's SMS
    // autofill; two is a digit typed over the one already in the box.
    if (text.length > 2) {
      const code = onlyDigits(text);
      if (code) fill(code);
      return;
    }
    if (!/^\d*$/.test(text)) return;
    const next = [...digits];
    next[index] = text.slice(-1);
    onChange(next.join(""));
    if (text) focusBox(index + 1);
  };

  const handleKeyDown = (index, e) => {
    if (e.key === "Backspace" && !digits[index]) focusBox(index - 1);
  };

  const handlePaste = (e) => {
    e.preventDefault();
    const code = onlyDigits(e.clipboardData.getData("text"));
    if (code) fill(code);
  };

  return (
    <div className="flex gap-1.5 sm:gap-2.5 justify-center">
      {digits.map((digit, index) => (
        <input
          key={index}
          ref={(el) => {
            boxes.current[index] = el;
          }}
          type="text"
          inputMode="numeric"
          autoComplete={index === 0 ? "one-time-code" : "off"}
          aria-label={`OTP digit ${index + 1}`}
          value={digit}
          disabled={disabled}
          onChange={(e) => handleChange(index, e.target.value)}
          onKeyDown={(e) => handleKeyDown(index, e)}
          onPaste={handlePaste}
          className={`w-10 h-11 sm:w-12 sm:h-12 text-center text-lg font-bold border-2 rounded-lg outline-none transition-all disabled:opacity-50 ${
            digit
              ? "border-primary bg-primary/5 text-primary"
              : "border-gray-200 focus:border-primary"
          }`}
        />
      ))}
    </div>
  );
};

export default OTPInput;
