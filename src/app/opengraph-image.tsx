import { ImageResponse } from "next/og";

export const alt = "Meaning Atlas: A spinning hand-painted globe of memories, 2027 hopes, and visions of a good life";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const PIGMENT_DOTS = ["#C96846", "#3B6E8C", "#4B8573", "#DCA23C", "#B85D63", "#5A6394", "#3A787E"];

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          backgroundColor: "#F4F6F7",
          color: "#14252E",
          padding: "56px 72px",
          fontFamily: "Georgia, serif",
        }}
      >
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
            width: "520px",
            height: "100%",
            paddingTop: "12px",
            paddingBottom: "12px",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "14px" }}>
            <svg width="40" height="40" viewBox="0 0 32 32" fill="none">
              <path
                d="M8.4 19.28a4.55 4.55 0 0 1 9 -0.61Q12.9 18.53 8.4 19.28Z"
                fill="#DCA23C"
              />
              <circle cx="16" cy="16" r="13.5" stroke="#14252E" strokeWidth="1.7" />
              <path d="M3.3 20.4Q16 16.9 28.7 20.4" stroke="#14252E" strokeWidth="1.7" strokeLinecap="round" />
            </svg>
            <div
              style={{
                display: "flex",
                fontSize: "24px",
                color: "#14252E",
                letterSpacing: "-0.01em",
              }}
            >
              Meaning Machine
            </div>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
            <div
              style={{
                display: "flex",
                fontSize: "72px",
                lineHeight: 1.05,
                letterSpacing: "-0.025em",
                color: "#14252E",
              }}
            >
              Meaning Atlas
            </div>
            <div
              style={{
                display: "flex",
                fontSize: "26px",
                lineHeight: 1.4,
                color: "#4A5C66",
                fontFamily: "system-ui, sans-serif",
              }}
            >
              A world of lived memories, 2027 hopes, and visions of a good life in our own words.
            </div>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "16px" }}>
              {PIGMENT_DOTS.map((hex) => (
                <div
                  key={hex}
                  style={{
                    width: "16px",
                    height: "16px",
                    borderRadius: "999px",
                    backgroundColor: hex,
                  }}
                />
              ))}
            </div>
            <div
              style={{
                display: "flex",
                fontSize: "18px",
                color: "#4A5C66",
                fontFamily: "system-ui, sans-serif",
              }}
            >
              Memories · 2027 · Ideal Life
            </div>
          </div>
        </div>

        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            width: "490px",
            height: "490px",
          }}
        >
          <svg width="470" height="470" viewBox="0 0 470 470" fill="none">
            <circle cx="235" cy="242" r="214" fill="#14252E" fillOpacity="0.06" />
            <circle cx="235" cy="235" r="210" fill="#DCE6EC" />

            <ellipse cx="235" cy="235" rx="78" ry="210" stroke="#3E515C" strokeOpacity="0.2" strokeWidth="1.2" />
            <ellipse cx="235" cy="235" rx="154" ry="210" stroke="#3E515C" strokeOpacity="0.2" strokeWidth="1.2" />
            <ellipse cx="235" cy="235" rx="210" ry="72" stroke="#3E515C" strokeOpacity="0.2" strokeWidth="1.2" />
            <ellipse cx="235" cy="235" rx="210" ry="144" stroke="#3E515C" strokeOpacity="0.2" strokeWidth="1.2" />
            <line x1="25" y1="235" x2="445" y2="235" stroke="#3E515C" strokeOpacity="0.2" strokeWidth="1.2" />

            {/* Stylized matte gouache painted landmass washes */}
            <path
              d="M96 140C122 108 172 98 206 118C220 128 216 154 198 168C176 184 156 178 134 192C112 204 88 182 96 140Z"
              fill="#4B8573"
              fillOpacity="0.78"
              stroke="#3E515C"
              strokeWidth="1.6"
            />
            <path
              d="M236 114C284 96 350 116 382 158C398 180 396 220 374 240C350 262 310 258 286 242C264 228 228 212 222 184C216 158 216 124 236 114Z"
              fill="#DCA23C"
              fillOpacity="0.76"
              stroke="#3E515C"
              strokeWidth="1.6"
            />
            <path
              d="M312 162C342 154 374 176 380 208C384 228 364 248 340 248C316 248 298 226 298 200C298 180 300 166 312 162Z"
              fill="#C96846"
              fillOpacity="0.74"
            />
            <path
              d="M232 238C254 236 280 250 284 274C288 298 264 334 244 338C226 342 212 310 212 282C212 258 216 240 232 238Z"
              fill="#3A787E"
              fillOpacity="0.78"
              stroke="#3E515C"
              strokeWidth="1.6"
            />
            <path
              d="M118 228C152 220 186 242 190 278C194 316 168 364 138 370C114 374 96 334 94 294C92 258 98 234 118 228Z"
              fill="#FCFDFD"
              stroke="#3E515C"
              strokeWidth="1.6"
            />
            <path
              d="M332 296C358 286 388 302 390 326C392 348 368 366 342 360C320 356 314 306 332 296Z"
              fill="#3B6E8C"
              fillOpacity="0.7"
              stroke="#3E515C"
              strokeWidth="1.6"
            />

            <circle cx="235" cy="235" r="210" stroke="#3E515C" strokeWidth="2.4" />
            <circle cx="235" cy="235" r="214" stroke="#3E515C" strokeOpacity="0.18" strokeWidth="1" />
          </svg>
        </div>
      </div>
    ),
    { ...size },
  );
}
