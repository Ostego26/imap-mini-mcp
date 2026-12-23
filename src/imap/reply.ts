/**
 * Pure helpers for building reply drafts: recipients, subject and threading
 * headers. No IMAP access here, so everything can be unit-tested directly.
 */

/**
 * Split an address list header value into its individual mailboxes, e.g.
 * 'a@example.com, "Doe, Jane" <j@example.com>' gives two entries. Commas
 * inside quotes, angle brackets or comments do not split. Empty entries are
 * dropped.
 */
export function splitAddressList(value: string | undefined): string[] {
  if (!value) return [];
  const parts: string[] = [];
  let current = "";
  let inQuotes = false;
  let angleDepth = 0;
  let commentDepth = 0;

  for (let i = 0; i < value.length; i++) {
    const ch = value[i];
    if (inQuotes) {
      current += ch;
      if (ch === "\\" && i + 1 < value.length) {
        current += value[++i];
      } else if (ch === '"') {
        inQuotes = false;
      }
      continue;
    }
    if (ch === '"') inQuotes = true;
    else if (ch === "<") angleDepth++;
    else if (ch === ">" && angleDepth > 0) angleDepth--;
    else if (ch === "(") commentDepth++;
    else if (ch === ")" && commentDepth > 0) commentDepth--;
    else if (ch === "," && angleDepth === 0 && commentDepth === 0) {
      if (current.trim()) parts.push(current.trim());
      current = "";
      continue;
    }
    current += ch;
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

/**
 * Bare, lower-cased address of a single mailbox, for comparisons.
 * "Jane Doe <Jane@Example.com>" -> "jane@example.com".
 */
export function addressOf(mailbox: string): string {
  const angle = mailbox.match(/<([^<>]*)>\s*$/);
  const addr = angle ? angle[1] : mailbox.replace(/\([^()]*\)/g, "");
  return addr.trim().replace(/^"|"$/g, "").toLowerCase();
}

/**
 * Subject for a reply: the original subject with exactly one "Re: " prefix.
 * Existing prefixes are matched case-insensitively ("RE:", "re :"), so a
 * reply to "RE: Budget" becomes "Re: Budget", not "Re: RE: Budget".
 */
export function replySubject(subject: string): string {
  let s = subject;
  let m: RegExpMatchArray | null;
  while ((m = s.match(/^\s*re\s*:\s*/i))) {
    s = s.slice(m[0].length);
  }
  return `Re: ${s}`;
}

export interface ReplySource {
  from: string;
  to: string;
  cc?: string;
  replyTo?: string;
}

export interface ReplyRecipients {
  to: string[];
  cc: string[];
}

/**
 * Work out who a reply goes to.
 *
 * - To is the original Reply-To if present, otherwise From.
 * - With replyAll, Cc is the original To + Cc.
 * - The user's own addresses are removed everywhere, comparing bare
 *   addresses case-insensitively, and nobody appears twice.
 * - If the original was sent by the user (To would be empty after removing
 *   the user), the reply goes to the original's recipients instead: its To
 *   stays To and, with replyAll, its Cc stays Cc. A message the user sent
 *   only to themselves is answered to themselves.
 */
export function replyRecipients(
  original: ReplySource,
  selfAddresses: string[],
  replyAll: boolean
): ReplyRecipients {
  const self = new Set(
    selfAddresses.map(addressOf).filter((a) => a !== "")
  );
  const seen = new Set<string>();

  const take = (list: string[]): string[] => {
    const out: string[] = [];
    for (const mailbox of list) {
      const addr = addressOf(mailbox);
      // Skip empty groups such as "undisclosed-recipients:;"
      if (!addr.includes("@") || self.has(addr) || seen.has(addr)) continue;
      seen.add(addr);
      out.push(mailbox);
    }
    return out;
  };

  const replyTo = splitAddressList(original.replyTo);
  let to = take(replyTo.length > 0 ? replyTo : splitAddressList(original.from));

  if (to.length === 0) {
    // The original came from the user: follow up with its recipients.
    to = take(splitAddressList(original.to));
    const cc = replyAll ? take(splitAddressList(original.cc)) : [];
    if (to.length === 0) {
      // A note to self: reply to the user rather than to nobody.
      to = splitAddressList(replyTo.length > 0 ? original.replyTo : original.from);
    }
    return { to, cc };
  }

  const cc = replyAll
    ? take([...splitAddressList(original.to), ...splitAddressList(original.cc)])
    : [];
  return { to, cc };
}

/**
 * References header for a reply: the original's References chain followed by
 * the original's Message-ID, without duplicates (RFC 5322 section 3.6.4).
 */
export function replyReferences(
  originalReferences: string | undefined,
  originalMessageId: string
): string {
  const refs: string[] = [];
  for (const token of (originalReferences || "").split(/\s+/)) {
    if (token && !refs.includes(token)) refs.push(token);
  }
  const mid = originalMessageId.trim();
  if (mid && !refs.includes(mid)) refs.push(mid);
  return refs.join(" ");
}
