import { useEffect, type ReactNode } from "react";
import { usePlatformStore } from "@/stores/platform";
import { GlobalTopbar } from "./GlobalTopbar";
import { CommandPalette } from "./CommandPalette";
import { MobileTabBar } from "./MobileTabBar";
import { Toaster } from "./Toaster";

export function AppShell({ children }: { children: ReactNode }) {
  const init = usePlatformStore((s) => s.init);

  useEffect(() => {
    return init();
  }, [init]);

  return (
    <div className="min-h-screen flex flex-col bg-background text-foreground">
      <GlobalTopbar />
      <main className="flex-1 flex flex-col min-h-0 pb-14 md:pb-0">{children}</main>
      <MobileTabBar />
      <CommandPalette />
      <Toaster />
    </div>
  );
}
