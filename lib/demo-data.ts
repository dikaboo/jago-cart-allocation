export type UserRole = "REGULAR" | "DAILY" | "ADMIN";
export type CartStatus = "ACTIVE" | "UNAVAILABLE";

export type DemoUser = {
  employeeId: string;
  name: string;
  role: UserRole;
  status: "ACTIVE";
};

export type DemoCart = {
  cartNumber: string;
  status: CartStatus;
};

export const demoUsers: DemoUser[] = [
  { employeeId: "12345", name: "Andika", role: "REGULAR", status: "ACTIVE" },
  { employeeId: "12346", name: "Budi", role: "DAILY", status: "ACTIVE" },
  { employeeId: "12347", name: "Jalal", role: "DAILY", status: "ACTIVE" },
  { employeeId: "12348", name: "Jalul", role: "DAILY", status: "ACTIVE" },
  { employeeId: "admin01", name: "Admin", role: "ADMIN", status: "ACTIVE" },
];

export const demoCarts: DemoCart[] = Array.from({ length: 140 }, (_, index) => ({
  cartNumber: `BKS-${String(index + 1).padStart(3, "0")}`,
  status: "ACTIVE",
}));

export const demoSummary = {
  total: demoCarts.length,
  allocated: 0,
  available: demoCarts.length,
  unavailable: demoCarts.filter((cart) => cart.status === "UNAVAILABLE").length,
};
