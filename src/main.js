const { app, BrowserWindow, ipcMain, Tray, Menu } = require("electron");
const path = require("path");
const fs = require("fs");
const { spawn, execSync } = require("child_process");

const USER_DATA_PATH = app.getPath("userData");
const CONFIG_FILE = path.join(USER_DATA_PATH, "config.json");

let mainWindow;
let tray;
let isQuitting = false;

function isAdmin() {
  try {
    const r = execSync(
      "powershell -NoProfile -Command \"$([Security.Principal.WindowsPrincipal]::new([Security.Principal.WindowsIdentity]::GetCurrent())).IsInRole('Administrators')\"",
      { encoding: "utf8", windowsHide: true },
    );
    return r.trim() === "True";
  } catch {
    return false;
  }
}

function restartAsAdmin() {
  let exe = process.execPath;
  let args = [];

  if (!app.isPackaged) {
    const devExe = path.join(
      process.cwd(),
      "node_modules",
      "electron",
      "dist",
      "electron.exe",
    );
    if (fs.existsSync(devExe)) {
      exe = devExe;
      args = ["."];
    } else {
      exe = "electron";
      args = ["."];
    }
  }
  const { execSync } = require("child_process");
  const psArgs =
    args.length > 0
      ? `-ArgumentList ${args.map((a) => `"${a}"`).join(",")}`
      : "";

  try {
    execSync(
      `powershell -NoProfile -ExecutionPolicy Bypass -Command "Start-Process -FilePath '${exe}' ${psArgs} -Verb RunAs"`,
      {
        windowsHide: true,
        stdio: "ignore",
      },
    );
  } catch (e) {
    console.log("UAC cancelled:", e.message);
    return;
  }
  isQuitting = true;
  app.exit(0);
}

function getConfig() {
  try {
    if (fs.existsSync(CONFIG_FILE)) {
      return JSON.parse(fs.readFileSync(CONFIG_FILE, "utf8"));
    }
  } catch {}
  return { startAtLogin: false };
}

function saveConfig(c) {
  try {
    fs.writeFileSync(CONFIG_FILE, JSON.stringify(c));
  } catch {}
}

function setStartup(v) {
  app.setLoginItemSettings({ openAtLogin: v, args: ["--hidden"] });
  const c = getConfig();
  c.startAtLogin = v;
  saveConfig(c);
}

function runPS(script) {
  return new Promise((res, rej) => {
    const wrapped = `& { ${script} } | ConvertTo-Json -Compress -Depth 10`;
    const encoded = Buffer.from(wrapped, "utf16le").toString("base64");

    const p = spawn(
      "powershell",
      ["-NoProfile", "-ExecutionPolicy", "Bypass", "-EncodedCommand", encoded],
      { windowsHide: true },
    );

    let out = "";
    let err = "";

    p.stdout.on("data", (d) => (out += d.toString()));
    p.stderr.on("data", (d) => (err += d.toString()));

    p.on("close", (c) => {
      if (c !== 0) return rej(err);
      if (!out.trim()) return res(null);
      try {
        res(JSON.parse(out));
      } catch {
        res(out.trim());
      }
    });
  });
}

