import { invoke, isTauri } from "@tauri-apps/api/core";
import { createRoot } from "react-dom/client";

async function boot() {
  const params = new URLSearchParams(location.search);
  const legacy =
    params.has("fixture") ||
    params.has("surface") ||
    params.has("classic") ||
    (isTauri() && (await invoke<boolean>("harness_classic")));
  if (legacy) {
    await import("./classic");
    return;
  }
  const { default: Home } = await import("./harness/Home");
  const root = document.getElementById("root");
  if (!root) throw new Error("Main window root is missing");
  document.documentElement.lang = "zh-CN";
  createRoot(root).render(<Home />);
}
void boot().catch((e) => {
  const el = document.getElementById("root");
  if (el) el.textContent = `无法打开共居室。${String(e)}`;
});
