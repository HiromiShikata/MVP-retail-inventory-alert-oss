import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import { App } from "./App";
import { AuthGate } from "./auth";
createRoot(document.getElementById("root")!).render(<StrictMode><AuthGate>{(logout, authUser) => <App onLogout={logout} initialAuthUser={authUser} />}</AuthGate></StrictMode>);
