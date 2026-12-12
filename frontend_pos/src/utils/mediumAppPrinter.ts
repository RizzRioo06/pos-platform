import type { PrinterSettings } from "./printerSettings";

type JsonBody = Record<string, unknown>;

interface CleanterRequestFormat {
  label: string;
  headers: HeadersInit;
  body: BodyInit;
}

interface CleanterDiagnosticFormat {
  label: string;
  init: RequestInit;
}

interface CleanterCommand {
  type: "text" | "feed" | "cut";
  value?: string;
  lines?: number;
}

const buildAndroidShareIntent = (text: string) => {
  const encodedText = encodeURIComponent(text);
  return `intent:#Intent;action=android.intent.action.SEND;type=text/plain;S.android.intent.extra.TEXT=${encodedText};end`;
};

const openAndroidIntent = (intentUrl: string) => {
  const link = document.createElement("a");
  link.href = intentUrl;
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  link.remove();
};

const isCleanter = (settings: PrinterSettings) =>
  settings.mediumAppName.trim().toLowerCase().includes("cleanter");

const isAhnyarBridge = (settings: PrinterSettings) => {
  const appName = settings.mediumAppName.trim().toLowerCase();
  return appName.includes("ahnyar") || appName.includes("bridge");
};

const printViaAhnyarBridge = async (text: string) => {
  const response = await fetch("http://localhost:9100/print", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ text }),
  });

  if (!response.ok) {
    const responseText = await response.text().catch(() => "");
    throw new Error(
      [`Ahnyar Bridge print failed with status ${response.status}`, responseText.trim()]
        .filter(Boolean)
        .join(": "),
    );
  }
};

const buildCleanterCommands = (text: string): CleanterCommand[] => [
  { type: "text", value: text },
  { type: "feed", lines: 3 },
];

const buildCleanterPayloads = (text: string): JsonBody[] => {
  const commands = buildCleanterCommands(text);
  const lines = text.split("\n").filter(Boolean);
  const lineCommands: CleanterCommand[] = lines.map((line) => ({ type: "text", value: line }));
  lineCommands.push({ type: "feed", lines: 3 });

  return [
    { rows: lines.map((line) => ({ type: "text", value: line })) },
    { rows: lines.map((line) => ({ type: "text", text: line })) },
    { rows: lines.map((line) => ({ text: line })) },
    { rows: [{ type: "text", value: text }, { type: "feed", lines: 3 }] },
    { rows: [{ type: "TEXT", value: text }, { type: "FEED", lines: 3 }] },
    { rows: [{ kind: "text", value: text }, { kind: "feed", lines: 3 }] },
    { rows: [{ content: text }] },
    { text, rows: lines.map((line) => ({ text: line })) },
    { commands },
    { commands: lineCommands },
    {
      commands: [
        { type: "text", text },
        { type: "feed", lines: 3 },
      ],
    },
    {
      commands: [
        { type: "TEXT", value: text },
        { type: "FEED", lines: 3 },
      ],
    },
    {
      commands: [
        { type: "TEXT", text },
        { type: "FEED", lines: 3 },
      ],
    },
    {
      commands: [
        { command: "text", value: text },
        { command: "feed", lines: 3 },
      ],
    },
    {
      commands: [
        { command: "TEXT", text },
        { command: "FEED", lines: 3 },
      ],
    },
    { text },
    { content: text },
    { value: text },
    { data: text },
    { raw: text },
    { lines },
    { items: lines.map((line) => ({ type: "text", value: line })) },
  ];
};

const buildEscPosBytes = (text: string) => {
  const encoder = new TextEncoder();
  const initialize = [0x1b, 0x40];
  const feed = [0x0a, 0x0a, 0x0a];
  return new Uint8Array([...initialize, ...Array.from(encoder.encode(text)), ...feed]);
};

