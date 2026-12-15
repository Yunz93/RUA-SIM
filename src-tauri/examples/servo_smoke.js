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
    document.querySelector("[data-action=teleop]").click();
    const waitFor = async (condition) => {
      const deadline = performance.now() + 12000;
      while (!condition()) {
        await check();
        if (performance.now() > deadline)
          throw Error(document.getElementById("teleop").innerText);
        await sleep();
      }
    };
    await waitFor(() => document.querySelector("#teleop:not(.halted) .stick"));
    const send = (type, code) =>
      document.body.dispatchEvent(
        new KeyboardEvent(type, { code, bubbles: true }),
      );
    const heights = () =>
      Array.from(
        document.querySelectorAll(".handReadout span:first-child"),
        (el) => Number(el.textContent.match(/\d+/)?.[0]),
      );
    document.querySelector(".record").click();
    for (const code of ["KeyQ", "KeyU"]) send("keydown", code);
    await waitFor(
      () => heights().length === 2 && heights().every((h) => h < 170),
    );
    for (const code of ["KeyQ", "KeyU"]) send("keyup", code);
    document.querySelector(".record").click();
    document.querySelector(".demoLibrary summary").click();
    await waitFor(() => document.querySelector(".demoLibrary li button"));
    document.querySelector(".demoLibrary li button").click();
    await waitFor(() =>
      document.querySelector('.demoLibrary li button[aria-pressed="true"]'),
    );
    document.querySelector(".replay").click();
    await waitFor(() => document.querySelector(".handPad .grip:disabled"));
    document.getElementById("terminate").click();
    if (document.querySelector(".handPad")) throw Error("Teleop exit failed");
    const rate = document.getElementById("speed");
    rate.value = "2";
    rate.dispatchEvent(new Event("change"));
    document.getElementById("play").click();
    while ((await check()) !== "任务完成") await sleep();
    ok = batches > 0 && batches === native;
    report =
      "dual-arm controls and demo library OK, completed " +
      batches +
      " batches, " +
      native +
      " native";
  } catch (error) {
    report = String(error);
  }
  await window.__TAURI__.core.invoke("smoke_result", { ok, report });
});
