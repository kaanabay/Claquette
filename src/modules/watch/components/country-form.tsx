"use client";

import { Check } from "lucide-react";
import { ActionForm } from "@/components/ui/action-form";
import { Label, NativeSelect } from "@/components/ui/fields";
import { SubmitButton } from "@/components/ui/submit-button";
import { useFieldId } from "@/components/ui/use-field-id";
import { saveCountryAction } from "../actions";

/**
 * "Ülke" on the account page: a country for "Nerede izlenir", or "Otomatik" (the connection's country
 * per request, else Türkiye). `automatic` names what "Otomatik" gives right now.
 */
export function CountryForm({
  saved,
  automatic,
  options,
}: {
  saved: string | null;
  automatic: string;
  options: { code: string; name: string }[];
}) {
  const fid = useFieldId();
  return (
    <ActionForm action={saveCountryAction} className="flex flex-col gap-3">
      <div className="flex flex-col gap-2">
        <Label htmlFor={fid("country")}>Ülke</Label>
        <NativeSelect id={fid("country")} name="country" defaultValue={saved ?? ""} className="sm:max-w-xs">
          <option value="">{`Otomatik: ${automatic}`}</option>
          {options.map((option) => (
            <option key={option.code} value={option.code}>
              {option.name}
            </option>
          ))}
        </NativeSelect>
      </div>
      <SubmitButton variant="outline" className="self-start">
        <Check /> Kaydet
      </SubmitButton>
    </ActionForm>
  );
}
