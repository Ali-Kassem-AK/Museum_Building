import { useCallback } from "react";
import type { GuestbookEntry } from "@our-museum/shared";
import {
  deleteOwnerGuestbookEntry,
  fetchOwnerGuestbookEntries,
  submitOwnerGuestbookEntry,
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

      if (apiBaseUrl && remotePublish) {
        const gbRes = await fetchOwnerGuestbookEntries(
          apiBaseUrl,
          remotePublish.museumId,
          remotePublish.ownerToken,
        );
        if (gbRes.ok) {
          initialGuestbookEntries = gbRes.guestbookEntries;
          initialAllowGuestbook = gbRes.allowGuestbook;
        }
      }

      const guestbookActions =
        apiBaseUrl && remotePublish
          ? {
              viewerRole: "host" as const,
              submitEntry: (slotId: string, text: string, color?: string) =>
                submitOwnerGuestbookEntry(
                  apiBaseUrl,
                  remotePublish.museumId,
                  remotePublish.ownerToken,
                  slotId,
                  text,
                  color,
                ),
              deleteEntry: (entryId: string) =>
                deleteOwnerGuestbookEntry(
                  apiBaseUrl,
                  remotePublish.museumId,
                  remotePublish.ownerToken,
                  entryId,
                ),
              refreshEntries: () =>
                fetchOwnerGuestbookEntries(
                  apiBaseUrl,
                  remotePublish.museumId,
                  remotePublish.ownerToken,
                ),
              toggleAllowGuestbook: async (allow: boolean) => {
                const res = await updateOwnerAllowGuestbook(
                  apiBaseUrl,
                  remotePublish.museumId,
                  remotePublish.ownerToken,
                  allow,
                );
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
