import type { MessageKey } from "./i18n/index.js";

/**
 * Centralized error dictionary (Section 9).
 * Maps every known API, network, upload, share, guestbook, voice, realtime, and AI
 * error code to friendly i18n keys so raw status codes or stack traces never render.
 */
export interface FriendlyErrorEntry {
  titleKey: MessageKey;
  bodyKey: MessageKey;
  actionKey?: MessageKey;
}

const ERROR_DICTIONARY: Readonly<Record<string, FriendlyErrorEntry>> = {
  // Network & Offline
  OFFLINE: {
    titleKey: "guest.errOfflineTitle",
    bodyKey: "guest.errOfflineBody",
    actionKey: "action.retry",
  },
  NETWORK_ERROR: {
    titleKey: "guest.errOfflineTitle",
    bodyKey: "guest.errOfflineBody",
    actionKey: "action.retry",
  },
  TIMEOUT: {
    titleKey: "guest.errOfflineTitle",
    bodyKey: "guest.errOfflineBody",
    actionKey: "action.retry",
  },

  // Share & Publish
  NO_LAYOUT: {
    titleKey: "share.errGeneric",
    bodyKey: "creator.err.infeasibleLayout",
    actionKey: "action.retry",
  },
  MISSING_LOCAL_MEDIA: {
    titleKey: "share.errMissingMedia",
    bodyKey: "share.errMissingMedia",
    actionKey: "action.retry",
  },
  RECOVERY_STORAGE_UNAVAILABLE: {
    titleKey: "share.errStorageRequired",
    bodyKey: "share.errStorageRequired",
    actionKey: "action.retry",
  },
  RECOVERY_SAVE_FAILED: {
    titleKey: "share.errRecoveryFailed",
    bodyKey: "share.errRecoveryFailed",
    actionKey: "action.retry",
  },
  FILE_TOO_LARGE: {
    titleKey: "share.errFileTooLarge",
    bodyKey: "share.errFileTooLarge",
  },
  PROJECT_STORAGE_EXHAUSTED: {
    titleKey: "share.errQuotaExceeded",
    bodyKey: "share.errQuotaExceeded",
  },
  MUSEUM_QUOTA_EXCEEDED: {
    titleKey: "share.errQuotaExceeded",
    bodyKey: "share.errQuotaExceeded",
  },
  CANCELLED: {
    titleKey: "share.errCancelled",
    bodyKey: "share.errCancelled",
    actionKey: "action.retry",
  },
  VERIFY_FAILED: {
    titleKey: "share.errGeneric",
    bodyKey: "share.errGeneric",
    actionKey: "action.retry",
  },
  CREATE_FAILED: {
    titleKey: "share.errGeneric",
    bodyKey: "share.errGeneric",
    actionKey: "action.retry",
  },
  UPLOAD_URL_FAILED: {
    titleKey: "share.errGeneric",
    bodyKey: "share.errGeneric",
    actionKey: "action.retry",
  },
  MEDIA_UPLOAD_FAILED: {
    titleKey: "share.errGeneric",
    bodyKey: "share.errGeneric",
    actionKey: "action.retry",
  },
  STORAGE_PROVIDER_UNAVAILABLE: {
    titleKey: "guest.errOfflineTitle",
    bodyKey: "guest.errOfflineBody",
    actionKey: "action.retry",
  },
  MEDIA_FINALIZE_FAILED: {
    titleKey: "share.errGeneric",
    bodyKey: "share.errGeneric",
    actionKey: "action.retry",
  },
  SAVE_FAILED: {
    titleKey: "share.errGeneric",
    bodyKey: "share.errGeneric",
    actionKey: "action.retry",
  },
  SHARE_FAILED: {
    titleKey: "share.errGeneric",
    bodyKey: "share.errGeneric",
    actionKey: "action.retry",
  },
  REVOKE_FAILED: {
    titleKey: "share.errGeneric",
    bodyKey: "share.errGeneric",
    actionKey: "action.retry",
  },
  DELETE_FAILED: {
    titleKey: "share.errGeneric",
    bodyKey: "share.errGeneric",
    actionKey: "action.retry",
  },

  // Guest share inspection & passcode
  WRONG_PASSCODE: {
    titleKey: "guest.passcodeWrong",
    bodyKey: "guest.passcodeWrong",
  },
  PASSCODE_REQUIRED: {
    titleKey: "guest.passcodeTitle",
    bodyKey: "guest.passcodeSubtitle",
  },
  PASSCODE_RATE_LIMITED: {
    titleKey: "guest.passcodeRateLimited",
    bodyKey: "guest.passcodeRateLimited",
  },
  SHARE_INVALID: {
    titleKey: "guest.errInvalidTitle",
    bodyKey: "guest.errInvalidBody",
    actionKey: "guest.backHomeBtn",
  },
  SHARE_EXPIRED: {
    titleKey: "guest.errExpiredTitle",
    bodyKey: "guest.errExpiredBody",
    actionKey: "guest.backHomeBtn",
  },
  SHARE_REVOKED: {
    titleKey: "guest.errRevokedTitle",
    bodyKey: "guest.errRevokedBody",
    actionKey: "guest.backHomeBtn",
  },

  // Media upload processor codes
  UNSUPPORTED_TYPE: {
    titleKey: "creator.uploadErr.UNSUPPORTED_TYPE",
    bodyKey: "creator.uploadErr.UNSUPPORTED_TYPE",
  },
  UNSUPPORTED_VIDEO_CODEC: {
    titleKey: "creator.uploadErr.UNSUPPORTED_VIDEO_CODEC",
    bodyKey: "creator.uploadErr.UNSUPPORTED_VIDEO_CODEC",
  },
  DIMENSIONS_INVALID: {
    titleKey: "creator.uploadErr.DIMENSIONS_INVALID",
    bodyKey: "creator.uploadErr.DIMENSIONS_INVALID",
  },
  VIDEO_TOO_LONG: {
    titleKey: "creator.uploadErr.VIDEO_TOO_LONG",
    bodyKey: "creator.uploadErr.VIDEO_TOO_LONG",
  },
  DECODE_FAILED: {
    titleKey: "creator.uploadErr.DECODE_FAILED",
    bodyKey: "creator.uploadErr.DECODE_FAILED",
    actionKey: "creator.uploadRetry",
  },
  QUOTA_EXCEEDED: {
    titleKey: "creator.uploadErr.QUOTA_EXCEEDED",
    bodyKey: "creator.uploadErr.QUOTA_EXCEEDED",
  },
  WRITE_FAILED: {
    titleKey: "creator.uploadErr.WRITE_FAILED",
    bodyKey: "creator.uploadErr.WRITE_FAILED",
    actionKey: "creator.uploadRetry",
  },
  OPEN_FAILED: {
    titleKey: "creator.uploadErr.OPEN_FAILED",
    bodyKey: "creator.uploadErr.OPEN_FAILED",
    actionKey: "creator.uploadRetry",
  },
  READ_FAILED: {
    titleKey: "creator.uploadErr.READ_FAILED",
    bodyKey: "creator.uploadErr.READ_FAILED",
    actionKey: "creator.uploadRetry",
  },

  // Guestbook
  GUESTBOOK_DISABLED: {
    titleKey: "guestbook.errDisabled",
    bodyKey: "guestbook.errDisabled",
  },
  GUESTBOOK_FULL: {
    titleKey: "guestbook.errFull",
    bodyKey: "guestbook.errFull",
  },
  GUESTBOOK_RATE_LIMITED: {
    titleKey: "guestbook.errRateLimited",
    bodyKey: "guestbook.errRateLimited",
  },
  GUESTBOOK_INVALID: {
    titleKey: "guestbook.errInvalid",
    bodyKey: "guestbook.errInvalid",
  },
  GUESTBOOK_FAILED: {
    titleKey: "guestbook.errGeneric",
    bodyKey: "guestbook.errGeneric",
    actionKey: "action.retry",
  },
  GUESTBOOK_LIST_FAILED: {
    titleKey: "guestbook.errGeneric",
    bodyKey: "guestbook.errGeneric",
    actionKey: "action.retry",
  },

  // Realtime & Voice
  ROOM_FULL: {
    titleKey: "mp.disconnectedRoomFull",
    bodyKey: "mp.disconnectedRoomFull",
  },
  TICKET_FAILED: {
    titleKey: "mp.disconnectedOffline",
    bodyKey: "mp.disconnectedOffline",
    actionKey: "action.retry",
  },
  VOICE_UNAVAILABLE: {
    titleKey: "mp.voiceUnavailable",
    bodyKey: "mp.voiceUnavailable",
  },
  VOICE_QUOTA_EXCEEDED: {
    titleKey: "mp.voiceQuota",
    bodyKey: "mp.voiceQuota",
  },
  VOICE_PERMISSION_DENIED: {
    titleKey: "mp.voicePermDenied",
    bodyKey: "mp.voicePermDenied",
  },

  // AI Recommender
  AI_RATE_LIMITED: {
    titleKey: "ai.errorRateLimited",
    bodyKey: "ai.errorRateLimited",
    actionKey: "action.retry",
  },
  INVALID_AI_REQUEST: {
    titleKey: "ai.errorTooShort",
    bodyKey: "ai.errorTooShort",
  },
};

const DEFAULT_ERROR: FriendlyErrorEntry = {
  titleKey: "share.errGeneric",
  bodyKey: "share.errGeneric",
  actionKey: "action.retry",
};

/**
 * Resolves any API/network error code (never a raw error message or HTTP status)
 * into a safe, localized set of UI message keys.
 */
export function resolveFriendlyError(code: string | null | undefined): FriendlyErrorEntry {
  if (!code) return DEFAULT_ERROR;
  const normalized = code.trim().toUpperCase();
  return ERROR_DICTIONARY[normalized] ?? DEFAULT_ERROR;
}

export function getKnownErrorCodes(): readonly string[] {
  return Object.keys(ERROR_DICTIONARY);
}
