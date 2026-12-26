import { memo } from "react";
import type { AvatarHairStyleId, AvatarOutfitId } from "@our-museum/shared";

/**
 * Crisp static SVG line-art silhouette thumbnails for hair & outfit style tiles (Section 7.4).
 * Uses `currentColor` + 1.5px stroke matching Lucide and the quiet private gallery aesthetic.
 */

export const HairStyleThumb = memo(function HairStyleThumb({ id }: { id: AvatarHairStyleId }) {
  return (
    <svg
      viewBox="0 0 40 40"
      width="32"
      height="32"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {/* Head oval */}
      <ellipse cx="20" cy="23" rx="7.5" ry="9" />
      {id === "m-buzz" && <path d="M12.8 20.5c.6-5.2 3.5-8 7.2-8s6.6 2.8 7.2 8" />}
      {id === "m-short-crop" && (
        <>
          <path d="M12.5 20.5c0-6.5 3.3-9.8 7.5-9.8s7.5 3.3 7.5 9.8" />
          <path d="M13.5 16.5c2.2-1.5 4.4-2 6.5-2s4.3.5 6.5 2" />
        </>
      )}
      {id === "m-side-part" && (
        <>
          <path d="M12.5 20c0-6.2 3.4-9.8 8.2-9.8 4.4 0 6.8 3.2 6.8 9.8" />
          <path d="M14.5 13.5c3.2 3.5 8 3 12.2 1.2" />
        </>
      )}
      {id === "m-curly" && (
        <path d="M12 20c-1.5-2.5-.4-6 2.2-6.8.8-2.8 3.8-4 5.8-2.8 2-1.2 5 0 5.8 2.8 2.6.8 3.7 4.3 2.2 6.8" />
      )}
      {id === "m-waves-medium" && (
        <>
          <path d="M11 24.5c-1-4.5 0-12 9-13.5 9 1.5 10 9 9 13.5" />
          <path d="M12.5 16.5c2.5-2 6-2 7.5-.8 1.5-1.2 5-1.2 7.5.8" />
        </>
      )}
      {id === "f-long-straight" && (
        <>
          <path d="M12 34V18c0-5 3.5-8 8-8s8 3 8 8v16" />
          <path d="M10 34l1.5-14M30 34l-1.5-14" />
        </>
      )}
      {id === "f-bob" && (
        <>
          <path d="M11.5 28c-1-3-1-10.5 1-14 1.6-2.8 4.5-4 7.5-4s5.9 1.2 7.5 4c2 3.5 2 11 1 14-1.5 1-3 1.2-4 1" />
          <path d="M11.5 28c1.5 1 3 1.2 4 1" />
        </>
      )}
      {id === "f-ponytail" && (
        <>
          <path d="M12.5 20.5c0-6 3.3-9 7.5-9s7.5 3 7.5 9" />
          <path d="M26 14c3.8-.5 6.5 2.5 6.5 7.5 0 3.5-1.2 6.5-2.8 9" />
          <path d="M26 15.5c2.2 1 3.4 3.5 3.4 7" />
        </>
      )}
      {id === "f-curly-full" && (
        <>
          <path d="M10.5 30.5c-2.5-1.8-2.8-5.5-1.2-7.5-1.8-2.5-.8-6.5 2.2-8 .6-3 3.5-5 6.2-4 1.4-1.4 3.2-1.4 4.6 0 2.7-1 5.6 1 6.2 4 3 1.5 4 5.5 2.2 8 1.6 2 1.3 5.7-1.2 7.5" />
        </>
      )}
      {id === "f-bun" && (
        <>
          <path d="M12.5 21c0-5.8 3.3-8.8 7.5-8.8s7.5 3 7.5 8.8" />
          <circle cx="20" cy="8.8" r="3.6" />
        </>
      )}
      {id === "f-hijab" && (
        <>
          <path d="M10.5 34c.5-7 1-14 2-18.5C13.8 11.2 16.5 9.5 20 9.5s6.2 1.7 7.5 6c1 4.5 1.5 11.5 2 18.5" />
          <path d="M12.6 25c2.2 3.2 4.8 4.6 7.4 4.6s5.2-1.4 7.4-4.6" />
          <path d="M13 17.5c2.2-2.2 4.5-3 7-3s4.8.8 7 3" />
        </>
      )}
    </svg>
  );
});

