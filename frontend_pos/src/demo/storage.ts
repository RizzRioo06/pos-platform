// Clear only this product's data on the dedicated demo origin, never unrelated site data.
export function prepareDemoStorage(
  local: Storage,
  session: Storage,
  authKey: string,
  generation: string,
) {
  const marker = "pos.demo.pos-platform-demo.generation";
  const previous = local.getItem(marker);
  if (previous === generation) return false;
  for (const storage of [local, session]) {
    const names = Array.from({ length: storage.length }, (_, index) => storage.key(index));
    for (const name of names)
      if (name && (name.startsWith("pos-platform.") || name === authKey)) storage.removeItem(name);
  }
  local.setItem(
    "pos-platform.printerSettings.v1",
    JSON.stringify({ connectionMode: "browser", autoPrint: false }),
  );
  local.setItem(marker, generation);
  return previous !== null;
}
