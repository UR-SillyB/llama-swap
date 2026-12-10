import { useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import { Languages, MessageSquare, Mic, Volume2 } from "lucide-react";
import { SpaceSidebar, type SpaceSidebarItem } from "@/components/layout/SpaceSidebar";
import { cn } from "@/lib/format";
import { ChatView } from "./ChatView";
import { TtsView } from "./TtsView";
import { AsrView } from "./AsrView";
import { TranslateView } from "./TranslateView";

const TABS = [
  { key: "chat", label: "对话", icon: MessageSquare },
  { key: "tts", label: "语音合成", icon: Volume2 },
  { key: "asr", label: "语音转文字", icon: Mic },
  { key: "translate", label: "即时翻译", icon: Languages },
] as const;

type TabKey = (typeof TABS)[number]["key"];

export function ChatPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const rawTab = searchParams.get("tab") ?? "chat";
  const tab: TabKey = useMemo(
    () => (TABS.some((t) => t.key === rawTab) ? (rawTab as TabKey) : "chat"),
    [rawTab],
  );

  const setTab = (key: TabKey) => {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.set("tab", key);
        return next;
      },
      { replace: true },
    );
  };

  const items: SpaceSidebarItem[] = TABS.map((t) => ({
    key: t.key,
    label: t.label,
    icon: t.icon,
    active: tab === t.key,
    onClick: () => setTab(t.key),
  }));

  return (
    <div className="flex-1 flex flex-col md:flex-row min-h-0">
      <SpaceSidebar title="对话与语音" items={items} />
      <div className={cn("flex-1 min-h-0 min-w-0", tab === "chat" ? "flex" : "hidden")}>
        <ChatView />
      </div>
      <div className={cn("flex-1 min-h-0 min-w-0", tab === "tts" ? "flex-1 overflow-y-auto" : "hidden")}>
        <TtsView />
      </div>
      <div className={cn("flex-1 min-h-0 min-w-0", tab === "asr" ? "flex-1 overflow-y-auto" : "hidden")}>
        <AsrView />
      </div>
      <div className={cn("flex-1 min-h-0 min-w-0", tab === "translate" ? "flex-1 overflow-y-auto" : "hidden")}>
        <TranslateView />
      </div>
    </div>
  );
}
