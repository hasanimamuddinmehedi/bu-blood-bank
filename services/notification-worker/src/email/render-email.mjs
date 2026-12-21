import { resolveEmailLocale } from "./language-resolver.mjs";
import { getNotificationTemplate } from "./template-registry.mjs";

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function isValidApplicationOrigin(value) {
  if (typeof value !== "string" || !value.trim()) return false;
  try {
    const url = new URL(value);
    const isLoopback = ["localhost", "127.0.0.1", "::1"].includes(url.hostname);
    return (url.protocol === "https:" || (url.protocol === "http:" && isLoopback))
      && !url.username
      && !url.password
      && url.pathname === "/"
      && !url.search
      && !url.hash;
  } catch {
    return false;
  }
}

const membershipActionPaths = Object.freeze({
  "Membership application received": "/auth/pending",
  "Membership approved": "/dashboard",
  "Membership rejected": "/auth/membership-status?status=rejected",
  "Membership suspended": "/auth/membership-status?status=suspended",
  "Membership restored": "/dashboard",
  "Membership status updated": "/auth/pending",
});

function getActionUrl(appOrigin, notificationType, notificationTitle) {
  if (appOrigin === undefined || appOrigin === null || appOrigin === "") {
    return { valid: true, url: null };
  }
  if (!isValidApplicationOrigin(appOrigin)) return { valid: false, url: null };
  const actionPath = notificationType === "membership"
    && Object.hasOwn(membershipActionPaths, notificationTitle)
    ? membershipActionPaths[notificationTitle]
    : "/notifications";
  return {
    valid: true,
    url: new URL(actionPath, appOrigin).toString(),
  };
}

export function renderNotificationEmail({
  notificationType,
  notificationTitle,
  locale: storedLocale,
  recipientName,
  appOrigin,
}) {
  const locale = resolveEmailLocale(storedLocale);
  const template = getNotificationTemplate(notificationType, notificationTitle, locale);
  if (!template) return { ok: false, code: "unsupported_notification_type" };

  const action = getActionUrl(appOrigin, notificationType, notificationTitle);
  if (!action.valid) return { ok: false, code: "invalid_app_origin" };

  const greetingName = typeof recipientName === "string"
    ? recipientName.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 120)
    : "";
  const greeting = locale === "bn"
    ? `প্রিয়${greetingName ? ` ${greetingName}` : ""},`
    : `Hello${greetingName ? ` ${greetingName}` : ""},`;
  const actionLabel = locale === "bn" ? "বিজ্ঞপ্তি দেখুন" : "Open notification center";
  const statusLabel = locale === "bn"
    ? `অবস্থা: ${template.statusLabel}`
    : `Status: ${template.statusLabel}`;
  const footer = locale === "bn"
    ? "Bandarban University · এটি একটি স্বয়ংক্রিয় বার্তা।"
    : "Bandarban University · This is an automated message.";
  const subject = `${template.title} | BU Blood Bank`;
  const textContent = [
    "BU Blood Bank",
    "Bandarban University",
    "",
    greeting,
    "",
    template.title,
    statusLabel,
    template.body,
    ...(action.url ? ["", `${actionLabel}: ${action.url}`] : []),
    "",
    footer,
  ].join("\n");
  const actionMarkup = action.url
    ? `<tr><td align="center" style="padding:24px 0 8px"><a href="${escapeHtml(action.url)}" role="button" aria-label="${escapeHtml(actionLabel)}" style="display:inline-block;background:#123C32;color:#ffffff;text-decoration:none;padding:13px 22px;border-radius:6px;font-weight:700">${escapeHtml(actionLabel)}</a></td></tr>`
    : "";
  const statusColor = template.tone === "crimson" ? "#A51C30" : "#123C32";
  const statusMarkup = `<p role="status" aria-label="${escapeHtml(statusLabel)}" style="display:inline-block;margin:0 0 16px;padding:6px 10px;border-radius:999px;background:${statusColor};color:#ffffff;font-size:13px;font-weight:700;line-height:1.4">${escapeHtml(template.statusLabel)}</p>`;

  const htmlContent = `<!doctype html>
<html lang="${locale}">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${escapeHtml(subject)}</title>
  </head>
  <body style="margin:0;padding:0;background:#f3f5f4;color:#26332f;font-family:Arial,'Noto Sans Bengali',sans-serif">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:#f3f5f4;padding:24px 12px">
      <tr><td align="center">
        <table role="presentation" width="600" cellspacing="0" cellpadding="0" border="0" style="width:100%;max-width:600px;background:#ffffff;border-radius:10px;overflow:hidden">
          <tr><td style="height:4px;background:#A51C30;font-size:0;line-height:0">&nbsp;</td></tr>
          <tr><td style="background:#123C32;padding:22px 28px;color:#ffffff">
            <strong style="font-size:20px;line-height:1.4">BU Blood Bank</strong>
            <div style="font-size:13px;line-height:1.5;color:#e5efeb">Bandarban University</div>
          </td></tr>
          <tr><td style="padding:30px 28px 20px">
            <p style="margin:0 0 18px;font-size:16px;line-height:1.6">${escapeHtml(greeting)}</p>
            ${statusMarkup}
            <h1 style="margin:0 0 14px;color:#123C32;font-size:24px;line-height:1.35">${escapeHtml(template.title)}</h1>
            <p style="margin:0;font-size:16px;line-height:1.7">${escapeHtml(template.body)}</p>
          </td></tr>
          ${actionMarkup}
          <tr><td style="padding:20px 28px 26px;color:#60716b;font-size:13px;line-height:1.6;border-top:1px solid #e8eeeb">
            ${escapeHtml(footer)}
          </td></tr>
        </table>
      </td></tr>
    </table>
  </body>
</html>`;

  return {
    ok: true,
    email: { subject, textContent, htmlContent },
  };
}
