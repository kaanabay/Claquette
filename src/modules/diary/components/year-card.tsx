import { formatTitle } from "@/modules/media/titles";
import type { DiaryRow } from "../queries";
import { monthShort, type YearSummary } from "../year";

// The year as one picture to share (1080×1350, a phone's portrait post), drawn by next/og: flexbox only,
// every element with more than one child is a flex box. Text only, no covers or emoji: nothing is fetched.

export const YEAR_CARD_SIZE = { width: 1080, height: 1350 };

const COLORS = { background: "#faf8f3", foreground: "#2b2520", muted: "#7a6f66", primary: "#e9b53c", chart: "#c87b00", line: "#e6e0d6" };

const oneLine = { whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" } as const;

export function YearCard({
  name,
  typeLabel = null,
  summary,
  host,
}: {
  name: string;
  /** The one media type the card is about ("Film"); null for all of them. */
  typeLabel?: string | null;
  summary: YearSummary<DiaryRow>;
  host: string;
}) {
  const most = Math.max(...summary.months, 1);
  const types = summary.types
    .slice(0, 4)
    .map((type) => `${type.count} ${type.label.toLocaleLowerCase("tr-TR")}`)
    .join(" · ");
  const creator = summary.topCreators[0];
  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        padding: "72px 80px",
        background: COLORS.background,
        color: COLORS.foreground,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 14, fontSize: 30, color: COLORS.muted }}>
        <div style={{ width: 22, height: 22, borderRadius: 6, background: COLORS.primary }} />
        Claquette
      </div>
      <div style={{ display: "flex", marginTop: 48, fontSize: 40, color: COLORS.muted, ...oneLine }}>{typeLabel ? `${name} · ${typeLabel}` : name}</div>
      <div style={{ display: "flex", fontSize: 92, lineHeight: 1.05, letterSpacing: -2 }}>{`${summary.year} özeti`}</div>

      <div style={{ display: "flex", alignItems: "flex-end", gap: 20, marginTop: 40 }}>
        <div style={{ display: "flex", fontSize: 180, lineHeight: 0.9, letterSpacing: -6 }}>{String(summary.watches)}</div>
        <div style={{ display: "flex", fontSize: 44, color: COLORS.muted, paddingBottom: 8 }}>kayıt</div>
      </div>
      <div style={{ display: "flex", marginTop: 20, fontSize: 36, ...oneLine }}>{types}</div>

      <div style={{ display: "flex", alignItems: "flex-end", gap: 10, height: 200, marginTop: 52, borderBottom: `2px solid ${COLORS.line}` }}>
        {summary.months.map((count, index) => (
          <div key={index} style={{ display: "flex", flex: 1, height: "100%", alignItems: "flex-end", justifyContent: "center" }}>
            {count > 0 ? (
              <div style={{ display: "flex", width: 40, height: `${(count / most) * 100}%`, background: COLORS.chart, borderRadius: "6px 6px 0 0" }} />
            ) : null}
          </div>
        ))}
      </div>
      <div style={{ display: "flex", gap: 10, marginTop: 10 }}>
        {summary.months.map((_, index) => (
          <div key={index} style={{ display: "flex", flex: 1, justifyContent: "center", fontSize: 20, color: COLORS.muted }}>
            {monthShort(index)}
          </div>
        ))}
      </div>

      {summary.topRated.length > 0 ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 12, marginTop: 52 }}>
          <div style={{ display: "flex", fontSize: 28, color: COLORS.muted }}>En yüksek puanlar</div>
          {summary.topRated.slice(0, 3).map((row) => (
            <div key={row.key} style={{ display: "flex", alignItems: "baseline", gap: 20, fontSize: 36 }}>
              <div style={{ display: "flex", width: 110, color: COLORS.chart }}>{`${row.rating}/10`}</div>
              <div style={{ display: "flex", flex: 1, ...oneLine }}>{formatTitle(row.media)}</div>
            </div>
          ))}
        </div>
      ) : null}

      <div style={{ display: "flex", flex: 1 }} />
      <div style={{ display: "flex", justifyContent: "space-between", gap: 24, fontSize: 28, color: COLORS.muted }}>
        <div style={{ display: "flex", ...oneLine }}>{creator ? `En çok: ${creator.name} (${creator.count} öge)` : ""}</div>
        <div style={{ display: "flex" }}>{host}</div>
      </div>
    </div>
  );
}
