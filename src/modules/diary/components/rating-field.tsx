"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";

/**
 * A 1–10 rating inside a form (the same scale as the shared lists' "Puanın"): a tap picks, a tap on
 * the picked one or "Yok" clears. The value goes with the form as `name` (empty when none), and to
 * `onChange` for forms that are not sent as FormData.
 */
export function RatingField({
  name,
  defaultValue = null,
  onChange,
  label = "Puan",
}: {
  name?: string;
  defaultValue?: number | null;
  onChange?: (value: number | null) => void;
  label?: string;
}) {
  const [value, setValue] = useState<number | null>(defaultValue);

  function pick(next: number | null) {
    setValue(next);
    onChange?.(next);
  }

  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-2 text-sm font-medium">
        {label} <span className="font-normal text-muted-foreground">{value ? `${value}/10` : "(isteğe bağlı, 1–10)"}</span>
      </legend>
      {name ? <input type="hidden" name={name} value={value ?? ""} /> : null}
      <div className="flex flex-wrap gap-1">
        {Array.from({ length: 10 }, (_, i) => i + 1).map((option) => (
          <Button
            key={option}
            type="button"
            size="sm"
            className="w-8 px-0"
            variant={value === option ? "default" : (value ?? 0) > option ? "secondary" : "outline"}
            aria-pressed={value === option}
            aria-label={`${option} puan`}
            onClick={() => pick(value === option ? null : option)}
          >
            {option}
          </Button>
        ))}
        {value ? (
          <Button type="button" size="sm" variant="ghost" onClick={() => pick(null)}>
            Yok
          </Button>
        ) : null}
      </div>
    </fieldset>
  );
}
