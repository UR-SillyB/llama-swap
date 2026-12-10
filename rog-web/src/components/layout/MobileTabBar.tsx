import { Link, useLocation } from "react-router-dom";
import { PRIMARY_SPACES } from "./GlobalTopbar";
import { cn } from "@/lib/format";

export function MobileTabBar() {
  const { pathname } = useLocation();
  const isSpaceActive = (path: string, exact: boolean) =>
    exact ? pathname === "/" || pathname === "" : pathname === path || pathname.startsWith(`${path}/`);

  return (
    <nav
      className="md:hidden fixed bottom-0 inset-x-0 z-40 h-14 border-t border-border bg-card/95 backdrop-blur-md grid grid-cols-5"
      aria-label="移动端底部导航"
    >
      {PRIMARY_SPACES.map(({ path, label, icon: Icon, exact }) => {
        const active = isSpaceActive(path, exact);
        return (
          <Link
            key={path}
            to={path}
            className={cn(
              "flex min-w-0 flex-col items-center justify-center gap-0.5 px-1 text-[11px] font-medium leading-4 transition-colors max-[319px]:px-0.5 max-[319px]:text-[10px]",
              active ? "text-primary" : "text-muted-foreground",
            )}
          >
            <Icon className="h-4.5 w-4.5 shrink-0" />
            <span className="whitespace-nowrap text-center">{label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
