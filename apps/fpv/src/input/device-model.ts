/**
 * USB vendor:product of a browser gamepad id, lower-case 4-digit hex ("1209:4f54"); null when the id
 * carries none (Safari). Chrome: "Name (Vendor: 1209 Product: 4f54)"; Firefox: "1209-4f54-Name".
 * Radios on the same firmware often share one (all EdgeTX / OpenTX radios report 1209:4f54 [INFERRED]).
 */
export function modelOf(id: string): string | null {
  const m = /Vendor:\s*([0-9a-f]{1,4})\s+Product:\s*([0-9a-f]{1,4})/i.exec(id) ?? /^([0-9a-f]{1,4})-([0-9a-f]{1,4})-/i.exec(id);
  if (!m) return null;
  const hex = (s: string) => s.toLowerCase().padStart(4, '0');
  return `${hex(m[1]!)}:${hex(m[2]!)}`;
}

/** A gamepad id without the USB codes, for showing to the pilot ("Radiomaster Pocket Joystick"). */
export function displayName(id: string): string {
  return id.replace(/\s*\((?:[^()]*\s)?Vendor:\s*[0-9a-f]+\s+Product:\s*[0-9a-f]+\)\s*$/i, '').replace(/^[0-9a-f]{1,4}-[0-9a-f]{1,4}-/i, '').trim() || id;
}
