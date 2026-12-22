import { devProbe } from "./dev-monitor/client";
import type { DevEvent } from "./dev-monitor/contract";
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import net from "node:net";
import path from "node:path";

export type CoreBrowserSession = {
  port: number;
  webSocketDebuggerUrl: string;
  visibility: "background" | "interactive";
};

export function shouldAutoCloseCoreBrowserSession(invocation?: { mode?: string; action?: string }) {
  return !(invocation?.mode === "configure" && invocation?.action === "prepare");
}

export function coreBrowserSessionVisibility(invocation?: { mode?: string; action?: string }) {
  return invocation?.mode === "configure" ? "interactive" : "background";
}

type ManagedSession = CoreBrowserSession & {
  child: ChildProcess;
  monitorCorrelation?: DevEvent["correlation"];
  poolKey?: string;
  active?: boolean;
  idleTimer?: ReturnType<typeof setTimeout>;
  interactive?: boolean;
};

const backgroundWindowBounds = { left: 9999, top: 9999, width: 1366, height: 850 };
const interactiveWindowBounds = { left: 50, top: 50, width: 1280, height: 800 };

export type BrowserSessionManagerDependencies = {
  reservePort: () => Promise<number>;
  browserVersion: (port: number) => Promise<string | undefined>;
  closeThroughCdp: (webSocketDebuggerUrl: string) => Promise<boolean>;
  spawnChrome: typeof spawn;
  startupTimeoutMs: number;
  pollIntervalMs: number;
  idleTimeoutMs: number;
  maxRetainedSessions: number;
  shutdownTimeoutMs: number;
  setWindowVisibility: (
    webSocketDebuggerUrl: string,
    visibility: CoreBrowserSession["visibility"],
  ) => Promise<boolean>;
};

async function setWindowVisibility(
  webSocketDebuggerUrl: string,
  visibility: CoreBrowserSession["visibility"],
) {
  if (typeof WebSocket !== "function") return false;
  return new Promise<boolean>((resolve) => {
    const socket = new WebSocket(webSocketDebuggerUrl);
    let nextId = 1;
    let finished = false;
    const pending = new Map<number, (value: Record<string, unknown>) => void>();
    const timeout = setTimeout(() => finish(false), 3_000);
    timeout.unref();
    const finish = (result: boolean) => {
      if (finished) return;
      finished = true;
      clearTimeout(timeout);
      pending.clear();
      socket.close();
      resolve(result);
    };
    const send = (method: string, params: Record<string, unknown> = {}) =>
      new Promise<Record<string, unknown>>((resolveCommand, rejectCommand) => {
        const id = nextId++;
        pending.set(id, (message) => {
          if (message.error) rejectCommand(new Error(`CDP ${method} failed.`));
          else resolveCommand((message.result as Record<string, unknown>) ?? {});
        });
        socket.send(JSON.stringify({ id, method, params }));
      });
    socket.addEventListener("message", (event) => {
      try {
        const message = JSON.parse(String(event.data)) as Record<string, unknown> & { id?: number };
        if (typeof message.id !== "number") return;
        const settle = pending.get(message.id);
        pending.delete(message.id);
        settle?.(message);
      } catch {
        // Ignore malformed CDP frames; only responses with a numeric id settle commands.
      }
    });
    socket.addEventListener("open", () => {
      void (async () => {
        const deadline = Date.now() + 2_500;
        let page: Record<string, unknown> | undefined;
        while (!finished && Date.now() < deadline && !page) {
          const targets = await send("Target.getTargets");
          const targetInfos = Array.isArray(targets.targetInfos)
            ? (targets.targetInfos as Array<Record<string, unknown>>)
            : [];
          page = targetInfos.find((target) => target.type === "page");
          if (!page) await new Promise((resolveDelay) => setTimeout(resolveDelay, 100));
        }
        if (typeof page?.targetId !== "string") return finish(false);
        const window = await send("Browser.getWindowForTarget", { targetId: page.targetId });
        if (typeof window.windowId !== "number") return finish(false);
        await send("Browser.setWindowBounds", {
          windowId: window.windowId,
          bounds: {
            windowState: "normal",
            ...(visibility === "background" ? backgroundWindowBounds : interactiveWindowBounds),
          },
        });
        finish(true);
      })().catch(() => finish(false));
    });
    socket.addEventListener("error", () => finish(false));
  });
}

async function reserveLoopbackPort() {
  return new Promise<number>((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      server.close((error) => (error ? reject(error) : resolve(port)));
    });
  });
}