export const OutfitStyleThumb = memo(function OutfitStyleThumb({ id }: { id: AvatarOutfitId }) {
  return (
    <svg
      viewBox="0 0 40 40"
      width="32"
      height="32"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {id === "m-knit-trousers" && (
        <>
          <path d="M13 10l3.5-2h7L27 10l4 6-3 2-2-3.5V24H14v-9.5L12 18l-3-2 4-6z" />
          <path d="M15 24v11M25 24v11M20 27v8" />
        </>
      )}
      {id === "m-blazer" && (
        <>
          <path d="M13 9l4-1.5 3 7.5 3-7.5 4 1.5 4 7-3 2-2-4V25H14V14l-2 4-3-2 4-7z" />
          <path d="M20 15v10M15 25v10M25 25v10" />
        </>
      )}
      {id === "m-shirt-rolled" && (
        <>
          <path d="M14 9l3-1.5 3 3 3-3 3 1.5 3.5 4.5-2.5 2-2-2.5V24H15V13l-2 2.5-2.5-2L14 9z" />
          <path d="M20 11v13M15 24v11M25 24v11" />
        </>
      )}
      {id === "m-long-coat" && (
        <>
          <path d="M13 8.5l4-1.5 3 5.5 3-5.5 4 1.5 4 7.5-3 1.5-2-3.5 1 17H13l1-17-2 3.5-3-1.5 4-7.5z" />
          <path d="M20 12.5V31M16 31v4M24 31v4" />
        </>
      )}
      {id === "m-hoodie" && (
        <>
          <path d="M15 8.5c1.5-2 8.5-2 10 0l6 7.5-3 2-2-3.5V24H14v-9.5L12 18l-3-2 6-7.5z" />
          <path d="M16.5 19h7v4h-7zM15 24v11M25 24v11" />
        </>
      )}
      {id === "f-midi-dress" && (
        <>
          <path d="M15 9l5 2 5-2 4 5-2.5 2-2-2.5L23 19l4 13H13l4-13-1.5-5.5-2 2.5-2.5-2 4-5z" />
          <path d="M16.5 19h7M17 32v3M23 32v3" />
        </>
      )}
      {id === "f-blouse-trousers" && (
        <>
          <path d="M14 9.5l3-1.5 3 2.5 3-2.5 3 1.5 4 5.5-2.5 2-2-3V22H14.5v-8l-2 3-2.5-2 4-5.5z" />
          <path d="M15 22l-1 13M25 22l1 13M20 26v9" />
        </>
      )}
      {id === "f-long-coat" && (
        <>
          <path d="M14 8.5l3.5-1.5 2.5 5 2.5-5 3.5 1.5 4 7-2.5 1.5-2-3.5L27 32H13l1.5-18.5-2 3.5-2.5-1.5 4-7z" />
          <path d="M15.5 20h9M17 32v3M23 32v3" />
        </>
      )}
      {id === "f-knit-skirt" && (
        <>
          <path d="M14 9.5l3-1.5h6l3 1.5 4 5.5-2.5 2-2-3V20H14.5v-6l-2 3-2.5-2 4-5.5z" />
          <path d="M14.5 20l-2.5 11h16l-2.5-11M17 31v4M23 31v4" />
        </>
      )}
      {id === "f-abaya-modern" && (
        <>
          <path d="M15 8.5h10l5.5 8.5-3.5 2-2-4L28 34H12l3-19-2 4-3.5-2 5.5-8.5z" />
          <path d="M20 9v25" />
        </>
      )}
    </svg>
  );
});
