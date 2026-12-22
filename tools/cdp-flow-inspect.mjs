const port = Number(process.argv[2]);
const action = process.argv[3] || "inspect";
const tabs = await fetch(`http://127.0.0.1:${port}/json`).then((response) => response.json());
const tab = tabs.find(
  (candidate) => candidate.type === "page" && candidate.url.includes("flow.google.com"),
);
if (!tab) throw new Error("Flow tab not found");

const socket = new WebSocket(tab.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  socket.onopen = resolve;
  socket.onerror = reject;
});
let nextId = 1;
const call = (method, params = {}) =>
  new Promise((resolve, reject) => {
    const id = nextId++;
    const listener = (event) => {
      const message = JSON.parse(event.data);
      if (message.id !== id) return;
      socket.removeEventListener("message", listener);
      if (message.error) reject(new Error(JSON.stringify(message.error)));
      else resolve(message.result);
    };
    socket.addEventListener("message", listener);
    socket.send(JSON.stringify({ id, method, params }));
  });
const evaluate = async (expression) => {
  const result = await call("Runtime.evaluate", {
    expression,
    returnByValue: true,
    awaitPromise: true,
  });
  return result.result.value;
};

if (action === "click-agent") {
  console.log(
    await evaluate(`(() => {
    const element = [...document.querySelectorAll('button')].find((candidate) =>
      candidate.offsetParent !== null && /^(agente|agent)$/i.test((candidate.innerText || '').trim()));
    if (!element) return 'not-found';
    element.click();
    return 'clicked';
  })()`),
  );
  await new Promise((resolve) => setTimeout(resolve, 800));
}

if (action === "errors") {
  console.log(
    await evaluate(`JSON.stringify((document.body.innerText || '').split('\\n')
    .map((line) => line.trim())
    .filter((line) => /atividade incomum|unusual activity|suspicious|rate limit|limite|erro|error/i.test(line))
    .slice(-30))`),
  );
  socket.close();
  process.exit(0);
}

console.log(
  await evaluate(`JSON.stringify(
  [...document.querySelectorAll('[role="menuitem"], [role="option"], button')]
    .filter((element) => element.offsetParent !== null)
    .map((element) => ({
      tag: element.tagName,
      role: element.getAttribute('role'),
      text: (element.innerText || '').trim(),
      aria: element.getAttribute('aria-label'),
      pressed: element.getAttribute('aria-pressed'),
      cls: typeof element.className === 'string' ? element.className : ''
    }))
    .filter((item) => /agente|agent|imagem|image|vídeo|video/i.test((item.text || '') + ' ' + (item.aria || '')))
)`),
);
socket.close();
