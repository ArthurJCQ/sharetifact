/** Un email est autorisé si son domaine est dans la liste, ou en est un sous-domaine. */
export function isEmailAllowed(email: string, allowedDomains: readonly string[]): boolean {
  const at = email.lastIndexOf("@");
  if (at < 1) return false;
  const domain = email.slice(at + 1).toLowerCase();
  return allowedDomains.some((allowed) => {
    const d = allowed.toLowerCase();
    return domain === d || domain.endsWith(`.${d}`);
  });
}
