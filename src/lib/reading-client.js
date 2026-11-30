"use client";
import { pauseReading, readingPrefix } from "./reading-sync.mjs";
import { updateLocalStorageState } from "./useLocalStorageState";
const eventName = "novely-reading-change";
export function notifyReading(accountId, novelId, type = "progress") {
  const message = { accountId, novelId, type };
  if (type === "clear") pauseReading(accountId, novelId);
  window.dispatchEvent(new CustomEvent(eventName, { detail: message }));
  if (typeof BroadcastChannel !== "undefined") {
    const channel = new BroadcastChannel("novely-reading"); channel.postMessage(message); channel.close();
  }
}
export function subscribeReading(listener) {
  const local = event => listener(event.detail);
  window.addEventListener(eventName, local);
  const channel = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel("novely-reading");
  if (channel) channel.onmessage = event => listener(event.data);
  return () => { window.removeEventListener(eventName, local); channel?.close(); };
}
export function subscribeAccount(accountId, changed) {
  if (typeof BroadcastChannel === "undefined") return () => {};
  const channel = new BroadcastChannel("novely-auth");
  channel.onmessage = event => { if (event.data?.userId !== accountId) changed(); };
  return () => channel.close();
}
export function clearLocalPosition(accountId, novelId) {
  const prefix = readingPrefix(accountId, novelId) + ":";
  try {
    for (const key of Object.keys(localStorage)) if (key.startsWith(prefix) && (key.endsWith(":position") || key.endsWith(":last-position"))) {
      updateLocalStorageState(key, null, null, value => value);
    }
  } catch { /* Blocked Storage must not block authenticated history deletion. */ }
}