const buildCleanterRequestFormats = (text: string): CleanterRequestFormat[] => {
  const jsonFormats = buildCleanterPayloads(text).map((payload) => ({
    label: `json:${Object.keys(payload).join(",")}`,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  }));
  const formText = new URLSearchParams({ text });
  const formData = new URLSearchParams({ data: text });
  const formCommands = new URLSearchParams({
    commands: JSON.stringify(buildCleanterCommands(text)),
  });

  return [
    ...jsonFormats,
    {
      label: "text/plain",
      headers: { "Content-Type": "text/plain" },
      body: text,
    },
    {
      label: "form:text",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: formText,
    },
    {
      label: "form:data",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: formData,
    },
    {
      label: "form:commands",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: formCommands,
    },
    {
      label: "raw:escpos",
      headers: { "Content-Type": "application/octet-stream" },
      body: buildEscPosBytes(text),
    },
  ];
};

const buildCleanterDiagnosticFormats = (): CleanterDiagnosticFormat[] => [
  { label: "post:no-body", init: { method: "POST" } },
  {
    label: "post:empty-json",
    init: {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    },
  },
  {
    label: "post:empty-commands",
    init: {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ commands: [] }),
    },
  },
  {
    label: "post:empty-rows",
    init: {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ rows: [] }),
    },
  },
  { label: "get:print", init: { method: "GET" } },
  { label: "options:print", init: { method: "OPTIONS" } },
];

const readCleanterResponse = async (response: Response) => {
  const responseText = await response.text().catch(() => "");
  return `${response.status}${responseText.trim() ? `: ${responseText.trim()}` : ""}`;
};

const runCleanterDiagnostics = async () => {
  const diagnostics: string[] = [];

  for (const diagnostic of buildCleanterDiagnosticFormats()) {
    try {
      const response = await fetch("http://localhost:9100/print", diagnostic.init);
      diagnostics.push(`${diagnostic.label} => ${await readCleanterResponse(response)}`);
    } catch (error) {
      diagnostics.push(
        `${diagnostic.label} => ${error instanceof Error ? error.message : "request failed"}`,
      );
    }
  }

  return diagnostics;
};

const printViaCleanter = async (text: string) => {
  const errors: string[] = [];

  for (const requestFormat of buildCleanterRequestFormats(text)) {
    try {
      const response = await fetch("http://localhost:9100/print", {
        method: "POST",
        headers: requestFormat.headers,
        body: requestFormat.body,
      });

      if (response.ok) {
        return;
      }

      errors.push(`${requestFormat.label} => ${await readCleanterResponse(response)}`);
    } catch {
      errors.push("Unable to connect to Cleanter at http://localhost:9100/print");
      break;
    }
  }

  const diagnostics = await runCleanterDiagnostics();
  throw new Error(
    [
      `Cleanter print failed after ${errors.length} formats.`,
      errors[0] ? `First: ${errors[0]}` : "",
      errors[errors.length - 1] ? `Last: ${errors[errors.length - 1]}` : "",
      diagnostics[0] ? `Diag first: ${diagnostics[0]}` : "",
      diagnostics[diagnostics.length - 1]
        ? `Diag last: ${diagnostics[diagnostics.length - 1]}`
        : "",
    ]
      .filter(Boolean)
      .join(" "),
  );
};

export const printViaMediumApp = async (text: string, settings: PrinterSettings) => {
  if (isAhnyarBridge(settings)) {
    await printViaAhnyarBridge(text);
    return;
  }

  if (isCleanter(settings)) {
    await printViaCleanter(text);
    return;
  }

  const appName = settings.mediumAppName.trim() || "printer bridge app";
  const shareData: ShareData = {
    title: "Ahnyar House Print",
    text,
  };

  if (navigator.share && window.isSecureContext) {
    try {
      await navigator.share(shareData);
      return;
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") {
        throw error;
      }
    }
  }

  if (/Android/i.test(navigator.userAgent)) {
    openAndroidIntent(buildAndroidShareIntent(text));
    return;
  }

  throw new Error(
    `Unable to open ${appName}. Use Android Chrome with a bridge app that accepts shared text.`,
  );
};
