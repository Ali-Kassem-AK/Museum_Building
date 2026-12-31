/**
 * Detects restricted in-app WebViews (Instagram, Facebook, TikTok, Messenger, Snapchat, Line,
 * WeChat, Twitter/X, LinkedIn, Android WebView, iOS non-Safari WebView) where Google blocks
 * OAuth sign-in (Phone Addendum: "Open this page in Safari or Chrome to sign in.").
 */
export function isRestrictedInAppBrowser(userAgent?: string): boolean {
  const ua =
    userAgent ??
    (typeof navigator !== "undefined" ? navigator.userAgent : "");
  if (!ua) return false;

  // Known social / chat in-app WebView tokens
  if (
    /\b(FBAN|FBAV|FB_IAB|FBIOS|Instagram|Line\/|MicroMessenger|WeChat|Snapchat|BytedanceWebview|Musical_ly|TikTok|LinkedInApp|Twitter|Telegram|WhatsApp|KAKAOTALK|Pinterest|Reddit|Slack|Discord)\b/i.test(
      ua,
    )
  ) {
    return true;
  }

  // Generic Android WebView (`; wv)` in UA)
  if (/Android/i.test(ua) && /;\s*wv\)/i.test(ua)) {
    return true;
  }

  // Generic iOS WebView: AppleWebKit on iPhone/iPad/iPod WITHOUT Safari/CriOS/FxiOS/EdgiOS/OPiOS
  if (
    /(iPhone|iPad|iPod)/i.test(ua) &&
    /AppleWebKit/i.test(ua) &&
    !/(Safari|CriOS|FxiOS|EdgiOS|OPiOS)/i.test(ua)
  ) {
    return true;
  }

  return false;
}
