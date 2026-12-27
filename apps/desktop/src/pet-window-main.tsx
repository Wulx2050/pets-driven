// Keep legacy React, locale tables and window styles out of the transparent stage.
if (new URLSearchParams(location.search).get("surface") === "harness") {
  const root = document.getElementById("root");
  if (!root) throw new Error("Overlay root is missing");
  document.documentElement.classList.add("harness-overlay");
  document.documentElement.lang = "zh-CN";
  void import("./harness/stage").then(({ Stage }) => {
    const stage = new Stage(root);
    window.addEventListener("pagehide", () => stage.dispose(), { once: true });
  });
} else {
  void import("./classic-pet-window");
}
