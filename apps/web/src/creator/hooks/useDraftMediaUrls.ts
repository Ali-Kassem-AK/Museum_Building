import { useEffect, useRef, useState } from "react";
import type { CreatorDraft } from "../creatorDraft.js";
import type { CreatorStorageAdapter } from "../storageAdapter.js";

/**
 * Manages ObjectURL lifecycles for artwork thumbnails/posters and voice notes,
 * revoking removed URLs outside React state updaters and revoking all URLs on unmount.
 */
export function useDraftMediaUrls(
  artworks: CreatorDraft["artworks"],
  voiceNotes: CreatorDraft["voiceNotes"],
  storage: CreatorStorageAdapter,
) {
  const [thumbUrls, setThumbUrls] = useState<Record<string, string>>({});
  const [voiceUrls, setVoiceUrls] = useState<Record<string, string>>({});
  const thumbUrlsRef = useRef<Record<string, string>>({});
  const voiceUrlsRef = useRef<Record<string, string>>({});

  useEffect(() => {
    let cancelled = false;
    const neededMediaIds = new Set(artworks.map((a) => a.mediaId));

    const revokedThumbIds: string[] = [];
    for (const [mId, url] of Object.entries(thumbUrlsRef.current)) {
      if (!neededMediaIds.has(mId)) {
        URL.revokeObjectURL(url);
        delete thumbUrlsRef.current[mId];
        revokedThumbIds.push(mId);
      }
    }
    if (revokedThumbIds.length > 0) {
      setThumbUrls((prev) => {
        const next = { ...prev };
        for (const mId of revokedThumbIds) delete next[mId];
        return next;
      });
    }

    for (const art of artworks) {
      if (thumbUrlsRef.current[art.mediaId]) continue;
      const variant = art.kind === "video" ? "poster" : "thumb";
      void storage
        .getMediaBlob(art.mediaId, variant)
        .then((blob) => {
          if (cancelled || !blob) return;
          if (thumbUrlsRef.current[art.mediaId]) return;
          const url = URL.createObjectURL(blob);
          thumbUrlsRef.current[art.mediaId] = url;
          setThumbUrls((prev) => ({ ...prev, [art.mediaId]: url }));
        })
        .catch(() => {
          // Non-fatal: fallback swatch remains displayed
        });
    }

    const neededVoiceIds = new Set(Object.values(voiceNotes).map((v) => v.mediaId));
    const revokedVoiceIds: string[] = [];
    for (const [vId, url] of Object.entries(voiceUrlsRef.current)) {
      if (!neededVoiceIds.has(vId)) {
        URL.revokeObjectURL(url);
        delete voiceUrlsRef.current[vId];
        revokedVoiceIds.push(vId);
      }
    }
    if (revokedVoiceIds.length > 0) {
      setVoiceUrls((prev) => {
        const next = { ...prev };
        for (const vId of revokedVoiceIds) delete next[vId];
        return next;
      });
    }

    for (const vn of Object.values(voiceNotes)) {
      if (voiceUrlsRef.current[vn.mediaId]) continue;
      void storage
        .getMediaBlob(vn.mediaId, "voice")
        .then((blob) => {
          if (cancelled || !blob) return;
          if (voiceUrlsRef.current[vn.mediaId]) return;
          const url = URL.createObjectURL(blob);
          voiceUrlsRef.current[vn.mediaId] = url;
          setVoiceUrls((prev) => ({ ...prev, [vn.mediaId]: url }));
        })
        .catch(() => {
          // Non-fatal
        });
    }

    return () => {
      cancelled = true;
    };
  }, [artworks, voiceNotes, storage]);

  useEffect(() => {
    return () => {
      for (const url of Object.values(thumbUrlsRef.current)) {
        URL.revokeObjectURL(url);
      }
      thumbUrlsRef.current = {};
      for (const url of Object.values(voiceUrlsRef.current)) {
        URL.revokeObjectURL(url);
      }
      voiceUrlsRef.current = {};
    };
  }, []);

  return { thumbUrls, voiceUrls };
}
