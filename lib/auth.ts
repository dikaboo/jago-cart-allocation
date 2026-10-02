export function employeeIdToAuthEmail(employeeId: string) {
  return `${employeeId.trim().toLowerCase()}@jago.local`;
}
