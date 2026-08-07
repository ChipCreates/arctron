import type { ReactNode } from "react";

interface StatCardProps {
  label: string;
  tone?: "cyan" | "mag" | "amber";
  className?: string;
  children: ReactNode;
}

// Shared label/value card shell used by the mobile stat row and both
// desktop side panels — each caller supplies its own value markup (plain
// text, a shield-icon row, a fill bar, ...) via children.
export default function StatCard({ label, tone = "cyan", className, children }: StatCardProps) {
  return (
    <div className={`stat-card stat-card-${tone}${className ? ` ${className}` : ""}`}>
      <div className="stat-card-label">{label}</div>
      <div className="stat-card-value">{children}</div>
    </div>
  );
}
