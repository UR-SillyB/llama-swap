import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import {
  Activity,
  Layers,
  LayoutDashboard,
  Plug,
  ScrollText,
  Settings,
  Terminal,
} from "lucide-react";
import { SpaceSidebar, type SpaceSidebarItem } from "@/components/layout/SpaceSidebar";
import { usePlatformStore } from "@/stores/platform";
import { ActivityTab } from "./ActivityTab";
import { DeveloperTab } from "./DeveloperTab";
import { LogsTab } from "./LogsTab";
import { ModelsTab } from "./ModelsTab";
import { MonitorTab } from "./MonitorTab";
import { SettingsTab } from "./SettingsTab";
import { OverviewTab } from "./OverviewTab";

export function OpsLayout() {
  const activeAlerts = usePlatformStore((s) => s.alerts?.active_count ?? 0);
  const { pathname } = useLocation();

  const alertBadge =
    activeAlerts > 0 ? (
      <span className="ml-auto inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-semibold text-white tabular-nums">
        {activeAlerts > 99 ? "99+" : activeAlerts}
      </span>
    ) : undefined;

  const items: SpaceSidebarItem[] = [
    { key: "overview", to: "/ops", label: "运行总览", icon: LayoutDashboard, active: pathname === "/ops" || pathname === "/ops/" },
    { key: "models", to: "/ops/models", label: "模型调度", icon: Layers, active: pathname.startsWith("/ops/models") },
    { key: "monitor", to: "/ops/monitor", label: "算力与监控", icon: Activity, active: pathname.startsWith("/ops/monitor"), badge: alertBadge },
    { key: "activity", to: "/ops/activity", label: "请求与诊断", icon: ScrollText, active: pathname.startsWith("/ops/activity") },
    { key: "logs", to: "/ops/logs", label: "运行日志", icon: Terminal, active: pathname.startsWith("/ops/logs") },
    { key: "developer", to: "/ops/developer", label: "接入与调试", icon: Plug, active: pathname.startsWith("/ops/developer") },
    { key: "settings", to: "/ops/settings", label: "系统设置", icon: Settings, active: pathname.startsWith("/ops/settings") },
  ];

  return (
    <div className="flex min-h-0 flex-1 flex-col md:flex-row">
      <SpaceSidebar title="运维控制台" items={items} />
      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        <Routes>
          <Route index element={<OverviewTab />} />
          <Route path="models" element={<ModelsTab />} />
          <Route path="monitor" element={<MonitorTab />} />
          <Route path="activity" element={<ActivityTab />} />
          <Route path="logs" element={<LogsTab />} />
          <Route path="developer" element={<DeveloperTab />} />
          <Route path="settings" element={<SettingsTab />} />
          <Route path="*" element={<Navigate to="/ops" replace />} />
        </Routes>
      </div>
    </div>
  );
}
