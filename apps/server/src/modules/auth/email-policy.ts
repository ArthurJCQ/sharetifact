/** True if the email's domain is `domain` or one of its subdomains. */
export function emailMatchesDomain(email: string, domain: string): boolean {
  const at = email.lastIndexOf("@");
  if (at < 1) return false;
  const emailDomain = email.slice(at + 1).toLowerCase();
  const d = domain.toLowerCase();
  return emailDomain === d || emailDomain.endsWith(`.${d}`);
}

/** Un email est autorisé si son domaine est dans la liste, ou en est un sous-domaine. */
export function isEmailAllowed(email: string, allowedDomains: readonly string[]): boolean {
  return allowedDomains.some((allowed) => emailMatchesDomain(email, allowed));
}
