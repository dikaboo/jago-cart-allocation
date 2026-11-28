export function canManageAdminRole(email: string | null | undefined) {
  const allowedEmails = (process.env.ADMIN_ROLE_ALLOWED_EMAILS ?? "")
    .split(",")
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean);

  return Boolean(email && allowedEmails.includes(email.toLowerCase()));
}
