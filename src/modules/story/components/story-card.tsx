import type { StoryView } from "../queries";

// The story's year as one tall picture (1080×1920, a phone's story), drawn by next/og: flexbox only,
// every element with more than one child is a flex box. Text only, no covers or emoji: nothing is fetched.

export const STORY_CARD_SIZE = { width: 1080, height: 1920 };

const COLORS = { text: "#fff8ec", muted: "#f3d9b8", faint: "rgba(255, 248, 236, 0.35)", bar: "#fff8ec", barSoft: "rgba(255, 248, 236, 0.45)" };

const oneLine = { whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" } as const;

export function StoryCard({ view, host }: { view: StoryView; host: string }) {
  const personal = view.personal;
  if (!personal) return null;
  const most = Math.max(...personal.months, 1);
  const creator = personal.topCreators[0];
  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        padding: "96px 88px",
        color: COLORS.text,
        backgroundImage: "linear-gradient(170deg, #d97706 0%, #7c2d12 45%, #1c1917 100%)",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 16, fontSize: 34, color: COLORS.muted }}>
        <div style={{ width: 24, height: 24, borderRadius: 7, background: COLORS.text }} />
        Claquette
      </div>
      <div style={{ display: "flex", marginTop: 72, fontSize: 44, color: COLORS.muted, ...oneLine }}>{view.person.name}</div>
      <div style={{ display: "flex", fontSize: 150, lineHeight: 1, letterSpacing: -4 }}>{view.year}</div>

      <div style={{ display: "flex", alignItems: "flex-end", gap: 24, marginTop: 64 }}>
        <div style={{ display: "flex", fontSize: 220, lineHeight: 0.9, letterSpacing: -8 }}>{String(personal.watches)}</div>
        <div style={{ display: "flex", fontSize: 52, color: COLORS.muted, paddingBottom: 10 }}>kayıt</div>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 36, fontSize: 46 }}>
        {personal.types.slice(0, 4).map((type) => (
          <div key={type.slug} style={{ display: "flex", ...oneLine }}>
            {type.line}
          </div>
        ))}
      </div>

      <div style={{ display: "flex", alignItems: "flex-end", gap: 12, height: 240, marginTop: 72, borderBottom: `3px solid ${COLORS.faint}` }}>
        {personal.months.map((count, index) => (
          <div key={index} style={{ display: "flex", flex: 1, height: "100%", alignItems: "flex-end", justifyContent: "center" }}>
            {count > 0 ? (
              <div
                style={{
                  display: "flex",
                  width: 44,
                  height: `${(count / most) * 100}%`,
                  background: index === personal.busiestMonth?.index ? COLORS.bar : COLORS.barSoft,
                  borderRadius: "8px 8px 0 0",
                }}
              />
            ) : null}
          </div>
        ))}
      </div>
      <div style={{ display: "flex", gap: 12, marginTop: 12 }}>
        {personal.monthShorts.map((name, index) => (
          <div key={index} style={{ display: "flex", flex: 1, justifyContent: "center", fontSize: 22, color: COLORS.muted }}>
            {name}
          </div>
        ))}
      </div>

      {personal.topRated.length > 0 ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 14, marginTop: 72 }}>
          <div style={{ display: "flex", fontSize: 32, color: COLORS.muted }}>En sevdiklerin</div>
          {personal.topRated.slice(0, 3).map((item) => (
            <div key={item.id} style={{ display: "flex", alignItems: "baseline", gap: 24, fontSize: 42 }}>
              <div style={{ display: "flex", width: 130, color: COLORS.muted }}>{`${item.rating}/10`}</div>
              <div style={{ display: "flex", flex: 1, ...oneLine }}>{item.title}</div>
            </div>
          ))}
        </div>
      ) : null}

      <div style={{ display: "flex", flex: 1 }} />
      <div style={{ display: "flex", flexDirection: "column", gap: 12, fontSize: 34, color: COLORS.muted }}>
        {personal.streak ? <div style={{ display: "flex" }}>{`En uzun seri: ${personal.streak.days} gün üst üste`}</div> : null}
        {creator ? <div style={{ display: "flex", ...oneLine }}>{`En çok: ${creator.name} (${creator.count} öge)`}</div> : null}
        <div style={{ display: "flex", marginTop: 20, color: COLORS.faint }}>{host}</div>
      </div>
    </div>
  );
}
