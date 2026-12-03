const statusNode = document.querySelector("#status");
const button = document.querySelector("#collect");

function setStatus(text) {
  statusNode.textContent = text;
}

button.addEventListener("click", async () => {
  button.disabled = true;
  try {
    setStatus("正在读取当前页…");
    const saved = await Collector1688Save.collectAndSave((text) => setStatus(text));
    setStatus(saved.message);
  } catch (error) {
    setStatus(error?.message || "采集失败");
  } finally {
    button.disabled = false;
  }
});
