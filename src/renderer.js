const { ipcRenderer } = require("electron");

const closeBtn = document.getElementById("closeBtn");
const minBtn = document.getElementById("minBtn");
const maxBtn = document.getElementById("maxBtn");
const disableBtn = document.getElementById("disableBtn");
const enableBtn = document.getElementById("enableBtn");
const launchBtn = document.getElementById("launchBtn");
const loadingRing = document.getElementById("loadingRing");
const statusText = document.getElementById("statusText");
const windowEl = document.querySelector(".window");

const modal = document.getElementById("modal");
const modalTitle = document.getElementById("modalTitle");
const modalDesc = document.getElementById("modalDesc");
const modalConfirm = document.getElementById("modalConfirm");
const modalCancel = document.getElementById("modalCancel");

let isLoading = false;
let confirmAction = null;

minBtn.onclick = async () => {
  windowEl.classList.add("minimizing");
  await new Promise((resolve) => setTimeout(resolve, 260));
  ipcRenderer.invoke("minimize-to-tray");
};
ipcRenderer.on("window:show", () => {
  windowEl.classList.remove("minimizing");
});

maxBtn.onclick = () => ipcRenderer.invoke("maximize-window");
closeBtn.onclick = () => ipcRenderer.invoke("app:quit");

function showLoading(text) {
  isLoading = true;
  statusText.textContent = text;
  loadingRing.style.display = "block";
  disableBtn.disabled = true;
  enableBtn.disabled = true;
  launchBtn.disabled = true;
}

function hideLoading() {
  isLoading = false;
  statusText.textContent = "Ready.";
  loadingRing.style.display = "none";
  disableBtn.disabled = false;
  enableBtn.disabled = false;
  launchBtn.disabled = false;
}

function buttonLoading(btn, v) {
  btn.classList.toggle("loading", v);
  btn.disabled = v;
}

function showModal(title, desc, onConfirm) {
  modalTitle.textContent = title;
  modalDesc.textContent = desc;
  modal.classList.add("show");
  confirmAction = onConfirm;
}

function hideModal() {
  modal.classList.remove("show");
  confirmAction = null;
}

modalConfirm.onclick = () => {
  if (confirmAction) confirmAction();
  hideModal();
};

modalCancel.onclick = hideModal;

function notify(text) {
  statusText.textContent = text;
  setTimeout(() => {
    if (!isLoading) statusText.textContent = "Ready.";
  }, 3000);
}

disableBtn.onclick = async () => {
  if (isLoading) return;
  buttonLoading(disableBtn, true);
  statusText.textContent = "Disabling touchscreen...";

  try {
    const r = await ipcRenderer.invoke("disable-touchscreen");
    notify(
      r?.success
        ? `Disabled ${r.count} device(s)`
        : "No touchscreen devices found",
    );
  } catch {
    notify("Failed to disable touchscreen");
  }

  buttonLoading(disableBtn, false);
};

enableBtn.onclick = async () => {
  if (isLoading) return;
  buttonLoading(enableBtn, true);
  statusText.textContent = "Enabling touchscreen...";

  try {
    const r = await ipcRenderer.invoke("enable-touchscreen");
    notify(
      r?.success
        ? `Enabled ${r.count} device(s)`
        : "No touchscreen devices found",
    );
  } catch {
    notify("Failed to enable touchscreen");
  }

  buttonLoading(enableBtn, false);
};

launchBtn.onclick = async () => {
  if (isLoading) return;
  showLoading("Preparing Roblox...");

  try {
    const path = await ipcRenderer.invoke("get-roblox-path");
    if (!path) {
      hideLoading();
      notify("Roblox not found");
      return;
    }

    statusText.textContent = "Launching Roblox...";
    const r = await ipcRenderer.invoke("launch-roblox", path);
    notify(
      r?.success
        ? "Roblox closed, touchscreen restored"
        : "Failed to launch Roblox",
    );
  } catch {
    notify("Unexpected error while launching Roblox");
  }

  hideLoading();
};

ipcRenderer.on("ui:admin-required", () => {
  showModal(
    "Administrator Required",
    "Restart the app with administrator privileges to control touchscreen devices.",
    () => ipcRenderer.invoke("admin:restart"),
  );
});

ipcRenderer.on("touchscreen:update", (_, r) => {
  notify(
    r?.enabled
      ? `Enabled ${r.count} device(s)`
      : `Disabled ${r.count} device(s)`,
  );
});