function chromeCandidates(explicit?: unknown) {
  const requested = typeof explicit === "string" ? explicit.trim() : "";
  const candidates = [
    requested,
    process.env.PROGRAMFILES
      ? path.join(process.env.PROGRAMFILES, "Google", "Chrome", "Application", "chrome.exe")
      : "",
    process.env["PROGRAMFILES(X86)"]
      ? path.join(
          process.env["PROGRAMFILES(X86)"]!,
          "Google",
          "Chrome",
          "Application",
          "chrome.exe",
        )
      : "",
    process.env.LOCALAPPDATA
      ? path.join(process.env.LOCALAPPDATA, "Google", "Chrome", "Application", "chrome.exe")
      : "",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium",
  ].filter(Boolean);
  return [...new Set(candidates)].filter((candidate) => existsSync(candidate));
}

async function browserVersion(port: number) {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/json/version`, {
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) return undefined;
    const value = (await response.json()) as { webSocketDebuggerUrl?: string };
    return value.webSocketDebuggerUrl ? value.webSocketDebuggerUrl : undefined;
  } catch {
    return undefined;
  }
}

async function closeThroughCdp(webSocketDebuggerUrl: string) {
  if (typeof WebSocket !== "function") return false;
  return new Promise<boolean>((resolve) => {
    const socket = new WebSocket(webSocketDebuggerUrl);
    const timeout = setTimeout(() => {
      socket.close();
      resolve(false);
    }, 2_000);
    timeout.unref();
    socket.addEventListener("open", () =>
      socket.send(JSON.stringify({ id: 1, method: "Browser.close" })),
    );
    socket.addEventListener("message", (event) => {
      let response: { id?: number; error?: unknown };
      try {
        response = JSON.parse(String(event.data));
      } catch {
        return;
      }
      if (response.id !== 1) return;
      clearTimeout(timeout);
      socket.close();
      resolve(!response.error);
    });
    socket.addEventListener("error", () => {
      clearTimeout(timeout);
      resolve(false);
    });
  });
}

export class BrowserSessionManager {
  private readonly dependencies: BrowserSessionManagerDependencies;
  private readonly sessions = new Map<string, ManagedSession>();
  private readonly interactiveSessions = new Map<string, ManagedSession>();
  private readonly opening = new Set<string>();
  private readonly closing = new Map<string, Promise<boolean>>();

  constructor(dependencies: Partial<BrowserSessionManagerDependencies> = {}) {
    this.dependencies = {
      reservePort: reserveLoopbackPort,
      browserVersion,
      closeThroughCdp,
      spawnChrome: spawn,
      // A managed profile can cold-start Chrome and its shared Bridge extension
      // together. Fifteen seconds was short enough to classify a slow but
      // healthy profile as unavailable, especially after a Windows restart.
      startupTimeoutMs: 45_000,
      pollIntervalMs: 250,
      idleTimeoutMs: 10 * 60_000,
      // Browser profiles selected by the user are independent execution lanes.
      // The ten-minute idle timeout is the lifecycle boundary; a small global
      // count cap would evict healthy profiles between preflight and execution
      // and silently collapse multiprofile concurrency.
      maxRetainedSessions: Number.MAX_SAFE_INTEGER,
      shutdownTimeoutMs: 10_000,
      setWindowVisibility,
      ...dependencies,
    };
  }

  async open(input: {
    monitorCorrelation?: DevEvent["correlation"];
    profileDirectory: string;
    browserBridgeDirectory?: string;
    chromeExecutable?: unknown;
    visible?: boolean;
    signal?: AbortSignal;
    reusable?: boolean;
    /** Safe only before effects, such as configure/status preflight. */
    recoverUnresponsive?: boolean;
  }): Promise<ManagedSession> {
    if (input.signal?.aborted)
      throw Object.assign(new Error("Execução cancelada."), { code: "CANCELLED" });
    const key = path.resolve(input.profileDirectory);
    const visibility = input.visible === false ? "background" : "interactive";
    await this.closing.get(key);
    const existing = this.sessions.get(key) ?? this.interactiveSessions.get(key);
    if (this.opening.has(key) || existing?.active)
      throw Object.assign(new Error("Perfil de navegador ocupado."), { code: "LEASE_UNAVAILABLE" });
    if (existing) {
      clearTimeout(existing.idleTimer);
      existing.active = true;
      let endpoint: string | undefined;
      // A Chrome process may briefly stop answering /json/version while a
      // restored tab or extension initializes. Reconnect to the same CDP port
      // before classifying the retained physical profile as disconnected.
      for (let attempt = 0; attempt < 3 && !endpoint && !input.signal?.aborted; attempt += 1) {
        endpoint = await this.dependencies.browserVersion(existing.port);
        if (!endpoint && attempt < 2) {
          await new Promise((resolve) => setTimeout(resolve, 250 * (attempt + 1)));
        }
      }
      if (endpoint === existing.webSocketDebuggerUrl && !input.signal?.aborted) {
        if (
          existing.visibility !== visibility &&
          !(await this.dependencies.setWindowVisibility(existing.webSocketDebuggerUrl, visibility))
        ) {
          existing.active = false;
          this.armIdleExpiration(existing);
          throw Object.assign(new Error("Não foi possível ajustar a janela do navegador."), {
            code: "BROWSER_VISIBILITY_FAILED",
          });
        }
        existing.visibility = visibility;
        existing.monitorCorrelation = input.monitorCorrelation;
        return existing;
      }
      existing.active = false;
      if (input.signal?.aborted)
        throw Object.assign(new Error("Execução cancelada."), { code: "CANCELLED" });
      if (!endpoint && input.recoverUnresponsive && existing.child.exitCode === null) {
        existing.child.kill();
        if (existing.child.exitCode === null) {
          await new Promise<void>((resolve) => {
            const onExit = () => {
              clearTimeout(timeout);
              resolve();
            };
            const timeout = setTimeout(() => {
              existing.child.removeListener("exit", onExit);
              resolve();
            }, this.dependencies.shutdownTimeoutMs);
            timeout.unref();
            existing.child.once("exit", onExit);
          });
        }
      }
      // A missing probe is not evidence that Chrome exited. Preserve the browser
      // and its profile rather than closing it or launching a competing instance.
      if (existing.child.exitCode === null || endpoint) {
        this.armIdleExpiration(existing);
        throw Object.assign(new Error("O navegador não respondeu. A sessão foi preservada."), {
          code: "BRIDGE_DISCONNECTED",
        });
      }
      await this.close(existing);
    }
    this.opening.add(key);
    try {
      const session = await this.launch(input);
      session.poolKey = key;
      session.active = true;
      session.interactive = input.reusable === false;
      (session.interactive ? this.interactiveSessions : this.sessions).set(key, session);
      return session;
    } finally {
      this.opening.delete(key);
    }
  }

  private async launch(input: {
    monitorCorrelation?: DevEvent["correlation"];
    profileDirectory: string;
    browserBridgeDirectory?: string;
    chromeExecutable?: unknown;
    visible?: boolean;
    signal?: AbortSignal;
  }): Promise<ManagedSession> {
    const executable = chromeCandidates(input.chromeExecutable)[0];
    if (!executable)
      throw Object.assign(new Error("Google Chrome não foi localizado."), {
        code: "INVALID_CONFIGURATION",
      });
    const port = await this.dependencies.reservePort();
    const visibility = input.visible === false ? "background" : "interactive";
    const args = [
      `--remote-debugging-port=${port}`,
      "--remote-debugging-address=127.0.0.1",
      `--user-data-dir=${input.profileDirectory}`,
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-blink-features=AutomationControlled",
      // Every selected profile is a separate authenticated Chrome instance.
      // Keep those instances independent while avoiding one renderer/process
      // tree per restored tab and optional browser service. Provider work stays
      // concurrent; these flags only reduce local browser overhead.
      "--renderer-process-limit=2",
      "--process-per-site",
      "--disable-background-networking",
      "--disable-component-update",
      "--disable-default-apps",
      "--disable-sync",
      "--metrics-recording-only",
      "--no-pings",
      visibility === "background" ? "--window-size=1366,850" : "--window-size=1280,800",
      visibility === "background" ? "--window-position=9999,9999" : "--window-position=50,50",
    ];
    if (input.browserBridgeDirectory) {
      args.push(`--load-extension=${input.browserBridgeDirectory}`);
    }
    if (input.visible === false) {
      args.unshift(
        "--disable-background-timer-throttling",
        "--disable-backgrounding-occluded-windows",
        "--disable-renderer-backgrounding",
        "--disable-features=CalculateNativeWinOcclusion,MediaRouter,OptimizationHints",
      );
    }
    const child = this.dependencies.spawnChrome(executable, args, {
      stdio: "ignore",
      windowsHide: false,
      shell: false,
    });
    const probe = devProbe("profiles", "browser-session-manager");
    const correlation = { ...input.monitorCorrelation, instanceId: String(child.pid ?? port) };
    if (probe.enabled)
      probe.emit({
        kind: "instance.created",
        entity: { type: "instance", id: correlation.instanceId },
        correlation,
        payload: { status: "created" },
      });
    const abort = () => child.kill();
    input.signal?.addEventListener("abort", abort, { once: true });
    try {
      const deadline = Date.now() + this.dependencies.startupTimeoutMs;
      while (Date.now() < deadline) {
        if (input.signal?.aborted)
          throw Object.assign(new Error("Execução cancelada."), { code: "CANCELLED" });
        if (child.exitCode !== null) throw new Error("O Chrome encerrou durante a inicialização.");
        const webSocketDebuggerUrl = await this.dependencies.browserVersion(port);
        if (webSocketDebuggerUrl) {
          // Launch arguments already establish the initial position. The CDP call
          // reconciles profiles whose browser restores old bounds, but a transient
          // window-management failure must not hard-kill a healthy fresh profile.
          await this.dependencies.setWindowVisibility(webSocketDebuggerUrl, visibility);
          if (probe.enabled)
            probe.emit({
              kind: "instance.ready",
              entity: { type: "instance", id: correlation.instanceId },
              correlation,
              payload: { status: "ready" },
            });
          return {
            port,
            webSocketDebuggerUrl,
            visibility,
            child,
            monitorCorrelation: correlation,
          };
        }
        await new Promise((resolve) => setTimeout(resolve, this.dependencies.pollIntervalMs));
      }
      throw new Error("O Chrome não ficou pronto dentro do tempo esperado.");
    } catch (error) {
      if (probe.enabled)
        probe.emit({
          kind: "instance.crashed",
          entity: { type: "instance", id: correlation.instanceId },
          correlation,
          payload: { status: "crashed" },
        });
      child.kill();
      throw error;
    } finally {
      input.signal?.removeEventListener("abort", abort);
    }
  }

  async close(session: ManagedSession) {
    if (session.poolKey) {
      const pending = this.closing.get(session.poolKey);
      if (pending) return pending;
      clearTimeout(session.idleTimer);
      const closing = this.closeProcess(session);
      this.closing.set(session.poolKey, closing);
      try {
        const closed = await closing;
        if (closed) {
          if (this.sessions.get(session.poolKey) === session) this.sessions.delete(session.poolKey);
          if (this.interactiveSessions.get(session.poolKey) === session)
            this.interactiveSessions.delete(session.poolKey);
        }
        session.active = false;
        return closed;
      } finally {
        this.closing.delete(session.poolKey);
      }
    }
    return await this.closeProcess(session);
  }

  async release(session: ManagedSession) {
    if (session.interactive) {
      session.active = false;
      return;
    }
    if (!session.poolKey || this.sessions.get(session.poolKey) !== session) {
      await this.close(session);
      return;
    }
    session.active = false;
    // Map insertion order is the last-use order; evict idle sessions only.
    this.sessions.delete(session.poolKey);
    this.sessions.set(session.poolKey, session);
    while (this.sessions.size > this.dependencies.maxRetainedSessions) {
      const oldest = [...this.sessions.values()].find((candidate) => !candidate.active);
      if (!oldest) break;
      if (!(await this.close(oldest))) break;
    }
    if (this.sessions.get(session.poolKey) === session) {
      this.armIdleExpiration(session);
    }
  }

  private armIdleExpiration(session: ManagedSession) {
    if (session.interactive) return;
    clearTimeout(session.idleTimer);
    session.idleTimer = setTimeout(() => {
      void this.close(session);
    }, this.dependencies.idleTimeoutMs);
    session.idleTimer.unref();
  }

  async dispose() {
    await Promise.all([...this.sessions.values()].map((session) => this.close(session)));
  }

  releaseForConfiguration(session: ManagedSession) {
    if (!session.poolKey) return;
    clearTimeout(session.idleTimer);
    this.sessions.delete(session.poolKey);
    session.interactive = true;
    session.active = false;
    this.interactiveSessions.set(session.poolKey, session);
  }

  private async closeProcess(session: ManagedSession) {
    if (session.child.exitCode === null) {
      const requested = await this.dependencies
        .closeThroughCdp(session.webSocketDebuggerUrl)
        .catch(() => false);
      if (session.child.exitCode === null && !requested) return false;
    }
    if (session.child.exitCode === null) {
      await new Promise<void>((resolve) => {
        const onExit = () => {
          clearTimeout(timeout);
          resolve();
        };
        const timeout = setTimeout(() => {
          session.child.removeListener("exit", onExit);
          resolve();
        }, this.dependencies.shutdownTimeoutMs);
        timeout.unref();
        session.child.once("exit", onExit);
      });
    }
    // Never terminate a retained Chrome while it may be flushing profile data.
    // If graceful shutdown cannot be confirmed, keep ownership and block replacement.
    if (session.child.exitCode === null) return false;
    const probe = devProbe("profiles", "browser-session-manager");
    if (probe.enabled)
      probe.emit({
        kind: "instance.closed",
        entity: { type: "instance", id: String(session.child.pid ?? session.port) },
        correlation: session.monitorCorrelation ?? {},
        payload: { status: "closed" },
      });
    return true;
  }
}
