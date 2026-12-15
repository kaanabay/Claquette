"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/fields";
import { TRAKT_MEDIA, type TraktMedia } from "../trakt";

/** "Trakt'a bağlan": what should come (films, series), then Trakt's own page to allow Claquette. */
export function TraktConnect() {
  const [media, setMedia] = useState<TraktMedia[]>(["movie", "tv"]);

  return (
    <form action="/api/connections/trakt/start" method="get" className="flex flex-col gap-3 text-sm">
      <fieldset className="flex flex-col gap-1.5">
        <legend className="mb-1 font-medium">Neler gelsin?</legend>
        {TRAKT_MEDIA.map((option) => (
          <label key={option.value} className="flex items-center gap-2.5">
            <Checkbox
              name="media"
              value={option.value}
              checked={media.includes(option.value)}
              onChange={(event) => {
                const on = event.currentTarget.checked;
                setMedia((current) => TRAKT_MEDIA.map((item) => item.value).filter((value) => (value === option.value ? on : current.includes(value))));
              }}
            />
            {option.label}
          </label>
        ))}
      </fieldset>
      <div>
        <Button type="submit" disabled={media.length === 0}>
          Trakt&apos;a bağlan
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        Trakt&apos;ın sayfasında Claquette&apos;e izin verirsin; şifren Claquette&apos;e gelmez. Bağladığın andan sonra izlediğin filmler ve
        bitirdiğin sezonlar gelir: bir sezon, son bölümünü izlediğin gün günlüğüne yazılır. Trakt&apos;a hiçbir şey yazılmaz.
      </p>
    </form>
  );
}
