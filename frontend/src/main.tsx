import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import DynamicIsland from "./components/DynamicIsland";
import "./index.css";

const isIsland = window.location.search.includes("island");

if (isIsland) {
  document.documentElement.style.background = "transparent";
  document.body.style.background = "transparent";
  document.body.style.margin = "0";
  document.body.style.height = "100vh";
  document.body.style.width = "100vw";
}

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    {isIsland ? <DynamicIsland /> : <App />}
  </React.StrictMode>,
);
