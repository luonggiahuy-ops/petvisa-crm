/** Hàm thuần cho thông báo CRM (không gọi mạng / D1), để kiểm thử bằng Node. */

export const TALLY_NEW_CUSTOMER_KIND = "tally_new_customer";

export function tallyNewCustomerDedupe(submissionId: string): string {
  return `tally_new_customer:${submissionId}`;
}

export function tallyNewCustomerCopy(name: string, phone?: string | null): { title: string; body: string } {
  const n = String(name || "Khách").trim() || "Khách";
  const p = String(phone || "").trim();
  return {
    title: `Khách mới: ${n}`,
    body: `SĐT: ${p || "chưa có"}. Nguồn: Form Tally`,
  };
}

export function notificationUrl(input: { caseId?: string | null; ticketId?: string | null; customerId?: string | null }): string {
  if (input.ticketId && input.caseId) return `/#tickets?ticket=${encodeURIComponent(input.ticketId)}&case=${encodeURIComponent(input.caseId)}`;
  if (input.ticketId) return `/#tickets?ticket=${encodeURIComponent(input.ticketId)}`;
  if (input.customerId) return `/#customers?open=${encodeURIComponent(input.customerId)}`;
  if (input.caseId) return `/#cases?open=${encodeURIComponent(input.caseId)}`;
  return "/#notifications";
}
