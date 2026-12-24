import React, { useEffect, useId, useRef, useState } from "react";
import { ChevronDown, Check } from "lucide-react";
export default function GlassSelect({
  label,
  value,
  options,
  onChange,
  disabled,
}) {
  const [open, setOpen] = useState(false),
    ref = useRef(null),
    button = useRef(null),
    list = useRef(null),
    id = useId();
  const selected = options.find((x) => x[0] === value) || options[0];
  useEffect(() => {
    if (!open) return;
    const close = (e) => {
      if (!ref.current?.contains(e.target)) setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [open]);
  useEffect(() => {
    if (disabled) setOpen(false);
  }, [disabled]);
  function focusOption(index) {
    requestAnimationFrame(() =>
      list.current?.querySelectorAll('[role="option"]')[index]?.focus(),
    );
  }
  function key(e) {
    if (e.key === "Escape") {
      e.preventDefault();
      setOpen(false);
      button.current?.focus();
      return;
    }
    const rows = list.current?.querySelectorAll('[role="option"]');
    const at = rows ? Array.from(rows).indexOf(document.activeElement) : -1;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) {
        setOpen(true);
        focusOption(
          Math.max(
            0,
            options.findIndex((x) => x[0] === value),
          ),
        );
      } else
        focusOption(
          (at + (e.key === "ArrowDown" ? 1 : -1) + options.length) %
            options.length,
        );
    }
    if (open && (e.key === "Home" || e.key === "End")) {
      e.preventDefault();
      focusOption(e.key === "Home" ? 0 : options.length - 1);
    }
  }
  return (
    <div className="deviceChoice glassSelect" ref={ref} onKeyDown={key}>
      <span id={id + "-label"}>{label}</span>
      <button
        ref={button}
        type="button"
        className="glassSelectTrigger"
        role="combobox"
        aria-label={label}
        aria-expanded={open}
        aria-controls={id + "-list"}
        aria-haspopup="listbox"
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
      >
        <span>{selected?.[1] || "Choose device"}</span>
        <ChevronDown size={15} />
      </button>
      {open && (
        <div
          className="glassSelectMenu"
          role="listbox"
          aria-labelledby={id + "-label"}
          id={id + "-list"}
          ref={list}
        >
          {options.map(([key, label]) => (
            <button
              type="button"
              role="option"
              aria-selected={key === value}
              key={key}
              onClick={() => {
                setOpen(false);
                onChange(key);
                button.current?.focus();
              }}
            >
              <span>{label}</span>
              {key === value && <Check size={15} />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
