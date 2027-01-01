// @ts-nocheck
import { useEffect, useState } from "react";
import DockerPanel from "@/components/DockerPanel";
import SysMonPanel from "@/components/SysMonPanel";
import ErrorBoundary from "@/components/ErrorBoundary";
import FocusModeLayout from "@/components/FocusModeLayout";
import CommandPalette from "@/components/CommandPalette";
import NavigationBlockModal from "@/components/NavigationBlockModal";
import NotificationSnackbar from "@/components/NotificationSnackbar";
import Sidebar from "@/components/Sidebar";
import SettingsSidebar from "@/components/SettingsSidebar";
import ProjectSwitcher from "@/components/ProjectSwitcher";
import { useNavigationBlockStore } from "@/stores/useNavigationBlockStore";
import { useSettingsStore } from "@/stores/useSettingsStore";
import { useWindowStore } from "@/stores/useWindowStore";
import { useProjectStore } from "@/stores/useProjectStore";
import { useFileTransferStore } from "@/stores/useFileTransferStore";
import { hydratePrefs } from "@/lib/prefs";

export default function App() {
  const { block, unblock } = useNavigationBlockStore();
  const windows = useWindowStore((s) => s.windows);
  const fetchProjects = useProjectStore((s) => s.fetchProjects);
  const bgColor = useSettingsStore((s) => s.bgColor);
  const transferRequest = useFileTransferStore((s) => s.request);
  const clearTransferRequest = useFileTransferStore((s) => s.clearRequest);
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [pendingSection, setPendingSection] = useState<string | null>(null);
  const [returnToSettings, setReturnToSettings] = useState(false);
  const openSection = (section: string, origin?: "settings") => {
    if (section === "settings") {
      setPendingSection(null);
      setReturnToSettings(false);
      setSettingsOpen(true);
      return;
    }
    setReturnToSettings(origin === "settings");
    setPendingSection(section);
  };

  useEffect(() => {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(console.error);
    }
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const raf = requestAnimationFrame(() => {
      setShowOnboarding(!localStorage.getItem("infinite-onboarded"));
    });
    return () => cancelAnimationFrame(raf);
  }, []);

  useEffect(() => {
    void hydratePrefs().finally(() => fetchProjects());
  }, [fetchProjects]);

  // A terminal header upload/download button (or any caller) raises a transfer
  // request; open Settings so the File Transfer page can service it.
  useEffect(() => {
    if (transferRequest) setSettingsOpen(true);
  }, [transferRequest]);

  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (import.meta.env.DEV) return;
      if (windows.length > 0) {
        e.preventDefault();
        return "";
      }
    };

    const handlePopState = (e: PopStateEvent) => {
      if (windows.length > 0) {
        e.preventDefault();
        block(
          "You have open windows. Are you sure you want to go back?",
          () => {
            unblock();
            window.history.go(1);
          },
        );
        window.history.pushState(null, "", window.location.href);
      }
    };

    window.addEventListener("beforeunload", handleBeforeUnload);
    window.addEventListener("popstate", handlePopState);
    window.history.pushState(null, "", window.location.href);

    return () => {
      window.removeEventListener("beforeunload", handleBeforeUnload);
      window.removeEventListener("popstate", handlePopState);
    };
  }, [windows.length, block, unblock]);

  // Sync body background with app bg color
  useEffect(() => {
    document.body.style.backgroundColor = bgColor;
  }, [bgColor]);

  // Keyboard shortcuts
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.shiftKey) {
        if (e.key === "p" || e.key === "P") {
          e.preventDefault();
          setSwitcherOpen((prev) => !prev);
        }
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);

  // Global command palette toggle — capture phase so terminals don't swallow it.
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey) return;
      if (e.code !== "KeyK") return;
      e.preventDefault();
      e.stopPropagation();
      setCommandPaletteOpen((prev) => !prev);
    };
    window.addEventListener("keydown", handler, true);
    return () => window.removeEventListener("keydown", handler, true);
  }, []);

  return (
    <ErrorBoundary>
    <div className="h-[100dvh] overflow-hidden relative touch-none" style={{ backgroundColor: bgColor }}>
      <NavigationBlockModal />
      <NotificationSnackbar />
      {showOnboarding && (
        <div className="fixed inset-0 z-[99997] bg-black/70 flex items-center justify-center p-6">
          <div className="bg-neutral-900 border border-neutral-700 rounded-2xl p-6 max-w-sm w-full space-y-4 text-center">
            <h2 className="text-lg font-semibold text-white">Welcome to Infinite</h2>
            <div className="text-sm text-neutral-400 space-y-2 text-left">
              <p>• <strong className="text-neutral-200">OpenCode</strong> is your primary workspace and starts with the active project</p>
              <p>• <strong className="text-neutral-200">Workspace panels</strong> — switch Agent, Terminal, Git, and Code from the panel bar</p>
              <p>• <strong className="text-neutral-200">Settings</strong> — file transfer, terminal options, and notifications</p>
            </div>
            <button
              onClick={() => { setShowOnboarding(false); localStorage.setItem("infinite-onboarded", "1"); }}
              className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white text-sm font-medium rounded-lg transition-colors cursor-pointer"
            >
              Got it
            </button>
          </div>
        </div>
      )}
      <FocusModeLayout
        switcherOpen={switcherOpen}
        setSwitcherOpen={setSwitcherOpen}
        settingsOpen={settingsOpen}
        onSettingsOpenChange={setSettingsOpen}
        onOpenSection={openSection}
      />
      <DockerPanel />
      <SysMonPanel />
      <Sidebar
        openSection={pendingSection}
        onOpenSectionConsumed={() => setPendingSection(null)}
        onBackToSettings={
          returnToSettings
            ? () => {
                setReturnToSettings(false);
                setSettingsOpen(true);
              }
            : undefined
        }
      />
      <SettingsSidebar
        isOpen={settingsOpen}
        onOpenChange={setSettingsOpen}
        transferRequest={transferRequest}
        onTransferConsumed={clearTransferRequest}
        onOpenSection={(section) => {
          setSettingsOpen(false);
          openSection(section, "settings");
        }}
      />
      <CommandPalette
        open={commandPaletteOpen}
        onClose={() => setCommandPaletteOpen(false)}
        onOpenSection={openSection}
        onOpenSwitcher={() => setSwitcherOpen(true)}
      />
    </div>
    </ErrorBoundary>
  );
}