import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";
import { App } from "./App.tsx";
import "./styles.css";

/** The server is on this computer, so an offline internet connection must not pause requests. */
const client = new QueryClient({ defaultOptions: { queries: { networkMode: "always", retry: false, refetchOnWindowFocus: false, staleTime: 0 }, mutations: { networkMode: "always", retry: false } } });
createRoot(document.getElementById("root")!).render(<QueryClientProvider client={client}><BrowserRouter><App /></BrowserRouter></QueryClientProvider>);
