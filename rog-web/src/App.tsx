import { useEffect, useState } from "react";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { AppShell } from "@/components/layout/AppShell";
import { HomePage } from "@/pages/home/HomePage";
import { ChatPage } from "@/pages/chat/ChatPage";
import { StudioPage } from "@/pages/studio/StudioPage";
import { DocsPage } from "@/pages/docs/DocsPage";
import { OpsLayout } from "@/pages/ops/OpsLayout";

function WorkspaceRouter() {
  const { pathname } = useLocation();
  const inChat = pathname === "/chat" || pathname.startsWith("/chat/");
  const inStudio = pathname === "/studio" || pathname.startsWith("/studio/");
  const inDocs = pathname === "/docs" || pathname.startsWith("/docs/");

  // Mount heavy stateful workspaces on first visit and keep them alive across
  // space switches so active LLM streams, Studio jobs, and Doc uploads never drop.
  const [visited, setVisited] = useState({ chat: inChat, studio: inStudio, docs: inDocs });

  useEffect(() => {
    setVisited((prev) => {
      if (
        (inChat && !prev.chat) ||
        (inStudio && !prev.studio) ||
        (inDocs && !prev.docs)
      ) {
        return {
          chat: prev.chat || inChat,
          studio: prev.studio || inStudio,
          docs: prev.docs || inDocs,
        };
      }
      return prev;
    });
  }, [inChat, inStudio, inDocs]);

  return (
    <AppShell>
      {visited.chat && (
        <div className={inChat ? "flex-1 flex flex-col min-h-0" : "hidden"}>
          <ChatPage />
        </div>
      )}
      {visited.studio && (
        <div className={inStudio ? "flex-1 flex flex-col min-h-0" : "hidden"}>
          <StudioPage />
        </div>
      )}
      {visited.docs && (
        <div className={inDocs ? "flex-1 flex flex-col min-h-0" : "hidden"}>
          <DocsPage />
        </div>
      )}

      {!inChat && !inStudio && !inDocs && (
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/ops/*" element={<OpsLayout />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      )}
    </AppShell>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <WorkspaceRouter />
    </BrowserRouter>
  );
}
