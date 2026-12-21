// Captura de telas da interface própria do shell (dist/shell) para revisão visual.
// Uso: node scripts/run-electron-test.cjs scripts/capture-shell-ui.cjs <pasta-de-saida>
// Só estado e IPC SIMULADOS: nenhuma conta real e nenhum perfil real (userData temporário).
// As janelas nascem com show:false e fora da área visível; nunca recebem foco.
const { app, BrowserWindow } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");

const root = path.resolve(__dirname, "..");
const shellDir = path.join(root, "apps/desktop/dist/shell");
const outDir = path.resolve(process.argv.slice(2).find((arg) => !arg.startsWith("-")) || path.join(root, "capture-shell-ui-out"));
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "adr-capture-shell-"));
const desktopVersion = JSON.parse(fs.readFileSync(path.join(root, "apps/desktop/package.json"), "utf8")).version;
app.setPath("userData", temp);
fs.mkdirSync(outDir, { recursive: true });

const report = { outDir, generatedAt: new Date().toISOString(), files: [], skipped: [], consoleErrors: {} };
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const now = Date.now();

/* ---------------------------------------------------------------- fixtures */
const services = [
  { id: "wa1", kind: "whatsapp", name: "WhatsApp Comercial", keepAwake: true },
  { id: "gmail1", kind: "gmail", name: "Gmail ADR" },
  { id: "cal1", kind: "calendar", name: "Google Agenda" },
  { id: "yt1", kind: "youtube", name: "YouTube" },
  { id: "out1", kind: "outlook", name: "Outlook Financeiro" },
  { id: "br1", kind: "browser", name: "Bira Browser" },
  { id: "wa2", kind: "whatsapp", name: "WhatsApp Suporte" },
];
const baseState = {
  platform: "win32",
  theme: "dark",
  uiScale: 1,
  personal: true,
  maxLoadedViews: 6,
  autostart: true,
  sidebarPosition: "left",
  workspaces: [
    { id: "w1", name: "Principal" },
    { id: "w2", name: "Financeiro" },
  ],
  activeWorkspaceId: "w1",
  services,
  catalog: [
    { kind: "whatsapp", name: "WhatsApp", available: true },
    { kind: "gmail", name: "Gmail", available: true },
    { kind: "calendar", name: "Calendar", available: true },
    { kind: "youtube", name: "YouTube", available: true },
    { kind: "outlook", name: "Outlook", available: true },
  ],
  update: { currentVersion: desktopVersion, message: "O ADR Workspace está atualizado", phase: "idle" },
  whatsappLock: { services: [{ id: "wa1", enabled: true, locked: false, timeoutMinutes: 45 }] },
  googleAccounts: [],
  notifications: { enabled: true, respectWhatsAppMute: true, trayBadge: true, quietHours: false, serviceEnabled: {} },
  feed: [
    { id: "n1", text: "Maria Souza: Bom dia, consegue enviar a proposta?", ts: now - 2 * 60000, read: false, surface: "service:wa1" },
    { id: "n2", text: "Reunião de alinhamento começa em 10 minutos", ts: now - 35 * 60000, read: false, surface: "service:cal1" },
    { id: "n3", text: "Nova fatura recebida de Fornecedor ABC", ts: now - 3 * 3600000, read: true, surface: "service:out1" },
  ],
};

const optimizerSnapshot = {
  id: "fixture",
  createdAt: new Date().toISOString(),
  incomplete: false,
  warnings: [],
  overview: {
    cpuPercent: 12,
    memoryUsedBytes: 8 * 1024 ** 3,
    memoryTotalBytes: 16 * 1024 ** 3,
    appMemoryBytes: 620 * 1024 ** 2,
    diskFreeBytes: 120 * 1024 ** 3,
    diskTotalBytes: 500 * 1024 ** 3,
    startupCount: 4,
    activePowerScheme: "Plano existente",
    sampledAt: new Date().toISOString(),
    workspace: { loadedViews: 4, maxLoadedViews: 6 },
  },
  recommendations: [{ id: "workspace:hibernate", title: "Suspender abas inativas", description: "Abas elegíveis voltam quando abertas.", category: "workspace", reversible: false, requiresAdmin: false, status: "available" }],
  cleanup: [{ id: "cleanup:user-temp", title: "Temporários antigos", description: "Somente arquivos elegíveis do Temp.", category: "cleanup", reversible: false, requiresAdmin: false, status: "available", estimatedBytes: 300 * 1024 ** 2 }],
};

