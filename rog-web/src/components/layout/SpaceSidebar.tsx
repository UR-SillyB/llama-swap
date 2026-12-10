import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { ChevronsLeft, ChevronsRight, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/format";

export interface SpaceSidebarItem {
  key: string;
  label: string;
  icon: LucideIcon;
  to?: string;
  active: boolean;
  onClick?: () => void;
  title?: string;
  badge?: ReactNode;
}

interface SpaceSidebarProps {
  title: string;
  items: SpaceSidebarItem[];
  footer?: ReactNode;
  storageKey?: string;
}

export function SpaceSidebar({ title, items, footer, storageKey = "rog-sidebar-collapsed" }: SpaceSidebarProps) {
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem(storageKey) === "1";
    } catch {
      return false;
    }
  });

  const toggle = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(storageKey, next ? "1" : "0");
      } catch {}
      return next;
    });
  };

  return (
    <>
      {/* 桌面端左侧栏 */}
      <aside
        className={cn(
          "hidden shrink-0 flex-col border-r border-sidebar-border bg-sidebar md:flex transition-[width] duration-200",
          collapsed ? "w-[60px]" : "w-[216px]",
        )}
      >
        <div className="flex items-center justify-between gap-1 px-3 py-3.5">
          {!collapsed && <span className="truncate text-sm font-semibold text-foreground">{title}</span>}
          <button
            type="button"
            onClick={toggle}
            className="rounded-md p-1.5 text-subtle-foreground transition-colors hover:bg-accent hover:text-foreground cursor-pointer"
            title={collapsed ? "展开侧栏" : "收起侧栏"}
          >
            {collapsed ? <ChevronsRight className="h-4 w-4" /> : <ChevronsLeft className="h-4 w-4" />}
          </button>
        </div>

        <nav className="flex flex-1 flex-col gap-0.5 overflow-y-auto px-2 pb-3" aria-label={title}>
          {items.map((item) => {
            const Icon = item.icon;
            const cls = cn(
              "flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] transition-colors w-full text-left cursor-pointer",
              item.active
                ? "bg-primary/12 text-primary font-semibold"
                : "font-medium text-muted-foreground hover:bg-accent hover:text-foreground",
            );
            const content = (
              <>
                <Icon className={cn("h-4 w-4 shrink-0", item.active && "text-primary")} />
                {!collapsed && <span className="truncate flex-1">{item.label}</span>}
                {!collapsed && item.badge}
              </>
            );
            if (item.to !== undefined) {
              return (
                <Link
                  key={item.key}
                  to={item.to}
                  title={item.title ?? item.label}
                  aria-current={item.active ? "page" : undefined}
                  className={cls}
                >
                  {content}
                </Link>
              );
            }
            return (
              <button
                key={item.key}
                type="button"
                onClick={item.onClick}
                title={item.title ?? item.label}
                aria-current={item.active ? "page" : undefined}
                className={cls}
              >
                {content}
              </button>
            );
          })}
        </nav>

        {!collapsed && footer && (
          <div className="border-t border-sidebar-border p-3 space-y-2">{footer}</div>
        )}
      </aside>

      {/* 移动端顶部紧凑横栏 */}
      <nav className="flex gap-1 overflow-x-auto border-b border-border bg-sidebar px-2 py-1.5 md:hidden" aria-label={title}>
        {items.map((item) => {
          const Icon = item.icon;
          const cls = cn(
            "flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs transition-colors whitespace-nowrap cursor-pointer",
            item.active
              ? "bg-primary/12 text-primary font-semibold"
              : "font-medium text-muted-foreground hover:text-foreground",
          );
          const content = (
            <>
              <Icon className="h-3.5 w-3.5" />
              {item.label}
              {item.badge}
            </>
          );
          if (item.to !== undefined) {
            return (
              <Link key={item.key} to={item.to} aria-current={item.active ? "page" : undefined} className={cls}>
                {content}
              </Link>
            );
          }
          return (
            <button key={item.key} type="button" onClick={item.onClick} aria-current={item.active ? "page" : undefined} className={cls}>
              {content}
            </button>
          );
        })}
      </nav>
    </>
  );
}
