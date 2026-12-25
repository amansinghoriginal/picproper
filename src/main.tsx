import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Welcome } from "./ui/Welcome";
import "./ui/welcome.css";

const root = document.getElementById("root");
if (!root) throw new Error("Missing application root");

createRoot(root).render(
  <StrictMode>
    <Welcome />
  </StrictMode>,
);
