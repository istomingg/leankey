import { createRoot } from "react-dom/client";
import "@/src/ui/styles.css";
import { Approve } from "@/src/ui/Approve";
import { applyTheme } from "@/src/ui/kit";

applyTheme();
createRoot(document.getElementById("root")!).render(<Approve />);
