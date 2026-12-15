// Observe real worker messages. No simulation or IPC response is mocked.
let batches = 0,
  native = 0;
const failures = [];
window.addEventListener("error", (event) => failures.push(event.message));
window.Worker = class extends Worker {
  constructor(...args) {
    super(...args);
    this.addEventListener("message", ({ data }) => {
      if (data.samples) batches++;
      else if (data.error) failures.push(data.error);
    });
  }
  postMessage(data, ...rest) {
    if (data.whole && !data.program) native++;
    return super.postMessage(data, ...rest);
  }
};
window.addEventListener("load", async () => {
  const check = async () => {
    const status = document.querySelector("#status")?.textContent;
    if (failures.length) throw Error(failures.join(", "));
    if (status === "加载失败" || status === "任务中止")
      throw Error(status + " " + document.querySelector("#logs").innerText);
    return status;
  };
  const sleep = () => new Promise((resolve) => setTimeout(resolve, 50));
  let ok = false,
    report = "";
  try {
    while ((await check()) !== "仿真就绪") await sleep();
    const rate = document.getElementById("speed");
    rate.value = "2";
    rate.dispatchEvent(new Event("change"));
    document.getElementById("play").click();
    while ((await check()) !== "任务完成") await sleep();
    ok = batches > 0 && batches === native;
    report = "completed " + batches + " batches, " + native + " native";
  } catch (error) {
    report = String(error);
  }
  await window.__TAURI__.core.invoke("smoke_result", { ok, report });
});
