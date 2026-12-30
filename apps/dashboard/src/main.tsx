import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { ToastProvider } from "@/commons/components/ui/toast";
import { whenSignedOut } from "@/commons/lib/api.client";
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

// A session that ended under an open page: who is signed in is asked again, once, and the gate takes it from there.
whenSignedOut(() => {
  if (queryClient.getQueryState(["me"])?.status === "success") void queryClient.invalidateQueries({ queryKey: ["me"] });
});

// A restart is followed back by one follower, which refetches this client and holds it while the daemon is away.
connectRestart(queryClient);

const router = createAppRouter();

window.addEventListener("vite:preloadError", (event) => onFileGone(event, document, () => window.location.reload()));

// The shell kept in this browser, so the next opening draws at once; a new build reloads into itself (`shell-worker.ts`).
registerShellWorker();

const rootElement = document.getElementById("root");
if (!rootElement) throw new Error("#root not found");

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
