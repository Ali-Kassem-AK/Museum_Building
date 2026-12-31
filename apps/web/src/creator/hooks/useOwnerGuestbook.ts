import { useCallback } from "react";
import type { GuestbookEntry } from "@our-museum/shared";
import {
  deleteOwnerGuestbookEntry,
  fetchUserGuestbookEntries,
  submitUserGuestbookEntry,
  updateOwnerAllowGuestbook,
  type RemotePublishRecord,
} from "../../lib/museumApiClient.js";
import type { CreatorDraft } from "../creatorDraft.js";

export interface UseOwnerGuestbookArgs {
  apiBaseUrl: string | null;
  remotePublish: RemotePublishRecord | null;
  applyNonUndoableDraft: (updater: (prev: CreatorDraft) => CreatorDraft) => void;
}

export function useOwnerGuestbook({
  apiBaseUrl,
  remotePublish,
  applyNonUndoableDraft,
}: UseOwnerGuestbookArgs) {
  const loadOwnerGuestbook = useCallback(
    async (defaultAllowGuestbook: boolean) => {
      let initialGuestbookEntries: GuestbookEntry[] = [];
      let initialAllowGuestbook = defaultAllowGuestbook;

      if (apiBaseUrl && remotePublish?.museumId) {
        const gbRes = await fetchUserGuestbookEntries(apiBaseUrl, remotePublish.museumId);
        if (gbRes.ok) {
          initialGuestbookEntries = gbRes.guestbookEntries;
          initialAllowGuestbook = gbRes.allowGuestbook;
        }
      }

      const guestbookActions =
        apiBaseUrl && remotePublish?.museumId
          ? {
              viewerRole: "host" as const,
              submitEntry: (slotId: string, text: string, color?: string) =>
                submitUserGuestbookEntry(apiBaseUrl, remotePublish.museumId, slotId, text, color),
              deleteEntry: (entryId: string) =>
                deleteOwnerGuestbookEntry(apiBaseUrl, remotePublish.museumId, entryId),
              refreshEntries: () => fetchUserGuestbookEntries(apiBaseUrl, remotePublish.museumId),
              toggleAllowGuestbook: async (allow: boolean) => {
                const res = await updateOwnerAllowGuestbook(apiBaseUrl, remotePublish.museumId, allow);
                if (res.ok) {
                  applyNonUndoableDraft((prev) => ({
                    ...prev,
                    allowGuestbook: res.allowGuestbook,
                    updatedAt: new Date().toISOString(),
                  }));
                }
                return res;
              },
            }
          : { viewerRole: "preview" as const };

      return { initialGuestbookEntries, initialAllowGuestbook, guestbookActions };
    },
    [apiBaseUrl, applyNonUndoableDraft, remotePublish],
  );

  return { loadOwnerGuestbook };
}