const panelState = (theme) => ({
  ...baseState,
  theme,
  catalog: baseState.catalog,
  services: baseState.services.slice(0, 3),
});

const railState = (theme, expanded) => {
  const width = expanded ? 224 : 68;
  return {
    ...baseState,
    theme,
    sidebarExpanded: expanded,
    rail: [...services.map((s) => s.id), "crm"],
    activeSurface: "service:wa1",
    badges: { wa1: 3, gmail1: 120 },
    hibernatedServiceIds: ["yt1"],
    loadingServiceIds: [],
    failedServiceIds: [],
    chromeLayout: { width: 960, height: 800, expanded, sidebar: { x: 0, y: 36, width, height: 764 } },
  };
};

const overlayState = (theme, extra = {}) => ({ ...baseState, theme, ...extra });

const privacyState = (theme) =>
  overlayState(theme, {
    privacyPanelOpen: true,
    activeSurface: "service:wa1",
    services: [services[0], services[6], services[1]],
    whatsappPrivacyModes: { wa1: "discreet", wa2: "normal" },
    whatsappPrivacyOptions: { wa1: { names: true, avatars: true, previews: true, messages: true, media: true, reveal: "hover" } },
    whatsappTranscription: { wa1: true, wa2: false },
    whatsappTranslation: { wa1: { incoming: true } },
    whatsappAudioLanguages: { wa1: "pt", wa2: "auto" },
  });

const historyEntries = [
  { url: "https://www.google.com/search?q=adr+workspace", title: "adr workspace - Pesquisa Google", lastVisitedAt: now - 5 * 60000 },
  { url: "https://github.com/", title: "GitHub", lastVisitedAt: now - 40 * 60000 },
  { url: "https://developer.mozilla.org/pt-BR/docs/Web/CSS", title: "CSS | MDN", lastVisitedAt: now - 2 * 3600000 },
  { url: "https://www.youtube.com/", title: "YouTube", lastVisitedAt: now - 26 * 3600000 },
  { url: "https://mail.google.com/mail/u/0/", title: "Caixa de entrada - Gmail", lastVisitedAt: now - 27 * 3600000 },
];

const browserTabs = {
  edge: "top",
  tabs: [
    { id: "t1", title: "ADR Workspace — Documentação", url: "https://adr.example/docs", active: true, favicon: "./browser.svg" },
    { id: "t2", title: "Painel de vendas", url: "https://adr.example/vendas", active: false, audible: true, favicon: "./browser.svg" },
    { id: "t3", title: "Carregando relatório", url: "https://adr.example/rel", active: false, loading: true },
  ],
};

/* ----------------------------------------------------------------- helpers */
// Preload sem isolamento de contexto: define window[apiName] como Proxy com IPC simulado.
// Callbacks on* ficam em window.__cbs para o script poder disparar eventos.
function writePreload(name, apiName, results) {
  const file = path.join(temp, `preload-${name}.js`);
  fs.writeFileSync(
    file,
    `(() => {
  const results = ${JSON.stringify(results)};
  const cbs = (window.__cbs = {});
  window.__calls = [];
  window[${JSON.stringify(apiName)}] = new Proxy({}, { get: (_, key) => {
    if (typeof key !== "string" || key === "then") return undefined;
    return (...args) => {
      if (/^on[A-Z]/.test(key)) { (cbs[key] ||= []).push(args[0]); return () => {}; }
      window.__calls.push(key);
      if (key in results) return Promise.resolve(JSON.parse(JSON.stringify(results[key])));
      return Promise.resolve({ ok: true });
    };
  }});
})();`,
  );
  return file;
}

async function openSurface(name, html, { width, height, apiName, results, query = "", theme = "dark" }) {
  const errors = (report.consoleErrors[name] = []);
  const win = new BrowserWindow({
    x: -4000,
    y: 0,
    width,
    height,
    show: false,
    frame: false,
    useContentSize: true,
    backgroundColor: theme === "light" ? "#e9edf3" : "#0b1018",
    webPreferences: {
      sandbox: true,
      nodeIntegration: false,
      contextIsolation: false,
      backgroundThrottling: false,
      preload: apiName ? writePreload(name, apiName, results) : undefined,
    },
  });
  win.webContents.on("console-message", (...args) => {
    // Electron novo: (event com level/message); antigo: (event, level, message).
    const [event, oldLevel, oldMessage] = args;
    const level = typeof oldLevel === "number" ? oldLevel : event.level;
    const message = typeof oldMessage === "string" ? oldMessage : event.message;
    if (level === "error" || level === 3) errors.push(String(message));
  });
  win.webContents.on("render-process-gone", (_e, details) => errors.push("render-process-gone: " + details.reason));
  win.webContents.on("did-fail-load", (_e, code, desc) => errors.push(`did-fail-load ${code} ${desc}`));
  await win.loadFile(path.join(shellDir, html), query ? { search: query } : undefined);
  return win;
}

