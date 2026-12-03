import { createRoot } from "react-dom/client";
import "@/src/ui/styles.css";
import { App } from "@/src/ui/App";
import { applyTheme } from "@/src/ui/kit";

applyTheme();
createRoot(document.getElementById("root")!).render(<App mode="popup" />);
