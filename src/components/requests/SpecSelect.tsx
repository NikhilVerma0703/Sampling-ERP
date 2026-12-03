"use client";

// Size / Thickness / Finish selector: the known options plus "Other…", which
// turns into a text box. The typed value is normalised by the server, so
// "12 X 24" and "12x24" become the same option.

import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

const OTHER = "__other__";

export function SpecSelect({
  options,
  value,
  onChange,
  invalid,
  placeholder,
  className,
  otherPlaceholder,
}: {
  options: string[];
  value: string;
  onChange: (v: string) => void;
  invalid?: boolean;
  placeholder: string;
  className?: string;
  otherPlaceholder?: string;
}) {
  const known = !value || options.includes(value);
  const [other, setOther] = useState(!known);
  useEffect(() => {
    if (value && !options.includes(value)) setOther(true);
  }, [value, options]);

  if (other) {
    return (
      <div className={cn("flex gap-1", className)}>
        <input
          className="input input-sm min-w-0 flex-1"
          aria-invalid={invalid}
          placeholder={otherPlaceholder ?? "Type value"}
          value={value}
          autoFocus={!value}
          onChange={(e) => onChange(e.target.value)}
        />
        <button
          type="button"
          className="shrink-0 rounded-md px-1.5 text-xs text-gray-500 hover:bg-gray-100"
          title="Back to the list"
          onClick={() => {
            setOther(false);
            onChange("");
          }}
        >
          List
        </button>
      </div>
    );
  }
  return (
    <select
      className={cn("input input-sm", !value && "text-gray-400", className)}
      aria-invalid={invalid}
      value={value}
      onChange={(e) => {
        if (e.target.value === OTHER) {
          setOther(true);
          onChange("");
        } else onChange(e.target.value);
      }}
    >
      <option value="">{placeholder}</option>
      {options.map((o) => (
        <option key={o} value={o} className="text-gray-900">
          {o}
        </option>
      ))}
      <option value={OTHER} className="text-gray-900">
        Other…
      </option>
    </select>
  );
}
