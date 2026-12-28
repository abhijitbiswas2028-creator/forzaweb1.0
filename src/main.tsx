import { createRoot } from "react-dom/client";
import "./index.css";
import App from "./App";

// No StrictMode: the game owns a single WebGL context and loading pipeline.
createRoot(document.getElementById("root")!).render(<App />);
