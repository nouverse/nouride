import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { ToastProvider } from "@/commons/components/ui/toast";
import { whenSignedOut } from "@/commons/lib/api.client";
import { openWithPage } from "@/commons/lib/chat-open";
import { drawFromDevice, forgetChats, keepOnDevice } from "@/commons/lib/device-copy";
import { connectRestart } from "@/commons/lib/restart";
import { onFileGone, registerShellWorker } from "@/commons/lib/shell-worker";
import { createAppRouter } from "./router";
import "./styles/main.css";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Agent status and gateway health go stale in seconds; refetching on focus is
      // the cheapest way to keep an open dashboard honest.
      staleTime: 5_000,
      refetchOnWindowFocus: true,
    },
  },
});

// A session that ended under an open page: what this browser keeps of its chats goes at once, and who is signed in is
// asked again, once: the gate takes it from there.
whenSignedOut(() => {
  void forgetChats();
  if (queryClient.getQueryState(["me"])?.status === "success") void queryClient.invalidateQueries({ queryKey: ["me"] });
});

// What is read of the chats is kept in this browser, which the next opening is drawn from.
keepOnDevice(queryClient);

// A restart is followed back by one follower, which refetches this client and holds it while the daemon is away.
connectRestart(queryClient);

const router = createAppRouter();

window.addEventListener("vite:preloadError", (event) => onFileGone(event, document, () => window.location.reload()));

// The files of the page's own route, while this device is asked what it keeps: the first draw waits for both.
for (const route of router.getMatchedRoutes(router.latestLocation.pathname)[0]) router.loadRouteChunk(route)?.catch(() => {});

// The shell kept in this browser, so the next opening draws at once; a new build reloads into itself (`shell-worker.ts`).
registerShellWorker();

const rootElement = document.getElementById("root");
if (!rootElement) throw new Error("#root not found");

const draw = () =>
  createRoot(rootElement).render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        {/*
          Above the router, not inside `RootLayout`: a toast has to survive the navigation that often
          follows the action that raised it, and `RootLayout` returns a different tree for the login
          and setup screens — which is where "wrong password" and "provider saved" belong too.
        */}
        <ToastProvider>
          <RouterProvider router={router} />
        </ToastProvider>
      </QueryClientProvider>
    </StrictMode>,
  );

// The chats this browser kept are put where the page looks for them first: it is then drawn with them from its first
// paint, and what is new in them since is asked for in one request.
void drawFromDevice(queryClient, window.location.pathname).finally(() => {
  openWithPage(window.location.pathname, queryClient);
  draw();
});