async function closeWin(win) {
  const closed = new Promise((resolve) => win.once("closed", resolve));
  win.close();
  await closed;
  await sleep(300);
}

async function settle(win, ms = 400) {
  // Fontes prontas + animações finitas concluídas (as infinitas, como spinners, são ignoradas após 1,5 s).
  await win.webContents.executeJavaScript(
    `document.fonts.ready.then(() => Promise.race([
      Promise.allSettled(document.getAnimations().map((animation) => animation.finished)),
      new Promise((resolve) => setTimeout(resolve, 1500)),
    ])).then(() => true)`,
  );
  await sleep(ms);
}

async function shot(win, file) {
  // Janela oculta pinta quadros com atraso (a captura saía um passo atrás); mostrá-la sem foco,
  // fora da área visível (x: -4000), força a pintura sem roubar o foco do usuário.
  if (!win.isVisible()) {
    win.showInactive();
    await sleep(500);
  }
  const image = await win.webContents.capturePage();
  if (image.isEmpty()) throw new Error("capturePage vazio para " + file);
  fs.writeFileSync(path.join(outDir, file), image.toPNG());
  report.files.push(file);
}

async function surface(name, fn) {
  if (process.env.CAPTURE_DEBUG) console.log("surface", name);
  try {
    await fn();
  } catch (error) {
    if (process.env.CAPTURE_DEBUG) console.log("FAIL", name, error);
    report.skipped.push({ surface: name, reason: String(error && error.message ? error.message : error) });
  }
}

/* ---------------------------------------------------------------- surfaces */
async function capturePanels() {
  // Build "pessoal" (personal:true) mostra Tradução e esconde Desempenho/CRM; sem ele é o inverso.
  // Por isso o painel Desempenho sai de uma janela com personal:false e os demais com personal:true.
  const groups = [
    { theme: "dark", personal: true, panes: ["geral", "servicos", "tema", "perfil", "notif", "traducao", "privacidade"] },
    { theme: "dark", personal: false, panes: ["desempenho"] },
    { theme: "light", personal: true, panes: ["geral", "servicos"] },
  ];
  for (const { theme, personal, panes } of groups) {
    const name = `panel-${theme}-${personal ? "personal" : "full"}`;
    await surface(name, async () => {
      const state = { ...panelState(theme), personal };
      const win = await openSurface(name, "panel.html", {
        width: 1100,
        height: 900,
        apiName: "adrShell",
        theme,
        results: { getState: state, optimizerGetSnapshot: optimizerSnapshot, optimizerHistory: [] },
      });
      try {
        await win.webContents.executeJavaScript(`apply(${JSON.stringify(state)})`);
        for (const pane of panes) {
          await win.webContents.executeJavaScript(`document.querySelector('nav button[data-tab="' + ${JSON.stringify(pane)} + '"]').click()`);
          await settle(win, 800);
          if (process.env.CAPTURE_DEBUG) console.log(pane, await win.webContents.executeJavaScript(`[...document.querySelectorAll('nav button.active')].map(b=>b.dataset.tab).join()+' tab='+tab`));
          await surface(`panel-${pane}-${theme}`, () => shot(win, `panel-${pane}-${theme}.png`));
        }
      } finally {
        await closeWin(win);
      }
    });
  }
}

async function captureRail() {
  const variants = [
    ["rail-collapsed-dark.png", "dark", false],
    ["rail-expanded-dark.png", "dark", true],
    ["rail-collapsed-light.png", "light", false],
  ];
  for (const [file, theme, expanded] of variants) {
    await surface(file, async () => {
      const state = railState(theme, expanded);
      const win = await openSurface(file, "index.html", { width: 960, height: 800, apiName: "adrShell", theme, results: { getState: state } });
      try {
        // O estado chega por getState() (e onState); render() é global no index.html.
        await win.webContents.executeJavaScript(`state = { ...state, ...${JSON.stringify(state)} }; render();`);
        await settle(win);
        await shot(win, file);
      } finally {
        await closeWin(win);
      }
    });
  }
}