function createTray() {
  tray = new Tray(path.join(__dirname, "../assets/icon.ico"));
  tray.setToolTip("Touchscreen Controller");

  tray.on("click", () => {
    if (mainWindow?.isVisible()) {
      mainWindow.hide();
    } else {
      mainWindow?.show();
    }
  });

  tray.setContextMenu(
    Menu.buildFromTemplate([
      {
        label: "Enable Touchscreen",
        click: async () => {
          const r = await runPS(`
          $d = Get-PnpDevice -Class HIDClass | Where {$_.FriendlyName -like "*touch screen*"}
          foreach($x in $d){Enable-PnpDevice -InstanceId $x.InstanceId -Confirm:$false}
          @{enabled=$true;count=$d.Count}
        `);
          mainWindow?.webContents.send("touchscreen:update", r);
        },
      },
      {
        label: "Disable Touchscreen",
        click: async () => {
          const r = await runPS(`
          $d = Get-PnpDevice -Class HIDClass | Where {$_.FriendlyName -like "*touch screen*" -and $_.Status -eq "OK"}
          foreach($x in $d){Disable-PnpDevice -InstanceId $x.InstanceId -Confirm:$false}
          @{enabled=$false;count=$d.Count}
        `);
          mainWindow?.webContents.send("touchscreen:update", r);
        },
      },
      { type: "separator" },
      {
        label: "Start at Login",
        type: "checkbox",
        checked: getConfig().startAtLogin,
        click: (i) => setStartup(i.checked),
      },
      { type: "separator" },
      { label: "Show Window", click: () => mainWindow?.show() },
      {
        label: "Quit",
        click: () => {
          isQuitting = true;
          app.quit();
        },
      },
    ]),
  );
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 480,
    height: 380,
    frame: false,
    transparent: true,
    resizable: false,
    show: false,
    icon: path.join(__dirname, "../assets/icon.png"),
    webPreferences: {
      nodeIntegration: true,
      contextIsolation: false,
      disableBlinkFeatures: "AutoplayPolicy",
    },
  });

  mainWindow.loadFile("src/index.html");

  mainWindow.once("ready-to-show", () => {
    mainWindow.show();
    if (!isAdmin()) mainWindow.webContents.send("ui:admin-required");
  });

  mainWindow.on("show", () => {
    mainWindow.webContents.send("window:show");
  });

  mainWindow.on("close", (e) => {
    if (!isQuitting) {
      e.preventDefault();
      mainWindow.hide();
    }
  });
}

ipcMain.handle("minimize-to-tray", () => {
  mainWindow?.hide();
});

ipcMain.handle("maximize-window", () => {
  if (mainWindow?.isMaximized()) {
    mainWindow.unmaximize();
  } else {
    mainWindow?.maximize();
  }
});

ipcMain.handle("disable-touchscreen", async () => {
  try {
    const r = await runPS(`
      $d = Get-PnpDevice -Class HIDClass | Where {$_.FriendlyName -like "*touch screen*" -and $_.Status -eq "OK"}
      $count = 0
      foreach($x in $d){Disable-PnpDevice -InstanceId $x.InstanceId -Confirm:$false; $count++}
      @{success=$true;enabled=$false;count=$count}
    `);
    return r;
  } catch (e) {
    console.error("Disable touchscreen error:", e);
    return { success: false };
  }
});

ipcMain.handle("enable-touchscreen", async () => {
  try {
    const r = await runPS(`
      $d = Get-PnpDevice -Class HIDClass | Where {$_.FriendlyName -like "*touch screen*"}
      $count = 0
      foreach($x in $d){Enable-PnpDevice -InstanceId $x.InstanceId -Confirm:$false; $count++}
      @{success=$true;enabled=$true;count=$count}
    `);
    return r;
  } catch (e) {
    console.error("Enable touchscreen error:", e);
    return { success: false };
  }
});

ipcMain.handle("get-roblox-path", async () => {
  try {
    const p = await runPS(`
      $paths = @(
        "$env:ProgramFiles\\Roblox\\Versions",
        "$env:LocalAppData\\Roblox\\Versions"
      )
      foreach($path in $paths) {
        if(Test-Path $path) {
          $latest = Get-ChildItem -Path $path -Directory | Sort-Object Name -Descending | Select-Object -First 1
          if($latest) { return Join-Path $latest.FullName "RobloxPlayerBeta.exe" }
        }
      }
      return $null
    `);
    return p;
  } catch {
    return null;
  }
});

ipcMain.handle("launch-roblox", async (_, exePath) => {
  try {
    await runPS(`
      Start-Process -FilePath "${exePath}" -NoNewWindow
      Start-Sleep -Seconds 2
      $d = Get-PnpDevice -Class HIDClass | Where {$_.FriendlyName -like "*touch screen*"}
      foreach($x in $d){Enable-PnpDevice -InstanceId $x.InstanceId -Confirm:$false}
      @{success=$true}
    `);
    return { success: true };
  } catch (e) {
    console.error("Launch Roblox error:", e);
    return { success: false };
  }
});

ipcMain.handle("admin:restart", () => restartAsAdmin());
ipcMain.handle("startup:get", () => getConfig().startAtLogin);
ipcMain.handle("startup:set", (_, v) => setStartup(v));
ipcMain.handle("app:quit", () => {
  isQuitting = true;
  app.quit();
});
app.commandLine.appendSwitch("disable-gpu-shader-disk-cache");
app.commandLine.appendSwitch("disable-software-rasterizer");

app.whenReady().then(() => {
  createWindow();
  createTray();
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
