const GMAIL_COMPOSE_BASE = 'https://mail.google.com/mail/?view=cm&fs=1';

/**
 * Gmail's full-screen compose URL. Each value is percent-encoded rather than
 * form-encoded, so spaces stay spaces and a `+` in the body survives.
 */
export const buildGmailComposeUrl = ({ subject, body, to }: { subject: string; body: string; to?: string[] }) => {
  const parts = [GMAIL_COMPOSE_BASE];
  if (to?.length) parts.push(`to=${encodeURIComponent(to.join(','))}`);
  parts.push(`su=${encodeURIComponent(subject)}`, `body=${encodeURIComponent(body)}`);
  return parts.join('&');
};