async function captureOverlay() {
  const modes = [
    ["overlay-palette-dark.png", async (win) => {
      await win.webContents.executeJavaScript(`__cbs.onPalette.forEach((cb) => cb())`);
      await win.webContents.executeJavaScript(`document.getElementById('palette').classList.contains('hidden') ? 'hidden' : 'ok'`);
    }, overlayState("dark")],
    ["overlay-notif-dark.png", async (win) => {
      await win.webContents.executeJavaScript(`__cbs.onNotifPanel.forEach((cb) => cb(true))`);
    }, overlayState("dark")],
    // Privacidade: privacy-ui.js abre sozinho quando state.privacyPanelOpen é verdadeiro.
    ["overlay-privacy-dark.png", async () => {}, privacyState("dark")],
  ];
  for (const [file, trigger, state] of modes) {
    await surface(file, async () => {
      const win = await openSurface(file, "overlay.html", { width: 900, height: 960, apiName: "adrShell", results: { getState: state } });
      try {
        await sleep(200);
        await trigger(win);
        await settle(win);
        await shot(win, file);
      } finally {
        await closeWin(win);
      }
    });
  }
}

async function captureSmall() {
  await surface("prompt-dark.png", async () => {
    const query = "?title=" + encodeURIComponent("Nome do workspace") + "&initial=" + encodeURIComponent("Vendas") + "&ok=Criar&theme=dark&id=fixture";
    const win = await openSurface("prompt", "prompt.html", { width: 520, height: 360, apiName: "adrPrompt", results: {}, query });
    try {
      await settle(win);
      await shot(win, "prompt-dark.png");
    } finally {
      await closeWin(win);
    }
  });
  await surface("history-dark.png", async () => {
    const win = await openSurface("history", "history.html", {
      width: 900,
      height: 640,
      apiName: "adrHistory",
      results: { search: historyEntries, getAppearance: { theme: "dark", persistent: true } },
    });
    try {
      await settle(win);
      await shot(win, "history-dark.png");
    } finally {
      await closeWin(win);
    }
  });
  await surface("browser-toolbar-dark.png", async () => {
    const win = await openSurface("browser-toolbar", "browser-toolbar.html", {
      width: 1100,
      height: 160,
      apiName: "adrBrowser",
      results: {
        getAppearance: { theme: "dark" },
        getUrl: "https://adr.example/docs",
        getAdBlockState: { enabled: true, blockedCount: 12, siteAllowed: false },
        getVaultState: { available: false },
      },
    });
    try {
      await win.webContents.executeJavaScript(`
        (__cbs.onTabs || []).forEach((cb) => cb(${JSON.stringify(browserTabs)}));
        (__cbs.onUrl || []).forEach((cb) => cb("https://adr.example/docs"));
        (__cbs.onNavState || []).forEach((cb) => cb({ canGoBack: true, canGoForward: false }));`);
      await settle(win);
      await shot(win, "browser-toolbar-dark.png");
    } finally {
      await closeWin(win);
    }
  });
  await surface("mini-bar-dark.png", async () => {
    const win = await openSurface("mini-bar", "mini-bar.html", { width: 420, height: 60, apiName: "adrMini", results: {} });
    try {
      await settle(win);
      await shot(win, "mini-bar-dark.png");
    } finally {
      await closeWin(win);
    }
  });
}

// Fechar a última janela não pode encerrar o app antes do relatório.
app.on("window-all-closed", () => {});
app.whenReady().then(async () => {
  let code = 0;
  try {
    await capturePanels();
    await captureRail();
    await captureOverlay();
    await captureSmall();
    for (const [page, errors] of Object.entries(report.consoleErrors)) if (!errors.length) delete report.consoleErrors[page];
    fs.writeFileSync(path.join(outDir, "capture-report.json"), JSON.stringify(report, null, 2));
    console.log(JSON.stringify({ files: report.files.length, skipped: report.skipped, consoleErrors: report.consoleErrors, outDir }, null, 2));
    if (!report.files.length) code = 1;
  } catch (error) {
    console.error(error);
    code = 1;
  }
  app.exit(code);
});
setTimeout(() => app.exit(2), 150000).unref();
