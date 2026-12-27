export type Role = "owner" | "staff";
const STAFF = [
  "account", "medicine.view", "medicine.edit", "stock.view", "sale", "sale.view", "return",
  "customer", "customer.pay", "purchase.create", "purchase.view", "supplier.view", "supplier.create",
  "closing", "cash", "dashboard",
] as const;
const OWNER_ONLY = [
  "sale.void", "customer.opening", "customer.voidPayment", "cost.view", "price.edit", "stock.adjust",
  "purchase.void", "supplier.manage", "report", "users", "settings", "backup", "data", "audit", "licence",
] as const;
export type Permission = (typeof STAFF)[number] | (typeof OWNER_ONLY)[number];
export const PERMISSIONS: Record<Role, ReadonlySet<Permission>> = {
  staff: new Set<Permission>(STAFF),
  owner: new Set<Permission>([...STAFF, ...OWNER_ONLY]),
};
export const can = (role: Role, p: Permission) => PERMISSIONS[role].has(p);
